"""Gets the pose model files once.

A weak connection must not hang the app: every read has a time limit, and a download that
breaks carries on from where it stopped instead of starting again.
"""

from __future__ import annotations

import http.client
import logging
import os
from pathlib import Path
import shutil
import time
from typing import Callable, Optional
from urllib.error import HTTPError
from urllib.request import Request, urlopen
import zipfile

logger = logging.getLogger(__name__)

TIMEOUT_SECONDS = 30  # silence for this long counts as a broken connection
ATTEMPTS = 6  # in a row without receiving anything


class ModelDownloadError(ValueError):
    """The message is shown to the user."""


def checkpoints_dir() -> Path:
    """The folder rtmlib uses, so a model it downloaded earlier is found."""
    home = os.getenv("TORCH_HOME", os.path.join(os.getenv("XDG_CACHE_HOME", "~/.cache"), "rtmlib"))
    return Path(os.path.expanduser(home)) / "hub" / "checkpoints"


def model_file(url: str, report: Optional[Callable[[float], None]] = None, folder: Optional[Path] = None) -> Path:
    """Path of the .onnx model inside the zip at `url`, downloading it first if needed."""
    folder = folder or checkpoints_dir()
    folder.mkdir(parents=True, exist_ok=True)
    name = url.rsplit("/", 1)[-1]
    model = folder / f"{name.split('.')[0]}.onnx"
    if model.exists():
        return model

    archive = folder / f"{name}.part"
    _download(url, archive, report)
    unpacked = folder / f"{model.name}.tmp"
    try:
        with zipfile.ZipFile(archive) as zipped:
            inside = next(n for n in zipped.namelist() if n.endswith("end2end.onnx"))
            with zipped.open(inside) as source, unpacked.open("wb") as target:
                shutil.copyfileobj(source, target)
    except (zipfile.BadZipFile, StopIteration) as exc:
        archive.unlink(missing_ok=True)
        unpacked.unlink(missing_ok=True)
        raise ModelDownloadError("The AI model arrived damaged. Please try again.") from exc
    unpacked.replace(model)
    archive.unlink(missing_ok=True)
    return model


def _size(path: Path) -> int:
    return path.stat().st_size if path.exists() else 0


def _download(url: str, part: Path, report: Optional[Callable[[float], None]]) -> None:
    failures = 0
    while True:
        have = start = _size(part)
        request = Request(url, headers={"Range": f"bytes={have}-"} if have else {})
        try:
            with urlopen(request, timeout=TIMEOUT_SECONDS) as response:
                if have and response.status != 206:
                    have = 0  # the server is sending the whole file again
                length = response.headers.get("Content-Length")
                total = have + int(length) if length else 0
                with part.open("ab" if have else "wb") as out:
                    while chunk := response.read(64 * 1024):
                        out.write(chunk)
                        have += len(chunk)
                        if report and total:
                            report(have / total)
            if not total or have >= total:
                return
            problem: Exception = ConnectionError("the connection closed early")
        except HTTPError as exc:
            if exc.code == 416:  # asked for bytes past the end of the file
                if zipfile.is_zipfile(part):
                    return  # it was already complete
                part.unlink(missing_ok=True)
            problem = exc
        except (OSError, http.client.HTTPException) as exc:
            problem = exc

        failures = 0 if _size(part) > start else failures + 1
        if failures >= ATTEMPTS:
            raise ModelDownloadError(
                "Could not download the AI model. Check the internet connection of the computer "
                "running FormCheck, then try again."
            ) from problem
        logger.warning("The download stopped (%s). Carrying on from %.1f MB.", problem, _size(part) / 1e6)
        time.sleep(2 * max(failures, 1))

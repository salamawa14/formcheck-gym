"""The first-run model download must survive a weak connection, and video analysis must not
search every frame for people."""

from __future__ import annotations

from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import io
import os
import threading
import time
import uuid
import zipfile

from fastapi.testclient import TestClient
import numpy as np
import pytest

from app import model_files
from app.config import settings
from app.main import app
from app.pose_engine import Keypoint, PersonFollower, PoseDetection, RTMPoseDetector
from test_phase0 import FPS, FULL_REP, FakeDetector, angles, make_video

MODEL = os.urandom(300_000)


def _zipped() -> bytes:
    data = io.BytesIO()
    with zipfile.ZipFile(data, "w") as z:
        z.writestr("some/folder/end2end.onnx", MODEL)
    return data.getvalue()


class Server:
    """Serves one zip. `trouble` says what goes wrong with each request, in order."""

    def __init__(self, *trouble: str, ranges: bool = True):
        body, self.asked, faults = _zipped(), [], list(trouble)
        asked = self.asked

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def do_GET(self):
                asked.append(self.headers.get("Range"))
                fault = faults.pop(0) if faults else ""
                start = int(self.headers["Range"][6:-1]) if ranges and self.headers.get("Range") else 0
                self.send_response(206 if start else 200)
                self.send_header("Content-Length", str(len(body) - start))
                self.end_headers()
                end = start + 100_000 if fault else len(body)
                self.wfile.write(body[start:end])
                self.wfile.flush()
                if fault == "stall":
                    time.sleep(1.5)

        self.http = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.http.server_address[1]}/pose-model_abc.zip"
        threading.Thread(target=self.http.serve_forever, daemon=True).start()


@pytest.fixture(autouse=True)
def no_waiting(monkeypatch):
    monkeypatch.setattr(model_files.time, "sleep", lambda _seconds: None)
    for name in ("http_proxy", "https_proxy", "HTTP_PROXY", "HTTPS_PROXY"):
        monkeypatch.delenv(name, raising=False)


def test_a_broken_download_carries_on_where_it_stopped(tmp_path):
    server = Server("drop", "drop")
    seen = []
    model = model_files.model_file(server.url, seen.append, tmp_path)
    assert model.name == "pose-model_abc.onnx" and model.read_bytes() == MODEL
    assert server.asked[0] is None and server.asked[1:] == ["bytes=100000-", "bytes=200000-"]
    assert seen == sorted(seen) and seen[-1] == 1.0
    assert [p.name for p in tmp_path.iterdir()] == [model.name]

    model_files.model_file(server.url, folder=tmp_path)  # second time: already there
    assert len(server.asked) == 3


def test_a_silent_connection_is_given_up_and_tried_again(tmp_path, monkeypatch):
    monkeypatch.setattr(model_files, "TIMEOUT_SECONDS", 0.3)
    server = Server("stall")
    assert model_files.model_file(server.url, folder=tmp_path).read_bytes() == MODEL
    assert len(server.asked) == 2


def test_a_server_without_ranges_sends_the_whole_file_again(tmp_path):
    server = Server("drop", ranges=False)
    assert model_files.model_file(server.url, folder=tmp_path).read_bytes() == MODEL


def test_no_connection_ends_with_a_message_instead_of_waiting_for_ever(tmp_path, monkeypatch):
    monkeypatch.setattr(model_files, "ATTEMPTS", 3)
    with pytest.raises(model_files.ModelDownloadError, match="internet connection"):
        model_files.model_file("http://127.0.0.1:9/pose-model_abc.zip", folder=tmp_path)


class Watcher:
    """Stands in for the pose model and notes where it was told to look."""

    def __init__(self, lost_on=()):
        self.boxes, self.lost_on = [], set(lost_on)

    def detect(self, _frame, box=None):
        self.boxes.append(box)
        seen = len(self.boxes) not in self.lost_on
        return PoseDetection({}, 640, 480, 0.9 if seen else 0.0, seen, (100.0, 50.0, 200.0, 450.0) if seen else None)


def test_people_are_searched_for_only_every_few_frames():
    watcher = Watcher()
    follow = PersonFollower(watcher, search_every=4)
    for _ in range(9):
        follow(np.zeros((480, 640, 3), np.uint8))
    assert [box is None for box in watcher.boxes] == [True, False, False, False, True, False, False, False, True]
    assert watcher.boxes[1] == pytest.approx((90.0, 10.0, 210.0, 490.0))  # the last pose, with room


def test_a_lost_athlete_is_searched_for_again_in_the_same_frame():
    watcher = Watcher(lost_on={3})
    follow = PersonFollower(watcher, search_every=8)
    poses = [follow(np.zeros((480, 640, 3), np.uint8)) for _ in range(4)]
    assert [box is None for box in watcher.boxes] == [True, False, False, True, False]
    assert all(pose.person_detected for pose in poses)


def test_a_limb_that_drops_out_is_searched_for_at_once():
    class Legs(Watcher):
        def detect(self, _frame, box=None):
            self.boxes.append(box)
            score = 0.1 if len(self.boxes) == 3 else 0.9  # an ankle slips out on the third look
            points = {name: Keypoint(name, 150.0, 200.0, 0.9) for name in ("left_knee", "right_knee")}
            points["left_ankle"] = Keypoint("left_ankle", 150.0, 400.0, score)
            return PoseDetection(points, 640, 480, 0.9, True, (100.0, 50.0, 200.0, 450.0))

    watcher = Legs()
    follow = PersonFollower(watcher, search_every=8)
    poses = [follow(np.zeros((480, 640, 3), np.uint8)) for _ in range(4)]
    assert [box is None for box in watcher.boxes] == [True, False, False, True, False]
    assert all(pose.get("left_ankle") for pose in poses)


def test_the_first_video_says_the_model_is_still_downloading(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "ai_coach_enabled", False)
    sequence = angles((40, 1.0), *FULL_REP)
    video = tmp_path / "set.mp4"
    make_video(video, len(sequence) / FPS)
    arrived = threading.Event()

    class Waiting(FakeDetector):
        ready = False
        download_percent = 40

        def prepare(self):
            arrived.wait(20)
            self.ready = True

    fake = Waiting(sequence)
    monkeypatch.setattr(RTMPoseDetector, "instance", classmethod(lambda cls: fake))
    with TestClient(app) as client:
        account = client.post(
            "/api/auth/register",
            json={"full_name": "First Run", "email": f"m_{uuid.uuid4().hex[:10]}@example.com", "password": "secret123"},
        ).json()
        me = {"Authorization": f"Bearer {account['access_token']}"}
        with video.open("rb") as handle:
            job_id = client.post(
                "/api/exercises/analyze-video",
                data={"exercise_id": "shoulder_press", "consent": "true"},
                files={"video": ("set.mp4", handle, "video/mp4")},
                headers=me,
            ).json()["job_id"]
        for _ in range(100):
            job = client.get(f"/api/exercises/jobs/{job_id}", headers=me).json()
            if job["stage"] == "model":
                break
            time.sleep(0.05)
        assert job["stage"] == "model" and job["model_percent"] == 40 and job["progress"] is None
        arrived.set()
        for _ in range(600):
            job = client.get(f"/api/exercises/jobs/{job_id}", headers=me).json()
            if job["status"] in ("done", "failed"):
                break
            time.sleep(0.05)
        assert job["status"] == "done" and job["result"]["total_reps"] == 1, job

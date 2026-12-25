"""Background video analysis (one video at a time) and automatic deletion of old videos.

Jobs are kept in memory: run a single server process (the default). A restart forgets
unfinished jobs, and the user is asked to upload again.
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
import json
import logging
from pathlib import Path
import queue
import threading
import time
from typing import Any, Dict, Optional
import uuid

from app.config import OUTPUTS_DIR, UPLOADS_DIR, settings
from app.database import (
    NO_SCORE,
    SessionLocal,
    utc_iso,
    WorkoutRecord,
)
from app.exercise_analyzer import analyze_workout_video
from app.gemini_coach import generate_workout_coaching
from app.pose_engine import RTMPoseDetector
from app.user_keys import get_user_gemini_key

logger = logging.getLogger(__name__)

FINISHED_JOB_TTL_SECONDS = 3600  # the result also stays in History
ACTIVE = ("queued", "processing")

_jobs: Dict[str, Dict[str, Any]] = {}
_lock = threading.Lock()
_queue: "queue.Queue[tuple]" = queue.Queue()
_worker: Optional[threading.Thread] = None


class JobAlreadyRunning(Exception):
    pass


def create_job(user_id: int, exercise_id: str) -> str:
    """Reserve a job slot. One unfinished video per user."""
    now = time.time()
    with _lock:
        for job_id in [k for k, j in _jobs.items() if j["finished_at"] and now - j["finished_at"] > FINISHED_JOB_TTL_SECONDS]:
            del _jobs[job_id]
        if any(j["user_id"] == user_id and j["status"] in ACTIVE for j in _jobs.values()):
            raise JobAlreadyRunning()
        job_id = uuid.uuid4().hex
        _jobs[job_id] = {
            "job_id": job_id,
            "user_id": user_id,
            "exercise_id": exercise_id,
            "status": "queued",
            "stage": "waiting",
            "progress": 0,
            "seconds_done": 0.0,
            "error": None,
            "result": None,
            "finished_at": None,
        }
    return job_id


def discard_job(job_id: str) -> None:
    with _lock:
        _jobs.pop(job_id, None)


def _update(job_id: str, **changes: Any) -> None:
    with _lock:
        if job_id in _jobs:
            _jobs[job_id].update(changes)


def _public(job: Dict[str, Any]) -> Dict[str, Any]:
    return {k: v for k, v in job.items() if k not in ("user_id", "finished_at")}


def get_job(job_id: str, user_id: int) -> Optional[Dict[str, Any]]:
    with _lock:
        job = _jobs.get(job_id)
        public = _public(job) if job and job["user_id"] == user_id else None
    if public and public["stage"] == "model":
        public["model_percent"] = RTMPoseDetector.instance().download_percent
    return public


def get_active_job(user_id: int) -> Optional[Dict[str, Any]]:
    with _lock:
        for job in _jobs.values():
            if job["user_id"] == user_id and job["status"] in ACTIVE:
                return _public(job)
    return None


def submit(job_id: str, upload_path: Path) -> None:
    global _worker
    with _lock:
        if _worker is None or not _worker.is_alive():
            _worker = threading.Thread(target=_work_forever, name="video-jobs", daemon=True)
            _worker.start()
    _queue.put((job_id, upload_path))


def _work_forever() -> None:
    while True:
        job_id, upload_path = _queue.get()
        try:
            _run(job_id, upload_path)
        except Exception:  # keep the worker alive for the next video
            logger.exception("Video job %s crashed", job_id)
            _update(job_id, status="failed", error="Analysis failed. Please try again.", finished_at=time.time())
        finally:
            upload_path.unlink(missing_ok=True)


def _run(job_id: str, upload_path: Path) -> None:
    with _lock:
        job = dict(_jobs.get(job_id) or {})
    if not job:
        return
    user_id, exercise_id = job["user_id"], job["exercise_id"]
    _update(job_id, status="processing", stage="analyzing")

    def on_progress(stage: str, fraction: Optional[float], seconds_done: float) -> None:
        changes: Dict[str, Any] = {"stage": stage, "seconds_done": round(seconds_done, 1)}
        if stage == "analyzing":
            changes["progress"] = None if fraction is None else int(fraction * 90)
        else:
            changes["progress"] = 92
        _update(job_id, **changes)

    try:
        detector = RTMPoseDetector.instance()
        if not detector.ready:  # first video after installing: the model may still be on its way
            _update(job_id, stage="model", progress=None)
            detector.prepare()
            _update(job_id, stage="analyzing", progress=0)
        result = analyze_workout_video(upload_path, OUTPUTS_DIR, exercise_id=exercise_id, progress=on_progress)
    except ValueError as exc:
        _update(job_id, status="failed", error=str(exc), finished_at=time.time())
        return

    _update(job_id, stage="coaching", progress=95)
    try:
        _save_result(result, user_id, exercise_id)
    except Exception:
        (OUTPUTS_DIR / result["annotated_video_filename"]).unlink(missing_ok=True)
        raise
    _update(job_id, status="done", stage="done", progress=100, result=result, finished_at=time.time())


def _save_result(result: Dict[str, Any], user_id: int, exercise_id: str) -> None:
    with SessionLocal() as db:
        coaching = asyncio.run(
            generate_workout_coaching(result, api_key_override=get_user_gemini_key(db, user_id))
        )
        result["ai_coaching"] = coaching
        result["annotated_video_url"] = f"/api/media/{result['annotated_video_filename']}"
        if settings.video_retention_days > 0:
            expires = datetime.now(timezone.utc) + timedelta(days=settings.video_retention_days)
            result["video_expires_at"] = expires.isoformat()

        rec = WorkoutRecord(
            user_id=user_id,
            exercise_id=exercise_id,
            exercise_name=result["exercise_name"],
            source_mode="video",
            correct_reps=result["correct_reps"],
            incorrect_reps=result["incorrect_reps"],
            total_reps=result["total_reps"],
            form_score=NO_SCORE if result["form_score"] is None else result["form_score"],
            annotated_video=result["annotated_video_filename"],
            payload_json=json.dumps(result),
            ai_coach_summary=coaching["text"],
        )
        db.add(rec)
        db.commit()
        db.refresh(rec)
        result["record_id"] = rec.id
        result["created_at"] = utc_iso(rec.created_at)


# ----------------------- Automatic deletion of old videos -----------------------


def purge_expired_videos(now: Optional[datetime] = None) -> int:
    """Delete saved workout videos whose keeping time is over. Scores and reps are kept.

    Only videos saved with an expiry date are touched: videos saved before this feature
    existed are never deleted automatically. VIDEO_RETENTION_DAYS=0 switches it off.
    """
    if settings.video_retention_days <= 0:
        return 0
    now = now or datetime.now(timezone.utc)
    deleted = 0
    with SessionLocal() as db:
        for rec in db.query(WorkoutRecord).filter(WorkoutRecord.annotated_video.isnot(None)).all():
            payload = json.loads(rec.payload_json)
            expires = payload.get("video_expires_at")
            if not expires or datetime.fromisoformat(expires) > now:
                continue
            (OUTPUTS_DIR / rec.annotated_video).unlink(missing_ok=True)
            payload.pop("annotated_video_url", None)
            payload.pop("annotated_video_filename", None)
            payload["video_deleted"] = True
            rec.annotated_video = None
            rec.payload_json = json.dumps(payload)
            deleted += 1
        db.commit()
    return deleted


def remove_leftover_files() -> None:
    """Temporary files left behind if the server stopped in the middle of an analysis."""
    for folder, pattern in ((UPLOADS_DIR, "upload_*"), (OUTPUTS_DIR, "raw_*.mp4")):
        for path in folder.glob(pattern):
            path.unlink(missing_ok=True)

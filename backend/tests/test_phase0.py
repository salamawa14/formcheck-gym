"""Phase 0: whole-video processing in the background, shoulder press counting, AI switch, video deletion.

The pose model is replaced by a fake detector that "sees" a drawn arm, so these tests
need no model download. They check our code around the model, not the model itself.
"""

from datetime import datetime, timedelta, timezone
import json
import math
import threading
import time
import uuid

import cv2
from fastapi.testclient import TestClient
import numpy as np
import pytest

from app import gemini_coach, jobs
from app.config import OUTPUTS_DIR, Settings, settings
from app.database import SessionLocal, User, WorkoutRecord, init_db
from app.exercise_analyzer import ExerciseFormSession, analyze_workout_video
from app.main import app
from app.pose_engine import COCO_KEYPOINTS, Keypoint, PoseDetection, RTMPoseDetector

FPS = 12


def press_pose(elbow_deg: float) -> PoseDetection:
    """Side view of a press: shoulder, elbow and wrist make exactly elbow_deg."""
    upper = 90.0
    half = math.radians(elbow_deg) / 2
    reach = 2 * upper * math.sin(half)
    points = {
        "nose": (650, 250), "left_eye": (648, 245), "right_eye": (648, 245),
        "left_ear": (640, 255), "right_ear": (640, 255),
        "shoulder": (640, 300), "elbow": (640 + upper * math.cos(half), 300 - reach / 2),
        "wrist": (640, 300 - reach), "hip": (640, 500), "knee": (640, 600), "ankle": (640, 700),
    }
    keypoints = {}
    for name in COCO_KEYPOINTS:
        x, y = points.get(name) or points[name.split("_", 1)[1]]
        keypoints[name] = Keypoint(name, x, y, 0.95)
    RTMPoseDetector._augment_anatomical_midpoints(keypoints)
    return PoseDetection(keypoints, 1280, 720, 0.95, True)


def angles(*segments, start=40.0):
    """segments = (target angle, seconds); returns one elbow angle per frame."""
    out, current = [], start
    for target, seconds in segments:
        frames = max(1, int(round(seconds * FPS)))
        out += [current + (target - current) * (i + 1) / frames for i in range(frames)]
        current = target
    return out


def run_press(sequence) -> ExerciseFormSession:
    session = ExerciseFormSession("shoulder_press")
    for i, angle in enumerate(sequence):
        session.step(press_pose(angle), timestamp=i / FPS)
    session.finalize_pending_rep_at_eof()
    return session


def rack_faults(session):
    return [any("Shallow bottom rack" in issue for issue in rep.issues) for rep in session.reps]


FULL_REP = ((170, 1.5), (170, 0.5), (40, 1.8), (40, 0.8))


def test_press_full_reps_are_judged_at_the_lowest_point():
    session = run_press(angles((40, 1.0), *FULL_REP * 3))
    assert session.total_reps_count() == 3
    assert rack_faults(session) == [False, False, False]
    assert session.correct_reps == 3, [rep.issues for rep in session.reps]


def test_press_without_pausing_at_the_bottom_still_counts_each_rep():
    session = run_press(angles((40, 1.0), *((170, 1.4), (40, 1.4)) * 4))
    assert session.total_reps_count() == 4
    assert rack_faults(session) == [False] * 4


def test_press_that_stops_half_way_down_is_still_flagged():
    # Stops at 113 degrees: low enough to end the rep, not low enough to be a full rack.
    half = ((170, 1.5), (170, 0.5), (113, 1.0), (113, 0.4))
    session = run_press(angles((40, 1.0), *half, *half, *FULL_REP, *FULL_REP))
    assert session.total_reps_count() == 4
    # The third rep also started half way, so only the fourth is full range from start to end.
    assert rack_faults(session) == [True, True, True, False]


def test_press_is_counted_when_the_video_ends_while_lowering():
    session = run_press(angles((40, 1.0), (170, 1.5), (170, 0.5), (95, 1.0)))
    assert session.total_reps_count() == 1
    assert rack_faults(session) == [False]


# ----------------------- whole video + background job -----------------------


class FakeDetector:
    ready = True

    def __init__(self, sequence, gate=None):
        self.sequence, self.gate, self.calls = sequence, gate, 0

    def detect(self, _frame, box=None):
        if self.gate is not None:
            self.gate.wait(20)
        angle = self.sequence[min(self.calls, len(self.sequence) - 1)]
        self.calls += 1
        return press_pose(angle)


def make_video(path, seconds):
    writer = cv2.VideoWriter(str(path), cv2.VideoWriter_fourcc(*"mp4v"), FPS, (320, 240))
    for _ in range(int(seconds * FPS)):
        writer.write(np.zeros((240, 320, 3), dtype=np.uint8))
    writer.release()


def use_fake_detector(monkeypatch, sequence, gate=None):
    fake = FakeDetector(sequence, gate)
    monkeypatch.setattr(RTMPoseDetector, "instance", classmethod(lambda cls: fake))


def test_video_longer_than_37_seconds_is_read_to_the_end(tmp_path, monkeypatch):
    sequence = angles((40, 1.0), *FULL_REP * 13)  # 60.8 s, the old limit was 450 frames (37.5 s)
    video = tmp_path / "long.mp4"
    make_video(video, len(sequence) / FPS)
    use_fake_detector(monkeypatch, sequence)
    seen = []
    result = analyze_workout_video(video, tmp_path, "shoulder_press", progress=lambda *a: seen.append(a))
    assert result["processed_frames"] == len(sequence) > 450
    assert result["duration_sec"] == pytest.approx(len(sequence) / FPS, abs=0.1)
    assert result["total_reps"] == 13
    assert result["warnings"] == []
    fractions = [f for stage, f, _ in seen if stage == "analyzing"]
    assert fractions == sorted(fractions) and fractions[-1] > 0.95
    assert seen[-1][0] == "converting"


def _login(client):
    r = client.post(
        "/api/auth/register",
        json={"full_name": "Phase Zero", "email": f"p0_{uuid.uuid4().hex[:10]}@example.com", "password": "secret123"},
    )
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def _wait_until_finished(client, headers, job_id):
    for _ in range(600):
        job = client.get(f"/api/exercises/jobs/{job_id}", headers=headers).json()
        if job["status"] in ("done", "failed"):
            return job
        time.sleep(0.05)
    raise AssertionError("job did not finish")


def test_upload_returns_a_job_and_the_result_lands_in_history(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "ai_coach_enabled", False)
    sequence = angles((40, 1.0), *FULL_REP * 2)
    video = tmp_path / "set.mp4"
    make_video(video, len(sequence) / FPS)
    gate = threading.Event()
    use_fake_detector(monkeypatch, sequence, gate)

    with TestClient(app) as client:
        me, other = _login(client), _login(client)

        def upload(**data):
            with video.open("rb") as handle:
                return client.post(
                    "/api/exercises/analyze-video",
                    data={"exercise_id": "shoulder_press", **data},
                    files={"video": ("set.mp4", handle, "video/mp4")},
                    headers=me,
                )

        assert upload().status_code == 400  # no consent, nothing is processed
        first = upload(consent="true")
        assert first.status_code == 202, first.text
        job_id = first.json()["job_id"]
        assert upload(consent="true").status_code == 409  # one video at a time per user
        assert client.get("/api/exercises/jobs/active", headers=me).json()["job"]["job_id"] == job_id
        assert client.get(f"/api/exercises/jobs/{job_id}", headers=other).status_code == 404

        gate.set()
        job = _wait_until_finished(client, me, job_id)
        assert job["status"] == "done", job
        result = job["result"]
        assert job["progress"] == 100 and result["total_reps"] == 2
        assert result["ai_coaching"]["source"] == "coach_engine"
        assert result["video_expires_at"]
        assert client.get(result["annotated_video_url"], headers=me).status_code == 200
        history = client.get("/api/history", headers=me).json()["workouts"]
        assert [w["id"] for w in history] == [result["record_id"]]


def test_unreadable_video_fails_with_a_message(tmp_path, monkeypatch):
    use_fake_detector(monkeypatch, [40])
    with TestClient(app) as client:
        me = _login(client)
        r = client.post(
            "/api/exercises/analyze-video",
            data={"exercise_id": "squat", "consent": "true"},
            files={"video": ("broken.mp4", b"not a video", "video/mp4")},
            headers=me,
        )
        job = _wait_until_finished(client, me, r.json()["job_id"])
        assert job["status"] == "failed" and job["error"]


# ----------------------- AI switch and video deletion -----------------------


class _NoNetwork:
    calls = 0

    def __init__(self, *args, **kwargs):
        _NoNetwork.calls += 1
        raise RuntimeError("network down")


def test_ai_switch_off_never_calls_gemini_and_errors_fall_back(monkeypatch):
    import asyncio

    monkeypatch.setattr(gemini_coach.httpx, "AsyncClient", _NoNetwork)
    summary = {"exercise_name": "Squat", "total_reps": 3, "correct_reps": 3, "form_score": 90}
    key = "AIzaSyTestKey_000000000000000000000"

    monkeypatch.setattr(settings, "ai_coach_enabled", False)
    off = asyncio.run(gemini_coach.generate_workout_coaching(summary, api_key_override=key))
    assert off["source"] == "coach_engine" and off["text"]
    assert _NoNetwork.calls == 0

    monkeypatch.setattr(settings, "ai_coach_enabled", True)
    failed = asyncio.run(gemini_coach.generate_workout_coaching(summary, api_key_override=key))
    assert failed == off
    assert _NoNetwork.calls == 1


def test_default_model_is_flash_lite():
    assert Settings.model_fields["gemini_model"].default == "gemini-3.5-flash-lite"


def test_only_expired_videos_are_deleted_and_scores_stay(monkeypatch):
    init_db()
    monkeypatch.setattr(settings, "video_retention_days", 7)
    now = datetime.now(timezone.utc)
    cases = {"expired": now - timedelta(minutes=1), "fresh": now + timedelta(days=3), "from_before": None}
    ids, files = {}, {}
    with SessionLocal() as db:
        user = User(full_name="Purge", email=f"purge_{uuid.uuid4().hex[:8]}@example.com", password_hash="x")
        db.add(user)
        db.commit()
        for name, expires in cases.items():
            files[name] = OUTPUTS_DIR / f"exercise_test_{uuid.uuid4().hex[:8]}.mp4"
            files[name].write_bytes(b"video")
            payload = {"annotated_video_url": f"/api/media/{files[name].name}"}
            if expires:
                payload["video_expires_at"] = expires.isoformat()
            rec = WorkoutRecord(
                user_id=user.id, exercise_id="squat", exercise_name="Squat", form_score=80,
                annotated_video=files[name].name, payload_json=json.dumps(payload),
            )
            db.add(rec)
            db.commit()
            ids[name] = rec.id

    assert jobs.purge_expired_videos() >= 1
    assert [files[n].exists() for n in cases] == [False, True, True]
    with SessionLocal() as db:
        gone = db.get(WorkoutRecord, ids["expired"])
        assert gone.form_score == 80 and gone.annotated_video is None
        assert json.loads(gone.payload_json)["video_deleted"] is True
    for path in files.values():
        path.unlink(missing_ok=True)

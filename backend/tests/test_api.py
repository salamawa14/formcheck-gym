"""End-to-end API integration tests for Auth, 6-Exercise Live & Video routes, History, Coach Q&A, and PDF generation."""

import base64
import cv2
from fastapi.testclient import TestClient
import numpy as np
import pytest

from app.main import app
from app.pose_engine import RTMPoseDetector
from test_camera_views import squat


@pytest.fixture(autouse=True)
def drawn_pose(monkeypatch):
    """A drawn skeleton stands in for the pose model, so these tests run offline and always the same."""
    monkeypatch.setattr(RTMPoseDetector, "_ensure_loaded", lambda self: None)
    monkeypatch.setattr(RTMPoseDetector, "detect", lambda self, image, box=None: squat(0.0, "front"))


_TEST_EMAIL_COUNTER = [0]


def _fresh_user_token(client) -> str:
    """Creates a brand-new account per test so tests do not share data."""
    _TEST_EMAIL_COUNTER[0] += 1
    email = f"tester{_TEST_EMAIL_COUNTER[0]}_{id(client)}@example.com"
    r = client.post(
        "/api/auth/register",
        json={"full_name": "Test Athlete", "email": email, "password": "secret123"},
    )
    assert r.status_code == 200, r.text
    return r.json()["access_token"]


def _make_blank_jpeg_b64() -> str:
    img = np.full((360, 360, 3), 220, dtype=np.uint8)
    ok, buf = cv2.imencode(".jpg", img)
    assert ok
    return base64.b64encode(buf.tobytes()).decode("ascii")


def test_health_and_six_exercises():
    with TestClient(app) as client:
        h = client.get("/api/health")
        assert h.status_code == 200
        assert h.json()["supported_exercises"] == 6

        ex = client.get("/api/exercises")
        assert ex.status_code == 200
        assert len(ex.json()["exercises"]) == 6


def test_register_login_live_workout_history_and_pdf():
    with TestClient(app) as client:
        token = _fresh_user_token(client)
        headers = {"Authorization": f"Bearer {token}"}

        me = client.get("/api/auth/me", headers=headers)
        assert me.status_code == 200
        assert me.json()["user"]["email"].startswith("tester")

        # Start live squat session, send a frame, finish session
        start = client.post("/api/exercises/live/start", json={"exercise_id": "squat"}, headers=headers)
        assert start.status_code == 200
        sid = start.json()["session_id"]

        frame_resp = client.post(
            "/api/exercises/live/frame",
            json={"session_id": sid, "frame_base64": _make_blank_jpeg_b64(), "timestamp": 0.2},
            headers=headers,
        )
        assert frame_resp.status_code == 200
        assert "annotated_frame_base64" in frame_resp.json()

        fin = client.post("/api/exercises/live/finish", json={"session_id": sid}, headers=headers)
        assert fin.status_code == 200
        rec_id = fin.json()["record_id"]

        # Ask AI coach
        ask = client.post(
            "/api/coach/ask",
            json={"question": "How can I improve my squat depth?", "record_type": "workout", "record_id": rec_id},
            headers=headers,
        )
        assert ask.status_code == 200
        assert len(ask.json()["answer"]) > 15

        # History & PDF download
        hist = client.get("/api/history", headers=headers)
        assert hist.status_code == 200
        assert len(hist.json()["workouts"]) >= 1

        pdf = client.get(f"/api/reports/workout/{rec_id}/pdf", headers=headers)
        assert pdf.status_code == 200
        assert pdf.headers["content-type"] == "application/pdf"
        assert pdf.content[:4] == b"%PDF"


def test_gemini_key_is_per_user_masked_and_validated(monkeypatch):
    # Google is not asked here (test_gemini_key.py covers that with a stand-in).
    monkeypatch.setattr("app.main.check_api_key", lambda key: {"status": "ok", "reason": ""})
    with TestClient(app) as client:
        token_a = _fresh_user_token(client)
        token_b = _fresh_user_token(client)
        ha = {"Authorization": f"Bearer {token_a}"}
        hb = {"Authorization": f"Bearer {token_b}"}

        # Invalid format is rejected
        bad = client.put("/api/settings/gemini", json={"api_key": "not-a-key"}, headers=ha)  # too short to be a key
        assert bad.status_code == 422

        save = client.put("/api/settings/gemini", json={"api_key": "AIzaSyTestKey_A_234567890123456789"}, headers=ha)
        assert save.status_code == 200
        assert save.json()["source"] == "user"
        assert save.json()["masked_key"].startswith("AIzaS...")  # masked, never full
        assert "AIzaSyTestKey_A_234567890123456789" not in save.text

        # User B does not see user A's key
        other = client.get("/api/settings/gemini", headers=hb)
        assert other.json()["configured"] is False

        # Health endpoint no longer exposes any key information
        assert "gemini_masked_key" not in client.get("/api/health").json()

        clear = client.delete("/api/settings/gemini", headers=ha)
        assert clear.status_code == 200
        assert clear.json()["configured"] is False


def test_demo_login_removed_and_media_is_owner_only():
    with TestClient(app) as client:
        assert client.post("/api/auth/demo").status_code == 404
        # Unauthenticated media request is refused
        assert client.get("/api/media/whatever.mp4").status_code == 401


def test_password_reset_flow_is_single_use_and_does_not_leak_accounts():
    from app.database import SessionLocal
    from app.auth import create_password_reset_token
    from app.database import User
    with TestClient(app) as client:
        email = f"reset_{id(client)}@example.com"
        client.post("/api/auth/register", json={"full_name": "Reset Me", "email": email, "password": "oldpass1"})

        # Unknown email gets the same generic answer
        unknown = client.post("/api/auth/forgot-password", json={"email": "nobody@example.com"})
        known = client.post("/api/auth/forgot-password", json={"email": email})
        assert unknown.status_code == known.status_code == 200
        assert unknown.json() == known.json()

        # Make a known token directly to test the reset itself
        with SessionLocal() as db:
            user = db.query(User).filter(User.email == email).first()
            raw = create_password_reset_token(db, user)

        ok = client.post("/api/auth/reset-password", json={"token": raw, "new_password": "newpass2"})
        assert ok.status_code == 200
        # Second use of the same token fails
        again = client.post("/api/auth/reset-password", json={"token": raw, "new_password": "other33"})
        assert again.status_code == 400
        # New password works, old one does not
        assert client.post("/api/auth/login", json={"email": email, "password": "newpass2"}).status_code == 200
        assert client.post("/api/auth/login", json={"email": email, "password": "oldpass1"}).status_code == 401


def test_websocket_live_stream_and_history_delete():
    with TestClient(app) as client:
        token = _fresh_user_token(client)
        headers = {"Authorization": f"Bearer {token}"}

        with client.websocket_connect(f"/api/ws/live?token={token}") as ws:
            ws.send_json({"type": "start", "exercise_id": "pushup"})
            started = ws.receive_json()
            assert started["type"] == "started"
            sid = started["session_id"]

            ws.send_json(
                {
                    "type": "frame",
                    "session_id": sid,
                    "frame_base64": _make_blank_jpeg_b64(),
                    "timestamp": 0.25,
                }
            )
            snap = ws.receive_json()
            assert snap["type"] == "telemetry"
            assert "annotated_frame_base64" in snap

        fin = client.post("/api/exercises/live/finish", json={"session_id": sid}, headers=headers)
        assert fin.status_code == 200
        rec_id = fin.json()["record_id"]

        # Verify PDF builds cleanly with plain-English action plan box
        pdf = client.get(f"/api/reports/workout/{rec_id}/pdf", headers=headers)
        assert pdf.status_code == 200
        assert pdf.content[:4] == b"%PDF"

        # Delete the saved workout session cleanly
        deleted = client.delete(f"/api/history/workout/{rec_id}", headers=headers)
        assert deleted.status_code == 200
        assert deleted.json()["deleted"] is True

        # Second delete should return 404
        missing = client.delete(f"/api/history/workout/{rec_id}", headers=headers)
        assert missing.status_code == 404



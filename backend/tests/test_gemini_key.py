"""Saving a Gemini key: both key shapes are accepted, Google has the last word, and calls stay valid."""

import asyncio
import uuid

import httpx
from fastapi.testclient import TestClient

from app import gemini_coach
from app.config import settings
from app.main import app

NEW_KEY = "AQ.Ab8RN6TestOnlyNotARealKey_0123456789-abcdefghij"
OLD_KEY = "AIzaSyTestKey_B_234567890123456789"


def _headers(client):
    r = client.post("/api/auth/register", json={
        "full_name": "Key Tester", "email": f"key_{uuid.uuid4().hex[:10]}@example.com", "password": "secret123"})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def _google(monkeypatch, handler):
    """Answers in Google's place and records what was sent."""
    seen = []

    def record(request):
        seen.append(request)
        return handler(request)

    real, real_async = httpx.Client, httpx.AsyncClient
    monkeypatch.setattr(gemini_coach.httpx, "Client", lambda **kw: real(transport=httpx.MockTransport(record), **kw))
    monkeypatch.setattr(gemini_coach.httpx, "AsyncClient",
                        lambda **kw: real_async(transport=httpx.MockTransport(record), **kw))
    monkeypatch.setattr(settings, "ai_coach_enabled", True)
    return seen


def _save(client, headers, key):
    return client.put("/api/settings/gemini", json={"api_key": key}, headers=headers)


def test_new_and_old_key_shapes_are_tested_then_saved(monkeypatch):
    with TestClient(app) as client:
        h = _headers(client)
        seen = _google(monkeypatch, lambda req: httpx.Response(200, json={"models": []}))
        for key in (NEW_KEY, OLD_KEY):
            r = _save(client, h, f'  "{key}"\u200b ')  # the way a copy sometimes arrives
            assert r.status_code == 200, r.text
            assert r.json()["check"] == "ok" and r.json()["configured"] is True
            assert key not in r.text
            assert seen[-1].headers["x-goog-api-key"] == key
            assert key not in str(seen[-1].url)  # never in the address, where logs would keep it


def test_a_key_google_refuses_is_not_saved_and_says_why(monkeypatch):
    with TestClient(app) as client:
        h = _headers(client)
        _google(monkeypatch, lambda req: httpx.Response(
            400, json={"error": {"code": 400, "message": "API key not valid. Please pass a valid API key."}}))
        r = _save(client, h, NEW_KEY)
        assert r.status_code == 422
        assert "API key not valid" in r.json()["detail"]
        assert client.get("/api/settings/gemini", headers=h).json()["configured"] is False


def test_no_internet_still_saves_and_says_it_was_not_tested(monkeypatch):
    def offline(req):
        raise httpx.ConnectError("offline", request=req)

    with TestClient(app) as client:
        h = _headers(client)
        _google(monkeypatch, offline)
        r = _save(client, h, NEW_KEY)
        assert r.status_code == 200 and r.json()["check"] == "untested"


def test_a_wifi_login_page_is_not_taken_for_google(monkeypatch):
    with TestClient(app) as client:
        h = _headers(client)
        _google(monkeypatch, lambda req: httpx.Response(403, text="<html>Sign in to this network</html>"))
        r = _save(client, h, NEW_KEY)
        assert r.status_code == 200 and r.json()["check"] == "untested"


def test_half_a_key_or_a_sentence_is_refused_without_asking_google(monkeypatch):
    with TestClient(app) as client:
        h = _headers(client)
        seen = _google(monkeypatch, lambda req: httpx.Response(200, json={}))
        for bad in ("AQ.Ab8", "this is not my key at all, sorry", "AQ.Ab8RN6 TestOnly NotARealKey 0123456789"):
            assert _save(client, h, bad).status_code == 422, bad
        assert seen == []


def test_coaching_sends_no_temperature_and_survives_a_removed_model(monkeypatch):
    def google(req):
        if "gemini-old-model" in str(req.url):
            return httpx.Response(404, json={"error": {"message": "model not found"}})
        return httpx.Response(200, json={"candidates": [{"content": {"parts": [{"text": "Sit back more."}]}}]})

    seen = _google(monkeypatch, google)
    monkeypatch.setattr(settings, "gemini_model", "gemini-old-model")
    summary = {"exercise_name": "Squat", "total_reps": 3, "correct_reps": 2, "form_score": 80}
    out = asyncio.run(gemini_coach.generate_workout_coaching(summary, api_key_override=NEW_KEY))
    assert out == {"source": "gemini", "text": "Sit back more."}
    assert [str(r.url).split("/models/")[1] for r in seen] == [
        "gemini-old-model:generateContent", "gemini-3.5-flash-lite:generateContent"]
    assert b"temperature" not in seen[-1].content

import uuid

from fastapi.testclient import TestClient

from app.main import app


def _auth(client):
    res = client.post(
        "/api/auth/register",
        json={"full_name": "Test User", "email": f"{uuid.uuid4().hex}@example.com", "password": "Str0ng-Passw0rd!"},
    )
    assert res.status_code in (200, 201), res.text
    body = res.json()
    return {"Authorization": f"Bearer {body.get('access_token') or body.get('token')}"}


def test_training_is_saved_per_user_and_validated():
    with TestClient(app) as client:
        first, second = _auth(client), _auth(client)
        data = {
            "favorites": ["0043"],
            "plan": {"Mon": ["0043", "0662"]},
            "logs": [{"id": "1", "exercise_id": "0043", "date": "2026-01-02", "sets": [{"weight": 60, "reps": 8, "difficulty": 7, "rest": 90}], "notes": "ok"}],
        }
        assert client.put("/api/training", json=data, headers=first).status_code == 200
        assert client.get("/api/training", headers=first).json() == data
        assert client.get("/api/training", headers=second).json() == {"favorites": [], "plan": {}, "logs": []}
        assert client.get("/api/training").status_code == 401
        assert client.put("/api/training", json={"favorites": ["<x>"]}, headers=first).status_code == 422

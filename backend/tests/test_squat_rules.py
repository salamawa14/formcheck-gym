"""Squat scoring: each rep starts at 100 and loses points for what the camera angle can show."""

from __future__ import annotations

import uuid

from fastapi.testclient import TestClient

from app.database import NO_SCORE, SessionLocal, User, WorkoutRecord
from app.main import app
from app.pose_engine import Keypoint
from test_camera_views import run, squat

DOWN = [i / 12 for i in range(13)]
REP = DOWN + [1.0] * 6 + DOWN[::-1] + [0.0] * 5


def add_feet(pose, depth, lift=0.0):
    """Heel and big toe for both feet. `lift` = how far the heel rises at the bottom, in shin lengths."""
    for side in ("left", "right"):
        ankle = pose.keypoints[f"{side}_ankle"]
        pose.keypoints[f"{side}_big_toe"] = Keypoint(f"{side}_big_toe", ankle.x + 55, ankle.y + 10, 0.9)
        pose.keypoints[f"{side}_heel"] = Keypoint(f"{side}_heel", ankle.x - 18, ankle.y + 8 - lift * 120 * depth, 0.9)
    return pose


def shift(pose, name, dx=0.0, dy=0.0):
    point = pose.keypoints[name]
    pose.keypoints[name] = Keypoint(name, point.x + dx, point.y + dy, point.score)


def side_set(thigh_deg=95.0, lean_deg=35.0, lift=0.0, path=REP):
    return run("squat", [add_feet(squat(d, "side", thigh_deg=thigh_deg, lean_deg=lean_deg), d, lift)
                         for d in [0.0] * 6 + path])


def only_rep(session):
    assert len(session.reps) == 1, [r.issues for r in session.reps]
    rep = session.reps[0]
    return rep.status, rep.rep_score, " | ".join(rep.issues)


def test_a_clean_side_view_squat_scores_full_marks_with_heels_checked():
    session = side_set()
    assert only_rep(session) == ("good", 100, "")
    heels = [c for c in session.snapshot(None)["checks"] if c["name"] == "Heels staying down"]
    assert heels[0]["checked"]


def test_depth_from_the_side_allows_tracking_wobble_but_no_more():
    assert only_rep(side_set(thigh_deg=83.0))[:2] == ("good", 100)  # 7 degrees above level
    status, score, text = only_rep(side_set(thigh_deg=81.0))
    assert (status, score) == ("fix", 75) and "thighs 9° above level" in text
    assert only_rep(side_set(thigh_deg=70.0))[:2] == ("fix", 65)  # 20 above level: more points off


def test_leaning_too_far_and_lifting_the_heels_each_cost_points():
    status, score, text = only_rep(side_set(lean_deg=56.0))
    assert (status, score) == ("fix", 85) and "Chest too far forward" in text
    status, score, text = only_rep(side_set(lift=0.10))
    assert (status, score) == ("fix", 85) and "Heels lifting" in text
    assert only_rep(side_set(lift=0.04))[:2] == ("good", 100)
    assert only_rep(side_set(thigh_deg=70.0, lift=0.10))[:2] == ("fix", 50)  # both deductions


def test_not_standing_up_between_reps_and_rushing_are_minor():
    half_up = [0.0] + [1 - i / 12 * 0.78 for i in range(13)][::-1]  # from standing down to the bottom
    path = half_up + [1.0] * 6 + [1 - i / 12 * 0.78 for i in range(13)] + [0.22] * 4
    path += [0.22 + i / 12 * 0.78 for i in range(13)] + [1.0] * 6 + DOWN[::-1] + [0.0] * 5
    session = side_set(path=path)
    assert [(r.status, r.rep_score) for r in session.reps] == [("good", 100), ("good", 90)], [r.issues for r in session.reps]
    assert "Not standing fully" in session.reps[1].issues[0]

    quick = [0.34, 0.67, 1.0, 1.0, 0.67, 0.34] + [0.0] * 6
    status, score, text = only_rep(side_set(path=quick))
    assert (status, score) == ("good", 90) and "Too fast" in text


def test_starting_while_already_down_does_not_judge_half_a_rep():
    # e.g. the live session is started while the person is still crouched by the laptop
    session = run("squat", [add_feet(squat(d, "side", thigh_deg=95.0), d)
                            for d in DOWN[::-1] + [0.0] * 6 + REP])
    assert only_rep(session) == ("good", 100, "")


def test_front_view_faults_are_named_and_scored():
    session = run("squat", [squat(d, "front", knees=(45, 30)) for d in [0.0] * 6 + REP])
    status, score, text = only_rep(session)
    assert (status, score) == ("fix", 80) and "Knees moving inward" in text

    poses = []
    for d in [0.0] * 6 + REP:
        pose = squat(d, "front")
        shift(pose, "right_shoulder", dy=18.0 * d)  # one shoulder drops on the way down
        poses.append(pose)
    status, score, text = only_rep(run("squat", poses))
    assert (status, score) == ("good", 90) and "shoulders" in text and "than when standing" in text


def test_an_angled_camera_scores_depth_only():
    poses = []
    for d in [0.0] * 6 + REP:
        pose = squat(d, "front")
        for name, dx in (("left_shoulder", 32.0), ("right_shoulder", -32.0)):
            shift(pose, name, dx=dx)
        poses.append(pose)
    session = run("squat", poses)
    assert only_rep(session)[:2] == ("good", 100)
    report = session.snapshot(None)
    assert [c["name"] for c in report["checks"] if c["checked"]] == ["Depth to level thighs"]


def test_no_score_is_shown_before_the_first_rep():
    session = run("squat", [squat(d, "side") for d in [0.0] * 6 + DOWN])
    assert session.reps == [] and session.snapshot(None)["form_score"] is None


def test_history_returns_no_score_for_a_partly_checked_set():
    with TestClient(app) as client:
        email = f"h_{uuid.uuid4().hex[:10]}@example.com"
        token = client.post("/api/auth/register",
                            json={"full_name": "Partial", "email": email, "password": "secret123"}).json()["access_token"]
        with SessionLocal() as db:
            user = db.query(User).filter(User.email == email).first()
            db.add(WorkoutRecord(user_id=user.id, exercise_id="squat", exercise_name="Squat", total_reps=2,
                                 form_score=NO_SCORE, payload_json='{"partial_label": "Partial Check (Front View)"}'))
            db.commit()
        saved = client.get("/api/history", headers={"Authorization": f"Bearer {token}"}).json()["workouts"]
        assert saved[0]["form_score"] is None and saved[0]["total_reps"] == 2

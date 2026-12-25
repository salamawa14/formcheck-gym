"""Each form check is judged only from a camera view that can actually show it."""

import math
from datetime import datetime, timezone

from app.gemini_coach import _offline_answer, _offline_workout_coaching
from app.pdf_reporter import build_workout_pdf
from app.exercise_analyzer import ExerciseFormSession
from app.pose_engine import COCO_KEYPOINTS, Keypoint, PoseDetection, RTMPoseDetector

FPS = 10


def make_pose(left, right) -> PoseDetection:
    """left / right: {part: (x, y)} for the two sides of the body, plus "head"."""
    keypoints = {}
    for name in COCO_KEYPOINTS:
        side, _, part = name.partition("_")
        source = right if side == "right" else left
        x, y = source.get(part) or source["head"]
        keypoints[name] = Keypoint(name, float(x), float(y), 0.95)
    RTMPoseDetector._augment_anatomical_midpoints(keypoints)
    return PoseDetection(keypoints, 640, 720, 0.95, True)


def squat(depth, view, thigh_deg=95.0, knees=(30, 75), lean_deg=35.0) -> PoseDetection:
    """depth 0 = standing, 1 = bottom. knees = front-view knee offset from centre at 0 and 1."""
    theta, shin, lean = (math.radians(depth * v) for v in (thigh_deg, 27.0, lean_deg))
    ankle_y = 640.0
    knee_y = ankle_y - 120 * math.cos(shin)
    hip_y = knee_y - 120 * math.cos(theta)
    shoulder_y = hip_y - 180 * math.cos(lean)
    sides = []
    for s in (-1, 1):
        if view == "front":
            knee_off = knees[0] + (knees[1] - knees[0]) * depth
            x = {"shoulder": 320 + s * 65, "hip": 320 + s * 30, "knee": 320 + s * knee_off, "ankle": 320 + s * 45}
        else:
            back = 120 * math.sin(shin)
            hip_x = 320 + back - 120 * math.sin(theta)
            x = {"shoulder": hip_x + 180 * math.sin(lean) + s * 4, "hip": hip_x + s * 4, "knee": 320 + back + s * 4, "ankle": 320 + s * 4}
        sides.append({
            "shoulder": (x["shoulder"], shoulder_y), "elbow": (x["shoulder"], shoulder_y + 70),
            "wrist": (x["shoulder"], shoulder_y + 130), "hip": (x["hip"], hip_y), "knee": (x["knee"], knee_y),
            "ankle": (x["ankle"], ankle_y), "head": (x["shoulder"] + 6, shoulder_y - 55),
        })
    return make_pose(*sides)


def press(elbow_deg, view, lean_deg=0.0, right_deg=None) -> PoseDetection:
    shoulder_y, hip = 300.0, 180.0
    lean = math.radians(lean_deg)
    sides = []
    for s, angle in ((-1, elbow_deg), (1, elbow_deg if right_deg is None else right_deg)):
        half = math.radians(angle) / 2
        reach = 2 * 90 * math.sin(half)
        sx = 320 + s * (65 if view == "front" else 2)
        hip_x = sx - hip * math.sin(lean)
        sides.append({
            "shoulder": (sx, shoulder_y), "elbow": (sx + s * 90 * math.cos(half), shoulder_y - reach / 2),
            "wrist": (sx, shoulder_y - reach), "hip": (hip_x, shoulder_y + hip * math.cos(lean)),
            "knee": (hip_x, 580), "ankle": (hip_x, 660), "head": (sx + 4, shoulder_y - 45),
        })
    return make_pose(*sides)


def run(exercise, poses) -> ExerciseFormSession:
    session = ExerciseFormSession(exercise)
    for i, frame in enumerate(poses):
        session.step(frame, timestamp=i / FPS)
    session.finalize_pending_rep_at_eof()
    return session


def squat_set(view, reps=3, **kwargs):
    down = [i / 12 for i in range(13)]
    cycle = down + [1.0] * 4 + down[::-1] + [0.0] * 5
    return run("squat", [squat(d, view, **kwargs) for d in [0.0] * 6 + cycle * reps])


def press_set(view, **kwargs):
    top = kwargs.pop("right_top", None)
    frames = [40.0] * 6
    for _ in range(3):
        rise = [40 + 130 * (i + 1) / 14 for i in range(14)]
        frames += rise + [170.0] * 5 + rise[::-1] + [40.0] * 6
    poses = []
    for angle in frames:
        right = None if top is None or angle < 150 else angle - (170 - top)
        poses.append(press(angle, view, right_deg=right, **kwargs))
    return run("shoulder_press", poses)


def issues(session) -> str:
    return " | ".join(i for rep in session.reps for i in rep.issues).lower()


def checked(session) -> dict:
    return {c["name"].split(" (")[0]: c["checked"] for c in session.snapshot(None)["checks"]}


def test_good_squat_filmed_from_the_front_is_counted_and_scored():
    session = squat_set("front")
    assert (len(session.reps), session.correct_reps, session.incorrect_reps) == (3, 3, 0), issues(session)
    report = session.snapshot(None)
    assert report["camera_view"] == "front"
    assert report["form_score"] == 100 and "estimated" in report["checks"][0]["note"]
    assert checked(session) == {
        "Depth to level thighs": True, "Back lean": False, "Heels staying down": False,
        "Knees caving in": True, "Even on both sides": True,
    }


def test_front_view_does_not_read_depth_from_the_knee_angle():
    # Knees travelling straight towards the camera keep the 2D knee angle near 180 degrees.
    session = squat_set("front", knees=(36, 44))
    assert len(session.reps) == 3
    assert "butt-wink" not in issues(session) and "shallow" not in issues(session)


def test_front_view_catches_knees_caving_and_half_reps():
    assert "knees moving inward" in issues(squat_set("front", knees=(45, 15)))
    half = squat_set("front", thigh_deg=40.0)
    assert half.correct_reps == 0
    assert "not deep enough" in issues(half)


def test_side_view_says_knees_were_not_checked():
    session = squat_set("side")
    assert session.correct_reps == 3, issues(session)
    report = session.snapshot(None)
    assert checked(session) == {
        "Depth to level thighs": True, "Back lean": True, "Heels staying down": False,  # no feet in these poses
        "Knees caving in": False, "Even on both sides": False,
    }
    tips = [c["tip"] for c in report["checks"] if not c["checked"]]
    assert tips == ["keep both feet in the picture", "film from the front", "film from the front"]


def test_press_back_arch_is_judged_from_the_side_only():
    assert "arch" in issues(press_set("side", lean_deg=20))
    front = press_set("front", lean_deg=20)  # a sideways lean, not an arched back
    assert len(front.reps) == 3 and "arch" not in issues(front)
    assert checked(front) == {"Full lockout": True, "Both arms even": True, "Lower-back arch": False}


def test_press_arm_balance_needs_both_arms_in_view():
    assert "uneven" in issues(press_set("front", right_top=145))
    side = press_set("side", right_top=145)  # the far arm is hidden from here
    assert "uneven" not in issues(side)
    assert checked(side)["Both arms even"] is False


def test_side_only_exercise_filmed_from_the_front_is_marked_unreliable():
    session = run("bicep_curl", [squat(0.0, "front")] * 10)
    report = session.snapshot(None)
    assert report["camera_view"] == "front"
    assert "not reliable" in report["view_warning"]
    assert not any(c["checked"] for c in report["checks"])


def test_report_and_coach_do_not_praise_what_the_camera_could_not_see(tmp_path):
    front = squat_set("front").snapshot(None)
    text = _offline_workout_coaching(front)
    assert "Not checked from this angle: Back lean (film from the side)" in text
    assert "100%" in text and "None" not in text
    assert "posture" not in text.lower()
    pdf = build_workout_pdf("Test", datetime.now(timezone.utc), front, text, tmp_path / "report.pdf")
    assert pdf.stat().st_size > 2000


def test_offline_coach_answers_match_what_was_seen():
    assert "nothing to judge" in _offline_answer({"total_reps": 0, "top_issues": []})
    front = squat_set("front").snapshot(None)
    answer = _offline_answer(front)
    assert "Back lean" in answer and "solid" not in answer
    assert "not reliable" in _offline_answer({"total_reps": 3, "view_warning": "these results are not reliable"})
    assert "photos" in _offline_answer({"posture_score": 95, "findings": []})

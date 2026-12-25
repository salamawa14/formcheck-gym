"""Walking, turning and bending to the phone are not squats, and a front view gets a real score.

The poses come from a simple 3D body seen through a phone camera, so perspective is included.
"""

import json
import math
import random
from pathlib import Path

import pytest

from app.exercise_analyzer import ExerciseFormSession
from app.pose_engine import HALPE26_KEYPOINTS, Keypoint, PoseDetection, RTMPoseDetector

FPS, W, H, F = 12, 540, 960, 760.0


def pose(depth=0.0, yaw=0.0, dist=3.0, cam=1.0, lean=None, bend=(0.0, 0.0), x0=0.0):
    """depth 0 standing, 1 thighs level. bend: extra knee bend (deg) per leg, as in a step."""
    lean = 40 * depth if lean is None else lean
    pts = {}
    hips = []
    for s, side, extra in ((-1, "left", bend[0]), (1, "right", bend[1])):
        shin, thigh = math.radians(30 * depth + extra * .6), math.radians(90 * depth + extra * .4)
        ankle = (s * .13, .08 + extra / 600, 0.0)
        knee = (s * .14, ankle[1] + .43 * math.cos(shin), .43 * math.sin(shin))
        hip = (s * .10, knee[1] + .43 * math.cos(thigh), knee[2] - .43 * math.sin(thigh))
        hips.append(hip)
        l = math.radians(lean)
        sh = (s * .20, hip[1] + .52 * math.cos(l), hip[2] + .52 * math.sin(l))
        for part, p in (("ankle", ankle), ("knee", knee), ("hip", hip), ("shoulder", sh),
                        ("elbow", (sh[0], sh[1] - .28, sh[2] + .05)), ("wrist", (sh[0], sh[1] - .52, sh[2] + .1)),
                        ("heel", (ankle[0], .02, -.05)), ("big_toe", (ankle[0], .02, .17)),
                        ("small_toe", (ankle[0] + s * .04, .02, .14)),
                        ("eye", (s * .03, sh[1] + .26, sh[2] + .1)), ("ear", (s * .07, sh[1] + .24, sh[2] + .03))):
            pts[f"{side}_{part}"] = p
    head = (0.0, pts["left_ear"][1], pts["left_ear"][2] + .08)
    for name in ("nose", "head", "neck", "hip"):
        pts[name] = head
    c, s = math.cos(math.radians(yaw)), math.sin(math.radians(yaw))
    kps = {}
    for name in HALPE26_KEYPOINTS:
        x, y, z = pts.get(name, head)
        X, Z = x0 + x * c + z * s, dist + x * s - z * c
        u, v = W / 2 + F * X / Z, H / 2 + F * (cam - y) / Z
        kps[name] = Keypoint(name, u, v, 0.9 if 0 <= u < W and 0 <= v < H else 0.05)
    RTMPoseDetector._augment_anatomical_midpoints(kps)
    seen = sum(1 for k in kps.values() if k.score >= .25)
    return PoseDetection(kps, W, H, 0.9 if seen > 14 else 0.1, seen > 14)


def hold(sec, **kw):
    return [pose(**kw) for _ in range(int(sec * FPS))]


def rep(depth=1.0, down=1.1, up=1.1, **kw):
    a = [pose(depth=depth * math.sin(i / (down * FPS) * math.pi / 2), **kw) for i in range(int(down * FPS))]
    b = [pose(depth=depth * math.cos(i / (up * FPS) * math.pi / 2), **kw) for i in range(int(up * FPS) + 1)]
    return a + b


def step(i):
    t = math.sin(i / FPS * 2 * math.pi * .9)
    return (70 * max(t, 0) ** 2, 70 * max(-t, 0) ** 2)


def turn(a, b, sec=1.6, **kw):
    n = int(sec * FPS)
    return [pose(yaw=a + (b - a) * i / n, bend=step(i), **kw) for i in range(n)]


def walk(sec, yaw, d0, d1, **kw):
    n = int(sec * FPS)
    return [pose(yaw=yaw, dist=d0 + (d1 - d0) * i / n, bend=step(i), **kw) for i in range(n)]


def lean_to_phone(yaw=0.0, **kw):
    n = 18
    k = [math.sin(i / n * math.pi) for i in range(n + 1)]
    return [pose(yaw=yaw, lean=75 * v, depth=.3 * v, **kw) for v in k]


def judge(frames, noise=0.0, seed=0):
    rnd = random.Random(seed)
    session = ExerciseFormSession("squat")
    for i, frame in enumerate(frames):
        for point in frame.keypoints.values():
            point.x += rnd.gauss(0, noise)
            point.y += rnd.gauss(0, noise)
        session.step(frame, timestamp=i / FPS)
    session.finalize_pending_rep_at_eof()
    return session


def results(session):
    return [(r.status, r.rep_score) for r in session.reps]


@pytest.mark.parametrize("yaw", [0, 35, 55, 65, 90])
def test_one_good_rep_scores_from_every_side(yaw):
    session = judge(hold(1.5, yaw=yaw) + rep(yaw=yaw) + hold(1, yaw=yaw))
    assert results(session) == [("good", 100)], [r.issues for r in session.reps]


@pytest.mark.parametrize("cam", [0.15, 0.4, 1.0, 1.3])
def test_phone_height_does_not_fail_a_good_front_rep(cam):
    assert results(judge(hold(1.5, cam=cam) + rep(cam=cam) + hold(1, cam=cam))) == [("good", 100)]


@pytest.mark.parametrize("yaw", [0, 90])
def test_a_shallow_rep_needs_fixing_from_both_sides(yaw):
    session = judge(hold(1.5, yaw=yaw) + rep(0.7, yaw=yaw) + hold(1, yaw=yaw))
    assert [r.status for r in session.reps] == ["fix"] and "Not deep enough" in session.reps[0].issues[0]


def test_front_rep_then_side_rep_then_walking_to_the_phone_is_two_reps():
    session = judge(
        hold(1.5) + rep() + hold(0.5) + turn(0, 90) + hold(0.8, yaw=90) + rep(yaw=90) + hold(0.5, yaw=90)
        + turn(90, 40) + walk(2.0, 40, 3.0, 1.6) + lean_to_phone(yaw=40, dist=1.6)
    )
    assert results(session) == [("good", 100), ("good", 100)], [r.issues for r in session.reps]
    report = session.snapshot(None)
    assert set(report["camera_views"]) == {"front", "side"} and all(
        c["checked"] for c in report["checks"]
    )


def test_walking_and_bending_over_are_not_reps():
    assert judge(hold(1) + walk(3, 0, 3.0, 1.2)).reps == []
    assert judge(hold(1, yaw=90) + [pose(yaw=90, x0=i * 0.04, bend=step(i)) for i in range(40)]).reps == []
    bend = [math.sin(i / 24 * math.pi) for i in range(25)]
    assert judge(hold(1, yaw=90) + [pose(yaw=90, lean=78 * v, depth=0.55 * v) for v in bend] + hold(1, yaw=90)).reps == []


@pytest.mark.parametrize("yaw", [0, 45, 90])
def test_wobbling_points_do_not_change_the_count(yaw):
    for seed in range(8):
        frames = hold(1.5, yaw=yaw)
        for _ in range(3):
            frames += rep(yaw=yaw) + hold(0.6, yaw=yaw)
        session = judge(frames, noise=3.0, seed=seed)
        assert len(session.reps) == 3 and session.form_score() >= 90, [r.issues for r in session.reps]


def test_a_real_one_leg_dip_filmed_from_the_front_is_not_a_squat():
    """Joint positions the app itself measured on a real video: one foot goes back and that knee drops."""
    clip = json.loads((Path(__file__).parent / "data_one_leg_dip.json").read_text())
    session = ExerciseFormSession("squat")
    for i, joints in enumerate(clip["frames"]):
        points = {name: Keypoint(name, x, y, 0.9) for name, (x, y) in joints.items()}
        RTMPoseDetector._augment_anatomical_midpoints(points)
        session.step(PoseDetection(points, clip["width"], clip["height"], 0.9, True), timestamp=i / clip["fps"])
    session.finalize_pending_rep_at_eof()
    report = session.snapshot(None)
    assert (report["total_reps"], report["form_score"]) == (0, None)
    assert report["checks"] == []  # nothing was judged, so no green ticks
    assert len(report["not_counted"]) == 1 and "both knees together" in report["not_counted"][0]["reason"]


def lunge(depth, yaw, feet_apart=0.85):
    """One foot in front, one behind, hips straight down between them: 0 tall, 1 back knee near the floor."""
    drop = 0.05 + 0.27 * depth
    frame = {}
    for s, side, z in ((-1, "left", feet_apart / 2), (1, "right", -feet_apart / 2)):
        ankle = (s * 0.12, 0.08 if z > 0 else 0.16, z)
        hip = (s * 0.10, 0.80 - drop, 0.0)
        up, along = hip[1] - ankle[1], hip[2] - ankle[2]
        reach = min(math.hypot(up, along), 0.8599)
        out = math.sqrt(0.43 ** 2 - (reach / 2) ** 2)
        knee = (s * 0.12, ankle[1] + up / 2 - out * along / reach, ankle[2] + along / 2 + out * up / reach)
        frame[side] = (ankle, knee, hip)
    base = pose(0.0, yaw=yaw)
    turn_cos, turn_sin = math.cos(math.radians(yaw)), math.sin(math.radians(yaw))

    def place(name, point):
        x, y, z = point
        across, away = x * turn_cos + z * turn_sin, 3.0 + x * turn_sin - z * turn_cos
        base.keypoints[name] = Keypoint(name, W / 2 + F * across / away, H / 2 + F * (1.0 - y) / away, 0.9)

    for side, (ankle, knee, hip) in frame.items():
        s = -1 if side == "left" else 1
        place(f"{side}_ankle", ankle)
        place(f"{side}_knee", knee)
        place(f"{side}_hip", hip)
        place(f"{side}_shoulder", (s * 0.20, hip[1] + 0.52, 0.0))
        place(f"{side}_heel", (ankle[0], ankle[1] - 0.05, ankle[2] - 0.05))
        place(f"{side}_big_toe", (ankle[0], 0.02, ankle[2] + 0.15))
    RTMPoseDetector._augment_anatomical_midpoints(base.keypoints)
    return base


@pytest.mark.parametrize("yaw", [0, 40, 90])
@pytest.mark.parametrize("from_standing", [True, False])
def test_a_lunge_is_not_a_squat(yaw, from_standing):
    down = [math.sin(i / 14 * math.pi / 2) for i in range(15)]
    path = down + [1.0] * 4 + down[::-1]
    frames = hold(1.5, yaw=yaw) if from_standing else []
    frames += [lunge(0.0, yaw) for _ in range(4 if from_standing else 18)]
    frames += [lunge(v, yaw) for v in path] + [lunge(0.0, yaw) for _ in range(8)]
    session = judge(frames)
    assert session.reps == [], [r.issues for r in session.reps]


def test_the_coach_says_the_movement_was_not_a_squat():
    from app.gemini_coach import _offline_answer, _offline_workout_coaching

    summary = {"exercise_name": "Squat", "total_reps": 0, "form_score": None, "top_issues": [],
               "not_counted": [{"at_sec": 1.0, "reason": "Only one leg bent."}]}
    assert "not a squat" in _offline_workout_coaching(summary) and "Only one leg bent." in _offline_answer(summary)


def test_the_pdf_report_names_the_movement_that_was_not_counted(tmp_path):
    from datetime import datetime, timezone

    from app.pdf_reporter import build_workout_pdf

    session = judge(hold(1.5) + [lunge(0.0, 0)] * 4 + [lunge(i / 14, 0) for i in range(15)]
                    + [lunge(1 - i / 14, 0) for i in range(15)] + [lunge(0.0, 0)] * 8)
    report = session.snapshot(None)
    assert report["total_reps"] == 0
    assert build_workout_pdf("Test", datetime.now(timezone.utc), report, "text", tmp_path / "r.pdf").stat().st_size > 2000

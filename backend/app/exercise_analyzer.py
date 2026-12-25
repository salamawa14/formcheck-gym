"""Strict multi-joint kinematic state machine, turnaround-window fault detector, and form scorer for 6 exercises."""

from __future__ import annotations

from collections import Counter, deque
from dataclasses import dataclass, field
import logging
import math
from pathlib import Path
import statistics
import subprocess
import time
from typing import Any, Callable, Dict, List, Optional, Tuple
import uuid

import cv2
import numpy as np

from app.biomechanics import (
    AngleSmootherBank,
    COLOR_BAD,
    COLOR_GOOD,
    COLOR_WARN,
    angle_from_vertical,
    calculate_joint_angle,
    draw_hud_label,
    draw_pose_skeleton,
    signed_angle_from_horizontal,
)
from app.pose_engine import PersonFollower, PoseDetection, RTMPoseDetector

logger = logging.getLogger(__name__)

# Squat rules. Each rep starts at 100 and loses points for what goes wrong.
SQUAT_DEPTH_LIMIT_DEG = 7.0  # thighs may stay this far above level (tracking points wobble a little)
SQUAT_DEPTH_NEAR_DEG = 8.0  # up to this far past the limit costs 25 points; beyond it, more with every degree
# From the front, depth is estimated from the height of the hips over the knees (see _depth_table),
# which is less exact than from the side, so the limit is wider.
SQUAT_FRONT_DEPTH_LIMIT_DEG = 15.0
SQUAT_TRUNK_MAX_DEG = 50.0
SQUAT_TRUNK_OVER_SHIN_DEG = 25.0
SQUAT_HEEL_LIFT = 0.06  # of shin length
SQUAT_KNEE_RATIO_MIN = 0.90  # knee width / ankle width
SQUAT_KNEE_NARROWING = 0.12  # compared with standing
SQUAT_TILT_MAX_DEG = 6.0
SQUAT_LOCKOUT_MIN_DEG = 155.0
SQUAT_MIN_SECONDS = 1.0
SQUAT_TILT_TURNED_MAX_DEG = 9.0  # body slightly turned: perspective alone tilts the hips on screen
# How far the body is turned away from the camera: where the feet point (toes beside the heels, in shin
# lengths; 0 = straight at the camera) or, without foot points, shoulder width / torso length.
SQUAT_SQUARE_ON_FEET, SQUAT_SQUARE_ON_SPAN = 0.20, 0.60
SQUAT_TOO_TURNED_FEET, SQUAT_TOO_TURNED_SPAN = 0.30, 0.53  # knee width and balance cannot be judged any more
SQUAT_PASS_SCORE = 80
# What makes a movement a squat at all: the hips go down while the feet stay where they are.
# Lengths are shares of the standing hip height, so they do not depend on the camera distance.
SQUAT_START_DROP = 0.04
SQUAT_MIN_DROP = 0.10
SQUAT_FEET_STILL = 0.10
SQUAT_FEET_MOVED = 0.25
SQUAT_STILL_SECONDS = 0.35
SQUAT_MAX_GAP_SECONDS = 0.8  # body out of sight for longer: the rep cannot be judged
# In a squat both legs do the same thing. These are changes between the legs since standing, as a share
# of the shin (or thigh) length: a lunge, a curtsy, a step or a one-leg squat goes far past them.
SQUAT_KNEES_APART_IN_HEIGHT = 0.25
SQUAT_FEET_APART_IN_HEIGHT = 0.20
SQUAT_THIGHS_APART = 0.35
SQUAT_SIDE_SLACK = 1.5  # from the side one leg hides the other, so its points are less certain
SQUAT_KNEELING_SHIN = 0.25  # shins this flat: the knees are on the floor
SQUAT_SPLIT_STANCE = 0.9  # from the side: one foot this far (in shin lengths) in front of the other
SQUAT_STRAIGHT_LEG_DEG = 155.0  # one leg this straight while the other bends is a step
SQUAT_BEND_TRUNK_DEG = 65.0  # this far forward with the thighs still high is bending over, not squatting
SQUAT_BEND_THIGH_DEG = 30.0


EXERCISE_CATALOG: Dict[str, Dict[str, Any]] = {
    "squat": {
        "id": "squat",
        "name": "Squat",
        "full_name": "Bodyweight / Barbell Squat",
        "category": "Legs & Glutes",
        "camera_guide": "Film from the side or facing the camera, with your whole body and both feet in the picture and the phone at about hip height. The side shows depth, back and heels best; the front shows your knees and balance.",
        "primary_metric_label": "Knee Bend",
        "secondary_metric_label": "Back Angle",
        "target_summary": "Sit your hips down to knee level while keeping your chest up and knees tracking over your feet.",
        "key_checkpoints": [
            "Lower your hips all the way to knee height",
            "Keep your chest proud — avoid folding forward",
            "Push your knees outward so they don't cave in",
            "Stand all the way up at a steady, controlled pace",
        ],
        "clinical_checkpoints": [
            "Both legs must do the same thing: a lunge, a step or a one-leg dip is not counted",
            "Depth: more than 7° above level from the side (15° from the front): -25, up to -60 the higher you stay",
            "Back, side view: at most 50° from upright and 25° more than the shins: -15",
            "Heels, side view: rising more than 6% of shin length from standing: -15",
            "Knees, front view: moving inward compared with standing: -20",
            "Balance, front view: hips and shoulders within 6° of how you stand: -10",
            "Standing fully (155°) between reps: -10. At least 1 s per rep: -10",
            "Needs Fix: any depth, back, heel or knee fault, or a score below 80",
        ],
    },
    "pushup": {
        "id": "pushup",
        "name": "Push-Up",
        "full_name": "Standard Floor Push-Up",
        "category": "Chest & Core",
        "camera_guide": "Place the camera low to your side so your body shows from head to heels.",
        "primary_metric_label": "Arm Bend",
        "secondary_metric_label": "Body Line",
        "target_summary": "Keep a straight body line from shoulders to heels, lower your chest close to the floor, and push all the way up.",
        "key_checkpoints": [
            "Get into a straight plank on the floor",
            "Lower your chest close to the ground",
            "Keep your hips level — don't let them sag or stick up",
            "Straighten your arms completely at the top",
        ],
        "clinical_checkpoints": [
            "Horizontal plank vector verified (|dx| >= 0.55 * |dy|)",
            "Bottom elbow flexion <= 92 deg",
            "Shoulder-hip-ankle alignment >= 160 deg (no lumbar sag or hip pike)",
            "Top elbow extension lockout >= 156 deg with rep duration >= 0.95s",
        ],
    },
    "deadlift": {
        "id": "deadlift",
        "name": "Deadlift",
        "full_name": "Deadlift / Hip Hinge",
        "category": "Back & Hamstrings",
        "camera_guide": "Stand sideways so your shoulders, hips, knees, and ankles are clear.",
        "primary_metric_label": "Hip Bend",
        "secondary_metric_label": "Back Lean",
        "target_summary": "Push your hips straight back with a flat spine and upright shins, then stand tall at the top.",
        "key_checkpoints": [
            "Push your hips backward to hinge cleanly",
            "Keep shins mostly upright — don't turn it into a squat",
            "Brace your back flat without rounding or twisting",
            "Stand tall at the top without leaning backward",
        ],
        "clinical_checkpoints": [
            "Peak hip flexion hinge <= 112 deg",
            "Vertical shin maintenance (knee angle >= 112 deg, shin tilt <= 23 deg)",
            "Controlled trunk inclination <= 73 deg with coronal pelvis tilt <= 7.5 deg",
            "Full hip extension lockout >= 163 deg",
        ],
    },
    "lunge": {
        "id": "lunge",
        "name": "Lunge",
        "full_name": "Forward / Reverse Lunge",
        "category": "Legs & Balance",
        "camera_guide": "Stand sideways with enough room to step forward or backward.",
        "primary_metric_label": "Front Knee",
        "secondary_metric_label": "Upper Body",
        "target_summary": "Step and lower until your front knee bends to 90 degrees while keeping your chest tall and balanced.",
        "key_checkpoints": [
            "Lower until your front leg makes a clean L-shape",
            "Keep your upper body tall — don't lean onto your front leg",
            "Keep your front knee steady over your foot",
            "Push smoothly back to full standing",
        ],
        "clinical_checkpoints": [
            "Lead knee flexion <= 98 deg (~90 deg target)",
            "Sagittal trunk inclination <= 18 deg",
            "Anterior tibial translation ratio <= 0.42 with zero coronal knee valgus",
            "Full standing knee extension >= 158 deg",
        ],
    },
    "bicep_curl": {
        "id": "bicep_curl",
        "name": "Bicep Curl",
        "full_name": "Dumbbell / Barbell Bicep Curl",
        "category": "Arms",
        "camera_guide": "Stand sideways so your shoulder, elbow, wrist, and back are visible.",
        "primary_metric_label": "Arm Curl",
        "secondary_metric_label": "Elbow Drift",
        "target_summary": "Start with straight arms, curl all the way up while keeping elbows glued to your sides and back completely still.",
        "key_checkpoints": [
            "Squeeze the weight all the way up toward your shoulder",
            "Keep elbows glued to your sides — don't swing them forward",
            "Stand still — don't rock your back to lift the weight",
            "Lower the weight all the way down slowly",
        ],
        "clinical_checkpoints": [
            "Peak elbow flexion <= 58 deg",
            "Glenohumeral flexion drift <= 22 deg",
            "Dynamic trunk oscillation <= 8.5 deg and absolute trunk lean <= 14.5 deg",
            "Full bottom elbow extension >= 152 deg with rep duration >= 0.85s",
        ],
    },
    "shoulder_press": {
        "id": "shoulder_press",
        "name": "Shoulder Press",
        "full_name": "Overhead Shoulder Press",
        "category": "Shoulders",
        "camera_guide": "Face the camera to check that both arms lock out evenly, or film from the side to check your lower back.",
        "primary_metric_label": "Arm Reach",
        "secondary_metric_label": "Back Arch",
        "target_summary": "Press evenly from shoulder height until both arms lock straight overhead without arching your lower back.",
        "key_checkpoints": [
            "Press all the way up until your arms are straight overhead",
            "Keep your core tight — don't arch your lower back",
            "Push both arms up evenly at the same speed",
            "Lower smoothly all the way back to your shoulders",
        ],
        "clinical_checkpoints": [
            "Overhead elbow extension >= 162 deg with wrists superior to cranial landmark",
            "Lumbar/trunk arch <= 14.5 deg and dynamic arch shift <= 9.0 deg",
            "Bilateral elbow extension asymmetry <= 16 deg",
            "Rack return flexion <= 108 deg with rep duration >= 0.90s",
        ],
    },
}


# One camera cannot see everything: each check lists the views that can actually show it.
# A check the current view cannot see is reported as "not checked" instead of passing silently.
_SIDE = ("side", "diagonal")
_FRONT = ("front", "diagonal")
_ANY = ("side", "diagonal", "front")
_FILM_SIDE = "film from the side"
CAMERA_CHECKS: Dict[str, List[Tuple[str, Tuple[str, ...], str]]] = {
    "squat": [
        ("Depth to level thighs", _ANY, ""),
        ("Back lean", ("side",), _FILM_SIDE),
        ("Heels staying down", ("side",), _FILM_SIDE),
        ("Knees caving in", ("front",), "film from the front"),
        ("Even on both sides", ("front",), "film from the front"),
    ],
    "pushup": [("Depth and lockout", _SIDE, _FILM_SIDE), ("Straight body line", _SIDE, _FILM_SIDE)],
    "deadlift": [("Hip hinge", _SIDE, _FILM_SIDE), ("Back position", _SIDE, _FILM_SIDE)],
    "lunge": [("Knee depth", _SIDE, _FILM_SIDE), ("Upright torso", _SIDE, _FILM_SIDE)],
    "bicep_curl": [("Full curl", _SIDE, _FILM_SIDE), ("No body swing", _SIDE, _FILM_SIDE)],
    "shoulder_press": [
        ("Full lockout", _ANY, ""),
        ("Both arms even", _FRONT, "face the camera"),
        ("Lower-back arch", _SIDE, _FILM_SIDE),
    ],
}
# Exercises whose angles cannot be measured at all from the front.
_SIDE_ONLY = ("pushup", "deadlift", "lunge", "bicep_curl")


def camera_report(
    exercise_id: str, view: Optional[str], unmeasured: Tuple[str, ...] = (), rep_views: Tuple[str, ...] = ()
) -> Dict[str, Any]:
    """What could be checked from the camera view of this set (rep_views: every view a rep was judged from)."""
    if view is None or (exercise_id == "squat" and not rep_views):  # nothing was judged, so nothing was checked
        return {"camera_view": None, "camera_views": [], "checks": [], "view_warning": None}
    seen_from = rep_views or (view,)
    checks = []
    for name, views, tip in CAMERA_CHECKS[exercise_id]:
        seen = any(v in views for v in seen_from)
        if seen and name in unmeasured:
            seen, tip = False, "keep both feet in the picture"
        checks.append({"name": name, "checked": seen, "tip": "" if seen else tip})
        if seen and exercise_id == "squat" and name.startswith("Depth") and "side" not in seen_from:
            checks[-1]["note"] = "estimated, most exact from the side"
    warning = None
    if view == "front" and exercise_id in _SIDE_ONLY:
        warning = "Filmed from the front, so these results are not reliable. Film this exercise from the side."
    return {"camera_view": view, "camera_views": list(seen_from), "checks": checks, "view_warning": warning}


def not_checked_text(payload: Dict[str, Any]) -> str:
    """The checks this camera angle could not make, e.g. "Back lean (film from the side)"."""
    missed = [c for c in payload.get("checks") or [] if not c.get("checked")]
    return ", ".join(f"{c['name']} ({c['tip']})" for c in missed)


def _depth_table(standing: Tuple[float, float, float, float], focal: float, towards: float) -> Tuple[List[float], List[float]]:
    """How the hip-over-knee height on screen shrinks as this person squats in front of this camera.

    A phone that is high or tilted makes a level thigh look 15 to 30 degrees too high, because the
    knees come closer to it and the hips move away. Standing still shows where the camera is: the
    shoulder, hip, knee and ankle heights (pixels from the picture centre) only fit average body
    proportions for one camera height, distance and tilt. With that camera, a squat is drawn at every
    depth. Returns (share of the standing height, thigh angle above level) to look a rep up in.
    `towards`: how directly the person faces the camera, 1 = straight at it.
    """
    body = (0.82, 0.53, 0.285, 0.045)  # joint heights as a share of the person's height
    seen = [math.atan(y / focal) for y in standing]
    best = None
    for tilt_deg in range(-40, 41, 2):
        tilt = math.radians(tilt_deg)
        slopes = [math.tan(a + tilt) for a in seen]
        mx, my = sum(slopes) / 4.0, sum(body) / 4.0
        spread = sum((x - mx) ** 2 for x in slopes)
        if spread < 1e-9 or max(abs(a + tilt) for a in seen) > 1.4:
            continue
        distance = -sum((x - mx) * (h - my) for x, h in zip(slopes, body)) / spread
        if distance < 0.4:
            continue
        height = my + distance * mx
        misfit = sum((height - distance * x - h) ** 2 for x, h in zip(slopes, body))
        cost = misfit / 0.018 ** 2 + (tilt_deg / 15.0) ** 2  # bodies differ by 1 to 2%; extreme tilts are rare
        if best is None or cost < best[0]:
            best = (cost, tilt, height, distance)
    if best is None:
        return [-1.0, 0.0, 1.0], [-90.0, 0.0, 90.0]
    _, tilt, height, distance = best

    def on_screen(up: float, forward: float) -> float:
        return math.tan(math.atan((height - up) / max(distance - forward * towards, 0.1)) - tilt)

    shin, thigh = body[2] - body[3], body[1] - body[2]
    shares, angles = [], []
    for above in range(90, -46, -5):
        flat = math.cos(math.radians(above))
        lean = math.radians(28.0 * flat)
        knee_up, knee_forward = body[3] + shin * math.cos(lean), shin * math.sin(lean)
        hip_up, hip_forward = knee_up + thigh * math.sin(math.radians(above)), knee_forward - thigh * flat
        shares.append(on_screen(knee_up, knee_forward) - on_screen(hip_up, hip_forward))
        angles.append(float(above))
    shares = [share / shares[0] for share in shares]
    for k in range(1, len(shares)):  # deeper always means lower on screen
        shares[k] = min(shares[k], shares[k - 1] - 0.002)
    return shares[::-1], angles[::-1]


def _bend_from_hip_height(share: float, table: Optional[Tuple[List[float], List[float]]]) -> Tuple[float, float]:
    """(knee angle, thigh angle above level) for a squat not seen from the side.

    From the front the knee bends towards the camera, so the 2D knee angle says nothing about depth.
    The height of the hip above the knee does. `share` compares it with standing, or with the shin
    (about as long as the thigh) while the person has not been seen standing yet.
    """
    if table is None:
        # A phone near the floor makes the thigh look up to a quarter shorter than the shin.
        share = min(max(share / 0.76, 0.0), 1.05)
        return 60.0 + 115.0 * share, math.degrees(math.asin(min(share, 1.0)))
    above = float(np.interp(share, *table))
    return 180.0 - 1.1 * (90.0 - above), above


def humanize_coaching_text(raw: str) -> str:
    """Convert technical biomechanical fault strings into simple everyday gym coaching cues."""
    if not raw:
        return ""
    low = raw.lower()
    if "shallow squat" in low or "hips stayed above parallel" in low:
        return "Sit a little deeper — drop your hips down to knee height"
    if "shallow push-up" in low:
        return "Lower your chest closer to the floor"
    if "horizontal floor plank" in low:
        return "Get down into a floor push-up plank (camera to your side)"
    if "hip sag" in low:
        return "Tighten your abs — don't let your hips sag down"
    if "hip pike" in low:
        return "Lower your hips in line with your back — don't stick them up"
    if "incomplete hip hinge" in low:
        return "Push your hips further back before standing up"
    if "squatting the deadlift" in low:
        return "Push your hips back instead of bending your knees like a squat"
    if "below horizontal" in low:
        return "Keep your chest proud — don't let your shoulders drop too low"
    if "shallow lunge" in low:
        return "Drop your front knee a little lower (aim for a 90-degree bend)"
    if "past toes" in low:
        return "Sit your weight slightly further back so your knee stays over your foot"
    if "valgus" in low or "caving inward" in low:
        return "Push your knees outward — don't let them cave in"
    if "lateral hip shift" in low:
        return "Keep your weight balanced evenly on both legs"
    if "trunk-shin mismatch" in low or "hips rising/folding" in low:
        return "Lift your chest and hips together — don't let your hips shoot up first"
    if "chest folding forward" in low or "torso folding forward" in low or "forward torso lean" in low:
        return "Keep your chest up — try not to lean too far forward"
    if "butt-wink" in low or "bottom relaxation" in low:
        return "Stay tight at the bottom — don't relax and bounce"
    if "incomplete top curl" in low:
        return "Curl the weight higher toward your shoulder at the top"
    if "upper-arm swinging" in low:
        return "Keep your elbows glued to your sides — don't swing them forward"
    if "torso momentum" in low or "rocking your back" in low:
        return "Keep your body still — don't swing your back to lift the weight"
    if "incomplete overhead lockout" in low:
        return "Press all the way up until your arms are completely straight overhead"
    if "uneven overhead press" in low:
        return "Push both arms up evenly at the same speed"
    if "lower-back arch" in low:
        return "Squeeze your abs and glutes — don't arch your lower back"
    if "shallow bottom rack" in low:
        return "Lower the weights all the way back down to shoulder level"
    if "incomplete lockout" in low:
        return "Finish the rep completely — straighten all the way before the next rep"
    if "rushed" in low:
        return "Slow down — control the movement instead of bouncing fast"
    if "go deeper" in low:
        return "Keep going a little lower!"
    if "lock out higher" in low:
        return "Push a bit higher to lock your arms straight!"
    if "target depth hit" in low:
        return "Nice depth — push strong back to the top!"
    if "full overhead lockout" in low:
        return "Great lockout — lower smoothly back to your shoulders!"
    if "step back" in low:
        return "Step back a bit so your whole body fits in the camera"
    if "ready" in low:
        return "Ready when you are — start your next rep"
    if "descending" in low:
        return "Good — lower yourself smoothly with control"
    if "pressing overhead" in low:
        return "Press straight up overhead"
    if "turn 45-90 deg" in low:
        return "Turn sideways to the camera for better back tracking"
    return raw


@dataclass
class RepRecord:
    rep_number: int
    status: str  # good | fix
    rep_score: int
    min_primary_angle: float
    max_primary_angle: float
    peak_secondary_metric: float
    duration_sec: float
    issues: List[str]
    feedback: str
    score_breakdown: Dict[str, int] = field(default_factory=dict)
    faults: List[Dict[str, Any]] = field(default_factory=list)  # squat: code, points, major, text

    @property
    def correct(self) -> bool:
        return self.status == "good"

    def to_dict(self) -> Dict[str, Any]:
        plain_list = []
        for iss in self.issues:
            friendly = humanize_coaching_text(iss)
            if friendly not in plain_list:
                plain_list.append(friendly)
        if plain_list:
            plain_note = plain_list[0]
        elif self.status == "good":
            plain_note = "Great form — smooth control and full range!"
        else:
            plain_note = "Try a slower, fuller movement on the next rep"
        return {
            "rep_number": self.rep_number,
            "correct": self.correct,
            "status": self.status,
            "faults": self.faults,
            "rep_score": self.rep_score,
            "min_primary_angle": round(self.min_primary_angle, 1),
            "max_primary_angle": round(self.max_primary_angle, 1),
            "peak_secondary_metric": round(self.peak_secondary_metric, 1),
            "duration_sec": round(self.duration_sec, 2),
            "issues": self.issues,
            "plain_issues": plain_list,
            "feedback": self.feedback,
            "plain_feedback": plain_note,
            "score_breakdown": self.score_breakdown,
        }


@dataclass
class FrameMetrics:
    primary_angle: float
    secondary_metric: float
    auxiliary_angle: float
    view_mode: str  # front | diagonal | side
    joint_focus: Optional[Tuple[int, int]]
    secondary_focus: Optional[Tuple[int, int]]
    instant_issues: List[str]
    extra: Dict[str, float] = field(default_factory=dict)
    valid_posture_for_exercise: bool = True


@dataclass
class RepFrameSample:
    t: float
    primary: float
    secondary: float
    aux: float
    view_mode: str
    issues: List[str]
    extra: Dict[str, float]


class ExerciseFormSession:
    """Strict multi-joint biomechanical rep analyzer using turnaround-window kinematics."""

    def __init__(self, exercise_id: str) -> None:
        if exercise_id not in EXERCISE_CATALOG:
            raise ValueError(f"Unsupported exercise '{exercise_id}'.")
        self.exercise_id = exercise_id
        self.meta = EXERCISE_CATALOG[exercise_id]
        self.smoother = AngleSmootherBank()

        self.phase: str = "ready"
        self.correct_reps: int = 0
        self.incorrect_reps: int = 0
        # Squat: what standing looked like, to compare the rep with
        self._heel_baseline: Optional[float] = None
        self._knee_ratio_baseline: Optional[float] = None
        self._feet_measured: bool = False
        self._stood_at: Optional[float] = None
        self._standing_hip: deque = deque(maxlen=24)  # hip height over the feet, in pixels
        self._standing_thigh: deque = deque(maxlen=24)  # hip height over the knees
        self._standing_joints: deque = deque(maxlen=24)  # shoulder, hip, knee, ankle: pixels below the picture centre
        self._standing_legs: deque = deque(maxlen=10)  # left/right differences while standing, just before the rep
        self._standing_tilt: Dict[str, float] = {}  # nobody stands perfectly level, and phones are never straight
        self._focal: float = 1.0
        self._tables: Dict[str, Tuple[List[float], List[float]]] = {}
        self.not_counted: List[Dict[str, Any]] = []  # movements that were not a squat, and why
        self._span_baseline: Optional[float] = None
        self._turn_baseline: Optional[float] = None
        self._stance: Optional[Tuple[float, float]] = None  # where the feet are
        self._feet_track: deque = deque()  # (t, x, y) over the last moments
        self._feet_moved_frames: int = 0
        self._judged_views: Counter = Counter()
        self.reps: List[RepRecord] = []
        self.timeline: List[Dict[str, float]] = []

        self._locked_side: Optional[str] = None
        # Camera view: smoothed over recent frames, and counted to report the set as a whole.
        self._recent_views: deque = deque(maxlen=15)
        self._frame_views: Counter = Counter()
        self._rep_views: Counter = Counter()
        self._baseline_torso_len: Optional[float] = None
        self._baseline_torso_angle: Optional[float] = None
        self._pre_rep_best_extension: float = 0.0

        self._rep_samples: List[RepFrameSample] = []
        self._reached_working_zone: bool = False
        self._seen_upright: bool = False  # a squat rep is only judged if it starts from standing
        # Shoulder press only: lowest elbow angle seen after a press, while lowering.
        self._rack_min: float = 0.0
        self._rest_anchor: float = 0.0
        self._rest_since: float = 0.0
        self._last_timestamp: float = 0.0
        self._last_primary: Optional[float] = None

        self.last_cue: str = "Position yourself in frame to begin"
        self.last_status: str = "good"

    def total_reps_count(self) -> int:
        return self.correct_reps + self.incorrect_reps

    def _choose_stable_side(self, pose: PoseDetection) -> str:
        left_names = ("left_shoulder", "left_elbow", "left_wrist", "left_hip", "left_knee", "left_ankle")
        right_names = ("right_shoulder", "right_elbow", "right_wrist", "right_hip", "right_knee", "right_ankle")
        l_sc = sum(pose.keypoints[n].score for n in left_names if n in pose.keypoints)
        r_sc = sum(pose.keypoints[n].score for n in right_names if n in pose.keypoints)

        if self._locked_side is None:
            self._locked_side = "left" if l_sc >= r_sc else "right"
        elif self._locked_side == "left" and (r_sc - l_sc) > 0.75:
            self._locked_side = "right"
        elif self._locked_side == "right" and (l_sc - r_sc) > 0.75:
            self._locked_side = "left"
        return self._locked_side

    @staticmethod
    def _detect_view_mode(pose: PoseDetection) -> Tuple[str, float]:
        ls, rs = pose.get("left_shoulder"), pose.get("right_shoulder")
        ms, mh = pose.get("mid_shoulder"), pose.get("mid_hip")
        if not (ls and rs and ms and mh):
            return ("side", 0.18)
        torso_len = max(math.hypot(ms.x - mh.x, ms.y - mh.y), 1.0)
        sh_span_ratio = abs(ls.x - rs.x) / torso_len
        if sh_span_ratio >= 0.50:
            return ("front", sh_span_ratio)
        if sh_span_ratio >= 0.28:
            return ("diagonal", sh_span_ratio)
        return ("side", sh_span_ratio)

    def _stable_view(self, pose: PoseDetection) -> Tuple[str, float]:
        """The view over the last second or so, so one odd frame does not switch the checks."""
        view, ratio = self._detect_view_mode(pose)
        self._recent_views.append(view)
        counts = Counter(self._recent_views)
        best = max(counts.values())
        return (view if counts[view] == best else counts.most_common(1)[0][0]), ratio

    def camera_view(self) -> Optional[str]:
        if self.exercise_id == "squat":
            counts = self._judged_views or self._frame_views
        else:
            counts = self._rep_views or self._frame_views
        return counts.most_common(1)[0][0] if counts else None

    def _coronal_symmetry_faults(self, pose: PoseDetection, view_mode: str) -> Tuple[List[str], Dict[str, float]]:
        """Check frontal/diagonal knee valgus cave and shoulder/pelvic lateral shift."""
        faults: List[str] = []
        stats: Dict[str, float] = {}
        if view_mode == "side":
            return faults, stats

        ls, rs = pose.get("left_shoulder"), pose.get("right_shoulder")
        lh, rh = pose.get("left_hip"), pose.get("right_hip")
        lk, rk = pose.get("left_knee"), pose.get("right_knee")
        la, ra = pose.get("left_ankle"), pose.get("right_ankle")

        if ls and rs:
            l_pt, r_pt = (ls, rs) if ls.x <= rs.x else (rs, ls)
            stats["shoulder_tilt_signed"] = signed_angle_from_horizontal(l_pt.as_point(), r_pt.as_point())
            stats["shoulder_tilt_deg"] = abs(stats["shoulder_tilt_signed"])

        if lh and rh:
            l_pt, r_pt = (lh, rh) if lh.x <= rh.x else (rh, lh)
            stats["hip_tilt_signed"] = signed_angle_from_horizontal(l_pt.as_point(), r_pt.as_point())
            hip_tilt = abs(stats["hip_tilt_signed"])
            stats["hip_tilt_deg"] = hip_tilt
            if hip_tilt > 7.5:
                faults.append(f"Lateral hip shift ({hip_tilt:.0f} deg uneven pelvis)")

        if view_mode == "front" and lk and rk and la and ra:
            ankle_span = abs(la.x - ra.x)
            knee_span = abs(lk.x - rk.x)
            if ankle_span > 25.0:
                valgus_ratio = knee_span / ankle_span
                stats["valgus_ratio"] = valgus_ratio
                if valgus_ratio < 0.83:
                    faults.append("Knee valgus — knees caving inward inside ankle line")

        return faults, stats

    def extract_metrics(self, pose: PoseDetection, timestamp: float) -> Optional[FrameMetrics]:
        if not pose.person_detected:
            return None

        view_mode, sh_span_ratio = self._stable_view(pose)
        side = self._choose_stable_side(pose)
        sh = pose.get(f"{side}_shoulder") or pose.get("mid_shoulder")
        el = pose.get(f"{side}_elbow")
        wr = pose.get(f"{side}_wrist")
        hp = pose.get(f"{side}_hip") or pose.get("mid_hip")
        kn = pose.get(f"{side}_knee") or pose.get("mid_knee")
        an = pose.get(f"{side}_ankle") or pose.get("mid_ankle")
        ear = pose.get(f"{side}_ear") or pose.get("nose")

        ex = self.exercise_id
        issues: List[str] = []
        coronal_faults, coronal_stats = self._coronal_symmetry_faults(pose, view_mode)
        extra: Dict[str, float] = {"sh_span_ratio": sh_span_ratio, **coronal_stats}

        torso_len = math.hypot(sh.x - hp.x, sh.y - hp.y) if (sh and hp) else 0.0
        extra["torso_len"] = torso_len
        if self._baseline_torso_len and self._baseline_torso_len > 20.0 and torso_len > 0:
            extra["torso_foreshorten_ratio"] = torso_len / self._baseline_torso_len
        else:
            extra["torso_foreshorten_ratio"] = 1.0

        # ----------------------- 1. SQUAT -----------------------
        if ex == "squat":
            if not (sh and hp and kn and an):
                return None
            hips = [k for k in (pose.get("left_hip"), pose.get("right_hip")) if k] or [hp]
            knees = [k for k in (pose.get("left_knee"), pose.get("right_knee")) if k] or [kn]
            ankles = [k for k in (pose.get("left_ankle"), pose.get("right_ankle")) if k] or [an]
            hip_y = sum(k.y for k in hips) / len(hips)
            ground = max(k.y for k in ankles)
            if ground >= 0.99 * pose.image_height:
                return None  # the feet are cut off by the picture edge
            raw_trunk = angle_from_vertical(hp.as_point(), sh.as_point())
            raw_hip = calculate_joint_angle(sh.as_point(), hp.as_point(), kn.as_point())
            raw_shin = angle_from_vertical(an.as_point(), kn.as_point())
            shin_len = max(math.hypot(kn.x - an.x, kn.y - an.y), 1.0)
            thigh_height = sum(k.y for k in knees) / len(knees) - hip_y
            if view_mode == "side":
                raw_knee = calculate_joint_angle(hp.as_point(), kn.as_point(), an.as_point())
                thigh_above = math.degrees(math.atan2(kn.y - hp.y, abs(kn.x - hp.x)))
            else:
                if self._standing_thigh:
                    share = thigh_height / max(statistics.median(self._standing_thigh), 1.0)
                    raw_knee, thigh_above = _bend_from_hip_height(share, self._depth_table_for(view_mode))
                else:
                    raw_knee, thigh_above = _bend_from_hip_height(thigh_height / shin_len, None)

            knee = self.smoother.smooth("primary", raw_knee, timestamp)
            trunk = self.smoother.smooth("secondary", raw_trunk, timestamp)
            hip = self.smoother.smooth("aux", raw_hip, timestamp)
            shin = self.smoother.smooth("shin", raw_shin, timestamp)

            extra.update(
                {
                    "hip_angle": hip,
                    "shin_angle": shin,
                    "trunk_deg": trunk,
                    "thigh_above_deg": thigh_above,
                    "thigh_height": thigh_height,
                    "hip_height": ground - hip_y,
                    "shin_height": sum(k.y for k in ankles) / len(ankles) - sum(k.y for k in knees) / len(knees),
                    "feet_x": sum(k.x for k in ankles) / len(ankles),
                    "feet_y": sum(k.y for k in ankles) / len(ankles),
                }
            )
            self._focal = 0.76 * max(pose.image_width, pose.image_height)  # typical phone and laptop cameras
            middle = pose.image_height / 2.0
            chest = pose.get("mid_shoulder") or sh
            extra["shoulder_c"], extra["hip_c"] = chest.y - middle, hip_y - middle
            extra["knee_c"] = sum(k.y for k in knees) / len(knees) - middle
            extra["ankle_c"] = extra["feet_y"] - middle
            legs = [[pose.get(f"{leg}_{part}", 0.4) for part in ("hip", "knee", "ankle")] for leg in ("left", "right")]
            if view_mode == "side" and all(all(leg) for leg in legs):
                extra["straighter_knee"] = max(calculate_joint_angle(*(k.as_point() for k in leg)) for leg in legs)
            if all(all(leg) for leg in legs):
                (lh, lk, la), (rh, rk, ra) = legs
                extra["knee_diff"], extra["foot_diff"] = lk.y - rk.y, la.y - ra.y
                extra["thigh_diff"] = (lk.y - lh.y) - (rk.y - rh.y)
                extra["feet_spread"] = abs(la.x - ra.x)
            feet = [(pose.get(f"{leg}_heel", 0.3), pose.get(f"{leg}_big_toe", 0.3)) for leg in ("left", "right")]
            if all(h and t for h, t in feet):
                extra["feet_turned"] = sum(t.x - h.x for h, t in feet) / 2.0 / shin_len
            heel, toe = pose.get(f"{side}_heel", 0.3), pose.get(f"{side}_big_toe", 0.3)
            if heel and toe and shin_len >= 30.0:
                extra["heel_rise"] = (toe.y - heel.y) / shin_len

            # What the athlete is told while moving (the rep is graded when it ends)
            if view_mode == "side":
                if trunk > SQUAT_TRUNK_MAX_DEG or (knee < 135.0 and trunk - shin > SQUAT_TRUNK_OVER_SHIN_DEG):
                    issues.append("Lift your chest — you are leaning far forward")
                lift = extra.get("heel_rise", 0.0) - (self._heel_baseline or 0.0)
                if self._heel_baseline is not None and lift > SQUAT_HEEL_LIFT:
                    issues.append("Keep your heels on the floor")
            elif view_mode == "front":
                if knee < 135.0 and self._knees_in(extra.get("valgus_ratio")):
                    issues.append("Push your knees out")
                if knee < 135.0 and max(
                    (self._tilt_from_standing(extra, key) for key in ("hip_tilt_signed", "shoulder_tilt_signed")), default=0.0
                ) > self._tilt_limit():
                    issues.append("Keep your weight even on both legs")

            return FrameMetrics(
                primary_angle=knee,
                secondary_metric=trunk,
                auxiliary_angle=hip,
                view_mode=view_mode,
                joint_focus=(int(kn.x), int(kn.y)),
                secondary_focus=(int(hp.x), int(hp.y)),
                instant_issues=issues,
                extra=extra,
            )

        # ----------------------- 2. PUSH-UP -----------------------
        if ex == "pushup":
            if not (sh and el and wr and hp):
                return None
            leg_ref = an or kn
            if not leg_ref:
                return None

            # Verify subject is actually horizontal/incline on floor, NOT standing upright bending arms!
            dx_body = abs(sh.x - leg_ref.x)
            dy_body = abs(sh.y - leg_ref.y)
            is_horizontal_plank = dx_body >= (dy_body * 0.55)

            raw_elbow = calculate_joint_angle(sh.as_point(), el.as_point(), wr.as_point())
            raw_body = calculate_joint_angle(sh.as_point(), hp.as_point(), leg_ref.as_point())
            elbow = self.smoother.smooth("primary", raw_elbow, timestamp)
            body_line = self.smoother.smooth("secondary", raw_body, timestamp)

            if not is_horizontal_plank:
                return FrameMetrics(
                    primary_angle=elbow,
                    secondary_metric=body_line,
                    auxiliary_angle=180.0 - body_line,
                    view_mode=view_mode,
                    joint_focus=(int(el.x), int(el.y)),
                    secondary_focus=(int(hp.x), int(hp.y)),
                    instant_issues=["Get into a horizontal floor plank position (side view) for Push-Ups"],
                    extra=extra,
                    valid_posture_for_exercise=False,
                )

            if body_line < 159.0:
                # Determine sag vs pike from hip Y relative to shoulder-ankle line
                expected_hip_y = sh.y + (leg_ref.y - sh.y) * 0.5
                fault_kind = "Hip sag" if hp.y > expected_hip_y else "Hip pike (hips too high)"
                issues.append(f"{fault_kind} ({body_line:.0f} deg < 160 deg straight plank)")

            return FrameMetrics(
                primary_angle=elbow,
                secondary_metric=body_line,
                auxiliary_angle=180.0 - body_line,
                view_mode=view_mode,
                joint_focus=(int(el.x), int(el.y)),
                secondary_focus=(int(hp.x), int(hp.y)),
                instant_issues=issues,
                extra=extra,
            )

        # ----------------------- 3. DEADLIFT -----------------------
        if ex == "deadlift":
            if not (sh and hp and kn and an):
                return None
            raw_hip = calculate_joint_angle(sh.as_point(), hp.as_point(), kn.as_point())
            raw_trunk = angle_from_vertical(hp.as_point(), sh.as_point())
            raw_knee = calculate_joint_angle(hp.as_point(), kn.as_point(), an.as_point())
            raw_shin = angle_from_vertical(an.as_point(), kn.as_point())

            hip = self.smoother.smooth("primary", raw_hip, timestamp)
            trunk = self.smoother.smooth("secondary", raw_trunk, timestamp)
            knee = self.smoother.smooth("aux", raw_knee, timestamp)
            shin = self.smoother.smooth("shin", raw_shin, timestamp)

            extra.update({"knee_angle": knee, "shin_angle": shin})
            issues.extend(coronal_faults)

            if hip < 132.0 and (knee < 112.0 or shin > 23.0):
                issues.append(f"Squatting the deadlift (knee {knee:.0f} deg) — keep shins vertical & hinge hips")
            if trunk > 73.0:
                issues.append("Torso dropping below horizontal (>73 deg) — brace lats & chest")
            if view_mode == "front" and hip < 140.0 and extra["torso_foreshorten_ratio"] < 0.72:
                issues.append("Turn 45-90 deg sideways for accurate spine & hip-hinge tracking")

            return FrameMetrics(
                primary_angle=hip,
                secondary_metric=trunk,
                auxiliary_angle=knee,
                view_mode=view_mode,
                joint_focus=(int(hp.x), int(hp.y)),
                secondary_focus=(int(kn.x), int(kn.y)),
                instant_issues=issues,
                extra=extra,
            )

        # ----------------------- 4. LUNGE -----------------------
        if ex == "lunge":
            lk, rk = pose.get("left_knee"), pose.get("right_knee")
            lh, rh = pose.get("left_hip"), pose.get("right_hip")
            la, ra = pose.get("left_ankle"), pose.get("right_ankle")
            candidates: List[Tuple[float, Tuple[int, int], float]] = []
            if lh and lk and la:
                s_len = max(math.hypot(lk.x - la.x, lk.y - la.y), 1.0)
                candidates.append(
                    (
                        calculate_joint_angle(lh.as_point(), lk.as_point(), la.as_point()),
                        (int(lk.x), int(lk.y)),
                        abs(lk.x - la.x) / s_len,
                    )
                )
            if rh and rk and ra:
                s_len = max(math.hypot(rk.x - ra.x, rk.y - ra.y), 1.0)
                candidates.append(
                    (
                        calculate_joint_angle(rh.as_point(), rk.as_point(), ra.as_point()),
                        (int(rk.x), int(rk.y)),
                        abs(rk.x - ra.x) / s_len,
                    )
                )
            if not candidates or not (sh and hp):
                return None

            lead_raw, focus_pt, shin_fwd_ratio = min(candidates, key=lambda item: item[0])
            raw_torso = angle_from_vertical(hp.as_point(), sh.as_point())
            lead_knee = self.smoother.smooth("primary", lead_raw, timestamp)
            torso = self.smoother.smooth("secondary", raw_torso, timestamp)
            extra["knee_forward_ratio"] = shin_fwd_ratio

            issues.extend(coronal_faults)
            if torso > 18.5:
                issues.append(f"Forward torso lean ({torso:.0f} deg > 18 deg) — stay tall through hips")
            if view_mode == "side" and lead_knee < 118.0 and shin_fwd_ratio > 0.42:
                issues.append("Front knee shooting past toes — take a longer lunge stride")
            if view_mode == "front" and lead_knee < 120.0 and extra["torso_foreshorten_ratio"] < 0.78:
                issues.append("Torso folding forward over front leg — keep chest tall")

            return FrameMetrics(
                primary_angle=lead_knee,
                secondary_metric=torso,
                auxiliary_angle=lead_knee,
                view_mode=view_mode,
                joint_focus=focus_pt,
                secondary_focus=(int(hp.x), int(hp.y)),
                instant_issues=issues,
                extra=extra,
            )

        # ----------------------- 5. BICEP CURL -----------------------
        if ex == "bicep_curl":
            if not (sh and el and wr and hp):
                return None
            raw_elbow = calculate_joint_angle(sh.as_point(), el.as_point(), wr.as_point())
            raw_swing = calculate_joint_angle(hp.as_point(), sh.as_point(), el.as_point())
            raw_torso = angle_from_vertical(hp.as_point(), sh.as_point())

            elbow = self.smoother.smooth("primary", raw_elbow, timestamp)
            swing = self.smoother.smooth("secondary", raw_swing, timestamp)
            torso = self.smoother.smooth("torso", raw_torso, timestamp)

            torso_rock = abs(torso - (self._baseline_torso_angle or torso))
            extra.update({"torso_angle": torso, "torso_rock_deg": torso_rock})

            if swing > 22.5:
                issues.append(f"Upper-arm swinging ({swing:.0f} deg > 22 deg) — pin elbows to ribs")
            if torso_rock > 8.5 or torso > 14.5:
                issues.append(f"Torso momentum swing ({max(torso_rock, torso):.0f} deg) — stop rocking your back")

            return FrameMetrics(
                primary_angle=elbow,
                secondary_metric=swing,
                auxiliary_angle=torso,
                view_mode=view_mode,
                joint_focus=(int(el.x), int(el.y)),
                secondary_focus=(int(sh.x), int(sh.y)),
                instant_issues=issues,
                extra=extra,
            )

        # ----------------------- 6. OVERHEAD SHOULDER PRESS -----------------------
        if not (sh and el and wr and hp):
            return None
        raw_elbow = calculate_joint_angle(sh.as_point(), el.as_point(), wr.as_point())
        raw_arch = angle_from_vertical(hp.as_point(), sh.as_point())

        wrist_overhead = wr.y <= (sh.y + 10.0)
        head_y = ear.y if ear else (sh.y - max(torso_len * 0.28, 25.0))
        wrist_above_head = wr.y <= (head_y + 10.0)

        effective_press_raw = raw_elbow if wrist_overhead else min(raw_elbow, 92.0)
        elbow = self.smoother.smooth("primary", effective_press_raw, timestamp)
        arch = self.smoother.smooth("secondary", raw_arch, timestamp)
        arch_shift = abs(arch - (self._baseline_torso_angle or arch))

        # Bilateral symmetry check if both arms visible
        l_sh, l_el, l_wr = pose.get("left_shoulder"), pose.get("left_elbow"), pose.get("left_wrist")
        r_sh, r_el, r_wr = pose.get("right_shoulder"), pose.get("right_elbow"), pose.get("right_wrist")
        arm_diff = 0.0
        sees_both_arms = view_mode in _FRONT  # from the side the far arm is hidden
        sees_back = view_mode in _SIDE  # from the front an arched back cannot be seen
        if sees_both_arms and l_sh and l_el and l_wr and r_sh and r_el and r_wr and l_wr.y < l_sh.y and r_wr.y < r_sh.y:
            l_ang = calculate_joint_angle(l_sh.as_point(), l_el.as_point(), l_wr.as_point())
            r_ang = calculate_joint_angle(r_sh.as_point(), r_el.as_point(), r_wr.as_point())
            arm_diff = abs(l_ang - r_ang)
            if arm_diff > 16.0:
                issues.append(f"Uneven overhead press ({arm_diff:.0f} deg left/right imbalance)")

        extra.update(
            {
                "wrist_above_head": 1.0 if wrist_above_head else 0.0,
                "wrist_overhead": 1.0 if wrist_overhead else 0.0,
                "arch_deg": arch if sees_back else 0.0,
                "arch_shift_deg": arch_shift if sees_back else 0.0,
                "arm_asymmetry_deg": arm_diff,
            }
        )

        if sees_back and wrist_overhead and (arch > 14.5 or arch_shift > 9.0):
            issues.append(f"Excessive lower-back arch ({arch:.0f} deg) — stack ribs & squeeze glutes")

        return FrameMetrics(
            primary_angle=elbow,
            secondary_metric=arch,
            auxiliary_angle=raw_elbow,
            view_mode=view_mode,
            joint_focus=(int(el.x), int(el.y)),
            secondary_focus=(int(sh.x), int(sh.y)),
            instant_issues=issues,
            extra=extra,
        )

    def step(self, pose: PoseDetection, timestamp: float, canvas: Optional[np.ndarray] = None) -> Dict[str, Any]:
        metrics = self.extract_metrics(pose, timestamp)
        if metrics is None:
            self.last_cue = "Step back so key joints are clearly visible"
            self.last_status = "warn"
            if canvas is not None:
                draw_hud_label(canvas, self.last_cue, (18, 42), accent_bgr=COLOR_WARN)
            return self.snapshot(metrics=None)

        self._frame_views[metrics.view_mode] += 1

        if not metrics.valid_posture_for_exercise:
            self.last_cue = metrics.instant_issues[0]
            self.last_status = "warn"
            if canvas is not None:
                self._annotate_frame(canvas, pose, metrics)
            return self.snapshot(metrics=metrics)

        p = metrics.primary_angle
        s = metrics.secondary_metric
        self._last_timestamp = timestamp
        self._last_primary = p

        if len(self.timeline) == 0 or (timestamp - self.timeline[-1]["t"]) >= 0.08:
            self.timeline.append(
                {
                    "t": round(timestamp, 2),
                    "primary": round(p, 1),
                    "secondary": round(s, 1),
                }
            )

        if self.exercise_id == "squat":
            self._follow_feet(metrics, timestamp)

        if self.exercise_id == "shoulder_press":
            self._step_ascending_exercise(metrics, timestamp)
        else:
            self._step_descending_exercise(metrics, timestamp)

        if self.phase != "ready":
            self._rep_views[metrics.view_mode] += 1

        if canvas is not None:
            self._annotate_frame(canvas, pose, metrics)

        return self.snapshot(metrics=metrics)

    def _thresholds(self) -> Tuple[float, float, float, float, str]:
        """Return (return_lockout_th, enter_rep_th, strict_target_th, ideal_center_deg, shallow_msg)."""
        table = {
            "squat": (152.0, 140.0, 98.0, 86.0, "Shallow squat depth — lower hip crease to knee level (<=98 deg)"),
            "pushup": (152.0, 138.0, 92.0, 82.0, "Shallow push-up — lower chest until elbows reach <=92 deg"),
            "deadlift": (158.0, 145.0, 112.0, 96.0, "Incomplete hip hinge — push hips back to <=112 deg"),
            "lunge": (152.0, 138.0, 98.0, 88.0, "Shallow lunge — lower lead knee to <=98 deg (~90 deg)"),
            "bicep_curl": (144.0, 128.0, 58.0, 46.0, "Incomplete top curl squeeze — flex elbow to <=58 deg"),
        }
        return table[self.exercise_id]

    def _update_ready_baselines(self, metrics: FrameMetrics) -> None:
        t_len = metrics.extra.get("torso_len", 0.0)
        if t_len > 20.0:
            if self._baseline_torso_len is None:
                self._baseline_torso_len = t_len
            else:
                self._baseline_torso_len = 0.85 * self._baseline_torso_len + 0.15 * t_len

        if self.exercise_id == "squat":
            for attr, key in (
                ("_heel_baseline", "heel_rise"),
                ("_knee_ratio_baseline", "valgus_ratio"),
                ("_span_baseline", "sh_span_ratio"),
                ("_turn_baseline", "feet_turned"),
            ):
                value, old = metrics.extra.get(key), getattr(self, attr)
                if value is not None:
                    setattr(self, attr, value if old is None else 0.85 * old + 0.15 * value)

        t_ang = metrics.extra.get("torso_angle", metrics.secondary_metric)
        if self.exercise_id in ("bicep_curl", "shoulder_press"):
            if self._baseline_torso_angle is None:
                self._baseline_torso_angle = t_ang
            else:
                self._baseline_torso_angle = 0.85 * self._baseline_torso_angle + 0.15 * t_ang

        if self.exercise_id == "shoulder_press":
            # Track lowest rack angle before pressing
            if self._pre_rep_best_extension == 0.0:
                self._pre_rep_best_extension = metrics.primary_angle
            else:
                self._pre_rep_best_extension = min(self._pre_rep_best_extension, metrics.primary_angle)
        else:
            self._pre_rep_best_extension = max(self._pre_rep_best_extension, metrics.primary_angle)

    # ---- Squat: is this movement a squat, or walking, turning, or bending to the phone? ----
    def _follow_feet(self, metrics: FrameMetrics, timestamp: float) -> None:
        """Remember where the feet are and how tall the person stands there."""
        x, y = metrics.extra["feet_x"], metrics.extra["feet_y"]
        self._feet_track.append((timestamp, x, y))
        while timestamp - self._feet_track[0][0] > SQUAT_STILL_SECONDS:
            self._feet_track.popleft()
        if self._stance is None:
            self._stance = (x, y)
        size = self._standing_height() or max(metrics.extra["hip_height"], 1.0)
        moved = math.hypot(x - self._stance[0], y - self._stance[1]) / size

        if self.phase == "ready":
            if moved > SQUAT_FEET_STILL:  # a new spot, maybe nearer to the camera: measure standing again
                self._stance = (x, y)
                self._standing_hip.clear()
                self._standing_thigh.clear()
                self._standing_joints.clear()
                self._standing_legs.clear()
                self._tables.clear()
            if metrics.primary_angle >= self._thresholds()[0]:
                self._standing_hip.append(metrics.extra["hip_height"])
                self._standing_thigh.append(metrics.extra["thigh_height"])
                self._standing_joints.append(tuple(metrics.extra[f"{part}_c"] for part in ("shoulder", "hip", "knee", "ankle")))
                self._tables.clear()
                if "knee_diff" in metrics.extra:
                    self._standing_legs.append(
                        {key: metrics.extra[key] for key in ("knee_diff", "foot_diff", "thigh_diff", "shin_height")}
                    )
                for key in ("hip_tilt_signed", "shoulder_tilt_signed"):
                    if key in metrics.extra:
                        old = self._standing_tilt.get(key)
                        self._standing_tilt[key] = metrics.extra[key] if old is None else 0.8 * old + 0.2 * metrics.extra[key]
            return

        self._feet_moved_frames = self._feet_moved_frames + 1 if moved > SQUAT_FEET_MOVED else 0
        gap = timestamp - self._rep_samples[-1].t
        if self._feet_moved_frames >= 2 or gap > SQUAT_MAX_GAP_SECONDS:
            self._drop_movement()

    def _depth_table_for(self, view_mode: str) -> Tuple[List[float], List[float]]:
        if view_mode not in self._tables:
            joints = tuple(statistics.median(column) for column in zip(*self._standing_joints))
            self._tables[view_mode] = _depth_table(joints, self._focal, 1.0 if view_mode == "front" else 0.55)
        return self._tables[view_mode]

    def _tilt_from_standing(self, extra: Dict[str, float], key: str) -> float:
        return abs(extra[key] - self._standing_tilt.get(key, 0.0)) if key in extra else 0.0

    def _standing_height(self) -> Optional[float]:
        return statistics.median(self._standing_hip) if self._standing_hip else None

    def _hip_drop(self, extra: Dict[str, float]) -> float:
        """How far the hips are below standing, as a share of the standing hip height."""
        standing = self._standing_height()
        return 1.0 - extra["hip_height"] / standing if standing else 0.0

    def _feet_still(self) -> bool:
        size = self._standing_height()
        if not size:
            return False
        _, x, y = self._feet_track[-1]
        return all(math.hypot(x - a, y - b) <= SQUAT_FEET_STILL * size for _, a, b in self._feet_track)

    def _drop_movement(self) -> None:
        """Forget a movement that was not a squat: it is neither a good rep nor a bad one."""
        self.phase = "ready"
        self._rep_samples = []
        self._reached_working_zone = False
        self._feet_moved_frames = 0
        self._seen_upright = False

    def _went_down(self) -> bool:
        drops = sorted((self._hip_drop(s.extra) for s in self._rep_samples), reverse=True)[:3]
        return statistics.median(drops) >= SQUAT_MIN_DROP

    def _why_not_a_squat(self) -> Optional[str]:
        """What gives another movement away, or None for a squat, however good or bad it is."""
        samples = self._rep_samples
        side = Counter(s.view_mode for s in samples).most_common(1)[0][0] == "side"
        lowest = sorted(samples, key=lambda s: self._hip_drop(s.extra), reverse=True)[:5]
        thigh = max(statistics.median(self._standing_thigh), 1.0)
        shin = max(statistics.median(leg["shin_height"] for leg in self._standing_legs), 1.0) if self._standing_legs else thigh
        slack = SQUAT_SIDE_SLACK if side else 1.0

        if statistics.median(s.extra["shin_height"] for s in lowest) < SQUAT_KNEELING_SHIN * shin:
            return "Your knees went down to the floor. In a squat, keep both feet flat and sit your hips down."

        seen = [s.extra for s in lowest if "knee_diff" in s.extra]
        if self._standing_legs and len(seen) >= 3:
            def change(key: str) -> float:
                before = statistics.median(leg[key] for leg in self._standing_legs)
                return abs(statistics.median(extra[key] for extra in seen) - before)

            if (
                change("knee_diff") > SQUAT_KNEES_APART_IN_HEIGHT * shin * slack
                or change("foot_diff") > SQUAT_FEET_APART_IN_HEIGHT * shin * slack
                or change("thigh_diff") > SQUAT_THIGHS_APART * thigh * slack
            ):
                return "Your legs did different things, like a lunge. In a squat, keep both feet side by side and bend both knees together."
        if not side:
            return None

        if seen and statistics.median(extra["feet_spread"] for extra in seen) > SQUAT_SPLIT_STANCE * shin:
            return "One foot was far in front of the other, like a lunge. In a squat, keep both feet side by side."
        straighter = sorted(s.extra["straighter_knee"] for s in samples if "straighter_knee" in s.extra)[:3]
        if len(straighter) == 3 and straighter[1] > SQUAT_STRAIGHT_LEG_DEG:
            return "Only one leg bent. In a squat, bend both knees together."
        above = statistics.median(sorted(s.extra["thigh_above_deg"] for s in samples)[:3])
        trunk = statistics.median(sorted((s.secondary for s in samples), reverse=True)[:3])
        if trunk >= SQUAT_BEND_TRUNK_DEG and above >= SQUAT_BEND_THIGH_DEG:
            return "You bent forward instead of sitting down. In a squat, keep your chest up and lower your hips."
        return None

    def _knees_in(self, width: Optional[float]) -> bool:
        """Knees inside the ankles, and closer together than when standing (a wide stance starts that way)."""
        if width is None or round(width * 100) >= round(SQUAT_KNEE_RATIO_MIN * 100):
            return False
        return self._knee_ratio_baseline is None or width < 0.92 * self._knee_ratio_baseline

    def _turned(self, feet_limit: float, span_limit: float) -> bool:
        if self._turn_baseline is not None:
            return abs(self._turn_baseline) > feet_limit
        return self._span_baseline is not None and self._span_baseline < span_limit

    def _tilt_limit(self) -> float:
        turned = self._turned(SQUAT_SQUARE_ON_FEET, SQUAT_SQUARE_ON_SPAN)
        return SQUAT_TILT_TURNED_MAX_DEG if turned else SQUAT_TILT_MAX_DEG

    def _step_descending_exercise(self, metrics: FrameMetrics, timestamp: float) -> None:
        p = metrics.primary_angle
        start_th, enter_th, target_th, _, _ = self._thresholds()

        if self.phase == "ready":
            if p >= start_th:
                self._stood_at = timestamp
            if p >= enter_th:
                self._seen_upright = True
                self._update_ready_baselines(metrics)
                self.last_cue = metrics.instant_issues[0] if metrics.instant_issues else "Ready — initiate controlled rep"
                self.last_status = "warn" if metrics.instant_issues else "good"
                return

            if self.exercise_id == "squat" and not self._seen_upright:
                # Filming began part-way down: half a rep cannot be judged fairly.
                self.last_cue = "Stand up tall, then start your squat"
                self.last_status = "warn"
                return

            if self.exercise_id == "squat" and not (
                self._feet_still() and self._hip_drop(metrics.extra) >= SQUAT_START_DROP
            ):
                self.last_cue = "Stand still, then start your squat"
                self.last_status = "good"
                return

            # Transition into active repetition
            self.phase = "in_rep"
            self._rep_samples = [
                RepFrameSample(
                    t=timestamp,
                    primary=p,
                    secondary=metrics.secondary_metric,
                    aux=metrics.auxiliary_angle,
                    view_mode=metrics.view_mode,
                    issues=list(metrics.instant_issues),
                    extra=dict(metrics.extra),
                )
            ]
            self._reached_working_zone = self.exercise_id != "squat" and p <= target_th
            self.last_cue = "Descending — control tempo to full target depth"
            self.last_status = "warn" if metrics.instant_issues else "good"
            return

        # Active rep
        self._rep_samples.append(
            RepFrameSample(
                t=timestamp,
                primary=p,
                secondary=metrics.secondary_metric,
                aux=metrics.auxiliary_angle,
                view_mode=metrics.view_mode,
                issues=list(metrics.instant_issues),
                extra=dict(metrics.extra),
            )
        )
        if self.exercise_id == "squat":
            limit = SQUAT_DEPTH_LIMIT_DEG if metrics.view_mode == "side" else SQUAT_FRONT_DEPTH_LIMIT_DEG
            deep = metrics.extra["thigh_above_deg"] <= limit
            self._reached_working_zone = self._reached_working_zone or deep
        elif p <= target_th:
            self._reached_working_zone = True

        if metrics.instant_issues:
            self.last_cue = metrics.instant_issues[0]
            self.last_status = "bad"
        elif self._reached_working_zone:
            self.last_cue = "Target depth hit — drive to full lockout"
            self.last_status = "good"
        else:
            self.last_cue = f"Go deeper (current {p:.0f} deg -> target <={target_th:.0f} deg)"
            self.last_status = "warn"

        rep_dur = timestamp - self._rep_samples[0].t
        if p >= start_th and rep_dur >= 0.35:
            self._evaluate_and_finalize_descending_rep(final_lockout_angle=p)

    def _step_ascending_exercise(self, metrics: FrameMetrics, timestamp: float) -> None:
        p = metrics.primary_angle
        wrist_overhead = metrics.extra.get("wrist_overhead", 0.0) > 0.5
        rack_th = 116.0
        press_enter = 124.0
        lockout_th = 162.0

        if self.phase == "returning":
            # The press is done and the hands are coming down. The rack position is judged at the
            # lowest point reached, not at the first frame that crosses rack_th.
            self._rack_min = min(self._rack_min, p)
            if self._rest_anchor - p > 3.0:  # still moving down
                self._rest_anchor = p
                self._rest_since = timestamp
            fully_down = self._rack_min <= 96.0  # full rack points: going lower cannot change the result
            turned_back_up = p >= self._rack_min + 12.0
            resting_low = self._rack_min <= 112.0 and timestamp - self._rest_since >= 0.6
            if fully_down or turned_back_up or resting_low:
                self._evaluate_and_finalize_ascending_rep(final_rack_angle=self._rack_min)
            else:
                self.last_cue = "Lower all the way to shoulder level"
                self.last_status = "good"
            return

        if self.phase == "ready":
            if not (wrist_overhead and p > press_enter):
                self._update_ready_baselines(metrics)
                self.last_cue = metrics.instant_issues[0] if metrics.instant_issues else "Rack position — press straight overhead"
                self.last_status = "warn" if metrics.instant_issues else "good"
                return

            self.phase = "in_rep"
            self._rep_samples = [
                RepFrameSample(
                    t=timestamp,
                    primary=p,
                    secondary=metrics.secondary_metric,
                    aux=metrics.auxiliary_angle,
                    view_mode=metrics.view_mode,
                    issues=list(metrics.instant_issues),
                    extra=dict(metrics.extra),
                )
            ]
            self._reached_working_zone = p >= lockout_th and metrics.extra.get("wrist_above_head", 0.0) > 0.5
            self.last_cue = "Pressing overhead — lock out elbows above ears"
            self.last_status = "warn" if metrics.instant_issues else "good"
            return

        self._rep_samples.append(
            RepFrameSample(
                t=timestamp,
                primary=p,
                secondary=metrics.secondary_metric,
                aux=metrics.auxiliary_angle,
                view_mode=metrics.view_mode,
                issues=list(metrics.instant_issues),
                extra=dict(metrics.extra),
            )
        )
        if wrist_overhead and p >= lockout_th and metrics.extra.get("wrist_above_head", 0.0) > 0.5:
            self._reached_working_zone = True

        if metrics.instant_issues:
            self.last_cue = metrics.instant_issues[0]
            self.last_status = "bad"
        elif self._reached_working_zone:
            self.last_cue = "Full overhead lockout! Lower under control to shoulders"
            self.last_status = "good"
        else:
            self.last_cue = f"Lock out higher overhead ({p:.0f} deg -> >=162 deg)"
            self.last_status = "warn"

        rep_dur = timestamp - self._rep_samples[0].t
        if p <= rack_th and rep_dur >= 0.35:
            # Rep samples stop here (tempo and lockout checks are unchanged); keep watching the low point.
            self.phase = "returning"
            self._rack_min = self._rest_anchor = p
            self._rest_since = timestamp
            if p <= 96.0:
                self._evaluate_and_finalize_ascending_rep(final_rack_angle=p)

    def finish_completed_rep(self) -> None:
        """Count a press that is already finished but still waiting for its lowest point."""
        if self.phase == "returning":
            self._evaluate_and_finalize_ascending_rep(final_rack_angle=self._rack_min)

    def finalize_pending_rep_at_eof(self) -> None:
        if self.phase == "returning":
            self.finish_completed_rep()
            return
        if self.phase != "in_rep" or len(self._rep_samples) < 4:
            return
        dur = self._rep_samples[-1].t - self._rep_samples[0].t
        if dur < 0.45:
            return

        primaries = [s.primary for s in self._rep_samples]
        last_p = primaries[-1]
        if self.exercise_id == "shoulder_press":
            max_p = max(primaries)
            if max_p >= 140.0 and (max_p - last_p) >= 15.0:
                self._evaluate_and_finalize_ascending_rep(final_rack_angle=last_p)
        else:
            _, enter_th, _, _, _ = self._thresholds()
            min_p = min(primaries)
            if (enter_th - min_p) >= 16.0 and (last_p - min_p) >= 18.0:
                self._evaluate_and_finalize_descending_rep(final_lockout_angle=last_p)

    def _collect_turnaround_faults(self, turnaround_samples: List[RepFrameSample]) -> List[str]:
        """Catch faults occurring at the critical bottom/apex window OR sustained across >= 3 rep frames."""
        turn_counts: Dict[str, int] = {}
        for s in turnaround_samples:
            for iss in s.issues:
                # Normalize dynamic degree numbers inside parentheses when grouping identical fault types
                base_key = iss.split(" (")[0]
                turn_counts[base_key] = turn_counts.get(base_key, 0) + 1

        all_counts: Dict[str, int] = {}
        latest_text: Dict[str, str] = {}
        for s in self._rep_samples:
            for iss in s.issues:
                base_key = iss.split(" (")[0]
                all_counts[base_key] = all_counts.get(base_key, 0) + 1
                latest_text[base_key] = iss

        min_turn_needed = 1 if len(turnaround_samples) <= 2 else 2
        detected_keys: List[str] = []
        for base_key, total_c in sorted(all_counts.items(), key=lambda item: item[1], reverse=True):
            if turn_counts.get(base_key, 0) >= min_turn_needed or total_c >= 3:
                detected_keys.append(base_key)

        return [latest_text[k] for k in detected_keys]

    def _finalize_squat_rep(self, final_lockout_angle: float) -> None:
        """Start at 100 and take off points for each fault this camera angle can show."""
        samples = self._rep_samples
        why = self._why_not_a_squat() if self._went_down() else None
        if why or not self._went_down():
            if why:
                self.not_counted.append({"at_sec": round(samples[0].t, 1), "reason": why})
            self._drop_movement()
            self._seen_upright = True
            if why:
                self.last_cue, self.last_status = f"Not counted: {why}", "bad"
            return
        # From standing to standing: a shallow dip is not "fast" just because it spends little time low
        dur = max(0.35, samples[-1].t - (samples[0].t if self._stood_at is None else self._stood_at))
        self._stood_at = samples[-1].t
        primaries = [sample.primary for sample in samples]
        min_p = min(primaries)
        max_p = max(max(primaries), self._pre_rep_best_extension, final_lockout_angle)
        bottom = [sample for sample in samples if sample.primary <= min_p + 14.0]
        view = Counter(sample.view_mode for sample in samples).most_common(1)[0][0]
        if view == "front" and self._turned(SQUAT_TOO_TURNED_FEET, SQUAT_TOO_TURNED_SPAN):
            view = "diagonal"
        faults: List[Dict[str, Any]] = []

        def fault(code: str, points: int, major: bool, text: str) -> None:
            faults.append({"code": code, "points": points, "major": major, "text": text})

        def deepest(key: str) -> float:  # middle of the three deepest frames, so one odd frame cannot decide
            return statistics.median(sorted(sample.extra[key] for sample in samples)[:3])

        def second_highest(values: List[float]) -> float:  # seen twice, not a single jump of a point
            return sorted(values)[-2] if len(values) > 1 else values[0]

        def depth_points(past_limit: float) -> int:
            if past_limit <= SQUAT_DEPTH_NEAR_DEG:
                return 25
            return min(60, 30 + int(round(past_limit - SQUAT_DEPTH_NEAR_DEG)))

        trunk = second_highest([sample.secondary for sample in bottom])
        if view == "side":
            above = deepest("thigh_above_deg")
            if round(above) > SQUAT_DEPTH_LIMIT_DEG:  # compared as it is shown
                fault("depth", depth_points(above - SQUAT_DEPTH_LIMIT_DEG), True,
                      f"Not deep enough: thighs {above:.0f}° above level (aim: level, {SQUAT_DEPTH_LIMIT_DEG:.0f}° at most)")
            over_shin = second_highest([sample.secondary - sample.extra["shin_angle"] for sample in bottom])
            if round(trunk) > SQUAT_TRUNK_MAX_DEG:
                fault("lean", 15, True,
                      f"Chest too far forward: back {trunk:.0f}° from upright (aim: {SQUAT_TRUNK_MAX_DEG:.0f}° or less)")
            elif round(over_shin) > SQUAT_TRUNK_OVER_SHIN_DEG:
                fault("lean", 15, True,
                      f"Chest dropping: back leans {over_shin:.0f}° more than your shins (aim: {SQUAT_TRUNK_OVER_SHIN_DEG:.0f}° or less)")
            heels = [sample.extra["heel_rise"] for sample in bottom if "heel_rise" in sample.extra]
            if self._heel_baseline is not None and len(heels) >= 3:
                self._feet_measured = True
                lift = statistics.median(heels) - self._heel_baseline
                if round(lift * 100) > round(SQUAT_HEEL_LIFT * 100):
                    fault("heel", 15, True,
                          f"Heels lifting: heel rose {lift:.0%} of your shin length (aim: {SQUAT_HEEL_LIFT:.0%} at most)")
        else:
            above = deepest("thigh_above_deg")
            if round(above) > SQUAT_FRONT_DEPTH_LIMIT_DEG:
                fault("depth", depth_points(above - SQUAT_FRONT_DEPTH_LIMIT_DEG), True,
                      f"Not deep enough: thighs about {above:.0f}° above level (aim from this angle: {SQUAT_FRONT_DEPTH_LIMIT_DEG:.0f}° at most)")

        if view == "front":
            widths = sorted(s.extra["valgus_ratio"] for s in samples if s.primary < 135.0 and "valgus_ratio" in s.extra)
            if len(widths) >= 2:
                worst, standing = widths[1], self._knee_ratio_baseline
                if self._knees_in(worst):
                    fault("knees_in", 20, True,
                          f"Knees moving inward: knee width {worst:.0%} of ankle width (aim: {SQUAT_KNEE_RATIO_MIN:.0%} or more)")
                elif standing and round((1.0 - worst / standing) * 100) > round(SQUAT_KNEE_NARROWING * 100):
                    fault("knees_in", 20, True,
                          f"Knees moving inward: {1.0 - worst / standing:.0%} narrower than standing (aim: {SQUAT_KNEE_NARROWING:.0%} at most)")
            tilts = []
            for key, part in (("hip_tilt_signed", "hips"), ("shoulder_tilt_signed", "shoulders")):
                values = [self._tilt_from_standing(sample.extra, key) for sample in bottom if key in sample.extra]
                if len(values) >= 3:
                    tilts.append((statistics.median(values), part))
            limit = self._tilt_limit()
            if tilts and round(max(tilts)[0]) > limit:
                tilt, part = max(tilts)
                fault("uneven", 10, False,
                      f"Leaning to one side: {part} {tilt:.0f}° more than when standing (aim: {limit:.0f}° or less)")

        stood = self._pre_rep_best_extension or final_lockout_angle
        if round(stood) < SQUAT_LOCKOUT_MIN_DEG:
            about = "" if view == "side" else "about "
            fault("lockout", 10, False,
                  f"Not standing fully before this rep: knees {about}{stood:.0f}° (aim: {SQUAT_LOCKOUT_MIN_DEG:.0f}° or more)")
        if round(dur, 1) < SQUAT_MIN_SECONDS:
            fault("rushed", 10, False, f"Too fast: {dur:.1f} s for the rep (aim: {SQUAT_MIN_SECONDS:.0f} s or more)")

        faults.sort(key=lambda item: item["points"], reverse=True)
        score = max(0, 100 - sum(item["points"] for item in faults))
        if any(item["major"] for item in faults) or score < SQUAT_PASS_SCORE:
            status = "fix"
        else:
            status = "good"
        self._judged_views[view] += 1
        self._record_completed_rep(
            min_p=min_p,
            max_p=max_p,
            peak_sec=trunk,
            dur=dur,
            status=status,
            rep_score=score,
            issues=[item["text"] for item in faults],
            breakdown={item["code"]: -item["points"] for item in faults},
            next_pre_extension=final_lockout_angle,
            faults=faults,
        )

    def _evaluate_and_finalize_descending_rep(self, final_lockout_angle: float) -> None:
        ex = self.exercise_id
        if ex == "squat":
            self._finalize_squat_rep(final_lockout_angle)
            return
        start_th, _, target_th, ideal_deg, shallow_msg = self._thresholds()

        samples = self._rep_samples
        dur = max(0.35, samples[-1].t - samples[0].t)
        primaries = [s.primary for s in samples]
        min_idx = int(np.argmin(primaries))
        min_p = primaries[min_idx]
        max_p = max(max(primaries), self._pre_rep_best_extension, final_lockout_angle)

        eccentric_dur = max(0.10, samples[min_idx].t - samples[0].t)
        concentric_dur = max(0.10, samples[-1].t - samples[min_idx].t)

        # Isolate critical bottom turnaround window (frames within +14 deg of deepest flexion)
        turnaround = [s for s in samples if s.primary <= (min_p + 14.0)] or [samples[min_idx]]
        issues = self._collect_turnaround_faults(turnaround)

        # 1. Strict Depth & Hip-Crease Verification (0 - 40 pts)
        if min_p > target_th:
            issues.insert(0, f"{shallow_msg} (reached {min_p:.0f} deg)")
            rom_pts = max(4.0, 40.0 - (min_p - target_th) * 1.65)
        else:
            # Inside valid target zone: full 40 at or deeper than ideal_deg; smooth 0-5 pt taper near upper threshold boundary
            margin_above_ideal = max(0.0, min_p - ideal_deg)
            band_width = max(target_th - ideal_deg, 1.0)
            rom_pts = max(35.0, 40.0 - (margin_above_ideal / band_width) * 5.0)

        # 2. Postural Alignment & Joint Stability at Turnaround Window (0 - 35 pts)
        if ex == "pushup":
            worst_plank = min(s.secondary for s in turnaround)
            peak_sec = worst_plank
            if worst_plank >= 166.0:
                align_pts = 35.0
            elif worst_plank >= 160.0:
                align_pts = 31.0 + (worst_plank - 160.0) * (4.0 / 6.0)
            else:
                align_pts = max(0.0, 28.0 - (160.0 - worst_plank) * 1.85)
        elif ex == "deadlift":
            peak_sec = max(s.secondary for s in turnaround)
            min_knee_turn = min(s.extra.get("knee_angle", 150.0) for s in turnaround)
            squat_pen = max(0.0, (116.0 - min_knee_turn) * 1.25)
            over_tilt_pen = max(0.0, (peak_sec - 68.0) * 1.8)
            align_pts = max(0.0, 35.0 - squat_pen - over_tilt_pen)
        elif ex == "lunge":
            peak_sec = max(s.secondary for s in turnaround)
            lean_pen = max(0.0, peak_sec - 10.0) * 0.55 if peak_sec <= 18.0 else (4.4 + (peak_sec - 18.0) * 2.1)
            fwd_knee = max(s.extra.get("knee_forward_ratio", 0.0) for s in turnaround)
            knee_pen = max(0.0, (fwd_knee - 0.34) * 55.0)
            align_pts = max(0.0, 35.0 - lean_pen - knee_pen)
        else:  # bicep_curl
            peak_sec = max(s.secondary for s in turnaround)
            max_rock = max(s.extra.get("torso_rock_deg", 0.0) for s in samples)
            swing_pen = max(0.0, peak_sec - 11.0) * 0.50 if peak_sec <= 22.0 else (5.5 + (peak_sec - 22.0) * 2.0)
            rock_pen = max(0.0, max_rock - 3.5) * 1.65
            align_pts = max(0.0, 35.0 - swing_pen - rock_pen)

        # 3. Lockout Completeness (0 - 12 pts)
        lockout_target = 152.0 if ex == "bicep_curl" else (163.0 if ex == "deadlift" else 158.0)
        start_ext = self._pre_rep_best_extension if self._pre_rep_best_extension > 0 else final_lockout_angle
        worst_ext = min(start_ext, final_lockout_angle)
        if worst_ext < (lockout_target - 8.0):
            issues.append(f"Incomplete lockout extension ({worst_ext:.0f} deg < {lockout_target:.0f} deg)")
            lockout_pts = max(2.0, 12.0 - (lockout_target - worst_ext) * 0.75)
        else:
            lockout_pts = max(8.0, 12.0 - max(0.0, lockout_target - worst_ext) * 0.45)

        # 4. Tempo & Eccentric Control (0 - 13 pts) — isometric-pause safe
        min_rep_dur = 0.85 if ex == "bicep_curl" else 0.95
        if dur < min_rep_dur:
            issues.append(f"Rushed uncontrolled bounce ({dur:.2f}s) — use a 1.5-3s controlled tempo")
            tempo_pts = max(2.0, 10.0 * (dur / min_rep_dur))
        elif 1.55 <= dur <= 4.5:
            tempo_pts = 13.0
        elif dur < 1.55:
            tempo_pts = 9.5 + ((dur - min_rep_dur) / max(1.55 - min_rep_dur, 0.1)) * 3.5
        else:
            tempo_pts = 11.5

        # Explicit fault penalty cap: any rep with a real detected biomechanical fault CANNOT score >= 80%!
        raw_total = rom_pts + align_pts + lockout_pts + tempo_pts
        if issues:
            fault_deduction = 11.0 + 7.0 * (len(issues) - 1)
            raw_total = min(75.0, raw_total - fault_deduction)

        rep_score = int(max(12, min(99, round(raw_total))))
        breakdown = {
            "rom": int(round(rom_pts)),
            "alignment": int(round(align_pts)),
            "lockout": int(round(lockout_pts)),
            "tempo": int(round(tempo_pts)),
        }
        self._record_completed_rep(
            min_p=min_p,
            max_p=max_p,
            peak_sec=peak_sec,
            dur=dur,
            status="good" if not issues and rep_score >= 82 else "fix",
            rep_score=rep_score,
            issues=issues,
            breakdown=breakdown,
            next_pre_extension=final_lockout_angle,
        )

    def _evaluate_and_finalize_ascending_rep(self, final_rack_angle: float) -> None:
        samples = self._rep_samples
        dur = max(0.35, samples[-1].t - samples[0].t)
        primaries = [s.primary for s in samples]
        max_idx = int(np.argmax(primaries))
        max_p = primaries[max_idx]
        min_p = min(min(primaries), self._pre_rep_best_extension or final_rack_angle, final_rack_angle)

        concentric_dur = max(0.10, samples[max_idx].t - samples[0].t)
        eccentric_dur = max(0.10, samples[-1].t - samples[max_idx].t)

        turnaround = [s for s in samples if s.primary >= (max_p - 14.0)] or [samples[max_idx]]
        issues = self._collect_turnaround_faults(turnaround)

        # 1. Overhead Lockout ROM (0 - 40 pts)
        wrist_high = any(s.extra.get("wrist_above_head", 0.0) > 0.5 for s in turnaround)
        if max_p < 162.0 or not wrist_high:
            issues.insert(0, f"Incomplete overhead lockout ({max_p:.0f} deg — extend >=162 deg above head)")
            rom_pts = max(6.0, 40.0 - max(0.0, 162.0 - max_p) * 1.6 - (0.0 if wrist_high else 10.0))
        else:
            dist_from_ideal = max(0.0, 172.0 - max_p)
            rom_pts = max(34.0, 40.0 - dist_from_ideal * 0.45)

        # 2. Lumbar Arch & Bilateral Symmetry (0 - 35 pts)
        peak_arch = max(s.extra.get("arch_deg", 0.0) for s in turnaround)
        max_shift = max(s.extra.get("arch_shift_deg", 0.0) for s in turnaround)
        max_asym = max(s.extra.get("arm_asymmetry_deg", 0.0) for s in turnaround)
        arch_pen = max(0.0, peak_arch - 7.0) * 0.65 if peak_arch <= 14.5 else (4.9 + (peak_arch - 14.5) * 2.1)
        shift_pen = max(0.0, max_shift - 4.0) * 1.3
        asym_pen = max(0.0, max_asym - 6.0) * 0.9
        align_pts = max(0.0, 35.0 - arch_pen - shift_pen - asym_pen)

        # 3. Rack Depth Return (0 - 12 pts)
        worst_rack = max(self._pre_rep_best_extension or final_rack_angle, final_rack_angle)
        if worst_rack > 112.0:
            issues.append(f"Shallow bottom rack return ({worst_rack:.0f} deg — lower hands to shoulder level <=108 deg)")
            rack_pts = max(3.0, 12.0 - (worst_rack - 108.0) * 0.65)
        else:
            rack_pts = max(9.0, 12.0 - max(0.0, worst_rack - 96.0) * 0.2)

        # 4. Tempo & Lowering Control (0 - 13 pts) — isometric-pause safe
        if dur < 0.90:
            issues.append(f"Rushed press tempo ({dur:.2f}s) — control the eccentric lowering")
            tempo_pts = max(3.0, 9.5 * (dur / 0.90))
        elif 1.5 <= dur <= 4.5:
            tempo_pts = 13.0
        elif dur < 1.5:
            tempo_pts = 9.5 + ((dur - 0.90) / 0.60) * 3.5
        else:
            tempo_pts = 11.5

        raw_total = rom_pts + align_pts + rack_pts + tempo_pts
        if issues:
            fault_deduction = 11.0 + 7.0 * (len(issues) - 1)
            raw_total = min(75.0, raw_total - fault_deduction)

        rep_score = int(max(12, min(99, round(raw_total))))
        breakdown = {
            "rom": int(round(rom_pts)),
            "alignment": int(round(align_pts)),
            "lockout": int(round(rack_pts)),
            "tempo": int(round(tempo_pts)),
        }
        self._record_completed_rep(
            min_p=min_p,
            max_p=max_p,
            peak_sec=peak_arch,
            dur=dur,
            status="good" if not issues and rep_score >= 82 else "fix",
            rep_score=rep_score,
            issues=issues,
            breakdown=breakdown,
            next_pre_extension=final_rack_angle,
        )

    def _record_completed_rep(
        self,
        min_p: float,
        max_p: float,
        peak_sec: float,
        dur: float,
        status: str,
        rep_score: int,
        issues: List[str],
        breakdown: Dict[str, int],
        next_pre_extension: float,
        faults: Optional[List[Dict[str, Any]]] = None,
    ) -> None:
        rep_no = len(self.reps) + 1
        shown = f" ({rep_score}%)"

        if status == "good":
            self.correct_reps += 1
            feedback = f"Rep {rep_no}{shown}: {issues[0] if issues else 'Strong depth, alignment, lockout, and tempo.'}"
            self.last_cue = f"Rep {rep_no} CLEAN{shown}"
            self.last_status = "good"
        else:
            self.incorrect_reps += 1
            if not issues:
                issues = ["Sub-optimal joint alignment or brisk tempo — tighten control"]
            feedback = f"Rep {rep_no}{shown}: {issues[0]}"
            self.last_cue = f"Rep {rep_no} FIX{shown}: {issues[0]}"
            self.last_status = "bad" if rep_score < 65 else "warn"

        self.reps.append(
            RepRecord(
                rep_number=rep_no,
                status=status,
                rep_score=rep_score,
                faults=faults or [],
                min_primary_angle=min_p,
                max_primary_angle=max_p,
                peak_secondary_metric=peak_sec,
                duration_sec=dur,
                issues=issues,
                feedback=feedback,
                score_breakdown=breakdown,
            )
        )
        self.phase = "ready"
        self._rep_samples = []
        self._reached_working_zone = False
        self._pre_rep_best_extension = next_pre_extension

    def _annotate_frame(self, canvas: np.ndarray, pose: PoseDetection, metrics: FrameMetrics) -> None:
        draw_pose_skeleton(canvas, pose, highlight_status=self.last_status)
        accent = (
            COLOR_GOOD
            if self.last_status == "good"
            else (COLOR_WARN if self.last_status == "warn" else COLOR_BAD)
        )

        score = self.form_score()
        form = "--" if score is None else f"{score}%"
        headline = f"GOOD: {self.correct_reps}  |  FIX: {self.incorrect_reps}  |  FORM: {form}"
        draw_hud_label(
            canvas,
            headline,
            (16, 40),
            accent_bgr=COLOR_GOOD if self.incorrect_reps == 0 and self.correct_reps > 0 else COLOR_WARN,
            font_scale=0.56,
        )
        friendly_hud_cue = humanize_coaching_text(self.last_cue)
        draw_hud_label(canvas, friendly_hud_cue[:58], (16, 82), accent_bgr=accent, font_scale=0.51)

        if metrics.joint_focus:
            draw_hud_label(
                canvas,
                f"{self.meta['primary_metric_label']}: {metrics.primary_angle:.0f} deg",
                (metrics.joint_focus[0] + 14, metrics.joint_focus[1]),
                accent_bgr=accent,
                font_scale=0.50,
            )

    def form_score(self) -> Optional[int]:
        """Average of the reps that could be scored; None until there is one."""
        scores = [r.rep_score for r in self.reps]
        return int(round(sum(scores) / len(scores))) if scores else None

    def issue_summary(self) -> List[Dict[str, Any]]:
        counts: Dict[str, int] = {}
        texts: Dict[str, str] = {}
        for r in self.reps:
            for index, iss in enumerate(r.issues):
                key = r.faults[index]["code"] if r.faults else iss  # the same fault with another number
                counts[key] = counts.get(key, 0) + 1
                texts.setdefault(key, iss)
        return [
            {
                "issue": texts[k],
                "plain_issue": humanize_coaching_text(texts[k]),
                "occurrences": v,
            }
            for k, v in sorted(counts.items(), key=lambda item: item[1], reverse=True)
        ]

    def snapshot(self, metrics: Optional[FrameMetrics]) -> Dict[str, Any]:
        return {
            "exercise_id": self.exercise_id,
            "exercise_name": self.meta["name"],
            "full_exercise_name": self.meta.get("full_name", self.meta["name"]),
            "phase": self.phase,
            "correct_reps": self.correct_reps,
            "incorrect_reps": self.incorrect_reps,
            "total_reps": self.total_reps_count(),
            "form_score": self.form_score(),
            "cue": self.last_cue,
            "plain_cue": humanize_coaching_text(self.last_cue),
            "status": self.last_status,
            "primary_metric_label": self.meta["primary_metric_label"],
            "secondary_metric_label": self.meta["secondary_metric_label"],
            "primary_angle": round(metrics.primary_angle, 1) if metrics else None,
            "secondary_metric": round(metrics.secondary_metric, 1) if metrics else None,
            "view_mode": metrics.view_mode if metrics else None,
            "reps": [r.to_dict() for r in self.reps],
            "top_issues": self.issue_summary(),
            "not_counted": self.not_counted,
            **camera_report(
                self.exercise_id,
                self.camera_view(),
                unmeasured=("Heels staying down",) if self.reps and not self._feet_measured else (),
                rep_views=tuple(self._judged_views),
            ),
        }


def analyze_workout_video(
    video_path: Path,
    output_dir: Path,
    exercise_id: str,
    max_process_fps: float = 12.0,
    progress: Optional[Callable[[str, Optional[float], float], None]] = None,
) -> Dict[str, Any]:
    """Process the whole uploaded video with RTMPose, write browser-playable H.264 MP4, and return summary.

    progress(stage, fraction, seconds_done) is called while working; fraction is None when the
    file does not say how many frames it has (common for browser-recorded WebM).
    """
    follow = PersonFollower(RTMPoseDetector.instance())
    session = ExerciseFormSession(exercise_id)

    cap = cv2.VideoCapture(str(video_path))
    if not cap.isOpened():
        raise ValueError("Unable to open uploaded video file.")

    src_fps = cap.get(cv2.CAP_PROP_FPS)
    if not src_fps or src_fps <= 1.0 or src_fps > 120.0:
        src_fps = 24.0
    frame_step = max(1, int(round(src_fps / max_process_fps)))
    out_fps = src_fps / float(frame_step)
    total_frames = cap.get(cv2.CAP_PROP_FRAME_COUNT)
    total_frames = int(total_frames) if 0 < total_frames < 10_000_000 else 0

    raw_out_name = f"raw_{uuid.uuid4().hex[:10]}.mp4"
    final_out_name = f"exercise_{exercise_id}_{uuid.uuid4().hex[:10]}.mp4"
    raw_out_path = output_dir / raw_out_name
    final_out_path = output_dir / final_out_name

    writer: Optional[cv2.VideoWriter] = None
    frame_idx = 0
    processed_count = 0
    detected_frames = 0
    started = time.perf_counter()

    try:
        # No frame limit: the video is read to its end.
        while True:
            if frame_idx % frame_step != 0:
                if not cap.grab():  # a skipped frame is not turned into a picture
                    break
                frame_idx += 1
                continue
            ok, frame = cap.read()
            if not ok or frame is None:
                break

            h, w = frame.shape[:2]
            if max(w, h) > 960:
                scale = 960.0 / float(max(w, h))
                new_w = int(w * scale) // 2 * 2
                new_h = int(h * scale) // 2 * 2
                frame = cv2.resize(frame, (new_w, new_h), interpolation=cv2.INTER_AREA)
            else:
                new_w = w // 2 * 2
                new_h = h // 2 * 2
                if new_w != w or new_h != h:
                    frame = cv2.resize(frame, (new_w, new_h), interpolation=cv2.INTER_AREA)

            if writer is None:
                fourcc = cv2.VideoWriter_fourcc(*"mp4v")
                writer = cv2.VideoWriter(str(raw_out_path), fourcc, out_fps, (frame.shape[1], frame.shape[0]))

            timestamp = frame_idx / float(src_fps)
            pose = follow(frame)
            if pose.person_detected:
                detected_frames += 1
            session.step(pose, timestamp=timestamp, canvas=frame)
            writer.write(frame)

            processed_count += 1
            frame_idx += 1
            if progress and processed_count % 6 == 0:
                fraction = min(1.0, frame_idx / total_frames) if total_frames else None
                progress("analyzing", fraction, timestamp)
    except BaseException:
        if writer is not None:
            writer.release()
            writer = None
        raw_out_path.unlink(missing_ok=True)
        raise
    finally:
        cap.release()
        if writer is not None:
            writer.release()

    if processed_count == 0:
        raise ValueError("Uploaded video contained no readable frames.")

    logger.info(
        "Analyzed %d frames of a %.0f s video in %.1f s (searched for the person %d times).",
        processed_count, frame_idx / float(src_fps), time.perf_counter() - started, follow.searches,
    )
    session.finalize_pending_rep_at_eof()
    if session.total_reps_count() == 0 and session.not_counted:
        session.last_cue, session.last_status = "That was not a squat, so it was not counted", "bad"
    elif session.total_reps_count() == 0:
        session.last_cue = (
            "No full rep was found. Stand tall with your whole body in the picture, do the rep, then return to the start"
        )

    duration_sec = frame_idx / float(src_fps)
    if progress:
        progress("converting", None, duration_sec)
    transcoded = _transcode_h264(raw_out_path, final_out_path, timeout=max(120.0, duration_sec * 2))
    if raw_out_path.exists() and transcoded:
        raw_out_path.unlink(missing_ok=True)
    elif raw_out_path.exists() and not transcoded:
        raw_out_path.replace(final_out_path)

    snap = session.snapshot(metrics=None)
    snap["processed_frames"] = processed_count
    snap["detected_frames"] = detected_frames
    snap["duration_sec"] = round(duration_sec, 1)
    snap["timeline"] = session.timeline
    snap["annotated_video_filename"] = final_out_path.name
    # Never cut a video short without saying so (e.g. a damaged file that stops decoding half way).
    snap["warnings"] = []
    if total_frames and frame_idx < total_frames * 0.9:
        snap["warnings"].append(
            f"Only the first {duration_sec:.0f} of about {total_frames / src_fps:.0f} seconds could be read. "
            "The file may be damaged."
        )
    return snap


def _transcode_h264(src_path: Path, dst_path: Path, timeout: float = 120.0) -> bool:
    try:
        cmd = [
            "ffmpeg",
            "-y",
            "-i",
            str(src_path),
            "-vcodec",
            "libx264",
            "-preset",
            "veryfast",
            "-pix_fmt",
            "yuv420p",
            "-movflags",
            "+faststart",
            str(dst_path),
        ]
        res = subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=timeout, check=False)
        return res.returncode == 0 and dst_path.exists() and dst_path.stat().st_size > 0
    except Exception:
        return False

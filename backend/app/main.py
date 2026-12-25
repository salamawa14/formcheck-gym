"""FastAPI application serving RTMPose 6-exercise form analysis, live sessions, multi-view posture check, Gemini AI, and PDF reports."""

from __future__ import annotations

import asyncio
import base64
from contextlib import asynccontextmanager
import json
from pathlib import Path
import threading
import time
from typing import Any, Dict, Optional
import uuid

import cv2
import logging

from fastapi import Depends, FastAPI, File, Form, HTTPException, Query, Request, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.auth import (
    consume_password_reset_token,
    create_access_token,
    create_password_reset_token,
    get_current_user,
    hash_password,
    resolve_user_from_token,
    verify_password,
)
from app import jobs
from app.training import TrainingData, load_training, save_training
from app.config import DEFAULT_JWT_SECRET, OUTPUTS_DIR, REPORTS_DIR, UPLOADS_DIR, ensure_storage_dirs, settings
from app.database import (
    NO_SCORE,
    get_db,
    init_db,
    PostureRecord,
    SessionLocal,
    User,
    utc_iso,
    WorkoutRecord,
)
from app.mailer import send_password_reset
from app.exercise_analyzer import EXERCISE_CATALOG, ExerciseFormSession
from app.gemini_coach import (
    ask_ai_coach,
    check_api_key,
    clean_api_key,
    describe_gemini_key,
    looks_like_api_key,
    generate_posture_coaching,
    generate_workout_coaching,
)
from app.pdf_reporter import build_posture_pdf, build_workout_pdf
from app.model_files import ModelDownloadError
from app.pose_engine import RTMPoseDetector, decode_image_bytes
from app.posture_analyzer import run_multiview_posture_check
from app.user_keys import get_user_gemini_key, set_user_gemini_key

# The app's own messages, so the terminal shows what the server is busy with
_app_log = logging.getLogger("app")
if not _app_log.handlers:
    _handler = logging.StreamHandler()
    _handler.setFormatter(logging.Formatter("%(levelname)s:     %(message)s"))
    _app_log.addHandler(_handler)
    _app_log.setLevel(logging.INFO)

logger = logging.getLogger(__name__)


MAX_UPLOAD_BYTES = 150 * 1024 * 1024

# Active in-memory live webcam/phone sessions keyed by session_uuid
LIVE_SESSIONS: Dict[str, Dict[str, Any]] = {}


CONSENT_REQUIRED = "Please agree to the privacy notice before uploading."


async def _delete_old_videos_every_hour() -> None:
    while True:
        try:
            await run_in_threadpool(jobs.purge_expired_videos)
        except Exception:
            logger.exception("Could not delete old videos")
        await asyncio.sleep(3600)


def _prepare_pose_model() -> None:
    """Fetches the pose model as the site starts, so the first video does not wait for it."""
    try:
        RTMPoseDetector.instance().prepare()
        logger.info("The AI model is ready.")
    except ModelDownloadError:
        logger.warning("The AI model is not downloaded yet. It will be tried again at the first video.")
    except Exception:
        logger.exception("The AI model could not be loaded. It will be tried again at the first video.")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    ensure_storage_dirs()
    init_db()
    jobs.remove_leftover_files()
    if settings.preload_pose_model:
        threading.Thread(target=_prepare_pose_model, name="pose-model", daemon=True).start()
    cleanup = asyncio.create_task(_delete_old_videos_every_hour())
    yield
    cleanup.cancel()


app = FastAPI(
    title="FormCheck AI API",
    version="1.0.0",
    description="RTMPose (MMPose ONNX) + OpenCV + Gemini Multimodal Exercise Form & Posture Coach",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    # Auth uses Bearer tokens (not cookies), so credentials are not needed for CORS.
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

if settings.jwt_secret_key == DEFAULT_JWT_SECRET:
    logger.warning("JWT_SECRET_KEY is the development default. Set a long random value in .env before deploying.")


# ----------------------- Pydantic Schemas -----------------------


class RegisterRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=120)
    email: str = Field(..., min_length=5, max_length=190)
    password: str = Field(..., min_length=6, max_length=128)
    fitness_goal: str = Field(default="Athletic Strength & Clean Form", max_length=120)


class LoginRequest(BaseModel):
    email: str
    password: str


class LiveStartRequest(BaseModel):
    exercise_id: str


class LiveFrameRequest(BaseModel):
    session_id: str
    frame_base64: str
    timestamp: Optional[float] = None


class LiveFinishRequest(BaseModel):
    session_id: str


class CoachQuestionRequest(BaseModel):
    question: str = Field(..., min_length=2, max_length=600)
    record_type: str = Field(default="workout")  # workout | posture
    record_id: int


class GeminiKeyUpdateRequest(BaseModel):
    api_key: str = Field(default="", max_length=300)


class ForgotPasswordRequest(BaseModel):
    email: str = Field(..., min_length=5, max_length=190)


class ResetPasswordRequest(BaseModel):
    token: str = Field(..., min_length=20, max_length=200)
    new_password: str = Field(..., min_length=6, max_length=128)


def _serialize_user(user: User) -> Dict[str, Any]:
    return {
        "id": user.id,
        "full_name": user.full_name,
        "email": user.email,
        "fitness_goal": user.fitness_goal,
        "created_at": utc_iso(user.created_at),
    }


# ----------------------- System & Auth Routes -----------------------


@app.get("/api/health")
def health_check():
    return {
        "status": "ok",
        "engine": "RTMPose (ONNX Runtime)",
        "rtmpose_mode": settings.rtmpose_mode,
        "supported_exercises": len(EXERCISE_CATALOG),
        "ai_coach_enabled": settings.ai_coach_enabled,
        "video_retention_days": settings.video_retention_days,
    }


@app.get("/api/settings/gemini")
def read_gemini_settings(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Returns only this user's key status (masked). The key itself is never sent back."""
    return describe_gemini_key(get_user_gemini_key(db, user.id))


@app.put("/api/settings/gemini")
def update_gemini_settings(
    req: GeminiKeyUpdateRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    key = clean_api_key(req.api_key)
    checked = None
    if key:
        if not looks_like_api_key(key):
            raise HTTPException(
                status_code=422,
                detail="That is not a whole key. Copy it again from aistudio.google.com/apikey and paste all of it.",
            )
        checked = check_api_key(key)
        if checked["status"] == "refused":
            raise HTTPException(status_code=422, detail=f"Google did not accept this key: {checked['reason']}")
    set_user_gemini_key(db, user.id, key or None)
    status = describe_gemini_key(get_user_gemini_key(db, user.id))
    if checked:
        status["check"] = checked["status"]
    return status


@app.delete("/api/settings/gemini")
def delete_gemini_settings(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    set_user_gemini_key(db, user.id, None)
    return describe_gemini_key(None)


@app.post("/api/auth/register")
def register_account(req: RegisterRequest, db: Session = Depends(get_db)):
    normalized_email = req.email.strip().lower()
    existing = db.query(User).filter(User.email == normalized_email).first()
    if existing:
        raise HTTPException(status_code=409, detail="An account with this email already exists.")
    user = User(
        full_name=req.full_name.strip(),
        email=normalized_email,
        password_hash=hash_password(req.password),
        fitness_goal=req.fitness_goal.strip() or "Athletic Strength & Clean Form",
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    token = create_access_token(user.id, user.email)
    return {"access_token": token, "token_type": "bearer", "user": _serialize_user(user)}


@app.post("/api/auth/login")
def login_account(req: LoginRequest, db: Session = Depends(get_db)):
    normalized_email = req.email.strip().lower()
    user = db.query(User).filter(User.email == normalized_email).first()
    if not user or not verify_password(req.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid email or password.")
    token = create_access_token(user.id, user.email)
    return {"access_token": token, "token_type": "bearer", "user": _serialize_user(user)}


_GENERIC_RESET_MESSAGE = "If an account exists for this email, a reset link has been sent."


@app.post("/api/auth/forgot-password")
def forgot_password(req: ForgotPasswordRequest, db: Session = Depends(get_db)):
    normalized_email = req.email.strip().lower()
    user = db.query(User).filter(User.email == normalized_email).first()
    if user is not None:
        raw = create_password_reset_token(db, user)
        link = f"{settings.public_app_url.rstrip('/')}/?reset_token={raw}"
        send_password_reset(user.email, link)
    # Same answer whether or not the account exists, so emails cannot be probed.
    return {"message": _GENERIC_RESET_MESSAGE}


@app.post("/api/auth/reset-password")
def reset_password(req: ResetPasswordRequest, db: Session = Depends(get_db)):
    user = consume_password_reset_token(db, req.token.strip())
    if user is None:
        raise HTTPException(status_code=400, detail="This reset link is invalid or has expired. Please request a new one.")
    user.password_hash = hash_password(req.new_password)
    db.commit()
    return {"message": "Password updated. You can sign in now."}


@app.get("/api/auth/me")
def current_profile(user: User = Depends(get_current_user)):
    return {"user": _serialize_user(user)}


# ----------------------- Exercise library: favourites, plan, weight log -----------------------


@app.get("/api/training")
def get_training(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return load_training(db, user.id)


@app.put("/api/training")
def put_training(payload: TrainingData, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return save_training(db, user.id, payload)


# ----------------------- 6-Exercise Form Analyzer Routes -----------------------


@app.get("/api/exercises")
def list_exercises():
    return {"exercises": list(EXERCISE_CATALOG.values())}


@app.post("/api/exercises/analyze-video", status_code=202)
async def analyze_uploaded_exercise_video(
    exercise_id: str = Form(...),
    video: UploadFile = File(...),
    consent: bool = Form(False),
    user: User = Depends(get_current_user),
):
    """Saves the upload and answers at once with a job number; the analysis runs in the background."""
    if not consent:
        raise HTTPException(status_code=400, detail=CONSENT_REQUIRED)
    if exercise_id not in EXERCISE_CATALOG:
        raise HTTPException(status_code=400, detail=f"Unknown exercise '{exercise_id}'.")
    try:
        job_id = jobs.create_job(user.id, exercise_id)
    except jobs.JobAlreadyRunning as exc:
        raise HTTPException(status_code=409, detail="Your previous video is still being analyzed.") from exc

    suffix = Path(video.filename or "workout.mp4").suffix or ".mp4"
    upload_path = UPLOADS_DIR / f"upload_{uuid.uuid4().hex[:12]}{suffix}"
    accepted = False
    try:
        size = 0
        with upload_path.open("wb") as out:
            while chunk := await video.read(1024 * 1024):
                size += len(chunk)
                if size > MAX_UPLOAD_BYTES:
                    raise HTTPException(status_code=413, detail="Video is too large. Please upload a file under 150 MB.")
                out.write(chunk)
        if size == 0:
            raise HTTPException(status_code=400, detail="Uploaded video file is empty.")
        jobs.submit(job_id, upload_path)
        accepted = True
    finally:
        if not accepted:
            upload_path.unlink(missing_ok=True)
            jobs.discard_job(job_id)

    return jobs.get_job(job_id, user.id)


@app.get("/api/exercises/jobs/active")
def read_active_job(user: User = Depends(get_current_user)):
    return {"job": jobs.get_active_job(user.id)}


@app.get("/api/exercises/jobs/{job_id}")
def read_job(job_id: str, user: User = Depends(get_current_user)):
    job = jobs.get_job(job_id, user.id)
    if job is None:
        raise HTTPException(status_code=404, detail="Analysis job not found.")
    return job


@app.post("/api/exercises/live/start")
def start_live_exercise_session(req: LiveStartRequest, user: User = Depends(get_current_user)):
    if req.exercise_id not in EXERCISE_CATALOG:
        raise HTTPException(status_code=400, detail=f"Unknown exercise '{req.exercise_id}'.")

    # Purge stale sessions older than 1 hour
    now = time.time()
    stale = [sid for sid, obj in LIVE_SESSIONS.items() if now - obj["started_at"] > 3600]
    for sid in stale:
        LIVE_SESSIONS.pop(sid, None)

    session_id = uuid.uuid4().hex
    LIVE_SESSIONS[session_id] = {
        "user_id": user.id,
        "started_at": now,
        "tracker": ExerciseFormSession(req.exercise_id),
    }
    return {
        "session_id": session_id,
        "exercise": EXERCISE_CATALOG[req.exercise_id],
    }


def _process_live_frame_payload(entry: Dict[str, Any], frame_base64: str, timestamp: Optional[float]) -> Dict[str, Any]:
    encoded = frame_base64 or ""
    if "," in encoded:
        encoded = encoded.split(",", 1)[1]
    img_bytes = base64.b64decode(encoded)
    frame_bgr = decode_image_bytes(img_bytes, max_dim=720)

    detector = RTMPoseDetector.instance()
    pose = detector.detect(frame_bgr)
    ts = timestamp if timestamp is not None else (time.time() - entry["started_at"])

    tracker: ExerciseFormSession = entry["tracker"]
    snap = tracker.step(pose, timestamp=float(ts), canvas=frame_bgr)

    ok, buf = cv2.imencode(".jpg", frame_bgr, [int(cv2.IMWRITE_JPEG_QUALITY), 78])
    if ok:
        snap["annotated_frame_base64"] = "data:image/jpeg;base64," + base64.b64encode(buf.tobytes()).decode("ascii")
    snap["person_detected"] = pose.person_detected
    return snap


@app.post("/api/exercises/live/frame")
def process_live_exercise_frame(req: LiveFrameRequest, user: User = Depends(get_current_user)):
    entry = LIVE_SESSIONS.get(req.session_id)
    if not entry or entry["user_id"] != user.id:
        raise HTTPException(status_code=404, detail="Live exercise session not found or expired.")

    try:
        return _process_live_frame_payload(entry, req.frame_base64, req.timestamp)
    except ModelDownloadError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Invalid camera frame image data.") from exc


@app.websocket("/api/ws/live")
async def live_exercise_websocket(websocket: WebSocket, token: str = ""):
    await websocket.accept()
    with SessionLocal() as db:
        user = resolve_user_from_token(token, db)
    if user is None:
        await websocket.send_json({"type": "error", "detail": "Authentication required."})
        await websocket.close(code=4401)
        return

    try:
        while True:
            msg = await websocket.receive_json()
            msg_type = msg.get("type")
            if msg_type == "start":
                ex_id = msg.get("exercise_id", "squat")
                if ex_id not in EXERCISE_CATALOG:
                    await websocket.send_json({"type": "error", "detail": f"Unknown exercise '{ex_id}'."})
                    continue
                session_id = uuid.uuid4().hex
                LIVE_SESSIONS[session_id] = {
                    "user_id": user.id,
                    "started_at": time.time(),
                    "tracker": ExerciseFormSession(ex_id),
                }
                await websocket.send_json(
                    {"type": "started", "session_id": session_id, "exercise": EXERCISE_CATALOG[ex_id]}
                )
            elif msg_type == "frame":
                sid = msg.get("session_id", "")
                entry = LIVE_SESSIONS.get(sid)
                if not entry or entry["user_id"] != user.id:
                    await websocket.send_json({"type": "error", "detail": "Live session expired."})
                    continue
                try:
                    snap = await run_in_threadpool(
                        _process_live_frame_payload, entry, msg.get("frame_base64", ""), msg.get("timestamp")
                    )
                    snap["type"] = "telemetry"
                    await websocket.send_json(snap)
                except ModelDownloadError as exc:
                    await websocket.send_json({"type": "error", "detail": str(exc)})
                except Exception:
                    await websocket.send_json({"type": "error", "detail": "Frame decode error."})
            elif msg_type == "ping":
                await websocket.send_json({"type": "pong"})
    except WebSocketDisconnect:
        return


@app.post("/api/exercises/live/finish")
async def finish_live_exercise_session(
    req: LiveFinishRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    entry = LIVE_SESSIONS.pop(req.session_id, None)
    if not entry or entry["user_id"] != user.id:
        raise HTTPException(status_code=404, detail="Live exercise session not found.")

    tracker: ExerciseFormSession = entry["tracker"]
    tracker.finish_completed_rep()
    result = tracker.snapshot(metrics=None)
    result["timeline"] = tracker.timeline
    result["duration_sec"] = round(time.time() - entry["started_at"], 1)

    coaching = await generate_workout_coaching(result, api_key_override=get_user_gemini_key(db, user.id))
    result["ai_coaching"] = coaching

    rec = WorkoutRecord(
        user_id=user.id,
        exercise_id=tracker.exercise_id,
        exercise_name=result["exercise_name"],
        source_mode="live",
        correct_reps=result["correct_reps"],
        incorrect_reps=result["incorrect_reps"],
        total_reps=result["total_reps"],
        form_score=NO_SCORE if result["form_score"] is None else result["form_score"],
        annotated_video=None,
        payload_json=json.dumps(result),
        ai_coach_summary=coaching["text"],
    )
    db.add(rec)
    db.commit()
    db.refresh(rec)

    result["record_id"] = rec.id
    result["created_at"] = utc_iso(rec.created_at)
    return result


# ----------------------- Multi-View Body Posture Check Routes -----------------------


@app.post("/api/posture/analyze")
async def analyze_body_posture(
    front_image: UploadFile = File(...),
    side_image: UploadFile = File(...),
    back_image: Optional[UploadFile] = File(default=None),
    consent: bool = Form(False),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not consent:
        raise HTTPException(status_code=400, detail=CONSENT_REQUIRED)
    front_bytes = await front_image.read()
    side_bytes = await side_image.read()
    back_bytes = await back_image.read() if back_image is not None else None

    if not front_bytes or not side_bytes:
        raise HTTPException(status_code=400, detail="Both Front View and Side View photos are required.")

    try:
        assessment = await run_in_threadpool(
            run_multiview_posture_check, front_bytes, side_bytes, back_bytes, OUTPUTS_DIR
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    annotated_paths = []
    for v_key, v_data in assessment["views"].items():
        img_name = v_data["annotated_image"]
        v_data["annotated_url"] = f"/api/media/{img_name}"
        annotated_paths.append(OUTPUTS_DIR / img_name)

    coaching = await generate_posture_coaching(
        assessment, annotated_paths, api_key_override=get_user_gemini_key(db, user.id)
    )
    assessment["ai_coaching"] = coaching

    rec = PostureRecord(
        user_id=user.id,
        posture_score=assessment["posture_score"],
        grade=assessment["grade"],
        front_image=assessment["views"]["front"]["annotated_image"],
        side_image=assessment["views"]["side"]["annotated_image"],
        back_image=assessment["views"].get("back", {}).get("annotated_image"),
        payload_json=json.dumps(assessment),
        ai_coach_summary=coaching["text"],
    )
    db.add(rec)
    db.commit()
    db.refresh(rec)

    assessment["record_id"] = rec.id
    assessment["created_at"] = utc_iso(rec.created_at)
    return assessment


# ----------------------- Gemini Coach Chat, History & PDF Routes -----------------------


@app.post("/api/coach/ask")
async def ask_coach_endpoint(
    req: CoachQuestionRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if req.record_type == "workout":
        rec = (
            db.query(WorkoutRecord)
            .filter(WorkoutRecord.id == req.record_id, WorkoutRecord.user_id == user.id)
            .first()
        )
    else:
        rec = (
            db.query(PostureRecord)
            .filter(PostureRecord.id == req.record_id, PostureRecord.user_id == user.id)
            .first()
        )
    if rec is None:
        raise HTTPException(status_code=404, detail="Session record not found.")

    context_payload = json.loads(rec.payload_json)
    reply = await ask_ai_coach(req.question, context_payload, api_key_override=get_user_gemini_key(db, user.id))
    return reply


def _media_owner_check(db: Session, user_id: int, filename: str) -> bool:
    """A file is served only if it belongs to one of this user's saved sessions."""
    if db.query(WorkoutRecord).filter(WorkoutRecord.user_id == user_id, WorkoutRecord.annotated_video == filename).first():
        return True
    posture = (
        db.query(PostureRecord)
        .filter(PostureRecord.user_id == user_id)
        .filter(
            (PostureRecord.front_image == filename)
            | (PostureRecord.side_image == filename)
            | (PostureRecord.back_image == filename)
        )
        .first()
    )
    return posture is not None


@app.get("/api/media/{filename}")
def get_media(
    filename: str,
    request: Request,
    token: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
):
    """Authenticated media access. Browsers load <img>/<video> without headers, so the token may be passed as ?token=."""
    from app.auth import resolve_user_from_token

    bearer = request.headers.get("authorization", "")
    raw_token = bearer.split(" ", 1)[1] if bearer.lower().startswith("bearer ") else (token or "")
    user = resolve_user_from_token(raw_token, db)
    if user is None:
        raise HTTPException(status_code=401, detail="Authentication required.")
    safe_name = Path(filename).name
    if safe_name != filename or not _media_owner_check(db, user.id, safe_name):
        raise HTTPException(status_code=404, detail="File not found.")
    path = OUTPUTS_DIR / safe_name
    if not path.exists():
        raise HTTPException(status_code=404, detail="File not found.")
    return FileResponse(path, headers={"Cache-Control": "private, max-age=3600"})


@app.get("/api/history")
def get_athlete_history(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    workouts = (
        db.query(WorkoutRecord)
        .filter(WorkoutRecord.user_id == user.id)
        .order_by(WorkoutRecord.created_at.desc())
        .limit(40)
        .all()
    )
    postures = (
        db.query(PostureRecord)
        .filter(PostureRecord.user_id == user.id)
        .order_by(PostureRecord.created_at.desc())
        .limit(25)
        .all()
    )

    return {
        "workouts": [
            {
                "id": w.id,
                "exercise_id": w.exercise_id,
                "exercise_name": w.exercise_name,
                "source_mode": w.source_mode,
                "correct_reps": w.correct_reps,
                "incorrect_reps": w.incorrect_reps,
                "total_reps": w.total_reps,
                "form_score": None if w.form_score == NO_SCORE else w.form_score,
                "created_at": utc_iso(w.created_at),
                "details": json.loads(w.payload_json),
            }
            for w in workouts
        ],
        "posture_scans": [
            {
                "id": p.id,
                "posture_score": p.posture_score,
                "grade": p.grade,
                "created_at": utc_iso(p.created_at),
                "details": json.loads(p.payload_json),
            }
            for p in postures
        ],
    }


@app.delete("/api/history/workout/{record_id}")
def delete_workout_record(
    record_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rec = (
        db.query(WorkoutRecord)
        .filter(WorkoutRecord.id == record_id, WorkoutRecord.user_id == user.id)
        .first()
    )
    if rec is None:
        raise HTTPException(status_code=404, detail="Workout session not found.")

    if rec.annotated_video:
        vid_path = OUTPUTS_DIR / rec.annotated_video
        if vid_path.exists():
            vid_path.unlink(missing_ok=True)
    pdf_path = REPORTS_DIR / f"workout_report_{rec.id}.pdf"
    if pdf_path.exists():
        pdf_path.unlink(missing_ok=True)

    db.delete(rec)
    db.commit()
    return {"deleted": True, "record_id": record_id}


@app.delete("/api/history/posture/{record_id}")
def delete_posture_record(
    record_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rec = (
        db.query(PostureRecord)
        .filter(PostureRecord.id == record_id, PostureRecord.user_id == user.id)
        .first()
    )
    if rec is None:
        raise HTTPException(status_code=404, detail="Posture check not found.")

    for img_name in (rec.front_image, rec.side_image, rec.back_image):
        if img_name:
            img_path = OUTPUTS_DIR / img_name
            if img_path.exists():
                img_path.unlink(missing_ok=True)
    pdf_path = REPORTS_DIR / f"posture_report_{rec.id}.pdf"
    if pdf_path.exists():
        pdf_path.unlink(missing_ok=True)

    db.delete(rec)
    db.commit()
    return {"deleted": True, "record_id": record_id}


@app.get("/api/reports/workout/{record_id}/pdf")
def download_workout_pdf(
    record_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rec = (
        db.query(WorkoutRecord)
        .filter(WorkoutRecord.id == record_id, WorkoutRecord.user_id == user.id)
        .first()
    )
    if rec is None:
        raise HTTPException(status_code=404, detail="Workout session not found.")

    pdf_path = REPORTS_DIR / f"workout_report_{rec.id}.pdf"
    build_workout_pdf(
        athlete_name=user.full_name,
        created_at=rec.created_at,
        payload=json.loads(rec.payload_json),
        ai_summary=rec.ai_coach_summary or "",
        out_path=pdf_path,
    )
    return FileResponse(
        path=str(pdf_path),
        media_type="application/pdf",
        filename=f"FormCheck_{rec.exercise_id}_report_{rec.id}.pdf",
    )


@app.get("/api/reports/posture/{record_id}/pdf")
def download_posture_pdf(
    record_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rec = (
        db.query(PostureRecord)
        .filter(PostureRecord.id == record_id, PostureRecord.user_id == user.id)
        .first()
    )
    if rec is None:
        raise HTTPException(status_code=404, detail="Posture assessment not found.")

    pdf_path = REPORTS_DIR / f"posture_report_{rec.id}.pdf"
    build_posture_pdf(
        athlete_name=user.full_name,
        created_at=rec.created_at,
        payload=json.loads(rec.payload_json),
        ai_summary=rec.ai_coach_summary or "",
        outputs_dir=OUTPUTS_DIR,
        out_path=pdf_path,
    )
    return FileResponse(
        path=str(pdf_path),
        media_type="application/pdf",
        filename=f"FormCheck_posture_report_{rec.id}.pdf",
    )

# FormCheck Gym

> This shared copy does not include the exercise pictures of the library, because their license does not allow publishing them. Everything else works.
>
> Start it with `bash start-ready.sh` (needs Docker), then open http://localhost:3100.

**AI Exercise Form & Biomechanics Coach** — powered by **RTMPose (MMPose ONNX)**, **OpenCV**, **FastAPI**, **React**, and **Gemini Multimodal AI**.

FormCheck AI analyzes workout form across **6 core exercises** (both uploaded workout videos and live webcam/phone camera sessions) with real-time joint angle tracking, rep state machines, correct vs. incorrect rep counters, and instant coaching cues — plus a **Multi-View Body Posture Check** (Front, Side, and optional Back view) as a supporting assessment module.

---

## Core Capabilities

### 1. 6-Exercise Form Analyzer (Primary Module)
- **Supported Exercises:**
  1. **Squat** — Depth (any view), back lean and heel lift (side view); knees caving in and leaning to one side (front view). Each rep starts at 100 and loses points per fault. Both views give a score. From the front, depth is estimated from how far the hips drop, so it is less exact than from the side; back lean and heels are listed as not checked. A movement counts as a rep only if the hips go down and up while the feet stay in place, so walking, turning or bending to the phone is ignored. Before a squat is scored, the app checks that it is a squat: both legs must do the same thing. A lunge, a curtsy, a step, a one-leg dip or kneeling is listed as "Not counted" with the reason, and gets no score. From the front, the standing pose is used to work out how high, how far and how tilted the phone is, so depth can be corrected for perspective. The limits are starting values that have not been validated on people.
  2. **Push-Up** — Elbow flexion depth, full lockout extension, hip sag & hip pike alignment.
  3. **Deadlift / Hip Hinge** — Spine/trunk neutrality, hip hinge angle, lockout completion.
  4. **Forward / Reverse Lunge** — Lead knee 90° depth, torso upright alignment, knee stability.
  5. **Bicep Curl** — Full elbow flexion/extension range of motion and upper-arm swing / momentum cheat detection.
  6. **Overhead Shoulder Press** — Overhead lockout angle; arm symmetry (front view); lower-back arch (side view).
- **Two Modes:**
  - **Video Upload Analysis:** Frame-by-frame RTMPose + OpenCV annotation outputting an annotated MP4 video, angle time-series chart, rep breakdown table, and Gemini AI coaching feedback.
  - **3D and 4D movement demo:** A skeleton inside a see-through body performs each of the six lifts with live joint angles and the working muscles glowing. 3D holds one position and turns it; 4D plays the movement and leaves a trail of where the body has just been. Drag to see it from any side, zoom with Ctrl + scroll or a pinch, or jump to the 3/4, side or front view; pause, step through the phases, 0.25x to 1x speed. Each lift lowers under control, stops briefly and drives back faster, and the working muscles glow with the effort. Browsers without WebGL get a flat side-view drawing.
  - **Live Camera Trainer:** Real-time frame streaming with live joint angles, Correct vs. Incorrect rep counters, and instant form correction cues.

### 2. Multi-View Body Posture Check (Supporting Module)
- **2 Required Photos (`Front View` + `Side View`) + 1 Optional (`Back View`)** via camera timer or file upload.
- Draws plumb-line reference grid, anatomical reference lines, and joint deviations (Head Lateral Tilt, Shoulder Drop, Pelvic Obliquity, Knee Alignment, Forward Head Angle, Rounded Shoulders / Thoracic Kyphosis, Pelvic Tilt).
- Generates targeted corrective exercises and interactive Gemini Coach Q&A.

### 3. Athlete Accounts, Workout History & PDF Reports
- Account registration and sign-in with JWT authentication, bcrypt-hashed passwords, and secure password reset by email (single-use, expiring links).
- Each user adds their own Gemini API key in **Settings** (free at [aistudio.google.com/apikey](https://aistudio.google.com/apikey)). The key is tested with Google when saved, both the current (`AQ.`) and the older (`AIza`) shapes are accepted, and it is encrypted at rest and never shown in full.
- Full workout & posture history persisted in SQLite with downloadable **PDF Biomechanics Reports**.
- Sporty **Dark & Light Theme** toggle.

### 4. Movement through the site
- **Landing page:** scrolling drives the 3D athlete through the squat, walks the camera around it, turns the text like a drum and spins a 3D list of the six lifts.
- **Between pages:** the room turns like the face of a cube; the athlete travels from Overview to Workout; an exercise picture grows from its card and folds back into place (`frontend/src/motion3d/`).
- **Inside pages:** panels stand up as you scroll to them and fold away at the top.
- Uses the View Transitions API and CSS scroll-driven animations. A browser without them simply changes page instantly, and people who ask their system for reduced motion get a still site.
- **Drag and drop:** drop a video file on the upload box of the Workout page.

---

## Video Processing, Privacy and AI Settings

- The pose model (two files) is downloaded when the server first starts and kept in the `rtmpose_models`
  volume. A broken or silent connection is retried from where it stopped, and the terminal shows the progress.
  A video uploaded in the meantime waits and says that the model is still on its way.
  It is RTMPose-m with 26 body points, including heels and toes (the squat's heel check needs them).
  After updating from an older copy, the new pose file (about 56 MB) is downloaded once.
- To keep a CPU fast enough, people are searched for in every 8th analyzed frame; in between, the previous
  pose says where to look.
- The whole uploaded video is analyzed, however long it is (upload limit: 150 MB, so record at 720p).
  The upload returns a job id right away; the page shows progress and can be left and reopened.
  Jobs are kept in memory, so restarting the server cancels unfinished ones. Run a single server process.
- The user must tick a consent box before a video or posture photo is analyzed.
- Saved workout videos are deleted after `VIDEO_RETENTION_DAYS` (default 7, `0` keeps them). Scores and rep
  notes stay. Videos saved before this setting existed, and posture photos, are not deleted automatically.

| Setting (`.env`) | Default | Meaning |
| --- | --- | --- |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Model used for coaching text |
| `AI_COACH_ENABLED` | `true` | `false` = never call Gemini; built-in fixed tips are shown |
| `VIDEO_RETENTION_DAYS` | `7` | Days before saved workout videos are deleted |

After changing `.env`, restart: `docker compose up -d --force-recreate`.
Gemini data use depends on the key's plan: on the free tier Google may use submitted data to improve its
products, on the paid tier it does not. Enable billing in Google AI Studio for the paid tier.

---

## Quick Start (Docker Compose)

```bash
cp .env.example .env
# Optional: set JWT_SECRET_KEY in .env. Users add their own Gemini key later in the app's Settings page.
docker compose up --build
```

- **Web App:** `http://localhost:3100`
- **FastAPI Docs:** `http://localhost:8100/docs`
- **On a phone (same Wi-Fi):** `https://<computer-address>:3543` (`bash start.sh` prints the address; the camera needs https).
- **Forgot password without an email server:** the reset link is printed in the server log, `docker compose logs backend`.
- **If `npm install` fails on a weak connection:** `bash start-ready.sh` uses the website already built in `frontend/prebuilt`.

---

## Local Development (Python + Node without Docker)

### 1. Backend (Python 3.12+)
```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --host 0.0.0.0 --port 8100
```

### 2. Frontend (Node 20+)
```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173` on your laptop.

### 3. Tests
With the backend's virtual environment active:
```bash
cd backend
python -m pytest tests
```
They use drawn skeletons in place of the pose model, so no download or internet is needed.


---

## Production Checklist

- Set a long random `JWT_SECRET_KEY` (the server prints a warning while the development default is in use).
- Configure `SMTP_*` so reset emails are actually sent, and set `LOG_RESET_LINKS_WHEN_NO_SMTP=false`.
- Set `PUBLIC_APP_URL` to the public address of the web app.
- Serve the app over HTTPS. Camera access requires HTTPS or localhost.

## Notes on the movement demo

The movement model follows target postures written for each lift (`frontend/src/motion/poses.js`); `side.js` turns them into joint positions, which `frontend/src/stage/` draws in 3D. Have a qualified coach or physiotherapist review the postures before presenting it as teaching material. The demo is a learning aid, not a medical assessment.

## Muscle recovery

The Recovery page is an estimate made from the sets you log and the reps the camera counts (`frontend/src/recovery/model.js`). It is a training guide, not a measurement.

## Credits and licences

- Exercise images and animations in the library © [Gym visual](https://gymvisual.com/), for non-commercial use with attribution. Keep the credit line shown under each exercise, and ask Gym visual before publishing the site or uploading `frontend/public/library` anywhere.
- Pose estimation: [RTMPose](https://github.com/open-mmlab/mmpose) models run with [rtmlib](https://github.com/Tau-J/rtmlib) (Apache-2.0).


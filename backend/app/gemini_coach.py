"""Gemini Multimodal AI biomechanics coach with automatic offline expert fallback."""

from __future__ import annotations

import base64
import json
import logging
import re
from pathlib import Path
from typing import Any, Dict, List, Optional

import httpx

from app.config import settings
from app.exercise_analyzer import not_checked_text

logger = logging.getLogger(__name__)

GEMINI_API = "https://generativelanguage.googleapis.com/v1beta"
DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite"


def clean_api_key(raw: str) -> str:
    """Drops what often comes along when a key is copied: outer spaces, quotes, invisible characters."""
    text = re.sub("[\u200b\u200c\u200d\u2060\ufeff]", "", raw or "").strip()
    return text.strip("\"'`\u201c\u201d\u2018\u2019").strip()


def looks_like_api_key(key: str) -> bool:
    # Google has changed the shape of its keys ("AIza...", now "AQ...."), so only obvious mistakes are
    # refused here. Whether a key works is Google's answer to give (check_api_key).
    return 20 <= len(key) <= 300 and re.fullmatch(r"[A-Za-z0-9._~+/=-]+", key) is not None


def check_api_key(key: str) -> Dict[str, str]:
    """Asks Google whether the key works by listing one model. It costs nothing and sends no user data.

    status is "ok", "refused" (with Google's reason), "untested" (Google not reachable) or "off".
    """
    if not settings.ai_coach_enabled:
        return {"status": "off", "reason": ""}
    try:
        with httpx.Client(timeout=8.0) as client:
            resp = client.get(f"{GEMINI_API}/models", params={"pageSize": 1}, headers={"x-goog-api-key": key})
    except httpx.HTTPError as exc:
        logger.warning("Could not reach Google to check a Gemini key: %s", type(exc).__name__)
        return {"status": "untested", "reason": ""}
    if resp.status_code == 200:
        return {"status": "ok", "reason": ""}
    if resp.status_code in (400, 401, 403):
        try:
            reason = str(resp.json()["error"]["message"])[:200]
        except (ValueError, KeyError, TypeError):
            return {"status": "untested", "reason": ""}  # not Google's answer (a proxy or a Wi-Fi login page)
        return {"status": "refused", "reason": reason}
    return {"status": "untested", "reason": ""}

def mask_api_key(key: str) -> str:
    cleaned = (key or "").strip()
    if not cleaned:
        return ""
    if len(cleaned) <= 8:
        return "****"
    return f"{cleaned[:5]}...{cleaned[-4:]}"


def resolve_gemini_key(override_key: Optional[str] = None) -> str:
    """Use the signed-in user's own key first; fall back to the operator's optional server key."""
    if override_key and override_key.strip():
        return override_key.strip()
    return (settings.gemini_api_key or "").strip()


def describe_gemini_key(user_key: Optional[str]) -> Dict[str, Any]:
    """Status for the current user only. Never returns the full key."""
    if user_key:
        return {"configured": True, "source": "user", "masked_key": mask_api_key(user_key)}
    server_key = (settings.gemini_api_key or "").strip()
    if server_key:
        return {"configured": True, "source": "server", "masked_key": mask_api_key(server_key)}
    return {"configured": False, "source": "none", "masked_key": ""}


async def _call_gemini_generate_content(
    prompt: str,
    api_key: str,
    image_paths: Optional[List[Path]] = None,
    model_name: Optional[str] = None,
) -> Optional[str]:
    if not settings.ai_coach_enabled or not api_key:
        return None  # callers then use the fixed built-in text
    model = model_name or settings.gemini_model

    try:
        parts: List[Dict[str, Any]] = [{"text": prompt}]
        if image_paths:
            for img_p in image_paths:
                if img_p and img_p.exists():
                    b64 = base64.b64encode(img_p.read_bytes()).decode("ascii")
                    parts.append(
                        {
                            "inline_data": {
                                "mime_type": "image/jpeg",
                                "data": b64,
                            }
                        }
                    )

        # No temperature: current Gemini models ignore it and later ones reject it.
        payload = {
            "contents": [{"role": "user", "parts": parts}],
            "generationConfig": {"maxOutputTokens": 2048},
        }

        async with httpx.AsyncClient(timeout=28.0) as client:
            headers = {"x-goog-api-key": api_key}
            resp = await client.post(f"{GEMINI_API}/models/{model}:generateContent", headers=headers, json=payload)
            if resp.status_code == 404 and model != DEFAULT_GEMINI_MODEL:
                # An older .env can name a model Google has since removed.
                logger.warning("Gemini model %s was not found; using %s", model, DEFAULT_GEMINI_MODEL)
                url = f"{GEMINI_API}/models/{DEFAULT_GEMINI_MODEL}:generateContent"
                resp = await client.post(url, headers=headers, json=payload)
            if resp.status_code != 200:
                logger.warning("Gemini API returned HTTP %s: %s", resp.status_code, resp.text[:240])
                return None
            data = resp.json()
            candidates = data.get("candidates") or []
            if not candidates:
                return None
            text_parts = [
                p.get("text", "")
                for p in candidates[0].get("content", {}).get("parts", [])
                if "text" in p
            ]
            joined = "\n".join(text_parts).strip()
            return joined or None
    except Exception as exc:
        logger.warning("Gemini API request failed: %s", exc)
        return None


def _offline_workout_coaching(summary: Dict[str, Any]) -> str:
    ex_name = summary.get("exercise_name", "Workout")
    total = summary.get("total_reps", 0)
    correct = summary.get("correct_reps", 0)
    incorrect = summary.get("incorrect_reps", 0)
    score = summary.get("form_score", 0)
    issues = summary.get("top_issues", [])

    not_counted = summary.get("not_counted") or []
    if total == 0 and not_counted:
        return (
            f"That was not a {ex_name.lower()}, so it was not counted or scored.\n"
            f"• {not_counted[0]['reason']}\n"
            "• Watch the demo above the result once, then film again."
        )
    if total == 0:
        return (
            f"We couldn't count a full {ex_name} rep yet.\n"
            "• Step back a little so your whole body fits on screen.\n"
            "• Move all the way down and all the way back up at a steady pace."
        )

    partial = summary.get("partial_label")
    if partial:  # a squat seen from the front or at an angle: no score, and no praise for the unseen
        counted = "1 rep" if total == 1 else f"{total} reps"
        lines = [f"{partial}: {counted} counted, {incorrect} to fix. There is no score from this angle."]
        for item in issues[:2]:
            lines.append(f"• {item.get('plain_issue') or item.get('issue')}")
        if not issues:
            lines.append("• No problem in what the camera could see.")
        missed = not_checked_text(summary)
        if missed:
            lines.append(f"• Not checked from this angle: {missed}.")
        lines.append("• For a score, film one set from the side with your whole body and both feet in the picture.")
        return "\n".join(lines)

    view_warning = summary.get("view_warning")
    if view_warning:
        return (
            f"{view_warning}\n"
            "• Put the camera to your side, about waist height, with your whole body on screen.\n"
            "• Then record the set again to get a result you can trust."
        )

    not_checked = not_checked_text(summary)
    if not issues and not not_checked:
        return (
            f"Awesome {ex_name} set — {correct} out of {total} reps looked super clean ({score}%)!\n"
            "• Your depth, posture, and pace stayed steady from start to finish.\n"
            "• Next set: keep this exact control, or try adding a tiny bit more weight."
        )
    if not issues:
        return (
            f"Nice {ex_name} set — {correct} out of {total} reps had no problems in what the camera could see ({score}%).\n"
            f"• Not checked from this angle: {not_checked}.\n"
            "• Next set: film from that side too before adding more weight."
        )

    lines = [f"You finished {total} reps ({correct} good, {incorrect} to clean up — {score}%):"]
    for item in issues[:2]:
        friendly = item.get("plain_issue") or item.get("issue")
        lines.append(f"• {friendly}")
    lines.append("• Tip for next set: slow down on the way down and focus on full range rather than speed.")
    if not_checked:
        lines.append(f"• Not checked from this angle: {not_checked}.")
    return "\n".join(lines)


def _offline_posture_coaching(assessment: Dict[str, Any]) -> str:
    score = assessment.get("posture_score", 0)
    findings = assessment.get("findings", [])
    exercises = assessment.get("corrective_exercises", [])

    if not findings:
        return (
            f"Great standing posture ({score}/100)! Your head, shoulders, and hips look nicely balanced. "
            "Keep doing light daily stretching to stay loose."
        )

    lines = [f"Overall posture score: {score}/100. Here is what stood out in simple terms:"]
    for f in findings[:3]:
        title = f.get("plain_title") or f.get("title")
        expl = f.get("plain_explanation") or f.get("explanation")
        lines.append(f"• {title}: {expl}")
    if exercises:
        top_names = ", ".join(ex["name"] for ex in exercises[:2])
        lines.append(f"• Daily 5-minute fix: start with {top_names} before your workouts.")
    return "\n".join(lines)


async def generate_workout_coaching(
    summary: Dict[str, Any],
    api_key_override: Optional[str] = None,
) -> Dict[str, Any]:
    key = resolve_gemini_key(api_key_override)
    if key:
        compact = {
            "exercise": summary.get("exercise_name"),
            "correct_reps": summary.get("correct_reps"),
            "incorrect_reps": summary.get("incorrect_reps"),
            "form_score": summary.get("form_score"),
            "main_things_to_fix": [i.get("plain_issue") or i.get("issue") for i in summary.get("top_issues", [])],
            "not_checked_from_this_camera_angle": not_checked_text(summary),
            "partial_check": summary.get("partial_label"),
            "camera_warning": summary.get("view_warning"),
            "movements_not_counted": [m["reason"] for m in summary.get("not_counted") or []],
        }
        prompt = (
            "You are a friendly, down-to-earth personal trainer talking to a regular everyday gym beginner.\n"
            "Write 3 to 4 short, super easy-to-understand bullet points (max 95 words total).\n"
            "STRICT RULES:\n"
            "- Use simple everyday words ONLY (e.g., 'keep your chest up', 'drop your hips lower', 'slow down').\n"
            "- DO NOT use scientific jargon (no words like sagittal, coronal, eccentric, kinematics, RTMPose, flexion, or degree numbers — those belong only in the PDF report).\n"
            "- Do not use markdown headings (#).\n"
            "- Never praise or judge anything listed in not_checked_from_this_camera_angle; the camera could not see it.\n"
            "- If camera_warning is set, say first that this result cannot be trusted and how to film again.\n"
            "- If movements_not_counted is not empty, say first and plainly that the movement was not this exercise and was "
            "not counted, and why. If there are no reps, give no praise and no score.\n"
            "- If partial_check is set, say there is no score from this camera angle, never call the set clean, "
            "and say to film from the side for a score.\n\n"
            f"Workout Summary:\n{json.dumps(compact, indent=2)}"
        )
        ai_text = await _call_gemini_generate_content(prompt, api_key=key)
        if ai_text:
            return {"source": "gemini", "text": ai_text}

    return {"source": "coach_engine", "text": _offline_workout_coaching(summary)}


async def generate_posture_coaching(
    assessment: Dict[str, Any],
    annotated_images: List[Path],
    api_key_override: Optional[str] = None,
) -> Dict[str, Any]:
    key = resolve_gemini_key(api_key_override)
    if key:
        compact = {
            "posture_score": assessment.get("posture_score"),
            "observations": [
                f.get("plain_title") or f.get("title") for f in assessment.get("findings", [])
            ],
            "recommended_stretches": [e["name"] for e in assessment.get("corrective_exercises", [])],
        }
        prompt = (
            "You are a friendly everyday posture & fitness coach talking to a normal person (NOT a doctor or scientist).\n"
            "Look at their photos and summary and write 3 to 4 short, warm, super simple bullet points (max 105 words):\n"
            "1) What looks good and what is slightly tilted in plain everyday words\n"
            "2) How it might feel during daily life or workouts\n"
            "3) Which 1 or 2 simple stretches to do first.\n"
            "STRICT RULES: Zero medical/anatomical jargon, zero degree numbers, no markdown headers (#), no diagnosis.\n\n"
            f"Summary:\n{json.dumps(compact, indent=2)}"
        )
        ai_text = await _call_gemini_generate_content(prompt, api_key=key, image_paths=annotated_images[:3])
        if ai_text:
            return {"source": "gemini", "text": ai_text}

    return {"source": "coach_engine", "text": _offline_posture_coaching(assessment)}


async def ask_ai_coach(
    question: str,
    context_payload: Dict[str, Any],
    api_key_override: Optional[str] = None,
) -> Dict[str, Any]:
    key = resolve_gemini_key(api_key_override)
    if key:
        prompt = (
            "You are a friendly personal trainer talking to a regular user. Answer their question in 2 to 4 short, simple, "
            "easy-to-follow sentences or bullets. Avoid scientific/anatomical jargon and degree formulas.\n\n"
            f"Not checked from this camera angle (never comment on these): {not_checked_text(context_payload) or 'nothing'}\n"
            f"Camera warning: {context_payload.get('view_warning') or 'none'}\n"
            f"Session Context:\n{json.dumps(context_payload, indent=2)[:2800]}\n\n"
            f"User Question: {question}"
        )
        ai_text = await _call_gemini_generate_content(prompt, api_key=key)
        if ai_text:
            return {"source": "gemini", "answer": ai_text}

    note = (
        "Gemini did not answer, so this is a built-in tip."
        if key
        else "This is a built-in tip, not an answer to your exact question. Add a Gemini key in Settings for that."
    )
    return {"source": "coach_engine", "answer": f"{_offline_answer(context_payload)}\n\n{note}"}


def _offline_answer(context: Dict[str, Any]) -> str:
    """The most useful thing to say about a saved session without an AI model."""
    is_posture = "posture_score" in context
    if not is_posture and context.get("total_reps") == 0 and context.get("not_counted"):
        return f"That movement was not counted. {context['not_counted'][0]['reason']}"
    if not is_posture and context.get("total_reps") == 0:
        return "No full rep was counted in that set, so there is nothing to judge yet. Step back until your whole body is on screen and film again."
    if context.get("view_warning"):
        return context["view_warning"]
    issues = context.get("top_issues") or context.get("findings") or []
    if issues:
        first_label = (
            issues[0].get("plain_issue")
            or issues[0].get("plain_title")
            or issues[0].get("issue")
            or issues[0].get("title")
            or "your main form tip"
        )
        return (
            f"Focus on this first: {first_label}.\n"
            "• Use a lighter weight and move slowly so you can feel the right position.\n"
            "• Warm up for 3–5 minutes before your set."
        )
    if is_posture:
        return "Your photos showed no clear imbalance. Keep moving during the day and stretch lightly."
    not_checked = not_checked_text(context)
    if not_checked:
        return f"No problems were found in what the camera could check. Not checked from this angle: {not_checked}."
    return "Your form looked solid! Keep moving at a steady, controlled pace and gradually challenge yourself."

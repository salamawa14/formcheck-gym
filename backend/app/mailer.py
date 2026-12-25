"""Sends password-reset emails. Uses SMTP when configured; otherwise logs the link (local development only)."""

from __future__ import annotations

import logging
import smtplib
from email.message import EmailMessage

from app.config import settings

logger = logging.getLogger(__name__)


def send_password_reset(to_email: str, reset_link: str) -> None:
    body = (
        "Hello,\n\n"
        "We received a request to reset your FormCheck Gym password.\n"
        f"Open this link to choose a new password (valid for {settings.reset_token_minutes} minutes):\n\n"
        f"{reset_link}\n\n"
        "If you did not request this, you can ignore this email. Your password will not change.\n"
    )
    if not settings.smtp_host:
        if settings.log_reset_links_when_no_smtp:
            logger.warning("[DEV ONLY] SMTP not configured. Password reset link for %s: %s", to_email, reset_link)
        else:
            logger.error("SMTP not configured; password reset email to %s was not sent.", to_email)
        return

    msg = EmailMessage()
    msg["Subject"] = "Reset your FormCheck Gym password"
    msg["From"] = settings.smtp_from
    msg["To"] = to_email
    msg.set_content(body)
    with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=15) as smtp:
        smtp.starttls()
        if settings.smtp_user:
            smtp.login(settings.smtp_user, settings.smtp_password)
        smtp.send_message(msg)

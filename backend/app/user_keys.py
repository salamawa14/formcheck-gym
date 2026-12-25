"""Store and read each user's own Gemini API key (encrypted at rest)."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional

from sqlalchemy.orm import Session

from app.database import UserSecret
from app.secret_box import decrypt_text, encrypt_text


def get_user_gemini_key(db: Session, user_id: int) -> Optional[str]:
    row = db.query(UserSecret).filter(UserSecret.user_id == user_id).first()
    if row is None or not row.gemini_key_enc:
        return None
    return decrypt_text(row.gemini_key_enc) or None


def set_user_gemini_key(db: Session, user_id: int, api_key: Optional[str]) -> None:
    row = db.query(UserSecret).filter(UserSecret.user_id == user_id).first()
    if row is None:
        row = UserSecret(user_id=user_id)
        db.add(row)
    row.gemini_key_enc = encrypt_text(api_key) if api_key else None
    row.updated_at = datetime.now(timezone.utc)
    db.commit()

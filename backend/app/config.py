from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


BASE_DIR = Path(__file__).resolve().parent.parent
STORAGE_DIR = BASE_DIR / "storage"
UPLOADS_DIR = STORAGE_DIR / "uploads"
OUTPUTS_DIR = STORAGE_DIR / "outputs"
REPORTS_DIR = STORAGE_DIR / "reports"
DEFAULT_JWT_SECRET = "formcheck-dev-secret-change-in-prod-98f3a2c1"


class Settings(BaseSettings):
    app_name: str = "FormCheck AI"
    jwt_secret_key: str = DEFAULT_JWT_SECRET
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 60 * 24 * 7

    database_url: str = f"sqlite:///{(STORAGE_DIR / 'formcheck.db').as_posix()}"

    rtmpose_mode: str = "balanced"
    rtmpose_backend: str = "onnxruntime"
    rtmpose_device: str = "cpu"
    preload_pose_model: bool = False  # fetch and load the model as the server starts (docker compose does)

    # Optional server-owned fallback key (operator's own). Users normally add their own key in Settings.
    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.5-flash-lite"
    # Kill switch: False = never call Gemini; the app answers with its built-in fixed tips.
    ai_coach_enabled: bool = True

    # Saved workout videos are deleted after this many days (0 = keep them).
    video_retention_days: int = 7

    # Password reset
    public_app_url: str = "http://localhost:3000"
    reset_token_minutes: int = 30
    log_reset_links_when_no_smtp: bool = True  # set to False in production
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_from: str = "FormCheck Gym <no-reply@formcheck.local>"

    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )


def ensure_storage_dirs() -> None:
    for folder in (STORAGE_DIR, UPLOADS_DIR, OUTPUTS_DIR, REPORTS_DIR):
        folder.mkdir(parents=True, exist_ok=True)


settings = Settings()
ensure_storage_dirs()

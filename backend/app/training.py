"""Exercise library data that belongs to one user: favourites, weekly plan and weight log."""

from __future__ import annotations

from datetime import date, datetime, timezone
import json
from typing import Dict, List, Literal, Optional

from pydantic import BaseModel, Field, constr
from sqlalchemy.orm import Session

from app.database import UserTraining

ExerciseId = constr(pattern=r"^\d{4}$")
Day = Literal["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]


class TrainingSet(BaseModel):
    weight: float = Field(0, ge=0, le=1000)
    reps: int = Field(ge=1, le=1000)
    difficulty: Optional[int] = Field(None, ge=1, le=10)
    rest: Optional[int] = Field(None, ge=0, le=3600)


class TrainingLog(BaseModel):
    id: constr(min_length=1, max_length=40)
    exercise_id: ExerciseId
    date: date
    sets: List[TrainingSet] = Field(min_length=1, max_length=30)
    notes: str = Field("", max_length=500)


class TrainingData(BaseModel):
    favorites: List[ExerciseId] = Field(default_factory=list, max_length=1400)
    plan: Dict[Day, List[ExerciseId]] = Field(default_factory=dict)
    logs: List[TrainingLog] = Field(default_factory=list, max_length=3000)


def load_training(db: Session, user_id: int) -> dict:
    row = db.get(UserTraining, user_id)
    return json.loads(row.data_json) if row else TrainingData().model_dump(mode="json")


def save_training(db: Session, user_id: int, data: TrainingData) -> dict:
    payload = data.model_dump(mode="json")
    row = db.get(UserTraining, user_id) or UserTraining(user_id=user_id)
    row.data_json = json.dumps(payload)
    row.updated_at = datetime.now(timezone.utc)
    db.add(row)
    db.commit()
    return payload

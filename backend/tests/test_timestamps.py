"""Saved times must say they are UTC, or the browser shows them hours off."""

from datetime import datetime, timezone

from app.database import utc_iso


def test_stored_times_are_marked_utc():
    assert utc_iso(datetime(2026, 1, 2, 3, 4, 5)) == "2026-01-02T03:04:05+00:00"
    assert utc_iso(datetime(2026, 1, 2, 3, 4, 5, tzinfo=timezone.utc)) == "2026-01-02T03:04:05+00:00"

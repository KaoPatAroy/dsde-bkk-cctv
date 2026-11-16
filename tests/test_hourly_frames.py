"""Hourly photo strip (contract 0.4.0): frame choice per camera-hour and validator checks."""

import json
from datetime import datetime

import polars as pl

from pipeline import export, validate_contract


def _counts(rows):
    return pl.DataFrame({
        "camera_id": [r[0] for r in rows], "ts": [r[1] for r in rows], "path": [r[2] for r in rows],
        **{f"n_{c}": [0] * len(rows) for c in ("car", "motorcycle", "bus", "truck", "person", "bicycle")},
    })


def test_pick_hourly_frames_closest_to_half_past_and_date_only():
    d = datetime
    c = _counts([("1", d(2026, 8, 28, 7, 5), "a"), ("1", d(2026, 8, 28, 7, 35), "b"),
                 ("1", d(2026, 8, 28, 8, 55), "c"), ("1", d(2026, 8, 27, 7, 30), "other-day"),
                 ("2", d(2026, 8, 28, 7, 25), "e")])
    p = export.pick_hourly_frames(c, "2026-08-28", 30)
    got = {(r["camera_id"], r["hour"]): r["path"] for r in p.iter_rows(named=True)}
    assert got == {("1", 7): "b", ("1", 8): "c", ("2", 7): "e"}


def test_validator_camera_frames(tmp_path):
    from tests.test_aggregate import _write_set

    _write_set(tmp_path)
    (tmp_path / "frames" / "1").mkdir(parents=True)
    (tmp_path / "frames" / "1" / "07.jpg").write_bytes(b"x")
    good = [{"camera_id": "1", "date": "2026-08-28", "hour": 7, "path": "frames/1/07.jpg",
             "ts": "2026-08-28T07:31:00", "ai_vehicles": 3, "ai_motorcycles": 1},
            {"camera_id": "1", "date": "2026-08-28", "hour": 8, "path": None, "ts": None,
             "ai_vehicles": None, "ai_motorcycles": None}]
    (tmp_path / "camera_frames.json").write_text(json.dumps(good))
    assert validate_contract.validate_dir(tmp_path, expect_mock=False) == []
    bad = [{**good[0], "path": "frames/1/09.jpg"}, {**good[1], "ai_vehicles": 0, "hour": 23}]
    (tmp_path / "camera_frames.json").write_text(json.dumps(bad))
    msgs = "\n".join(validate_contract.validate_dir(tmp_path, expect_mock=False))
    assert "missing" in msgs and "no image but" in msgs and "outside study window" in msgs

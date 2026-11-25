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


def test_pick_hourly_frames_distance_does_not_overflow():
    """dt.minute()/dt.second() are Int8: minute*60 wrapped (30*60 -> 8, 40*60 -> 96), so the 15:40:06
    frame looked nearer to HH:30 than the 15:30:06 one."""
    d = datetime
    c = _counts([("1", d(2026, 8, 28, 15, 30, 6), "half-past"), ("1", d(2026, 8, 28, 15, 40, 6), "ten-later")])
    p = export.pick_hourly_frames(c, "2026-08-28", 30)
    assert p["path"].to_list() == ["half-past"]
    assert p["dist"].to_list() == [6]


def test_pick_hourly_frames_is_nearest_for_every_minute_and_second():
    """Brute force against a plain-Python distance: two frames in one hour, every minute x second pair."""
    d = datetime
    ref = d(2026, 8, 28, 9, 45, 0)  # 900 s from HH:30
    for minute in range(60):
        for second in (0, 6, 59):
            other = d(2026, 8, 28, 9, minute, second)
            c = _counts([("1", ref, "ref"), ("1", other, "other")])
            got = export.pick_hourly_frames(c, "2026-08-28", 30)["path"].to_list()
            d_other, d_ref = abs(minute * 60 + second - 1800), 900
            want = "other" if (d_other, other) < (d_ref, ref) else "ref"  # ties: earlier ts, as the sort does
            assert got == [want], (minute, second)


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


def test_frame_rel_path_keeps_one_day_paths():
    assert export.frame_rel_path("915", export.FRAMES_DATE, 7) == "frames/915/07.jpg"
    assert export.frame_rel_path("915", "2026-08-27", 17) == "frames/915/2026-08-27/17.jpg"
    assert export.FRAMES_DATES[0] == "2026-08-25" and export.FRAMES_DATES[-1] == "2026-08-31"
    assert len(export.FRAMES_DATES) == 7


def test_validator_camera_frames_week(tmp_path):
    from tests.test_aggregate import _write_set

    _write_set(tmp_path)
    (tmp_path / "frames" / "1" / "2026-08-27").mkdir(parents=True)
    (tmp_path / "frames" / "1" / "2026-08-27" / "17.jpg").write_bytes(b"x")
    good = [{"camera_id": "1", "date": "2026-08-27", "hour": 17, "path": "frames/1/2026-08-27/17.jpg",
             "ts": "2026-08-27T17:30:00", "ai_vehicles": 3, "ai_motorcycles": 1}]
    (tmp_path / "camera_frames_week.json").write_text(json.dumps(good))
    assert validate_contract.validate_dir(tmp_path, expect_mock=False) == []
    bad = [{**good[0], "ts": "2026-08-28T17:30:00"}, {**good[0], "date": "2026-09-01", "path": None, "ts": None,
                                                       "ai_vehicles": None, "ai_motorcycles": None}]
    (tmp_path / "camera_frames_week.json").write_text(json.dumps(bad))
    msgs = "\n".join(validate_contract.validate_dir(tmp_path, expect_mock=False))
    assert "ts not on its date" in msgs and "outside study week" in msgs

"""Hour assignment, nearest-camera matching and bootstrap of analysis.coverage_time (synthetic)."""

import numpy as np
import pandas as pd
import polars as pl
import pytest

from analysis import coverage_time as ct


def test_boot_ratio_point_and_empty():
    r = ct.boot_ratio(np.array([1.0, 0.0]), np.array([2.0, 2.0]), np.random.default_rng(1), 200)
    assert r["value"] == 0.25 and r["n_cameras"] == 2
    assert r["ci95"][0] <= 0.25 <= r["ci95"][1]
    e = ct.boot_ratio(np.array([]), np.array([]), np.random.default_rng(1), 10)
    assert e["value"] is None and e["ci95"] == [None, None]


def test_usable_share_counts_missing_as_not_usable():
    fq = pl.DataFrame({"camera_id": ["1"] * 4, "hour": [6, 6, 6, 7],
                       "status": ["ok", "missing", "blank", "ok"]})
    u = ct.usable_by_cam_hour(fq).set_index(["camera_id", "hour"]).usable_share
    assert u[("1", 6)] == 1 / 3 and u[("1", 7)] == 1.0


def test_assign_and_per_camera():
    study = pd.DataFrame({"camera_id": ["1"], "latitude": [13.75], "longitude": [100.5]})
    ts = pd.to_datetime(["2025-01-01 05:59", "2025-01-01 06:00", "2025-01-01 20:59",
                         "2025-01-01 21:00", "2025-01-01 07:00", "2025-01-01 07:00"])
    lat = [13.75, 13.75, 13.7501, 13.75, 13.80, 13.75]  # 5th is ~5.5 km away
    rec = pd.DataFrame({"lat": lat, "lon": [100.5] * 6, "ts": ts,
                        "moto_involved": [True, False, False, False, True, False]})
    out = ct.assign_records(rec, study)
    assert len(out) == 5 and out.camera_id.eq("1").all()
    assert out.inside.tolist() == [False, True, True, False, True]
    usable = pd.DataFrame({"camera_id": ["1", "1", "1"], "hour": [6, 7, 20],
                           "n_slots": 6, "usable_share": [0.5, 1.0, 0.0]})
    cam = ct.per_camera(out, usable).iloc[0]
    assert (cam.n, cam.n_in, cam.n_out, cam.n_moto, cam.n_moto_in) == (5, 3, 2, 1, 0)
    assert abs(cam.usable_in_record_hours - (0.5 + 0.0 + 1.0) / 3) < 1e-9


def _cam_frame(rows):
    """rows: (camera_id, n, n_in, n_moto, n_moto_in, n_noslot, n_moto_noslot)."""
    return pd.DataFrame(rows, columns=["camera_id", "n", "n_in", "n_moto", "n_moto_in",
                                       "n_noslot", "n_moto_noslot"])


def test_bootstrap_resamples_cameras_not_records():
    """One camera holds 1000 records (all inside), another has 1 record (outside). Pooled share is
    1/1001, but a camera bootstrap draws the lone camera in about 75% of resamples, so the upper
    interval bound is near 0.5, far above what a record bootstrap (about 0.003) could give."""
    cam = _cam_frame([("a", 1000, 1000, 0, 0, 0, 0), ("b", 1, 0, 0, 0, 1, 0)])
    res = ct.outside_block(cam, False, np.random.default_rng(3))
    assert res["n_cameras"] == 2 and res["n_records"] == 1001 and res["n_outside"] == 1
    assert res["value"] == pytest.approx(1 / 1001, abs=1e-3)
    assert res["ci95"][1] > 0.4
    assert res["ci95"][0] == 0.0
    # the same helper used directly: cameras are the resampled unit
    b = ct.boot_ratio(np.array([0.0, 1.0]), np.array([1000.0, 1.0]), np.random.default_rng(3), 2000)
    assert b["ci95"][1] > 0.4


def test_strict_no_slot_share_excludes_21h():
    cam = _cam_frame([("a", 10, 6, 4, 2, 1, 1), ("b", 10, 5, 0, 0, 4, 0)])
    allr = ct.outside_block(cam, False, np.random.default_rng(1), strict=False)
    strict = ct.outside_block(cam, False, np.random.default_rng(1), strict=True)
    assert allr["n_outside"] == 9 and strict["n_no_slot_hours"] == 5
    assert strict["value"] == pytest.approx(5 / 20) and allr["value"] == pytest.approx(9 / 20)
    moto = ct.outside_block(cam, True, np.random.default_rng(1), strict=True)
    assert moto["n_records"] == 4 and moto["n_no_slot_hours"] == 1


def test_assign_flags_noslot_hours():
    study = pd.DataFrame({"camera_id": ["1"], "latitude": [13.75], "longitude": [100.5]})
    ts = pd.to_datetime(["2025-01-01 21:30", "2025-01-01 22:00", "2025-01-01 05:59",
                         "2025-01-01 12:00"])
    rec = pd.DataFrame({"lat": [13.75] * 4, "lon": [100.5] * 4, "ts": ts,
                        "moto_involved": [False] * 4})
    out = ct.assign_records(rec, study)
    assert out.noslot.tolist() == [False, True, True, False]
    assert out.inside.tolist() == [False, False, False, True]

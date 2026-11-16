"""Hour assignment, nearest-camera matching and bootstrap of analysis.coverage_time (synthetic)."""

import numpy as np
import pandas as pd
import polars as pl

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

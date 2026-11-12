"""A5: sampling determinism / stratification and agreement math on synthetic data."""

from __future__ import annotations

import json
from datetime import datetime

import numpy as np
import polars as pl

from labeling import agreement
from labeling.sample import build_manifest, largest_remainder, stratum_of

SMALL = {"n_total": 120, "n_box": 20, "n_overlap": 20, "n_overlap_box": 6, "seed": 7}


def synthetic_fq(n_cams: int = 10) -> pl.DataFrame:
    rows = []
    for c in range(n_cams):
        for day in (25, 28, 29, 31):
            for hour in range(6, 21):
                for minute in (0, 20, 40):
                    ts = datetime(2026, 8, day, hour, minute, c)
                    rows.append({
                        "camera_id": str(100 + c), "ts": ts, "status": "ok" if minute else "blur",
                        "path": f"{100 + c}/{100 + c}_x_{ts:%Y%m%d_%H%M%S}.jpg",
                    })
    return pl.DataFrame(rows)


def test_stratum_rules():
    assert stratum_of(datetime(2026, 8, 25, 6, 30)) == "dawn"
    assert stratum_of(datetime(2026, 8, 25, 12, 0)) == "day"
    assert stratum_of(datetime(2026, 8, 25, 17, 0)) == "dusk"
    assert stratum_of(datetime(2026, 8, 25, 19, 5)) == "night"
    assert stratum_of(datetime(2026, 8, 28, 11, 0)) == "rain_prov"
    assert stratum_of(datetime(2026, 8, 28, 17, 0)) == "dusk"  # outside the 11-16h window
    assert stratum_of(datetime(2026, 8, 29, 18, 59)) == "rain_prov"


def test_largest_remainder_sums():
    out = largest_remainder({"a": 1, "b": 1, "c": 1}, 10)
    assert sum(out.values()) == 10 and max(out.values()) - min(out.values()) <= 1


def test_manifest_deterministic_and_stratified():
    fq = synthetic_fq()
    m1, m2 = build_manifest(fq, **SMALL), build_manifest(fq, **SMALL)
    assert m1.equals(m2)
    assert build_manifest(fq, **{**SMALL, "seed": 8}).equals(m1) is False
    assert m1.height == 120 and m1["frame_id"].n_unique() == 120
    assert set(m1["stratum"]) == {"day", "rain_prov", "night", "dusk", "dawn"}
    per_cam = m1.group_by("camera_id").len()["len"]
    assert m1["camera_id"].n_unique() == 10 and per_cam.min() >= 4
    # only usable frames, at most one per camera-hour
    assert m1.join(fq.filter(pl.col("status") != "ok"), on="path", how="inner").height == 0
    hrs = m1.with_columns(pl.col("ts").str.slice(0, 13).alias("h"))
    assert hrs.group_by("camera_id", "h").len()["len"].max() == 1
    # shares follow the quotas (120 frames: day 48, rain 20, night 24, dusk 16, dawn 12)
    counts = dict(m1.group_by("stratum").len().iter_rows())
    assert counts == {"day": 48, "rain_prov": 20, "night": 24, "dusk": 16, "dawn": 12}


def test_manifest_box_overlap_assignment():
    m = build_manifest(synthetic_fq(), **SMALL)
    assert int(m["in_box_set"].sum()) == 20
    both = m.filter(pl.col("labelers").str.contains(";"))
    assert both.height == 20 and int(both["in_box_set"].sum()) == 6
    solo = m.filter(~pl.col("labelers").str.contains(";"))
    assert solo["labelers"].value_counts()["count"].to_list() == [50, 50]
    assert set(solo["labelers"]) == {"kao", "boomudm"}


def test_weighted_kappa_and_icc():
    a = np.array([0, 1, 2, 3, 4, 5])
    assert agreement.weighted_kappa(a, a) == 1.0
    assert agreement.icc2_1(a, a) == 1.0
    b = np.array([0, 1, 2, 3, 4, 6])
    assert 0.9 < agreement.weighted_kappa(a, b) < 1.0
    assert 0.9 < agreement.icc2_1(a, b) < 1.0
    # systematic disagreement -> kappa/ICC near or below 0
    rev = a[::-1].copy()
    assert agreement.weighted_kappa(a, rev) < 0
    assert agreement.weighted_kappa(np.zeros(5, int), np.zeros(5, int)) == 1.0


def test_class_stats_known_values():
    a, b = np.array([1, 2, 3, 4]), np.array([1, 3, 3, 6])
    s = agreement.class_stats(a, b)
    assert s["exact_match"] == 0.5 and s["mae"] == 0.75 and s["bias_a_minus_b"] == -0.75


def test_box_matching():
    ref = [{"cls": "car", "x": 0, "y": 0, "w": 10, "h": 10},
           {"cls": "person", "x": 50, "y": 50, "w": 5, "h": 10}]
    oth = [{"cls": "car", "x": 1, "y": 1, "w": 10, "h": 10},       # IoU ~0.68 -> match
           {"cls": "motorcycle", "x": 50, "y": 50, "w": 5, "h": 10}]  # wrong class
    assert agreement.match_boxes(ref, oth) == 1


def test_compute_end_to_end(tmp_path):
    manifest = [
        {"frame_id": f"f{i}", "labelers": ["kao", "boomudm"], "in_box_set": False}
        for i in range(4)
    ] + [{"frame_id": "solo", "labelers": ["kao"], "in_box_set": False}]
    base = {"unusable": False, "done": True, "boxes": None}
    for who, cars in (("kao", [1, 2, 3, 4]), ("boomudm", [1, 2, 4, 4])):
        d = tmp_path / who
        d.mkdir()
        for i, n in enumerate(cars):
            counts = {c: 0 for c in agreement.CLASSES} | {"car": n}
            (d / f"f{i}.json").write_text(json.dumps({**base, "counts": counts}))
    res = agreement.compute("kao", "boomudm", labels_dir=tmp_path, manifest=manifest)
    assert res["overlap_frames_in_manifest"] == 4 and res["frames_compared"] == 4
    assert res["classes"]["car"]["exact_match"] == 0.75
    assert res["classes"]["bus"]["exact_match"] == 1.0
    assert abs(res["classes"]["car"]["mae"] - 0.25) < 1e-9


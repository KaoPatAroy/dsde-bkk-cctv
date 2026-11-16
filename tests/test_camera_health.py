"""A13 camera health checks on synthetic images (no real frames, no OCR models needed)."""

from datetime import datetime, timedelta

import cv2
import numpy as np
import polars as pl
import pytest

from pipeline import camera_health as ch


def scene(seed: int) -> np.ndarray:
    """A random 'street': blocks and lines on a grey background, float32 gray at SIG size."""
    rng = np.random.default_rng(seed)
    img = np.full((ch.SIG_H, ch.SIG_W), 120, np.uint8)
    for _ in range(25):
        x, y = int(rng.integers(0, ch.SIG_W - 30)), int(rng.integers(0, ch.SIG_H - 30))
        w, h = int(rng.integers(8, 30)), int(rng.integers(8, 30))
        cv2.rectangle(img, (x, y), (x + w, y + h), int(rng.integers(20, 240)), -1)
    for _ in range(10):
        p = rng.integers(0, [ch.SIG_W, ch.SIG_H, ch.SIG_W, ch.SIG_H])
        cv2.line(img, (int(p[0]), int(p[1])), (int(p[2]), int(p[3])), 255, 2)
    return img.astype(np.float32)


def test_same_scene_robust_to_light_and_traffic():
    base = scene(1)
    ref = ch.edge_signature(base)
    dim = np.clip(base * 0.6 + 10, 0, 255)
    cv2.rectangle(dim, (60, 60), (75, 70), 255, -1)  # a vehicle
    assert ch.edge_ncc(ref, ch.edge_signature(dim)) > 0.8
    assert ch.edge_ncc(ref, ch.edge_signature(base)) == pytest.approx(1.0, abs=1e-4)


def test_different_scene_is_low():
    assert ch.edge_ncc(ch.edge_signature(scene(1)), ch.edge_signature(scene(2))) < ch.SHIFT_NCC


def test_turned_camera_is_low():
    base = scene(3)
    turned = np.roll(base, 40, axis=1)  # camera panned by a quarter of the width
    assert ch.edge_ncc(ch.edge_signature(base), ch.edge_signature(turned)) < ch.SHIFT_NCC


def test_phase_shift_recovers_translation():
    base = scene(4)
    moved = np.roll(base, 6, axis=1)
    dx, dy = ch.phase_shift(base, moved)
    assert dx == pytest.approx(6, abs=1.0)
    assert abs(dy) < 1.0


def test_reference_median_removes_vehicle():
    frames = [scene(5) for _ in range(5)]
    cv2.rectangle(frames[0], (10, 10), (50, 50), 0, -1)
    assert np.array_equal(ch.reference_gray(frames), scene(5))


def test_find_runs():
    assert ch.find_runs([0, 1, 1, 1, 0, 1, 1, 0, 1, 1, 1, 1], 3) == [(1, 3), (8, 11)]
    assert ch.find_runs([1, 1], 3) == []


def test_shift_events_need_consecutive_frames():
    t0 = datetime(2026, 8, 26, 8)
    ts = [t0 + timedelta(minutes=10 * i) for i in range(12)]
    ncc = [0.9, 0.2, 0.9, 0.9, 0.2, 0.2, 0.2, 0.2, 0.9, 0.9, 0.1, 0.1]  # one blip, one event
    ev = ch.shift_events(ts, ncc, ch.SHIFT_NCC, 3)
    assert len(ev) == 1
    assert ev[0]["n_frames"] == 4 and ev[0]["start"] == ts[4] and not ev[0]["persists"]
    ev2 = ch.shift_events(ts, [0.9] * 8 + [0.1] * 4, ch.SHIFT_NCC, 3)
    assert ev2[0]["persists"] and ev2[0]["n_frames"] == 4


def test_shift_run_cannot_span_a_gap():
    t0 = datetime(2026, 8, 26, 8)
    ts = [t0 + timedelta(minutes=10 * i) for i in range(6)]
    ts += [t0 + timedelta(hours=24, minutes=10 * i) for i in range(6)]  # next day
    ev = ch.shift_events(ts, [0.1] * 12, ch.SHIFT_NCC, 8)
    assert ev == []  # 12 low frames, but two separate runs of 6
    ev = ch.shift_events(ts, [0.1] * 12, ch.SHIFT_NCC, 6)
    assert [e["n_frames"] for e in ev] == [6, 6] and ev[1]["persists"]


def test_frozen_stats():
    ts = [datetime(2026, 8, 26, 8) + timedelta(minutes=10 * i) for i in range(10)]
    st = ["ok", "frozen", "ok", "frozen", "frozen", "frozen", "ok", "ok", "frozen", "ok"]
    r = ch.frozen_stats(st, ts)
    assert r["n_frozen"] == 5 and r["longest_frozen_frames"] == 3
    assert r["longest_frozen_hours"] == pytest.approx(0.5)  # observed: 3 slots x 10 min
    assert ch.frozen_stats(["ok", "ok"], ts[:2])["longest_frozen_frames"] == 0


def test_frozen_hours_are_observed_not_wall_clock():
    ts = [datetime(2026, 8, 26, 19, 50), datetime(2026, 8, 26, 20, 0), datetime(2026, 8, 26, 20, 10),
          datetime(2026, 8, 27, 6, 10), datetime(2026, 8, 27, 6, 20)]
    r = ch.frozen_stats(["ok", "frozen", "frozen", "frozen", "frozen"], ts)
    assert r["longest_frozen_frames"] == 4
    assert r["longest_frozen_hours"] == pytest.approx(4 * 10 / 60, abs=0.01)  # not the ~10.5 h wall clock
    assert r["longest_frozen_wall_hours"] > 10


def test_duplicate_pairs_and_distance():
    a, c = scene(6), scene(7)
    b = np.clip(a * 0.8 + 5, 0, 255).astype(np.float32)  # same view, other exposure
    refs = {"118": a, "120": b, "300": c}
    coords = {"118": (13.7, 100.5), "120": (13.7, 100.5009), "300": (13.9, 100.6)}
    pairs = [p for p in ch.candidate_pairs(refs, coords) if p["is_duplicate"]]
    assert [(p["a"], p["b"]) for p in pairs] == [("118", "120")]
    assert 90 < pairs[0]["distance_m"] < 110  # 0.0009 deg lon ~ 97 m at 13.7N
    assert [p for p in ch.candidate_pairs({"1": a, "2": c}) if p["is_duplicate"]] == []


def test_haversine():
    assert ch.haversine_m(0, 0, 0, 0) == 0
    assert ch.haversine_m(0, 0, 0, 1) == pytest.approx(111195, rel=1e-3)


@pytest.mark.parametrize(
    "texts,sod,year",
    [
        (["28-08-2026 Fri", "12:16:43"], 12 * 3600 + 16 * 60 + 43, 2026),
        (["TF2-RW-S11-02", "Aug", "202612:35:14"], 12 * 3600 + 35 * 60 + 14, 2026),
        (["03 Feb 1970", "10:23:21"], 10 * 3600 + 23 * 60 + 21, 1970),
        (["28 Aug2", "2026 12:3642"], None, 2026),
        (["TF2-DD-S64"], None, None),
        (["99:99:99"], None, None),
        (["10.08.26 Mon"], None, None),  # a date, not a time
        (["25.08.2026", "10:01:09"], 10 * 3600 + 60 + 9, 2026),
    ],
)
def test_parse_overlay(texts, sod, year):
    assert ch.parse_overlay(texts) == (sod, year)


def test_clock_offset_wraps_midnight():
    assert ch.clock_offset_s(12 * 3600 + 40, datetime(2026, 8, 28, 12, 0, 0)) == 40
    assert ch.clock_offset_s(23 * 3600 + 59 * 60, datetime(2026, 8, 28, 0, 1, 0)) == -120


def test_clock_summary():
    s = [{"offset_s": o, "year": 2026} for o in (300, 302, 299, 900)]
    r = ch.clock_summary(s, 14)
    assert r["clock_status"] == "ok" and r["clock_offset_s"] == pytest.approx(301)
    assert ch.clock_summary([], 0)["clock_status"] == "no_overlay"
    assert ch.clock_summary([], 4)["clock_status"] == "unreadable"  # text seen, no time read
    assert ch.clock_summary(s[:2], 6)["clock_status"] == "unreadable"
    wild = [{"offset_s": o, "year": 2026} for o in (0, 4000, -9000, 60, 7000)]
    assert ch.clock_summary(wild, 5)["clock_status"] == "inconsistent"
    odd_year = [{"offset_s": 2, "year": 2023}] + [{"offset_s": 2, "year": None}] * 3
    r = ch.clock_summary(odd_year, 4)
    assert r["clock_year"] is None and r["clock_year_obs"] == 2023  # observed, not scored
    misread = [{"offset_s": 2, "year": 2023}] * 5 + [{"offset_s": 2, "year": 2026}]
    assert ch.clock_summary(misread, 6)["clock_year"] is None  # 2023 vs 2026 = OCR digit confusion
    maj = [{"offset_s": 2, "year": 1970}] * 3 + [{"offset_s": 2, "year": None}]
    assert ch.clock_summary(maj, 4)["clock_year"] == 1970


def test_ocr_reads_burned_in_clock():
    pytest.importorskip("rapidocr_onnxruntime")
    img = np.zeros((288, 352, 3), np.uint8) + 90
    cv2.putText(img, "28-08-2026 Fri 12:16:43", (60, 270), cv2.FONT_HERSHEY_SIMPLEX, 0.5,
                (255, 255, 255), 1, cv2.LINE_AA)
    texts = ch._read_strip(ch._make_ocr(), img, top=False)
    sod, year = ch.parse_overlay(texts)
    assert sod == 12 * 3600 + 16 * 60 + 43 and year == 2026


def test_health_score_reasons():
    base = {
        "n_shift_events": 0, "shift_persists": False, "first_shift_start": None,
        "shift_frac": 0.0, "frozen_share": 0.0, "n_frozen": 0, "longest_frozen_frames": 0,
        "longest_frozen_hours": 0.0, "duplicate_of": None, "clock_offset_s": None,
        "clock_year": None, "unusable_share": 0.0,
    }
    assert ch.health_score(base) == (100, [])
    bad = {**base, "n_shift_events": 1, "shift_persists": True, "shift_frac": 0.5,
           "first_shift_start": datetime(2026, 8, 27, 9), "duplicate_of": "120",
           "clock_offset_s": -400.0, "longest_frozen_frames": 8, "longest_frozen_hours": 1.3,
           "n_frozen": 40, "frozen_share": 0.1, "unusable_share": 0.01}
    score, why = ch.health_score(bad)
    assert score == round(100 - 30 - 10 - 25 - 10 - 10 - 0.4)  # frozen counted once
    assert len(why) == 6  # one reason per penalty, including the small unusable one
    assert any("1.3 h observed" in w for w in why)


def _scores(cam: str, ts: list, ncc: list) -> pl.DataFrame:
    return pl.DataFrame({"camera_id": [cam] * len(ts), "path": [f"{cam}/{i}" for i in range(len(ts))],
                         "ts": ts, "ncc": ncc, "dx": [0.0] * len(ts), "dy": [0.0] * len(ts)})


def test_assemble_end_to_end_small_and_network_dip():
    t0 = datetime(2026, 8, 26, 8)
    ts = [t0 + timedelta(minutes=10 * i) for i in range(20)]
    fq = pl.DataFrame([{"camera_id": "1", "ts": t, "path": f"1/{i}", "is_missing": False,
                        "status": "frozen" if i in (3, 4) else "ok"} for i, t in enumerate(ts)])
    cams = pl.DataFrame({"camera_id": ["1"], "location": ["x"], "latitude": [13.7],
                         "longitude": [100.5]})
    mine = _scores("1", ts, [0.9] * 5 + [0.1] * 15)
    healthy = [_scores(f"o{i}", ts, [0.9] * 20) for i in range(25)]
    out = ch.assemble(fq, ch.add_network_baseline(pl.concat([mine, *healthy])), {"1": 20}, [],
                      None, cams)
    r = out.row(0, named=True)
    assert r["n_shift_events"] == 1 and r["shift_persists"] and r["longest_frozen_frames"] == 2
    assert r["clock_status"] == "not_run" and r["health_score"] < 100
    assert r["shift_example_path"].startswith("1/")
    # the same low run while every other camera is low too = weather, not a turned camera
    dip = [_scores(f"o{i}", ts, [0.9] * 5 + [0.2] * 15) for i in range(25)]
    out2 = ch.assemble(fq, ch.add_network_baseline(pl.concat([mine, *dip])), {"1": 20}, [], None,
                       cams)
    assert out2.row(0, named=True)["n_shift_events"] == 0


def test_pick_ocr_frames_two_per_day_near_target_hours():
    ts = [datetime(2026, 8, d, h, m) for d in (25, 26) for h in range(6, 20) for m in (0, 30)]
    df = pl.DataFrame({"path": [f"p{i}" for i in range(len(ts))], "ts": ts})
    picks = ch.pick_ocr_frames(df)
    assert len(picks) == 4
    assert [p[1].hour for p in picks] == [10, 15, 10, 15]


def test_candidate_pairs_lists_close_but_different_views():
    refs = {"603": scene(8), "604": scene(9)}
    coords = {"603": (13.7, 100.5), "604": (13.7, 100.5002)}
    pairs = ch.candidate_pairs(refs, coords)
    assert len(pairs) == 1 and not pairs[0]["is_duplicate"] and pairs[0]["distance_m"] < 30


def test_output_matches_findings_contract(tmp_path):
    """The gold table must be readable by pipeline.findings.camera_health (contract columns)."""
    from pipeline import findings

    t0 = datetime(2026, 8, 26, 8)
    ts = [t0 + timedelta(minutes=10 * i) for i in range(20)]
    fq = pl.concat([
        pl.DataFrame([{"camera_id": c, "ts": t, "path": f"{c}/{i}", "is_missing": False,
                       "status": "frozen" if (c == "2" and i > 4) else "ok"}
                      for i, t in enumerate(ts)]) for c in ("1", "2")])
    scores = pl.concat([_scores(c, ts, [0.9] * 20) for c in ("1", "2")])
    cams = pl.DataFrame({"camera_id": ["1", "2"], "location": ["a", "b"], "latitude": [13.7] * 2,
                         "longitude": [100.5] * 2})
    out = ch.assemble(fq, ch.add_network_baseline(scores), {"1": 20, "2": 20}, [], None, cams)
    out.write_parquet(tmp_path / "camera_health.parquet")
    rows = findings.camera_health(tmp_path)
    assert {r["camera_id"] for r in rows} == {"1", "2"}
    by = {r["camera_id"]: r for r in rows}
    assert by["1"]["score"] == 1.0 and by["1"]["reasons"] == []  # healthy: no reasons at all
    assert 0 <= by["2"]["score"] < 1 and isinstance(by["2"]["score"], float)
    assert all(isinstance(x, str) for x in by["2"]["reasons"]) and by["2"]["reasons"]
    sch = pl.read_parquet(tmp_path / "camera_health.parquet").schema
    assert sch["camera_id"] == pl.String and sch["reasons"] == pl.List(pl.String)
    assert sch["score"] == pl.Float64


def test_cache_params_change_when_inputs_change(tmp_path, monkeypatch):
    a = ch.cache_params(tmp_path, 100)
    assert a == ch.cache_params(tmp_path, 100)
    assert a != ch.cache_params(tmp_path, 101)
    assert a != ch.cache_params(tmp_path / "other", 100)
    monkeypatch.setattr(ch, "GRID", (3, 3))
    assert a != ch.cache_params(tmp_path, 100)

"""A15 context-validity building blocks on tiny synthetic data."""

from __future__ import annotations

import numpy as np
import polars as pl

from analysis import context_validity as cv


def _slots(rows):
    return pl.DataFrame(rows, schema=["camera_id", "date", "hour", "is_rain", "status"], orient="row")


def test_rain_diff_is_within_same_hour():
    # cam A: hour 8 dry (all ok); hour 15 has rain slots (half ok) and dry slots (all ok).
    # hour 8 has no rain slot, so it must not enter; naive pooling would dilute the difference.
    rows = []
    for d in (1, 2, 3):  # 3 rain camera-hours at hour 15, 3 dry camera-hours at hour 15
        rows += [("A", d, 15, True, "ok"), ("A", d, 15, True, "missing")]
        rows += [("A", d + 10, 15, False, "ok"), ("A", d + 10, 15, False, "ok")]
    rows += [("A", d, 8, False, "ok") for d in range(20, 30)]
    d = cv.camera_rain_diffs(_slots(rows))
    assert d.height == 1
    assert d["ok"][0] == -50.0  # 50% ok in rain vs 100% in dry, same hour
    assert d["missing"][0] == 50.0


def test_rain_diff_weights_by_rain_slots_and_needs_three_hours_each():
    rows = []
    for d in (1, 2, 3):  # hour 9: 3 rain slots/day all ok vs dry all ok -> diff 0
        rows += [("A", d, 9, True, "ok")] * 3 + [("A", d + 5, 9, False, "ok")]
    for d in (1, 2, 3):  # hour 10: 1 rain slot/day not ok vs dry ok -> diff -100, weight 3 vs 9
        rows += [("A", d, 10, True, "frozen"), ("A", d + 5, 10, False, "ok")]
    rows += [("B", 1, 9, True, "ok"), ("B", 2, 9, False, "ok")]  # too few camera-hours
    d = cv.camera_rain_diffs(_slots(rows))
    assert d["camera_id"].to_list() == ["A"]
    assert np.isclose(d["ok"][0], (0 * 9 + -100 * 3) / 12)


def test_summarize_diffs_reproducible_and_ordered():
    v = np.array([-3.0, -1.0, 0.0, 0.0, 2.0, 5.0])
    a, b = cv.summarize_diffs(v, 500), cv.summarize_diffs(v, 500)
    assert a == b
    assert a["n_cameras"] == 6 and a["median_pp"] == 0.0
    assert a["mean_ci95"][0] <= a["mean_pp"] <= a["mean_ci95"][1]
    assert cv.summarize_diffs(np.array([]))["n_cameras"] == 0


def test_tertiles_and_attach_context():
    lab = cv.tertile_labels({"a": 1.0, "b": 2.0, "c": 3.0, "d": 4.0, "e": 5.0, "f": 6.0, "g": np.nan})
    assert [lab[k] for k in "abcdef"] == ["small", "small", "mid", "mid", "large", "large"]
    assert "g" not in lab
    rain = pl.DataFrame({"camera_id": ["1", "1"], "date": ["2026-08-25"] * 2, "hour": [10, 11],
                         "is_rain": [True, False]})
    rows = [{"frame_id": "1_20260825_104500", "camera_id": "1"}, {"frame_id": "2_20260825_104500", "camera_id": "2"}]
    out = cv.attach_context(rows, rain, {"1": "primary"})
    assert out[0]["is_rain"] is True and out[0]["road_class"] == "primary"
    assert out[1]["is_rain"] is None and out[1]["road_class"] == "unknown"


def _row(cam, hum_moto, ai_moto, band="day", rain=False, road="primary"):
    return {"frame_id": f"{cam}_20260825_100000", "camera_id": cam, "band": band, "is_rain": rain,
            "road_class": road, "H": np.array([10.0, hum_moto, 0, 0]), "Y": np.array([10.0, ai_moto, 0, 0])}


def test_group_stats_and_spearman_on_synthetic_cameras():
    rows = [_row(str(i), 10.0, float(i)) for i in range(1, 9)]  # AI finds i of 10 motos
    area = {str(i): float(i * 100) for i in range(1, 9)}  # bigger box -> higher ratio
    r2 = cv.run_r2(rows, 200)
    g = r2["road_class_day"]["primary"]
    assert g["n_cameras"] == 8 and g["n_frames"] == 8
    assert np.isclose(g["ai_over_human_moto_count"], 36 / 80, atol=0.01)
    assert r2["road_class_day"]["secondary"]["n_frames"] == 0
    assert r2["rain_vs_dry_day"]["rain"]["n_frames"] == 0
    r3 = cv.run_r3(rows, area, 200)
    t = r3["all_labelled_frames"]["tertiles"]
    assert t["small"]["ai_over_human_moto_count"] < t["large"]["ai_over_human_moto_count"]
    assert r3["all_labelled_frames"]["spearman_area_vs_ai_over_human_ratio"]["spearman_rho"] == 1.0


def test_run_r1_join_null_rain_dropped_and_outage_sensitivity(tmp_path):
    from datetime import date

    q, rain = [], []

    def add(d, h, is_rain, statuses, has_rain_row=True):
        q.extend(("A", date(2026, 8, d), h, s) for s in statuses)
        if has_rain_row:
            rain.append(("A", f"2026-08-{d:02d}", h, is_rain))

    for d in (25, 26, 28):  # hour 10 rain: half ok
        add(d, 10, True, ["ok", "missing"])
    for d in (29, 30, 31):
        add(d, 10, False, ["ok", "ok"])
    add(27, 7, True, ["missing"])  # outage slot (27 Aug, 07h) in rain
    for d in (25, 26):
        add(d, 7, True, ["ok"])
    for d in (29, 30, 31):
        add(d, 7, False, ["ok"])
    add(24, 10, False, ["missing"], has_rain_row=False)  # no gauge row: dropped, not counted as dry
    (tmp_path / "bronze").mkdir()
    (tmp_path / "gold").mkdir()
    pl.DataFrame(q, schema={"camera_id": pl.String, "date": pl.Date, "hour": pl.Int8, "status": pl.String},
                 orient="row").write_parquet(tmp_path / "bronze" / "frame_quality.parquet")
    pl.DataFrame(rain, schema={"camera_id": pl.String, "date": pl.String, "hour": pl.Int64,
                               "is_rain": pl.Boolean}, orient="row"
                 ).with_columns(gauge_dist_m=pl.lit(800.0)).write_parquet(tmp_path / "gold" / "camera_hourly_rain.parquet")
    pl.DataFrame({"camera_id": ["A"]}).write_parquet(tmp_path / "gold" / "camera_summary.parquet")

    res = cv.run_r1(tmp_path, 100)
    assert res["n_slots_without_rain_row"] == 1
    assert res["main"]["n_cameras_eligible"] == 1
    assert np.isclose(res["main"]["metrics"]["ok"]["mean_pp"], -(100 / 3 * 3 + 50 * 6) / 9, atol=0.01)
    excl = res["sensitivity_excl_27aug_06_08h"]["metrics"]["ok"]["mean_pp"]
    assert np.isclose(excl, -37.5, atol=0.01)  # outage slot removed -> result changes


def test_r2_excludes_night_and_unknown_rain_rows():
    rows = [_row("1", 10.0, 2.0), _row("2", 10.0, 2.0, band="night", rain=True),
            _row("3", 10.0, 2.0, rain=None)]
    r2 = cv.run_r2(rows, 100)
    assert r2["n_day_frames"] == 2 and r2["n_day_frames_without_rain_row"] == 1
    assert r2["rain_vs_dry_day"]["dry"]["n_frames"] == 1  # only camera 1
    assert r2["rain_vs_dry_day"]["rain"]["n_frames"] == 0  # the rainy frame is night
    assert r2["road_class_day"]["primary"]["n_frames"] == 2  # road groups keep the unknown-rain day frame


def test_spearman_constant_input_gives_null_not_nan():
    rows = [_row(str(i), 10.0, 5.0) for i in range(1, 7)]  # identical AI/human ratio everywhere
    area = {str(i): float(i) for i in range(1, 7)}
    s = cv.camera_ratio_spearman(rows, area, 50)
    assert s["spearman_rho"] is None and s["ci95"] == [None, None]

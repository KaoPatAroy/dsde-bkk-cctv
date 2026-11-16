"""A19 failure triage on a tiny synthetic table."""

import json
from datetime import datetime, timedelta

import polars as pl

from pipeline import failure_triage as ft


def make() -> pl.DataFrame:
    """10 cameras, 4 bins. Bin 1: 3/10 lost (event at 20 %). Bin 3: camera c0 lost alone."""
    t0 = datetime(2026, 8, 25, 6, 0, 5)
    rows = []
    for b in range(4):
        for c in range(10):
            lost = (b == 1 and c < 3) or (b == 3 and c == 0)
            rows.append((f"c{c}", t0 + timedelta(minutes=10 * b, seconds=c), "missing" if lost else "ok"))
    return pl.DataFrame(rows, schema=["camera_id", "ts", "status"], orient="row")


def test_bins_and_events():
    fq = make()
    bins = ft.bin_table(fq)
    assert bins.height == 4 and set(bins["n_expected"]) == {10}
    ev = ft.merge_events(bins, fq, 0.20)
    assert len(ev) == 1 and ev[0]["n_cameras_affected"] == 3
    assert ev[0]["start"] == "2026-08-25 06:10:00" and ev[0]["end"] == "2026-08-25 06:20:00"
    assert len(ft.merge_events(bins, fq, 0.10)) == 2  # the lone camera is 10 %
    assert len(ft.merge_events(bins, fq, 0.40)) == 0


def test_classification_and_json_strict():
    fq = make()
    res = ft.run(fq)
    t = res["thresholds"]["20"]
    assert (t["n_lost_shared"], t["n_lost_specific"]) == (3, 1)
    assert t["top_cameras_specific"][0]["camera_id"] == "c0"
    assert res["thresholds"]["10"]["n_lost_specific"] == 0
    json.dumps(res, allow_nan=False)


def test_adjacent_bins_merge():
    fq = make().with_columns(
        pl.when((pl.col("ts").dt.minute() >= 20) & (pl.col("camera_id").is_in(["c1", "c2"])))
        .then(pl.lit("blank"))
        .otherwise(pl.col("status"))
        .alias("status")
    )
    ev = ft.merge_events(ft.bin_table(fq), fq, 0.20)
    assert len(ev) == 1 and ev[0]["n_bins"] >= 2


def test_events_list_camera_ids_and_expected_range():
    fq = make()
    bins = ft.bin_table(fq)
    ev = ft.merge_events(bins, fq, 0.20)[0]
    assert ev["camera_ids"] == ["c0", "c1", "c2"]
    assert ev["n_cameras_expected_in_event_bins"] == {"min": 10, "max": 10}
    res = ft.run(fq)
    assert res["thresholds"]["10"]["events"][1]["camera_ids"] == ["c0"]
    json.dumps(res, allow_nan=False)

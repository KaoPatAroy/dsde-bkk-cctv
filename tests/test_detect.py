"""Tests for pure functions in pipeline.detect and pipeline.frame_counts (synthetic data)."""

from datetime import datetime

import polars as pl
import pytest

from pipeline.detect import (
    CONF_FLOOR,
    SCHEMA,
    boxes_to_rows,
    chunk_ids,
    collect_parts,
    keep_detection,
    part_tag,
    split_decoded,
)
from pipeline.frame_counts import COUNT_COLS, count_frames, usable_frames

T = datetime(2026, 8, 25, 9, 0)


def test_keep_detection_filters_class_and_floor():
    assert keep_detection(3, 0.5)  # motorcycle
    assert not keep_detection(16, 0.9)  # dog
    assert not keep_detection(2, CONF_FLOOR - 0.01)
    assert keep_detection(2, CONF_FLOOR)


def test_boxes_to_rows_drops_unwanted():
    meta = {"camera_id": "1", "ts": T, "path": "1/a.jpg"}
    rows = boxes_to_rows(
        meta, [2, 16, 3, 7], [0.9, 0.9, 0.05, 0.3],
        [[0, 0, 10, 10]] * 4, "m", 640,
    )
    assert [r["class_name"] for r in rows] == ["car", "truck"]
    assert rows[0]["x2"] == 10.0 and rows[0]["imgsz"] == 640


def _det(rows):
    return pl.DataFrame(
        rows, schema={k: v for k, v in SCHEMA.items()}, orient="row"
    ) if rows else pl.DataFrame(schema=SCHEMA)


def _row(path, cls, conf):
    ids = {"person": 0, "bicycle": 1, "car": 2, "motorcycle": 3, "bus": 5, "truck": 7}
    return ("1", T, path, cls, ids[cls], conf, 0.0, 0.0, 1.0, 1.0, "m", 640)


def test_count_frames_threshold_and_zero_fill():
    frames = pl.DataFrame({"camera_id": ["1", "1"], "ts": [T, T], "path": ["a", "b"]})
    det = _det([
        _row("a", "car", 0.9), _row("a", "car", 0.3), _row("a", "car", 0.2),
        _row("a", "motorcycle", 0.5),
    ])
    fc = count_frames(det, frames, conf=0.25)
    a = fc.filter(pl.col("path") == "a").row(0, named=True)
    b = fc.filter(pl.col("path") == "b").row(0, named=True)
    assert a["n_car"] == 2 and a["n_motorcycle"] == 1 and a["n_bus"] == 0
    assert all(b[c] == 0 for c in COUNT_COLS)  # frame without detections kept with zeros
    assert fc.height == 2


def _write_part(parts, cid, rows):
    _det(rows).write_parquet(parts / f"{cid}.parquet")


def test_collect_parts_ignores_stale_and_dedupes(tmp_path):
    ids = chunk_ids(["a", "b", "c"], chunk=2)  # two chunks
    assert len(ids) == 2
    _write_part(tmp_path, ids[0], [_row("a", "car", 0.9)])
    _write_part(tmp_path, ids[1], [_row("c", "car", 0.8), _row("c", "car", 0.8)])  # duplicate
    _write_part(tmp_path, "stale0000000", [_row("zzz", "bus", 0.9)])  # old frame list
    det = collect_parts(tmp_path, ids)
    assert sorted(det["path"].to_list()) == ["a", "c"]


def test_chunk_ids_resume_is_deterministic():
    assert chunk_ids(["a", "b", "c"], chunk=2) == chunk_ids(["a", "b", "c"], chunk=2)
    assert chunk_ids(["a", "b", "c"], chunk=2) != chunk_ids(["a", "b", "x"], chunk=2)


def test_part_tag_includes_model_size_floor():
    assert part_tag("yolo26m", 640, "all") == "yolo26m_640_c010_all"


def test_split_decoded_reports_failures():
    batch = [("1", T, "ok.jpg"), ("1", T, "bad.jpg")]
    valid, failed = split_decoded(batch, ["img", None])
    assert [m[2] for m, _ in valid] == ["ok.jpg"]
    assert failed == ["bad.jpg"]


def test_usable_frames_raises_on_partial_run_and_excludes_failed():
    ok = pl.DataFrame({"camera_id": ["1"] * 3, "ts": [T] * 3, "path": ["a", "b", "c"]})
    cov = pl.DataFrame({"path": ["a", "b"], "decode_failed": [False, True]})
    with pytest.raises(ValueError, match="1 ok frames"):
        usable_frames(ok, cov)
    cov_full = pl.DataFrame({"path": ["a", "b", "c"], "decode_failed": [False, True, False]})
    assert usable_frames(ok, cov_full)["path"].to_list() == ["a", "c"]

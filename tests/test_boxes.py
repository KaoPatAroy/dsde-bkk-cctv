"""Tests for pipeline.boxes.clip_to_frame."""

import polars as pl

from pipeline.boxes import clip_to_frame


def _det(rows):
    return pl.DataFrame(rows, schema={"path": pl.String, "x1": pl.Float32, "y1": pl.Float32,
                                      "x2": pl.Float32, "y2": pl.Float32})


def test_clips_to_each_frames_own_size():
    det = _det([("a.jpg", -5.0, -3.0, 384.0, 300.0), ("b.jpg", -1.0, 10.0, 400.0, 270.0)])
    inv = pl.DataFrame({"path": ["a.jpg", "b.jpg"], "width": [352, 348], "height": [288, 261]})
    out = clip_to_frame(det, inv).sort("path")
    assert out.row(0) == ("a.jpg", 0.0, 0.0, 352.0, 288.0)
    assert out.row(1) == ("b.jpg", 0.0, 10.0, 348.0, 261.0)


def test_drops_boxes_entirely_outside_and_falls_back_to_default_size():
    det = _det([("c.jpg", 360.0, 10.0, 384.0, 50.0), ("c.jpg", 10.0, 10.0, 20.0, 20.0)])
    out = clip_to_frame(det, None)  # no inventory -> 352x288
    assert out.height == 1
    assert out.row(0) == ("c.jpg", 10.0, 10.0, 20.0, 20.0)


def test_in_bounds_boxes_unchanged_and_columns_preserved():
    det = _det([("a.jpg", 1.0, 2.0, 3.0, 4.0)]).with_columns(conf=pl.lit(0.9))
    inv = pl.DataFrame({"path": ["a.jpg"], "width": [352], "height": [288]})
    out = clip_to_frame(det, inv)
    assert out.columns == det.columns
    assert out.row(0) == det.row(0)

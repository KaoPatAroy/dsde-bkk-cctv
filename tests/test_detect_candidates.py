"""Tests for the pure helpers of pipeline.detect_candidates (tiling geometry, NMS merge)."""

import numpy as np

from pipeline.detect_candidates import (
    detect_frame_tiled,
    merge_nms,
    suppress_contained,
    tile_boxes,
)


def test_tile_boxes_cover_frame_with_overlap():
    tiles = tile_boxes(352, 288, grid=2, overlap=0.2)
    assert len(tiles) == 4
    assert min(t[0] for t in tiles) == 0 and max(t[2] for t in tiles) == 352
    assert min(t[1] for t in tiles) == 0 and max(t[3] for t in tiles) == 288
    tw = tiles[0][2] - tiles[0][0]
    shared = tiles[0][2] - tiles[1][0]  # horizontal neighbours
    assert abs(shared / tw - 0.2) < 0.03


def test_merge_nms_dedupes_same_class_keeps_other_class():
    boxes = np.array([[0, 0, 10, 10], [1, 1, 10, 10], [0, 0, 10, 10]], dtype=np.float32)
    conf = np.array([0.9, 0.5, 0.6], dtype=np.float32)
    cls = np.array([3, 3, 2])  # motorcycle x2 overlap, one car on the same box
    _b, p, c = merge_nms(boxes, conf, cls, iou=0.5)
    assert sorted(c.tolist()) == [2, 3]
    assert p[c == 3][0] == np.float32(0.9)


def test_suppress_contained_drops_partial_duplicate():
    boxes = np.array([[0, 0, 20, 40], [0, 20, 20, 40], [50, 0, 70, 40]], dtype=np.float32)
    conf = np.array([0.9, 0.6, 0.5], dtype=np.float32)
    cls = np.array([3, 3, 3])
    b, p, _ = suppress_contained(boxes, conf, cls)
    assert len(b) == 2  # the lower half of box 0 is a duplicate, box 2 is separate
    assert sorted(p.tolist()) == [np.float32(0.5), np.float32(0.9)]


def test_suppress_contained_keeps_other_class():
    boxes = np.array([[0, 0, 20, 40], [0, 20, 20, 40]], dtype=np.float32)
    _, _, c = suppress_contained(boxes, np.array([0.9, 0.6], np.float32), np.array([3, 0]))
    assert sorted(c.tolist()) == [0, 3]


def test_detect_frame_tiled_maps_tile_box_to_frame_coords():
    h, w = 288, 352
    img = np.zeros((h, w, 3), dtype=np.uint8)
    tiles = tile_boxes(w, h)
    x0, y0, _, _ = tiles[3]  # bottom-right tile

    def stub(_model, imgs):
        assert len(imgs) == 5 and imgs[0].shape[:2] == (h, w)
        empty = (np.zeros(0), np.zeros(0), np.zeros((0, 4), np.float32))
        outs = [empty] * 5
        # one motorcycle at (10, 20)-(30, 60) in the LAST tile's local coordinates
        outs[4] = (np.array([3]), np.array([0.8]), np.array([[10, 20, 30, 60]], np.float32))
        return outs

    cls, conf, boxes = detect_frame_tiled(None, img, predict_fn=stub)
    assert cls.tolist() == [3] and np.isclose(conf[0], 0.8)
    assert boxes[0].tolist() == [10 + x0, 20 + y0, 30 + x0, 60 + y0]


def test_merge_nms_empty():
    b, *_ = merge_nms(np.zeros((0, 4), np.float32), np.zeros(0), np.zeros(0))
    assert len(b) == 0


def test_run_config_full_resumable_and_records_decode_failures(tmp_path, monkeypatch):
    from datetime import datetime

    import polars as pl

    import pipeline.detect_candidates as dc

    frames = pl.DataFrame({
        "camera_id": ["1", "1", "2"],
        "ts": [datetime(2026, 8, 25, 6, 0), datetime(2026, 8, 25, 6, 10), datetime(2026, 8, 25, 6, 0)],
        "path": ["1/a.jpg", "1/bad.jpg", "2/c.jpg"],
    })
    monkeypatch.setattr(dc, "_read", lambda p: None if "bad" in p else np.zeros((288, 352, 3), np.uint8))
    calls = []

    def fake_predict(model, imgs):
        calls.append(len(imgs))
        return [(np.array([3.0]), np.array([0.9]), np.array([[10.0, 10.0, 50.0, 40.0]])) for _ in imgs]

    s1 = dc.run_config_full("fake", "unused", False, frames, out_dir=tmp_path, model=object(),
                            predict_fn=fake_predict)
    dest = tmp_path / "fake"
    det = pl.read_parquet(dest / "detections.parquet")
    fr = pl.read_parquet(dest / "frames.parquet")
    assert s1["frames"] == 3 and s1["decode_failed"] == 1 and det.height == 2
    assert set(det["class_name"]) == {"motorcycle"} and set(det["model"]) == {"fake"}
    assert fr.filter(pl.col("decode_failed"))["path"].to_list() == ["1/bad.jpg"]
    n_calls = len(calls)
    s2 = dc.run_config_full("fake", "unused", False, frames, out_dir=tmp_path, model=object(),
                            predict_fn=fake_predict)
    assert s2["chunks_skipped_resume"] == 1 and len(calls) == n_calls + 1  # only the warm-up
    assert pl.read_parquet(dest / "detections.parquet").height == 2

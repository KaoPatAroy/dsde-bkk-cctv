"""Tests for the pure helpers of pipeline.detect_candidates (tiling geometry, NMS merge)."""

import numpy as np

from pipeline.detect_candidates import merge_nms, tile_boxes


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


def test_merge_nms_empty():
    b, *_ = merge_nms(np.zeros((0, 4), np.float32), np.zeros(0), np.zeros(0))
    assert len(b) == 0

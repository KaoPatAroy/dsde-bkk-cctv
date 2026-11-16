"""Tests for analysis.error_taxonomy (synthetic data only)."""

from __future__ import annotations

import numpy as np

from analysis import error_taxonomy as T
from analysis.eval_detector import match_greedy


def test_match_flags_basic():
    gt = [(0, 0, 10, 10), (50, 50, 60, 60), (100, 100, 110, 110)]
    dets = [(1, 1, 10, 10, 0.5), (50, 50, 60, 61, 0.6), (200, 200, 210, 210, 0.9)]
    assert T.match_flags(gt, dets) == [True, True, False]


def test_match_flags_one_to_one_and_threshold():
    gt = [(0, 0, 10, 10)]
    assert T.match_flags(gt, [(0, 0, 10, 10, 0.4), (0, 0, 10, 10, 0.9)]) == [True]
    assert T.match_flags(gt, [(5, 0, 15, 10, 0.9)]) == [False]  # IoU 1/3 < 0.5
    assert T.match_flags([], [(0, 0, 1, 1, 0.9)]) == []


def test_match_flags_consistent_with_match_greedy():
    rng = np.random.default_rng(1)
    for _ in range(50):
        gt = [(x, y, x + w, y + h) for x, y, w, h in rng.uniform(0, 40, (5, 4)) + [0, 0, 5, 5]]
        dets = [(x, y, x + w, y + h, c) for x, y, w, h, c in rng.uniform(0, 40, (6, 5)) + [0, 0, 5, 5, 0]]
        assert sum(T.match_flags(gt, dets)) == match_greedy(gt, dets)[0]


def test_boot_rate_and_null_ci_for_single_camera():
    rows = [{"camera_id": "1", "hit": True}, {"camera_id": "1", "hit": False}]
    g = T.boot_rate(rows, lambda r: r["hit"], np.random.default_rng(0), 50)
    assert g["rate_pct"] == 50.0 and g["n_cameras"] == 1 and g["ci95"] == [None, None]
    rows += [{"camera_id": "2", "hit": True}, {"camera_id": "3", "hit": False}]
    g = T.boot_rate(rows, lambda r: r["hit"], np.random.default_rng(0), 200)
    assert g["n_boxes"] == 4 and g["n_cameras"] == 3 and g["ci95"][0] <= 50.0 <= g["ci95"][1]
    assert T.boot_rate([], lambda r: True, np.random.default_rng(0))["rate_pct"] is None


def test_clean_removes_nan():
    assert T.clean({"a": float("nan"), "b": [np.float32(1.5), np.int64(2)]}) == {"a": None, "b": [1.5, 2]}

"""RQ1 human reference: mean of every labeller who finished a frame (the pre-registered rule)."""

from __future__ import annotations

import json

from analysis import rq1_figure as rq

COUNTS0 = {"car": 0, "motorcycle": 0, "bus": 0, "truck": 0, "person": 0, "bicycle": 0}


def _label(root, labeler, fid, done=True, unusable=False, **counts):
    d = root / labeler
    d.mkdir(parents=True, exist_ok=True)
    rec = {"frame_id": fid, "labeler": labeler, "done": done, "unusable": unusable,
           "counts": {**COUNTS0, **counts}}
    (d / f"{fid}.json").write_text(json.dumps(rec), encoding="utf-8")


def test_shared_frame_is_mean_of_both_labellers(tmp_path):
    _label(tmp_path, "kao", "1_20260825_080000", motorcycle=4, car=6)
    _label(tmp_path, "boomudm", "1_20260825_080000", motorcycle=5, car=8)
    _label(tmp_path, "kao", "2_20260825_090000", motorcycle=3)
    h = rq.human_counts(tmp_path)
    assert h["1_20260825_080000"]["motorcycle"] == 4.5
    assert h["1_20260825_080000"]["car"] == 7.0
    assert h["2_20260825_090000"]["motorcycle"] == 3.0  # single labeller: own count


def test_unfinished_label_is_ignored_and_any_unusable_drops_the_frame(tmp_path):
    _label(tmp_path, "kao", "1_20260825_080000", motorcycle=4)
    _label(tmp_path, "boomudm", "1_20260825_080000", done=False, motorcycle=40)
    _label(tmp_path, "kao", "2_20260825_090000", motorcycle=3)
    _label(tmp_path, "boomudm", "2_20260825_090000", unusable=True)
    h = rq.human_counts(tmp_path)
    assert h["1_20260825_080000"]["motorcycle"] == 4.0
    assert "2_20260825_090000" not in h

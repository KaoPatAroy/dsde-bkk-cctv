"""Exploratory calibration: fitted on TUNE day frames only, scales/thresholds/variant behave."""

from datetime import datetime

import numpy as np
import polars as pl

from analysis import calibrate_detector as C
from analysis import eval_detector as E


def _cand(rows):
    """rows: (frame_id, class_name, conf)."""
    det = pl.DataFrame({
        "camera_id": [r[0].split("_")[0] for r in rows],
        "ts": [datetime.strptime(r[0].split("_", 1)[1], "%Y%m%d_%H%M%S") for r in rows],
        "path": ["p"] * len(rows), "class_name": [r[1] for r in rows],
        "conf": [r[2] for r in rows], "x1": [0.0] * len(rows), "y1": [0.0] * len(rows),
        "x2": [5.0] * len(rows), "y2": [5.0] * len(rows),
    })
    fids = sorted({r[0] for r in rows})
    frames = pl.DataFrame({
        "camera_id": [f.split("_")[0] for f in fids],
        "ts": [datetime.strptime(f.split("_", 1)[1], "%Y%m%d_%H%M%S") for f in fids],
        "decode_failed": [False] * len(fids)})
    return E.Candidates(det, frames, "fake")


IDS = ["1_20260825_100000", "1_20260825_101000", "2_20260825_100000", "2_20260825_101000"]


def test_truck_as_car_folds_trucks():
    cand = _cand([(IDS[0], "car", 0.9), (IDS[0], "truck", 0.9), (IDS[0], "motorcycle", 0.9)])
    Y = C.vehicle_counts(cand, IDS[:1], np.full(4, 0.5), "truck_as_car")
    assert Y[0].tolist() == [2.0, 1.0, 0.0, 0.0]
    assert C.vehicle_counts(cand, IDS[:1], np.full(4, 0.5), "plain")[0].tolist() == [1, 1, 0, 1]


def test_fit_scale_matches_tune_totals_and_handles_zero():
    H = np.array([[4.0, 2.0, 0.0, 0.0], [2.0, 4.0, 1.0, 0.0]])
    Y = np.array([[2.0, 1.0, 0.0, 0.0], [1.0, 1.0, 0.0, 0.0]])
    s = C.fit_scale(H, Y)
    assert s.tolist() == [2.0, 3.0, 1.0, 1.0]
    assert np.allclose((Y * s).sum(0)[:2], H.sum(0)[:2])


def test_fit_uses_only_the_frames_it_is_given():
    # detector sees 1 motorcycle per frame; humans 3 on tune frames -> scale 3
    rows = [(f, "motorcycle", 0.9) for f in IDS] + [(f, "car", 0.9) for f in IDS]
    cand = _cand(rows)
    H_tune = np.array([[1.0, 3.0, 0.0, 0.0], [1.0, 3.0, 0.0, 0.0]])
    fit = C.fit_config(cand, IDS[:2], H_tune, grid=[0.5])
    assert np.isclose(fit["scale"][1], 3.0) and np.isclose(fit["scale"][0], 1.0)


def test_evaluate_ignores_test_labels_when_fitting():
    rows = [(f, "motorcycle", 0.9) for f in IDS] + [(f, "car", 0.9) for f in IDS]
    cand = _cand(rows)
    frames = [{"frame_id": f, "band": "day"} for f in IDS]
    avail = np.ones((4, len(E.CLASSES)), bool)
    test = np.array([False, False, True, True])
    H = np.zeros((4, len(E.CLASSES)))
    H[:, 0], H[:, 1] = 1.0, 3.0
    a = C.evaluate(cand, frames, H, avail, test)
    H2 = H.copy()
    H2[2:, 1] = 50.0  # change TEST labels only
    b = C.evaluate(cand, frames, H2, avail, test)
    assert a["fit"] == b["fit"]  # nothing fitted on TEST
    assert a["test_day_pass"]["motorcycle"] and not b["test_day_pass"]["motorcycle"]

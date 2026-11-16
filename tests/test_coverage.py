"""Distance / buffer / dedup logic of analysis.coverage on tiny synthetic data (metric coords)."""

import numpy as np
import pandas as pd

from analysis import coverage as cv


def test_dedup_keeps_earlier_row():
    xy = np.array([[0.0, 0.0], [5.0, 0.0], [100.0, 0.0], [104.0, 0.0], [300.0, 0.0]])
    assert cv.dedup_points(xy, 10).tolist() == [True, False, True, False, True]


def test_dedup_boundary_and_empty():
    assert cv.dedup_points(np.array([[0.0, 0.0], [10.0, 0.0]]), 10).tolist() == [True, False]
    assert cv.dedup_points(np.zeros((0, 2)), 10).tolist() == []


def test_nearest_distance_and_index():
    cams = np.array([[0.0, 0.0], [1000.0, 0.0]])
    rec = np.array([[30.0, 40.0], [900.0, 0.0]])
    d, i = cv.nearest(rec, cams)
    assert np.allclose(d, [50.0, 100.0])
    assert i.tolist() == [0, 1]


def test_share_within_inclusive_edge_and_mask():
    d = np.array([50.0, 100.0, 101.0, 260.0, 600.0])
    s = cv.share_within(d, (100, 250, 500))
    assert [s[t]["n_within"] for t in (100, 250, 500)] == [2, 3, 4]
    assert s[500]["share"] == 0.8
    m = cv.share_within(d, (100,), mask=np.array([True, False, False, True, True]))
    assert m[100] == {"n": 3, "n_within": 1, "share": 0.333}


def test_valid_coord_mask():
    lat = [13.75, 0.0, np.nan, 20.0, 13.75]
    lon = [100.5, 0.0, 100.5, 100.5, 120.0]
    assert cv.valid_coord_mask(lat, lon).tolist() == [True, False, False, False, False]


def test_project_distance_roughly_metric():
    xy = cv.project([13.75, 13.76], [100.5, 100.5])
    assert abs(np.hypot(*(xy[1] - xy[0])) - 1105) < 15  # 0.01 deg lat ~ 1.1 km


def test_build_cameras_study_wins_and_drops_invalid():
    study = pd.DataFrame({"camera_id": ["1"], "latitude": [13.75], "longitude": [100.5]})
    reg = pd.DataFrame({
        "registry_id": [10, 11, 12], "lat": [13.75, 13.80, 0.0], "lon": [100.50004, 100.5, 0.0],
        "district_norm": ["เขตA", "B", "C"]})
    cams, qa = cv.build_cameras(reg, study, {"1": "S"})
    assert qa["n_invalid_coords"] == 1 and qa["n_registry_dropped_as_dup_of_cameras"] == 1
    assert cams.source.tolist() == ["study", "registry"]
    assert cams.district.tolist() == ["S", "B"]


def test_dedup_protect_keeps_close_study_rows():
    xy = np.array([[0.0, 0.0], [3.0, 0.0], [6.0, 0.0]])
    keep = cv.dedup_points(xy, 10, protect=np.array([True, True, False]))
    assert keep.tolist() == [True, True, False]

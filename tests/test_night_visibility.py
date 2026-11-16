"""Night visibility score: formula, region and rank correlation on synthetic arrays."""

from __future__ import annotations

import numpy as np
import pytest

from pipeline import night_visibility as nv


def test_score_formula():
    assert nv.visibility_score(0.2, 0.0, 0.0) == pytest.approx(0.2)
    assert nv.visibility_score(0.2, 0.5, 0.0) == pytest.approx(0.1)
    assert nv.visibility_score(0.2, 0.5, 0.5) == pytest.approx(0.05)
    assert nv.visibility_score(0.0, 0.0, 0.0) == 0.0


def test_region_and_metrics():
    g = np.full((100, 200), 128, np.uint8)
    roi = nv.road_region(g)
    assert roi.shape == (55, 160)
    g[:45] = 0  # black sky above the region must not count
    m = nv.frame_metrics(g)
    assert m["black"] == 0.0 and m["contrast"] == 0.0 and m["mean_lum"] == 128.0
    g[60:, :] = 0  # lower part black -> counted
    assert nv.frame_metrics(g)["black"] > 0.5


def test_dark_road_scores_below_textured_road():
    rng = np.random.default_rng(0)
    dark = np.full((288, 352), 5, np.uint8)
    lit = rng.integers(40, 200, (288, 352)).astype(np.uint8)
    sd = nv.frame_metrics(dark)
    sl = nv.frame_metrics(lit)
    assert nv.visibility_score(sd["contrast"], sd["black"], sd["glare"]) < nv.visibility_score(
        sl["contrast"], sl["black"], sl["glare"])


def test_spearman():
    r = nv.spearman([1, 2, 3, 4, 5], [10, 20, 30, 40, 50], n_perm=200)
    assert r["rho"] == 1.0 and r["n"] == 5
    assert nv.spearman([1, 2, 3, 4], [4, 3, 2, 1], n_perm=200)["rho"] == -1.0
    assert nv.spearman([1, 2], [1, 2])["rho"] is None  # too small -> null, reported
    assert nv.spearman([1, 1, 1], [1, 2, 3])["rho"] is None


def test_camera_row_is_median_of_frames_then_score():
    nm = [{"mean_lum": 10.0, "contrast": 0.1, "glare": 0.0, "black": 0.0},
          {"mean_lum": 20.0, "contrast": 0.3, "glare": 0.2, "black": 0.4},
          {"mean_lum": 90.0, "contrast": 0.2, "glare": 0.1, "black": 0.2}]
    row = nv.camera_row(nm)
    assert row["n_night_frames"] == 3
    assert (row["mean_lum"], row["contrast"], row["glare"], row["black"]) == (20.0, 0.2, 0.1, 0.2)
    # score uses the medians, not the median of per-frame scores
    assert row["night_visibility_score"] == pytest.approx(0.2 * 0.8 * 0.9)


def test_camera_row_empty_is_missing_not_zero():
    row = nv.camera_row([])
    assert row["n_night_frames"] == 0
    assert row["night_visibility_score"] is None and row["contrast"] is None


def test_night_ratio_zero_counts(monkeypatch):
    import polars as pl

    from analysis import rq1_figure as rq

    def row(cam, h, y):
        return {"camera_id": cam, "band": "night", "H": np.array(h, float), "Y": np.array(y, float)}

    rows = [row("1", [3, 0, 0, 0], [3, 0, 0, 0]),  # human moto 0 -> ratio undefined, share 0
            row("2", [0, 2, 0, 0], [0, 1, 0, 0]),
            row("3", [0, 4, 0, 0], [0, 4, 0, 0]),
            row("4", [0, 0, 0, 0], [0, 0, 0, 0]),  # nothing labelled -> shares undefined
            row("5", [1, 1, 0, 0], [0, 0, 0, 0])]  # AI found nothing -> ratio 0, ai share undefined
    monkeypatch.setattr(rq, "frame_rows", lambda: rows)
    cdf = pl.DataFrame({"camera_id": ["1", "2", "3", "4", "5"],
                        "night_visibility_score": [0.1, 0.2, 0.3, 0.4, 0.5]})
    out = nv.night_ratio_spearman(cdf)
    by = {r["camera_id"]: r for r in out["cameras"]}
    assert by["1"]["ai_over_human"] is None and by["1"]["human_share"] == 0.0
    assert by["4"]["ai_over_human"] is None and by["4"]["human_share"] is None
    assert by["5"]["ai_over_human"] == 0.0 and by["5"]["ai_share"] is None
    assert by["2"]["ai_over_human"] == 0.5
    assert out["ai_over_human"]["n"] == 3  # cameras 2, 3, 5 only

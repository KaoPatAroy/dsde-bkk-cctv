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

"""Unit tests for the A8 analysis building blocks (synthetic data only)."""

from __future__ import annotations

import numpy as np
import pandas as pd
import polars as pl

from analysis import common as C
from analysis import context, priority, rain, typology

# ---- CLR / composition ------------------------------------------------------------------------

def test_clr_rows_sum_to_zero_and_handle_zero_share():
    sh = np.array([[0.7, 0.2, 0.05, 0.05], [0.9, 0.0, 0.05, 0.05]])
    z = C.clr(sh)
    assert np.allclose(z.sum(axis=1), 0)
    assert np.isfinite(z).all()
    assert z[1, 1] < z[0, 1]  # zero motorcycle share -> lowest log-ratio


def test_clr_is_scale_invariant_for_closed_input():
    sh = np.array([[0.6, 0.3, 0.05, 0.05]])
    assert np.allclose(C.clr(sh, pseudo=0.0), C.clr(sh * 7, pseudo=0.0))


def test_standardize_zero_mean_unit_sd_and_constant_column():
    x = np.array([[1.0, 5.0], [3.0, 5.0], [5.0, 5.0]])
    z = C.standardize(x)
    assert np.allclose(z.mean(axis=0), 0)
    assert np.isclose(z[:, 0].std(), 1)
    assert np.allclose(z[:, 1], 0)  # constant column does not blow up


def test_counts_to_shares_ratio_of_sums():
    c = np.array([[6.0, 2.0, 1.0, 1.0], [0.0, 0.0, 0.0, 0.0]])
    s = C.counts_to_shares(c)
    assert np.allclose(s[0], [0.6, 0.2, 0.1, 0.1])
    assert np.isnan(s[1]).all()  # no vehicles -> unknown, never 0


def test_percentile_rank_ties_and_range():
    p = C.percentile_rank(np.array([1.0, 2.0, 2.0, 3.0]))
    assert p.min() == 0 and p.max() == 1
    assert p[1] == p[2]


# ---- typology ---------------------------------------------------------------------------------

def _two_group_counts(n=30, seed=0):
    rng = np.random.default_rng(seed)
    a = rng.multinomial(2000, [0.65, 0.25, 0.03, 0.07], size=n)  # moto-heavy
    b = rng.multinomial(2000, [0.80, 0.02, 0.03, 0.15], size=n)  # car/truck
    return np.vstack([a, b]).astype(float)


def test_kmeans_recovers_two_obvious_groups_and_ari_matching():
    from sklearn.metrics import adjusted_rand_score

    x = typology.features(_two_group_counts())
    truth = np.r_[np.zeros(30, int), np.ones(30, int)]
    lab = typology.kmeans_labels(x, 2)
    assert adjusted_rand_score(truth, lab) > 0.95
    swapped = 1 - lab
    assert (typology.match_labels(lab, swapped) == lab).all()


def test_name_clusters_assigns_distinct_plain_names():
    counts = _two_group_counts()
    x = typology.features(counts)
    lab = typology.relabel_by_size(typology.kmeans_labels(x, 2))
    names = typology.name_clusters(x, lab, C.counts_to_shares(counts))
    assert len(set(names.values())) == 2
    moto_cluster = next(c for c in range(2) if counts[lab == c][:, 1].sum() / counts[lab == c].sum() > 0.1)
    assert names[moto_cluster] == "motorcycle-heavy"


def test_select_k_prefers_stable_among_tied_silhouettes():
    table = [
        {"k": k, "silhouette_kmeans": s, "min_size": 10, "stability_ari_camera_subsample_median": st}
        for k, s, st in [(2, 0.5, 0.9), (3, 0.30, 0.9), (4, 0.25, 0.8), (5, 0.31, 0.65), (6, 0.4, 0.9)]
    ]
    k, _ = typology.select_k(table)
    assert k == 3  # k=5 has the top silhouette but k=3 is within tolerance and more stable


# ---- context statistics -----------------------------------------------------------------------

def test_perm_chi2_detects_dependence_not_independence():
    rng = np.random.default_rng(1)
    a = np.array(["x"] * 40 + ["y"] * 40)
    dep = np.array(["p"] * 35 + ["q"] * 5 + ["p"] * 5 + ["q"] * 35)
    ind = rng.permutation(dep)
    assert context.perm_chi2_test(a, dep, n_perm=500)["p_perm"] < 0.01
    assert context.perm_chi2_test(a, ind, n_perm=500)["p_perm"] > 0.05


def test_adjust_p_holm_bh_properties():
    ps = [0.001, 0.02, 0.03, 0.5]
    holm, bh = context.adjust_p(ps)
    assert all(h >= p for h, p in zip(holm, ps))
    assert all(b <= h + 1e-12 for b, h in zip(bh, holm))
    assert holm[0] == 0.004 and max(holm) <= 1


# ---- rain pairing -----------------------------------------------------------------------------

def _hours(rows):
    """rows: (camera, date, hour, moto, other, rain_mm)."""
    df = pd.DataFrame(rows, columns=["camera_id", "date", "hour", "moto", "other", "rain_mm"])
    df["veh"] = df["moto"] + df["other"]
    df["n_frames_ok"] = 6
    df["sum_person"] = 0
    df["gauge_id"] = df["camera_id"].map({"a": 1, "b": 2, "c": 3}).fillna(9).astype(int)
    df["gauge_dist_m"] = 500.0
    return df


def _known_effect_hours():
    rows = []
    for cam in ["a", "b", "c"]:
        for hr in range(13, 18):
            rain_mm = 3.0 if hr >= 15 else 0.0
            moto = 80 if rain_mm > 0 else 120  # 8% vs 12% of 1000 vehicles
            rows.append((cam, "2026-08-29", hr, moto, 1000 - moto, rain_mm))
        # a dry-only day must not contribute to the matched estimate
        for hr in range(13, 18):
            rows.append((cam, "2026-08-27", hr, 150, 850, 0.0))
    return _hours(rows)


def test_rain_matched_estimator_recovers_known_difference():
    d = _known_effect_hours()
    spec = rain.Spec()
    x = rain.apply_spec(d, spec)
    est = rain.estimate_A(x, spec, n_boot=200)
    assert est["n_cameras"] == 3
    assert est["n_strata"] == 3  # only the mixed day pairs rain with dry; dry-only day is ignored
    assert abs(est["diff_pp"] - (-4.0)) < 1e-6
    assert abs(est["moto_share_rain"] - 0.08) < 1e-9 and abs(est["moto_share_dry"] - 0.12) < 1e-9
    lo, hi = est["ci_gauge_cluster_boot_pp"]
    assert lo <= est["diff_pp"] <= hi


def test_rain_spec_drops_gray_zone_and_dates_and_low_volume():
    d = _known_effect_hours()
    d.loc[(d["camera_id"] == "a") & (d["hour"] == 13) & (d["date"] == "2026-08-29"), "rain_mm"] = 1.0
    x = rain.apply_spec(d, rain.Spec(rain_thr=2.0, dry_thr=0.5))
    assert not ((x["camera_id"] == "a") & (x["hour"] == 13) & (x["date"] == "2026-08-29")).any()
    assert len(rain.apply_spec(d, rain.Spec(drop_dates=("2026-08-29",)))) == 15
    assert rain.apply_spec(d, rain.Spec(min_veh=5000)).empty


def test_rain_strata_need_both_sides_and_same_band():
    rows = [("a", "2026-08-29", h, 50, 950, 2.0) for h in (13, 14)]  # rain only
    rows += [("a", "2026-08-30", h, 100, 900, 0.0) for h in (13, 14)]  # dry only, other date
    x = rain.apply_spec(_hours(rows), rain.Spec())
    assert rain.strata(x).empty


def test_logit_fe_model_sign_on_known_effect():
    d = _known_effect_hours()
    x = rain.apply_spec(d, rain.Spec())
    m = rain.model_logit_fe(x)
    assert m["odds_ratio_rain"] < 1 and m["att_pp"] < 0


# ---- survey priority --------------------------------------------------------------------------

def _cam_table(n=40, seed=3, neutral=False):
    rng = np.random.default_rng(seed)
    moto = rng.uniform(0.02, 0.2, n)
    moto[0] = 0.45  # clear outlier
    rest = (1 - moto)[:, None] * np.array([0.8, 0.05, 0.15])[None, :]
    df = pl.DataFrame({
        "camera_id": [str(i) for i in range(n)],
        "share_car_day": rest[:, 0], "share_motorcycle_day": moto,
        "share_bus_day": rest[:, 1], "share_truck_day": rest[:, 2],
        "median_box_area_px2": rng.uniform(200, 900, n),
        "ai_ready_pct": rng.uniform(0.9, 0.97, n),
        "vehicles_per_frame_day": rng.uniform(3, 12, n),
        "moto_crashes_500m": rng.integers(0, 3, n),
        "otp_match_id": [None if i % 5 else 1 for i in range(n)],
    })
    if neutral:  # everything but the motorcycle share is identical across cameras
        df = df.with_columns(
            pl.lit(500.0).alias("median_box_area_px2"), pl.lit(0.97).alias("ai_ready_pct"),
            pl.lit(8.0).alias("vehicles_per_frame_day"), pl.lit(0).alias("moto_crashes_500m"),
            pl.lit(1).alias("otp_match_id"))
    return df


def test_priority_components_in_unit_range_and_outlier_ranks_first():
    t = _cam_table(neutral=True)
    comp = priority.components(t)
    for c in [c for c in comp.columns if c.startswith("c_")]:
        v = comp[c].to_numpy()
        assert v.min() >= 0 and v.max() <= 1
    s = priority.score(comp, priority.WEIGHTS)
    assert int(np.argmax(s)) == 0  # the 45% motorcycle camera, all else equal
    assert abs(sum(priority.WEIGHTS.values()) - 1) < 1e-9


def test_priority_weight_normalisation_and_otp_gap_effect():
    t = _cam_table()
    comp = priority.components(t)
    s1 = priority.score(comp, priority.WEIGHTS)
    s2 = priority.score(comp, {k: 10 * v for k, v in priority.WEIGHTS.items()})
    assert np.allclose(s1, s2)  # weights are normalised
    gap_only = priority.score(comp, {**{k: 0.0 for k in priority.WEIGHTS}, "otp_gap": 1.0})
    assert gap_only[1] == 1.0 and gap_only[0] == 0.0  # cam 0 has OTP match, cam 1 does not


def test_priority_reasons_are_plain_strings_and_never_empty():
    row = {"c_moto_high": 0.95, "share_motorcycle_day": 0.3, "c_mix_unique": 0.1,
           "c_detector_uncertainty": 0.7, "median_box_area_px2": 100.0, "box_p33": 300.0,
           "vehicles_per_frame_day": 4.0, "dens_p67": 9.0, "ai_ready_pct": 0.9,
           "moto_crashes_500m": 4, "c_crash_context": 0.8, "c_otp_gap": 1.0}
    rs = priority.reasons_for(row)
    assert all(isinstance(x, str) for x in rs) and len(rs) >= 3
    quiet = {**row, "c_moto_high": 0.1, "c_detector_uncertainty": 0.1, "c_crash_context": 0.0, "c_otp_gap": 0.0}
    assert len(priority.reasons_for(quiet)) == 1  # fallback line only (otp_gap off)

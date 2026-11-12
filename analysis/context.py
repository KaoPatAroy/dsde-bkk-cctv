"""RQ3 context associations, representativeness vs the BMA registry, and the OTP 2022 benchmark.

Unit of analysis = camera (n = 100). Categories are collapsed because of small n: road class ->
primary / secondary / other (tertiary, trunk, unclassified); land use (dominant non-road class within
200 m) -> commercial / other. Tests are permutation or rank based; effect sizes carry bootstrap
(over cameras) 95% CIs. P-values are adjusted (Holm and Benjamini-Hochberg) across the family of
context tests. These are associations among 100 non-randomly-chosen cameras in one week.

Usage: python -m analysis.context [--data-root DIR] [--out DIR]
"""

from __future__ import annotations

import argparse
import sys

import numpy as np
import polars as pl
from scipy import stats

from analysis import common as C

N_BOOT = 2000
N_PERM = 20000


# ---- generic statistics ------------------------------------------------------------------------

def cramers_v(a: np.ndarray, b: np.ndarray) -> tuple[float, float]:
    """(chi2, Cramer's V) for two label arrays."""
    ta = np.unique(a, return_inverse=True)[1]
    tb = np.unique(b, return_inverse=True)[1]
    tab = np.zeros((ta.max() + 1, tb.max() + 1))
    for i, j in zip(ta, tb):
        tab[i, j] += 1
    tab = tab[tab.sum(1) > 0][:, tab.sum(0) > 0]
    if min(tab.shape) < 2:
        return 0.0, 0.0
    exp = tab.sum(1, keepdims=True) * tab.sum(0, keepdims=True) / tab.sum()
    chi2 = float(((tab - exp) ** 2 / exp).sum())
    v = np.sqrt(chi2 / (tab.sum() * (min(tab.shape) - 1)))
    return chi2, float(v)


def perm_chi2_test(a: np.ndarray, b: np.ndarray, n_perm: int = N_PERM, seed: int = C.SEED) -> dict:
    """Monte-Carlo permutation p for the chi-square statistic (valid with small expected counts),
    Cramer's V and its bootstrap CI over cameras."""
    rng = np.random.default_rng(seed)
    chi2, v = cramers_v(a, b)
    ge = 1
    for _ in range(n_perm):
        if cramers_v(a, rng.permutation(b))[0] >= chi2 - 1e-12:
            ge += 1
    n = len(a)
    vs = []
    for _ in range(500):
        idx = rng.integers(0, n, n)
        vs.append(cramers_v(a[idx], b[idx])[1])
    return {"chi2": C.r(chi2), "cramers_v": C.r(v), "v_ci95": [C.r(np.percentile(vs, 2.5)),
            C.r(np.percentile(vs, 97.5))], "p_perm": C.r(ge / (n_perm + 1), 4), "n": int(n)}


def kruskal(y: np.ndarray, g: np.ndarray, seed: int = C.SEED) -> dict:
    groups = [y[g == u] for u in np.unique(g)]
    h, p = stats.kruskal(*groups)
    k, n = len(groups), len(y)
    eps = (h - k + 1) / (n - k)
    rng = np.random.default_rng(seed)
    es = []
    for _ in range(N_BOOT // 2):
        idx = rng.integers(0, n, n)
        gg = [y[idx][g[idx] == u] for u in np.unique(g) if (g[idx] == u).sum() > 0]
        if len(gg) >= 2 and all(len(x) > 0 for x in gg):
            hb = stats.kruskal(*gg).statistic
            es.append((hb - len(gg) + 1) / (n - len(gg)))
    return {"H": C.r(h), "p": C.r(p, 4), "epsilon2": C.r(eps),
            "epsilon2_ci95": [C.r(np.percentile(es, 2.5)), C.r(np.percentile(es, 97.5))],
            "group_n": {str(u): int((g == u).sum()) for u in np.unique(g)},
            "group_median": {str(u): C.r(np.median(y[g == u])) for u in np.unique(g)}}


def mannwhitney(y: np.ndarray, flag: np.ndarray, seed: int = C.SEED) -> dict:
    """Mann-Whitney U with rank-biserial effect size (positive = flag group higher) + bootstrap CI."""
    a, b = y[flag], y[~flag]
    u, p = stats.mannwhitneyu(a, b, alternative="two-sided")
    rb = 2 * u / (len(a) * len(b)) - 1
    rng = np.random.default_rng(seed)
    es = []
    for _ in range(N_BOOT // 2):
        idx = rng.integers(0, len(y), len(y))
        yy, ff = y[idx], flag[idx]
        if ff.sum() > 1 and (~ff).sum() > 1:
            uu = stats.mannwhitneyu(yy[ff], yy[~ff]).statistic
            es.append(2 * uu / (ff.sum() * (~ff).sum()) - 1)
    return {"U": C.r(u), "p": C.r(p, 4), "rank_biserial": C.r(rb),
            "rank_biserial_ci95": [C.r(np.percentile(es, 2.5)), C.r(np.percentile(es, 97.5))],
            "n_flag": len(a), "n_other": len(b),
            "median_flag": C.r(np.median(a)), "median_other": C.r(np.median(b))}


def spearman(x: np.ndarray, y: np.ndarray, seed: int = C.SEED) -> dict:
    m = ~(np.isnan(x) | np.isnan(y))
    x, y = x[m], y[m]
    rho, p = stats.spearmanr(x, y)
    rng = np.random.default_rng(seed)
    n = len(x)
    bs = []
    for _ in range(N_BOOT):
        idx = rng.integers(0, n, n)
        if np.ptp(x[idx]) > 0 and np.ptp(y[idx]) > 0:
            bs.append(stats.spearmanr(x[idx], y[idx])[0])
    return {"rho": C.r(rho), "p": C.r(p, 4), "ci95": [C.r(np.percentile(bs, 2.5)),
            C.r(np.percentile(bs, 97.5))], "n": int(n)}


def adjust_p(ps: list[float]) -> tuple[list[float], list[float]]:
    """(Holm, Benjamini-Hochberg) adjusted p-values."""
    p = np.asarray(ps, dtype=float)
    m = len(p)
    order = np.argsort(p)
    holm = np.empty(m)
    run = 0.0
    for rank, i in enumerate(order):
        run = max(run, (m - rank) * p[i])
        holm[i] = min(1.0, run)
    bh = np.empty(m)
    run = 1.0
    for rank in range(m - 1, -1, -1):
        i = order[rank]
        run = min(run, p[i] * m / (rank + 1))
        bh[i] = min(1.0, run)
    return holm.tolist(), bh.tolist()


# ---- camera table ------------------------------------------------------------------------------

def camera_table(data_root, out) -> pl.DataFrame:
    ctx = C.read_gold(data_root, "camera_context")
    st = pl.read_parquet(out / "camera_street_type.parquet")
    t = st.join(ctx, on="camera_id", how="left")
    return t.with_columns(
        pl.when(pl.col("road_class").is_in(["primary", "secondary"]))
        .then(pl.col("road_class")).otherwise(pl.lit("other")).alias("road_class3"),
        (pl.col("land_use_dominant_nonroad_200m") == "City, Town, Commercial").alias("commercial"),
        (pl.col("schools_300m") + pl.col("hospitals_300m") + pl.col("markets_300m")).alias("pois_300m"),
    )


def fractional_logit(t: pl.DataFrame, adjust_box: bool = True) -> dict:
    """Fractional logit (binomial GLM on the share, HC3 robust SEs): motorcycle share ~ road class +
    commercial land use + log distance to rail + bus stops. Camera is the unit."""
    import pandas as pd
    import statsmodels.api as sm

    d = pd.DataFrame({
        "y": t["share_motorcycle_day"].to_numpy(),
        "secondary": (t["road_class3"] == "secondary").cast(pl.Float64).to_numpy(),
        "other_class": (t["road_class3"] == "other").cast(pl.Float64).to_numpy(),
        "commercial": t["commercial"].cast(pl.Float64).to_numpy(),
        "log_rail_km": np.log((t["dist_rail_station_m"] / 1000).to_numpy()),
        "bus_stops_300m": t["bus_stops_300m"].cast(pl.Float64).to_numpy(),
    })
    if adjust_box:  # view distance: far views (small boxes) lose motorcycles and differ by road class
        d["log_median_box_px2"] = np.log(t["median_box_area_px2"].to_numpy())
    x = sm.add_constant(d.drop(columns="y"))
    res = sm.GLM(d["y"], x, family=sm.families.Binomial()).fit(cov_type="HC3")
    ci = res.conf_int()
    rows = {}
    for name in x.columns:
        rows[name] = {"odds_ratio": C.r(np.exp(res.params[name])),
                      "or_ci95": [C.r(np.exp(ci.loc[name, 0])), C.r(np.exp(ci.loc[name, 1]))],
                      "p": C.r(res.pvalues[name], 4)}
    return {"model": "binomial GLM on moto share (fractional logit), HC3 SEs, n=100"
                     + (", adjusted for log median box area (view distance)" if adjust_box else ""),
            "reference": "road class = primary; land use = not commercial", "terms": rows}


def context_associations(t: pl.DataFrame) -> dict:
    moto = t["share_motorcycle_day"].to_numpy()
    person = t["person_per_frame_day"].to_numpy()
    typ = t["street_type"].to_numpy()
    rc = t["road_class3"].to_numpy()
    com = t["commercial"].to_numpy()
    tests: list[dict] = []

    def add(name, kind, res, pkey="p"):
        tests.append({"test": name, "kind": kind, **res, "_p": res[pkey]})

    add("street_type x road_class (3 groups)", "perm chi-square", perm_chi2_test(typ, rc), "p_perm")
    add("street_type x land_use (commercial vs other)", "perm chi-square",
        perm_chi2_test(typ, np.where(com, "commercial", "other")), "p_perm")
    add("moto_share_day by road_class (3 groups)", "Kruskal-Wallis", kruskal(moto, rc))
    add("moto_share_day: commercial vs other land use", "Mann-Whitney", mannwhitney(moto, com))
    sec = rc == "secondary"
    ps = np.isin(rc, ["primary", "secondary"])
    add("moto_share_day: secondary vs primary", "Mann-Whitney",
        mannwhitney(moto[ps], sec[ps]))
    preds = {"dist_rail_station_m": t["dist_rail_station_m"].to_numpy(),
             "bus_stops_300m": t["bus_stops_300m"].to_numpy().astype(float),
             "pois_300m (schools+hospitals+markets)": t["pois_300m"].to_numpy().astype(float),
             "lanes (OSM, n~71)": t["lanes"].to_numpy(),
             "moto_crashes_500m (context only)": t["moto_crashes_500m"].to_numpy().astype(float)}
    for nm, xv in preds.items():
        add(f"moto_share_day vs {nm}", "Spearman", spearman(xv, moto))
    add("moto_share_day vs log median box area (view-distance confounder check)", "Spearman",
        spearman(t["median_box_area_px2"].to_numpy(), moto))
    for nm in ["dist_rail_station_m", "bus_stops_300m"]:
        add(f"person_per_frame_day vs {nm}", "Spearman", spearman(preds[nm], person))
    holm, bh = adjust_p([x["_p"] for x in tests])
    for x, h, b in zip(tests, holm, bh):
        x["p_holm"], x["p_bh"] = C.r(h, 4), C.r(b, 4)
        del x["_p"]
    # cross-tabs (counts)
    xt = (t.group_by("street_type", "road_class3").len().sort("street_type", "road_class3"))
    xl = (t.group_by("street_type", "commercial").len().sort("street_type", "commercial"))
    return {
        "provisional": C.PROVISIONAL, "note": C.PROVISIONAL_NOTE,
        "n_cameras": t.height,
        "road_class_counts": {k: int(v) for k, v in t["road_class"].value_counts().iter_rows()},
        "land_use_nonroad_counts": {k: int(v) for k, v in
                                     t["land_use_dominant_nonroad_200m"].value_counts().iter_rows()},
        "n_tests_in_family": len(tests),
        "multiple_testing": "Holm and Benjamini-Hochberg over all tests listed; exploratory, small n",
        "tests": tests,
        "fractional_logit_moto_share": fractional_logit(t, adjust_box=True),  # primary
        "fractional_logit_moto_share_unadjusted_for_view": fractional_logit(t, adjust_box=False),
        "crosstab_street_type_by_road_class": xt.to_dicts(),
        "crosstab_street_type_by_commercial_land_use": xl.to_dicts(),
        "caveats": ["100 cameras are not a random sample of Bangkok streets",
                    "83/100 cameras are in commercial land use, so land-use contrasts rest on ~17 cameras",
                    "29 of 100 camera-road matches are ambiguous or nearest-only (road_class may be wrong)"],
    }


# ---- representativeness vs BMA registry --------------------------------------------------------

def haversine_m(lat1, lon1, lat2, lon2) -> np.ndarray:
    p = np.pi / 180
    a = (np.sin((lat2 - lat1) * p / 2) ** 2
         + np.cos(lat1 * p) * np.cos(lat2 * p) * np.sin((lon2 - lon1) * p / 2) ** 2)
    return 2 * 6371000 * np.arcsin(np.sqrt(a))


def representativeness(t: pl.DataFrame, data_root) -> dict:
    reg = C.read_silver(data_root, "bma_cctv_registry")
    ours = t.group_by("district").len().rename({"len": "ours"})
    theirs = reg.group_by("district_norm").len().rename({"len": "registry", "district_norm": "district"})
    j = ours.join(theirs, on="district", how="full", coalesce=True).fill_null(0).sort("district")
    o, g = j["ours"].to_numpy().astype(float), j["registry"].to_numpy().astype(float)
    pw, pr = o / o.sum(), g / g.sum()
    tv = 0.5 * np.abs(pw - pr).sum()
    rho = stats.spearmanr(o, g)
    cover_districts = (o > 0) & (g > 0)
    # nearest registry camera to each of ours
    ok = reg.filter(pl.col("lat").is_not_null() & pl.col("lon").is_not_null())
    rl, rn = ok["lat"].to_numpy(), ok["lon"].to_numpy()
    near = np.array([haversine_m(la, lo, rl, rn).min()
                     for la, lo in zip(t["lat"].to_numpy(), t["lon"].to_numpy())])
    diff = j.with_columns((pl.col("ours") / o.sum() - pl.col("registry") / g.sum()).alias("share_diff"))
    return {
        "provisional": C.PROVISIONAL,
        "n_cameras_ours": int(o.sum()), "n_registry_rows": int(g.sum()),
        "n_districts_ours": int((o > 0).sum()), "n_districts_registry": int((g > 0).sum()),
        "n_districts_both": int(cover_districts.sum()),
        "districts_in_registry_not_in_ours": int(((g > 0) & (o == 0)).sum()),
        "districts_in_ours_not_in_registry": int(((o > 0) & (g == 0)).sum()),
        "share_registry_cameras_in_districts_we_cover": C.r(g[o > 0].sum() / g.sum()),
        "total_variation_distance_district_distribution": C.r(tv),
        "spearman_district_counts": {"rho": C.r(rho.statistic), "p": C.r(rho.pvalue, 4),
                                     "n_districts_union": len(o)},
        "nearest_registry_camera_m": {"median": C.r(np.median(near), 0), "p25": C.r(np.percentile(near, 25), 0),
                                      "p75": C.r(np.percentile(near, 75), 0),
                                      "n_within_150m": int((near <= 150).sum())},
        "most_over_represented_districts": diff.sort("share_diff", descending=True).head(5).to_dicts(),
        "most_under_represented_districts": diff.sort("share_diff").head(5).to_dicts(),
        "osm_road_class_reference": (
            "not available: OSM was fetched only within 60 m of each camera (no citywide road network), so "
            "our road-class mix cannot be compared with Bangkok's road network; only the BMA registry "
            "(district distribution) is used."),
        "note": "The registry is district-office CCTV; whether it is itself representative of Bangkok "
                "streets is unknown. Overlap here is descriptive, not a sampling frame.",
    }


# ---- OTP 2022 benchmark ------------------------------------------------------------------------

def otp_benchmark(t: pl.DataFrame) -> dict:
    m = t.filter(pl.col("otp_match_id").is_not_null())
    vol = m["otp_mean_volume_day"].to_numpy()
    vc = m["otp_mean_vc_day"].to_numpy()
    feats = {
        "visible vehicles per ok frame (daytime)": m["vehicles_per_frame_day"].to_numpy(),
        "motorcycle share (daytime)": m["share_motorcycle_day"].to_numpy(),
        "car share (daytime)": m["share_car_day"].to_numpy(),
        "persons per ok frame (daytime)": m["person_per_frame_day"].to_numpy(),
    }
    corr = {}
    for fn, fv in feats.items():
        corr[fn] = {"vs OTP mean hourly volume (2022)": spearman(fv, vol),
                    "vs OTP mean v/c (2022)": spearman(fv, vc)}
    by_type = [{"street_type": k, "n": len(g),
                "otp_median_volume": C.r(np.nanmedian(g["otp_mean_volume_day"].to_numpy()), 0),
                "otp_median_vc": C.r(np.nanmedian(g["otp_mean_vc_day"].to_numpy()), 2)}
               for (k,), g in m.group_by("street_type", maintain_order=True)]
    return {
        "provisional": C.PROVISIONAL, "note": C.PROVISIONAL_NOTE,
        "benchmark_year": 2022,
        "caveat": ("OTP figures are 5-11 Sep 2022 hourly volumes/speeds from a different sensor at the "
                   "nearest OTP camera (<=150 m), not ground truth for 2026; n = 20; our measure is "
                   "visible vehicles in a still, not flow."),
        "n_matched": m.height,
        "otp_dist_m_median": C.r(np.median(m["otp_dist_m"].to_numpy()), 0),
        "spearman": corr, "otp_by_street_type": by_type,
    }


def run(data_root, out) -> dict:
    t = camera_table(data_root, out)
    assoc = context_associations(t)
    rep = representativeness(t, data_root)
    otp = otp_benchmark(t)
    C.write_json(out / "context_associations.json", assoc)
    C.write_json(out / "representativeness.json", rep)
    C.write_json(out / "otp_benchmark.json", otp)
    return {"assoc": assoc, "rep": rep, "otp": otp}


def main() -> None:
    ap = argparse.ArgumentParser()
    C.add_common_args(ap)
    a = ap.parse_args()
    res = run(a.data_root, a.out)
    for x in res["assoc"]["tests"]:
        print({k: v for k, v in x.items() if k not in ("group_n",)})
    print(res["assoc"]["fractional_logit_moto_share"])
    print(res["rep"])
    print(res["otp"])


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()

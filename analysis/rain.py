"""RQ4 rain: within-camera comparison of motorcycle share among visible vehicles, rain vs dry hours.

Unit: camera x date x hour (nearest BMA gauge, ``rain_mm`` per hour). Association only, NOT a causal
effect of rain, and the detector may behave differently in rain (haze, wet glare, rain gear) -- the
eval set's rain stratum (issue #6) is needed before reading a share change as a behaviour change.

Estimators
- A (primary, matched): within each camera x date x hour-band stratum, pooled moto share of rain hours
  minus pooled moto share of dry hours; stratum weight = harmonic mean of the two vehicle totals.
  Overall = weighted mean over strata (rain share, dry share and diff are reported on the same weights).
  CI: percentile bootstrap resampling gauge clusters (cameras that share a gauge move together;
  conservative, used in the contract) and, separately, resampling cameras.
- B (model): binomial GLM  logit(moto share) ~ rain + hour FE + date FE + camera FE, cluster-robust SE
  by gauge; plus a weighted linear-probability FE version (coefficient in pp) and a mixed model on the
  empirical logit with a random camera intercept.
- C (artifact check): Poisson FE models of moto / other-vehicle / person counts per ok frame. If the
  detector simply sees less in rain, other-vehicle and person counts fall too.

Usage: python -m analysis.rain [--data-root DIR] [--out DIR]
"""

from __future__ import annotations

import argparse
import sys
import warnings
from dataclasses import dataclass, field

import numpy as np
import pandas as pd
import polars as pl

from analysis import common as C

PRIMARY_BAND = [(13, 17)]
RAIN_MM = 0.5  # hour counts as rain at/above this (matches gold is_rain); dry = below it
ELOGIT_PSEUDO = 0.5  # pseudo-count added to moto and other counts for the empirical logit
ARTIFACT_FLOORS = (0, 5)  # min vehicles per camera-hour for the artifact check (0 = no floor)
MIN_VEH = 20  # min visible vehicles in a camera-hour to enter the rain analysis
N_BOOT = 2000


@dataclass
class Spec:
    name: str = "baseline"
    rain_thr: float = RAIN_MM
    dry_thr: float = RAIN_MM  # dry = rain_mm < dry_thr; rows between dry_thr and rain_thr are dropped
    bands: list = field(default_factory=lambda: list(PRIMARY_BAND))
    drop_dates: tuple = ()
    max_gauge_m: float | None = None
    min_veh: int = MIN_VEH
    equal_camera_weight: bool = False


def load_hours(data_root) -> pd.DataFrame:
    h = C.read_gold(data_root, "camera_hourly_mix")
    r = C.read_gold(data_root, "camera_hourly_rain").select(
        "camera_id", pl.col("date").str.to_date(), pl.col("hour").cast(pl.Int64), "gauge_id", "gauge_dist_m")
    veh = pl.sum_horizontal([pl.col(f"sum_{c}") for c in C.VEHICLES])
    d = (
        h.join(r, on=["camera_id", "date", "hour"], how="left")
        .with_columns(veh.alias("veh"), pl.col("sum_motorcycle").alias("moto"))
        .with_columns((pl.col("veh") - pl.col("moto")).alias("other"))
        .filter((pl.col("n_frames_ok") > 0) & pl.col("rain_mm").is_not_null())
        .select("camera_id", pl.col("date").cast(pl.String), "hour", "n_frames_ok", "moto", "other", "veh",
                "sum_person", "rain_mm", "gauge_id", "gauge_dist_m")
    )
    return d.to_pandas()


def apply_spec(d: pd.DataFrame, s: Spec) -> pd.DataFrame:
    x = d[d["veh"] >= s.min_veh].copy()
    x = x[~x["date"].isin(s.drop_dates)]
    if s.max_gauge_m is not None:
        x = x[x["gauge_dist_m"] <= s.max_gauge_m]
    band = np.full(len(x), -1)
    for i, (a, b) in enumerate(s.bands):
        band[(x["hour"] >= a) & (x["hour"] <= b)] = i
    x["band"] = band
    x = x[x["band"] >= 0]
    rain = x["rain_mm"] >= s.rain_thr
    dry = x["rain_mm"] < s.dry_thr
    x = x[rain | dry].copy()
    x["is_rain"] = (x["rain_mm"] >= s.rain_thr).astype(int)
    return x


def strata(x: pd.DataFrame) -> pd.DataFrame:
    """One row per camera x date x band that has both rain and dry hours."""
    g = x.groupby(["camera_id", "date", "band", "is_rain"], as_index=False).agg(
        moto=("moto", "sum"), veh=("veh", "sum"), n_hours=("hour", "size"), gauge_id=("gauge_id", "first"))
    g["share"] = g["moto"] / g["veh"]
    r = g[g["is_rain"] == 1].set_index(["camera_id", "date", "band"])
    dr = g[g["is_rain"] == 0].set_index(["camera_id", "date", "band"])
    j = r.add_suffix("_r").join(dr.add_suffix("_d"), how="inner").reset_index()
    j["w"] = 1.0 / (1.0 / j["veh_r"] + 1.0 / j["veh_d"])
    j["diff"] = j["share_r"] - j["share_d"]
    return j


def _camera_sums(j: pd.DataFrame, equal_camera: bool) -> pd.DataFrame:
    j = j.copy()
    if equal_camera:
        j["w"] = j["w"] / j.groupby("camera_id")["w"].transform("sum")
    j["wd"] = j["w"] * j["diff"]
    j["wr"] = j["w"] * j["share_r"]
    j["wdry"] = j["w"] * j["share_d"]
    return j.groupby(["camera_id"], as_index=False).agg(
        w=("w", "sum"), wd=("wd", "sum"), wr=("wr", "sum"), wdry=("wdry", "sum"),
        gauge_id=("gauge_id_r", "first"), n_strata=("w", "size"),
        n_rain_hours=("n_hours_r", "sum"), n_dry_hours=("n_hours_d", "sum"))


def estimate_A(x: pd.DataFrame, s: Spec, n_boot: int = N_BOOT, seed: int = C.SEED,
               boot: bool = True) -> dict:
    j = strata(x)
    if j.empty:
        return {"spec": s.name, "n_cameras": 0}
    cs = _camera_sums(j, s.equal_camera_weight)
    tot_w = cs["w"].sum()
    diff = cs["wd"].sum() / tot_w
    out = {
        "spec": s.name, "n_cameras": len(cs), "n_strata": len(j),
        "n_rain_camera_hours": int(cs["n_rain_hours"].sum()), "n_dry_camera_hours": int(cs["n_dry_hours"].sum()),
        "n_gauges": int(cs["gauge_id"].nunique()),
        "moto_share_rain": C.r(cs["wr"].sum() / tot_w, 4), "moto_share_dry": C.r(cs["wdry"].sum() / tot_w, 4),
        "diff_pp": C.r(100 * diff, 2),
        "diff_pp_unweighted_camera_mean": C.r(100 * float(np.mean(cs["wd"] / cs["w"])), 2),
    }
    if boot:
        rng = np.random.default_rng(seed)
        w, wd = cs["w"].to_numpy(), cs["wd"].to_numpy()
        n = len(cs)
        b = np.empty(n_boot)
        for i in range(n_boot):
            idx = rng.integers(0, n, n)
            b[i] = wd[idx].sum() / w[idx].sum()
        out["ci_camera_boot_pp"] = [C.r(100 * np.percentile(b, 2.5), 2), C.r(100 * np.percentile(b, 97.5), 2)]
        gids = cs["gauge_id"].to_numpy()
        ug = np.unique(gids)
        gw = np.array([w[gids == g].sum() for g in ug])
        gwd = np.array([wd[gids == g].sum() for g in ug])
        ng = len(ug)
        bg = np.empty(n_boot)
        for i in range(n_boot):
            idx = rng.integers(0, ng, ng)
            bg[i] = gwd[idx].sum() / gw[idx].sum()
        out["ci_gauge_cluster_boot_pp"] = [C.r(100 * np.percentile(bg, 2.5), 2),
                                           C.r(100 * np.percentile(bg, 97.5), 2)]
        out["share_cameras_with_negative_diff"] = C.r(float(np.mean(wd / w < 0)), 3)
    return out


# ---- model-based estimates ---------------------------------------------------------------------

def _fe_frame(x: pd.DataFrame) -> pd.DataFrame:
    x = x.copy()
    x["hour_f"] = x["hour"].astype(str)
    return x


def model_logit_fe(x: pd.DataFrame) -> dict:
    """Binomial GLM with camera, date and hour fixed effects, gauge-clustered SEs."""
    import statsmodels.api as sm
    import statsmodels.formula.api as smf

    x = _fe_frame(x)
    tot = x.groupby("camera_id")["moto"].transform("sum")
    x = x[tot > 0].copy()
    x["moto_share"] = x["moto"] / x["veh"]
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        m = smf.glm("moto_share ~ is_rain + hour_f + date + camera_id", data=x,
                    family=sm.families.Binomial(), freq_weights=x["veh"])
        res = m.fit(cov_type="cluster", cov_kwds={"groups": pd.factorize(x["gauge_id"])[0]}, scale="X2")
    b, se = res.params["is_rain"], res.bse["is_rain"]
    lo, hi = b - 1.96 * se, b + 1.96 * se
    # average effect on the rain hours, in pp, holding the fitted dry-world probability fixed
    x1 = x[x["is_rain"] == 1]
    p1 = res.predict(x1)
    lp1 = np.log(p1 / (1 - p1))
    p0 = 1 / (1 + np.exp(-(lp1 - b)))

    def att(beta):
        return float(np.average(1 / (1 + np.exp(-(lp1 - b + beta))) - p0, weights=x1["veh"]))

    return {"model": "binomial GLM (vehicle-weighted) camera+date+hour FE, gauge-cluster robust SE",
            "n_obs": len(x), "n_cameras": int(x["camera_id"].nunique()),
            "n_rain_camera_hours": int((x["is_rain"] == 1).sum()),
            "odds_ratio_rain": C.r(np.exp(b), 3), "or_ci95": [C.r(np.exp(lo), 3), C.r(np.exp(hi), 3)],
            "p": C.r(res.pvalues["is_rain"], 4),
            "att_pp": C.r(100 * att(b), 2), "att_pp_ci95": [C.r(100 * att(lo), 2), C.r(100 * att(hi), 2)]}


def model_lpm_fe(x: pd.DataFrame) -> dict:
    import statsmodels.formula.api as smf

    x = _fe_frame(x)
    x["moto_share"] = x["moto"] / x["veh"]
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        res = smf.wls("moto_share ~ is_rain + hour_f + date + camera_id", data=x,
                      weights=x["veh"]).fit(cov_type="cluster",
                                            cov_kwds={"groups": pd.factorize(x["gauge_id"])[0]})
    b, se = res.params["is_rain"], res.bse["is_rain"]
    return {"model": "weighted linear-probability, camera+date+hour FE, gauge-cluster robust SE",
            "n_obs": len(x), "diff_pp": C.r(100 * b, 2),
            "ci95_pp": [C.r(100 * (b - 1.96 * se), 2), C.r(100 * (b + 1.96 * se), 2)],
            "p": C.r(res.pvalues["is_rain"], 4)}


def model_mixed(x: pd.DataFrame) -> dict:
    """Mixed model on the empirical logit (unweighted): random camera intercept, hour + date fixed."""
    import statsmodels.formula.api as smf

    x = _fe_frame(x)
    x["elogit"] = np.log((x["moto"] + ELOGIT_PSEUDO) / (x["other"] + ELOGIT_PSEUDO))
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        res = smf.mixedlm("elogit ~ is_rain + hour_f + date", data=x, groups=x["camera_id"]).fit()
    b, se = res.params["is_rain"], res.bse["is_rain"]
    return {"model": "mixed model on empirical logit, random camera intercept (unweighted, naive SE)",
            "n_obs": len(x), "coef_logit": C.r(b, 3), "odds_ratio": C.r(np.exp(b), 3),
            "or_ci95": [C.r(np.exp(b - 1.96 * se), 3), C.r(np.exp(b + 1.96 * se), 3)],
            "p": C.r(res.pvalues["is_rain"], 4)}


def artifact_check(x: pd.DataFrame) -> dict:
    """Poisson FE on counts per ok frame: do other vehicles and persons also fall in rain hours?"""
    import statsmodels.api as sm
    import statsmodels.formula.api as smf

    x = _fe_frame(x)
    out = {}
    grp = pd.factorize(x["gauge_id"])[0]
    for lab, col in [("motorcycle", "moto"), ("other vehicles (car+bus+truck)", "other"),
                     ("person (incl. riders)", "sum_person")]:
        x["y"] = x[col]
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            res = smf.glm("y ~ is_rain + hour_f + date + camera_id", data=x,
                          family=sm.families.Poisson(), offset=np.log(x["n_frames_ok"])).fit(
                cov_type="cluster", cov_kwds={"groups": grp})
        b, se = res.params["is_rain"], res.bse["is_rain"]
        out[lab] = {"pct_change_per_frame": C.r(100 * (np.exp(b) - 1), 1),
                    "ci95_pct": [C.r(100 * (np.exp(b - 1.96 * se) - 1), 1),
                                 C.r(100 * (np.exp(b + 1.96 * se) - 1), 1)],
                    "p": C.r(res.pvalues["is_rain"], 4)}
    return {"model": "Poisson FE (camera+date+hour), offset log(ok frames), gauge-cluster SE", **out}


def raw_confound_table(d: pd.DataFrame) -> list[dict]:
    """The A7 same-date table: 13-17h pooled moto share, rain vs dry, with camera-hour counts."""
    x = d[(d["hour"] >= 13) & (d["hour"] <= 17) & (d["veh"] > 0)]
    rows = []
    for date, g in x.groupby("date"):
        r_, dr = g[g["rain_mm"] >= RAIN_MM], g[g["rain_mm"] < RAIN_MM]
        rows.append({"date": date,
                     "rain_share": C.r(r_["moto"].sum() / r_["veh"].sum(), 4) if len(r_) else None,
                     "rain_camera_hours": len(r_),
                     "dry_share": C.r(dr["moto"].sum() / dr["veh"].sum(), 4) if len(dr) else None,
                     "dry_camera_hours": len(dr)})
    return rows


# ---- orchestration -----------------------------------------------------------------------------

def sensitivity_specs() -> list[Spec]:
    return [
        Spec("baseline: rain>=0.5 vs dry<0.5, 13-17h"),
        Spec("rain>=2 vs dry<2 mm", rain_thr=2.0, dry_thr=2.0),
        Spec("rain>=2 vs dry<0.5 (0.5-2 mm hours dropped)", rain_thr=2.0, dry_thr=RAIN_MM),
        Spec("drop 29 Aug", drop_dates=("2026-08-29",)),
        Spec("drop 25 Aug (few rain hours)", drop_dates=("2026-08-25",)),
        Spec("drop 29 and 30 Aug", drop_dates=("2026-08-29", "2026-08-30")),
        Spec("gauge within 2 km", max_gauge_m=2000.0),
        Spec("min 50 vehicles per camera-hour", min_veh=50),
        Spec("finer bands 13-15h, 16-17h", bands=[(13, 15), (16, 17)]),
        Spec("narrow bands 13-14h, 15-16h, 17h", bands=[(13, 14), (15, 16), (17, 17)]),
        Spec("daytime 07-17h in 4 bands", bands=[(7, 9), (10, 12), (13, 15), (16, 17)]),
        Spec("equal weight per camera", equal_camera_weight=True),
    ]


def run(data_root, out, n_boot: int = N_BOOT) -> dict:
    d = load_hours(data_root)
    cam_type = pl.read_parquet(out / "camera_street_type.parquet").select("camera_id", "street_type").to_pandas()
    base = Spec()
    x = apply_spec(d, base)
    primary = estimate_A(x, base, n_boot)
    models = {"logit_fe": model_logit_fe(x), "lpm_fe": model_lpm_fe(x), "mixed": model_mixed(x),
              "artifact_check_poisson": artifact_check(x)}  # with the >=20-vehicle floor
    for fl in ARTIFACT_FLOORS:  # the floor drops more rain than dry hours, so also show it without
        xf = apply_spec(d, Spec(min_veh=fl))
        models[f"artifact_check_poisson_floor_{fl}"] = {"n_obs": len(xf), **artifact_check(xf)}
    # dates are the effective clusters (a storm hits many gauges at once): per-date and leave-one-out
    dates = sorted(strata(x)["date"].unique())
    per_date = [estimate_A(apply_spec(d, Spec(drop_dates=tuple(o for o in sorted(d["date"].unique()) if o != dt))),
                           Spec(name=f"only {dt}"), boot=False) | {"date": dt} for dt in dates]
    loo = [estimate_A(apply_spec(d, Spec(drop_dates=(dt,))), Spec(name=f"drop {dt}"), boot=False) | {"dropped": dt}
           for dt in dates]
    pdv = [e["diff_pp"] for e in per_date]
    lov = [e["diff_pp"] for e in loo]
    by_date = {
        "per_date": per_date, "leave_one_date_out": loo,
        "range_per_date_pp": [min(pdv), max(pdv)], "range_leave_one_date_out_pp": [min(lov), max(lov)],
        "note": ("Rain is shared across gauges within a storm, so the 4 rain dates (~3 storms) are the "
                 "effective clusters; the camera and gauge bootstraps ignore date-level correlation and are too "
                 "narrow. 4 clusters are too few for a reliable date-cluster CI (a wild bootstrap would be "
                 "unreliable), so report the per-date range next to the CI.")}
    sens = [estimate_A(apply_spec(d, s), s, n_boot) for s in sensitivity_specs()]
    # model on the full 07-17 window (hour FE absorbs time of day) and on alternative thresholds
    x_all = apply_spec(d, Spec(bands=[(7, 17)]))
    models["logit_fe_daytime_07_17"] = model_logit_fe(x_all)
    models["lpm_fe_daytime_07_17"] = model_lpm_fe(x_all)
    x2 = apply_spec(d, Spec(rain_thr=2.0, dry_thr=RAIN_MM))
    models["logit_fe_rain2_vs_dry05"] = model_logit_fe(x2)
    x3 = apply_spec(d, Spec(drop_dates=("2026-08-29",)))
    models["logit_fe_drop_29aug"] = model_logit_fe(x3)

    # per street type (estimator A, same spec)
    xt = x.merge(cam_type, on="camera_id", how="left")
    by_type = []
    for st, g in xt.groupby("street_type"):
        e = estimate_A(g, Spec(name=f"street type: {st}"), n_boot)
        e["street_type"] = st
        by_type.append(e)

    detail = {
        "provisional": C.PROVISIONAL, "note": C.PROVISIONAL_NOTE,
        "caveats": [
            "association within this week, not a causal effect of rain",
            ("detector behaviour in rain unknown until labels (eval set rain stratum); a lower detected moto "
            "share may be missed motorcycles, not fewer riders"),
            ("rainy camera-hours cluster on four dates and in the afternoon; cameras share gauges "
            "(gauge-cluster bootstrap/SEs used, but they ignore date-level correlation: see by_date)"),
            "gauge may be km away from the camera (rain_station_dist_m)"],
        "primary_estimator": ("A: camera x date x 13-17h band matched, rain>=0.5mm vs dry<0.5mm, weights = "
                              "harmonic mean of vehicle totals; contract CI = gauge-cluster bootstrap"),
        "primary": primary, "by_date": by_date, "models": models, "sensitivity": sens, "by_street_type": by_type,
        "raw_confound_table_13_17h": raw_confound_table(d),
        "n_hours_total_usable": len(d),
    }
    rows = []
    P = primary
    ci = P["ci_gauge_cluster_boot_pp"]
    cam_ci = P["ci_camera_boot_pp"]
    rows.append({"scope": "all", "n_cameras": P["n_cameras"], "moto_share_dry": P["moto_share_dry"],
                 "moto_share_rain": P["moto_share_rain"], "diff_pp": P["diff_pp"],
                 "ci_low_pp": min(ci[0], cam_ci[0]), "ci_high_pp": max(ci[1], cam_ci[1])})
    for e in by_type:
        if e.get("n_cameras", 0) >= 5:
            c1, c2 = e["ci_gauge_cluster_boot_pp"], e["ci_camera_boot_pp"]
            rows.append({"scope": e["street_type"], "n_cameras": e["n_cameras"],
                         "moto_share_dry": e["moto_share_dry"], "moto_share_rain": e["moto_share_rain"],
                         "diff_pp": e["diff_pp"], "ci_low_pp": min(c1[0], c2[0]), "ci_high_pp": max(c1[1], c2[1])})
    out.mkdir(parents=True, exist_ok=True)
    pl.DataFrame(rows, schema={"scope": pl.String, "n_cameras": pl.Int64, "moto_share_dry": pl.Float64,
                               "moto_share_rain": pl.Float64, "diff_pp": pl.Float64,
                               "ci_low_pp": pl.Float64, "ci_high_pp": pl.Float64}
                 ).write_parquet(out / "rain_effect.parquet", compression="zstd")
    C.write_json(out / "rain_effect.json", rows)
    C.write_json(out / "rain_effect_detail.json", detail)
    return detail


def main() -> None:
    ap = argparse.ArgumentParser()
    C.add_common_args(ap)
    ap.add_argument("--n-boot", type=int, default=N_BOOT)
    a = ap.parse_args()
    det = run(a.data_root, a.out, a.n_boot)
    print("PRIMARY", det["primary"])
    for k, v in det["models"].items():
        print(k, v)
    for s in det["sensitivity"]:
        print(s)
    for s in det["by_street_type"]:
        print(s)
    print(det["raw_confound_table_13_17h"])


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()

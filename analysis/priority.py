"""RQ5 survey priority: a transparent score for "where to run a manual count next (for verification)".

score = sum_i w_i * component_i, each component a 0-1 percentile/normalised value over the 100 cameras:
  moto_high            percentile of daytime motorcycle share among visible vehicles        w = 0.30
  mix_unique           distance of the camera's standardized-CLR mix from the typical camera w = 0.10
  detector_uncertainty mean of: small median vehicle box (far view), dense scenes (visible
                       vehicles per frame, occlusion), shortfall of ai_ready_pct below 0.97 w = 0.30
                       (night share of frames was dropped as a proxy: it is 27% +- 0.5 pp for every
                       camera because all cameras follow the same 06-21h schedule)
  crash_context        log1p(motorcycle-involved crashes within 500 m, 2025-26) / log1p(max) w = 0.15
                       (context only; NOT a risk score and not a same-week match)
  otp_gap              1 if no OTP 2022 camera within 150 m (nothing to compare with) else 0 w = 0.15
Weights are judgment, stated up front; the top-10 sensitivity to them is reported (Dirichlet
perturbation, leave-one-component-out, equal weights). ``confidence`` = how often the camera stays in
the top 10 under perturbed weights (>=0.8 high, >=0.5 medium, else low): confidence in the RANK, not in
the accuracy of the underlying share. All provisional until the detector is validated.

Usage: python -m analysis.priority [--data-root DIR] [--out DIR]
"""

from __future__ import annotations

import argparse
import sys

import numpy as np
import polars as pl

from analysis import common as C

WEIGHTS = {"moto_high": 0.30, "mix_unique": 0.10, "detector_uncertainty": 0.30,
           "crash_context": 0.15, "otp_gap": 0.15}
TOP_N = 20  # rows in the contract file
AI_READY_REF = 0.97  # ai_ready_pct at or above this has no uncertainty penalty
AI_READY_SPAN = 0.10  # shortfall that saturates the penalty (0.87 and below -> 1)
REASON_MOTO_PCT = 0.8  # percentile above which the moto-share reason is shown
REASON_UNIQUE_PCT = 0.8
REASON_UNC_MIN = 0.6  # detector-uncertainty component above which that reason is shown
REASON_AI_LOW = 0.93  # ai_ready_pct below this is called out
REASON_CRASH_MIN = 0.5
CONF_HIGH, CONF_MED = 0.8, 0.5  # top-10 inclusion frequency cutoffs
SCORE_TIE_DECIMALS = 2  # scores equal at this precision share a rank (competition ranking)
N_DRAWS = 2000
DIRICHLET_CONC = 20.0


def components(t: pl.DataFrame) -> pl.DataFrame:
    """Per-camera component values in [0, 1] (columns c_<name>) from the camera table ``t``."""
    moto = t["share_motorcycle_day"].to_numpy()
    shares = t.select([f"share_{c}_day" for c in C.VEHICLES]).to_numpy()
    z = C.standardize(C.clr(shares))
    dist = np.linalg.norm(z - np.median(z, axis=0), axis=1)
    box = t["median_box_area_px2"].to_numpy()
    box = np.where(np.isnan(box), np.nanmedian(box), box)
    ai = t["ai_ready_pct"].to_numpy()
    dens = t["vehicles_per_frame_day"].to_numpy()
    ai_deficit = np.clip((AI_READY_REF - ai) / AI_READY_SPAN, 0.0, 1.0)
    unc = ((1 - C.percentile_rank(box)) + C.percentile_rank(dens) + ai_deficit) / 3
    crash = t["moto_crashes_500m"].to_numpy().astype(float)
    cr = np.log1p(crash) / np.log1p(crash.max()) if crash.max() > 0 else np.zeros(len(crash))
    gap = t["otp_match_id"].is_null().cast(pl.Float64).to_numpy()
    return pl.DataFrame({
        "camera_id": t["camera_id"],
        "c_moto_high": C.percentile_rank(moto),
        "c_mix_unique": C.percentile_rank(dist),
        "c_detector_uncertainty": unc,
        "c_crash_context": cr,
        "c_otp_gap": gap,
    })


def score(comp: pl.DataFrame, w: dict[str, float] | np.ndarray) -> np.ndarray:
    names = list(WEIGHTS)
    wv = np.array([w[n] for n in names]) if isinstance(w, dict) else np.asarray(w)
    m = comp.select([f"c_{n}" for n in names]).to_numpy()
    return m @ (wv / wv.sum())


def top_set(s: np.ndarray, n: int = 10) -> set[int]:
    return set(np.argsort(-s, kind="stable")[:n].tolist())


def sensitivity(comp: pl.DataFrame, cams: list[str]) -> dict:
    rng = np.random.default_rng(C.SEED + 2)
    base = score(comp, WEIGHTS)
    base_top = top_set(base)
    names = list(WEIGHTS)
    alpha = np.array([WEIGHTS[n] for n in names]) * DIRICHLET_CONC
    freq = np.zeros(len(cams))
    jac, rho = [], []
    from scipy.stats import spearmanr

    for _ in range(N_DRAWS):
        w = rng.dirichlet(alpha)
        s = score(comp, w)
        tp = top_set(s)
        freq[list(tp)] += 1
        jac.append(len(tp & base_top) / len(tp | base_top))
        rho.append(spearmanr(s, base).statistic)
    freq /= N_DRAWS
    loo = {}
    for n in names:
        w = {k: (0.0 if k == n else v) for k, v in WEIGHTS.items()}
        loo[n] = len(top_set(score(comp, w)) & base_top)
    eq = score(comp, {k: 1.0 for k in names})
    return {
        "dirichlet": {"draws": N_DRAWS, "concentration": DIRICHLET_CONC,
                      "mean_top10_jaccard": C.r(np.mean(jac)), "p10_top10_jaccard": C.r(np.percentile(jac, 10)),
                      "mean_spearman_scores": C.r(np.mean(rho))},
        "baseline_top10_inclusion_freq": {cams[i]: C.r(freq[i], 3) for i in np.argsort(-base)[:15]},
        "leave_one_component_out_top10_overlap_with_baseline": loo,
        "equal_weights_top10_overlap_with_baseline": len(top_set(eq) & base_top),
        "inclusion_freq": freq,
    }


def reasons_for(row: dict) -> list[str]:
    out = []
    if row["c_moto_high"] >= REASON_MOTO_PCT:
        top_pct = max(1, int(np.ceil((1 - row["c_moto_high"]) * 100)))
        out.append(f"Motorcycles are {row['share_motorcycle_day']:.0%} of visible vehicles in daytime "
                   f"(top {top_pct}% of cameras; provisional detector)")
    if row["c_mix_unique"] >= REASON_UNIQUE_PCT:
        out.append("Visible vehicle mix is unusual compared with the typical camera")
    if row["c_detector_uncertainty"] >= REASON_UNC_MIN:
        bits = []
        if row["median_box_area_px2"] is not None and row["median_box_area_px2"] <= row["box_p33"]:
            bits.append("small vehicle boxes (far view, motorcycles easier to miss)")
        if row["vehicles_per_frame_day"] >= row["dens_p67"]:
            bits.append(f"dense scenes (~{row['vehicles_per_frame_day']:.0f} visible vehicles per frame, overlap)")
        if row["ai_ready_pct"] < REASON_AI_LOW:
            bits.append(f"only {row['ai_ready_pct']:.0%} of expected frames usable")
        out.append("Detector counts likely less reliable here: " + ("; ".join(bits) or "several uncertainty signals"))
    if row["moto_crashes_500m"] and row["moto_crashes_500m"] > 0 and row["c_crash_context"] >= REASON_CRASH_MIN:
        out.append(f"{int(row['moto_crashes_500m'])} motorcycle-involved crashes within 500 m in 2025-26 "
                   "(context only, not a risk rate)")
    if not out:
        comps = {"motorcycle share": row["c_moto_high"], "mix uniqueness": row["c_mix_unique"],
                 "detector uncertainty": row["c_detector_uncertainty"]}
        k = max(comps, key=comps.get)
        out.append(f"No single standout signal; highest relative component is {k} ({comps[k]:.0%})")
    if row["c_otp_gap"] == 1.0:
        out.append("No OTP 2022 count camera within 150 m to compare against")
    return out


def run(data_root, out) -> dict:
    ctx = C.read_gold(data_root, "camera_context")
    st = pl.read_parquet(out / "camera_street_type.parquet")
    summ = C.read_gold(data_root, "camera_summary").select("camera_id", "ai_ready_pct")
    t = st.join(ctx.select("camera_id", "moto_crashes_500m", "otp_match_id"), on="camera_id").join(
        summ, on="camera_id")
    cams = t["camera_id"].to_list()
    comp = components(t)
    s = score(comp, WEIGHTS)
    sens = sensitivity(comp, cams)
    freq = sens.pop("inclusion_freq")
    df = t.join(comp, on="camera_id").with_columns(
        pl.Series("score", s), pl.Series("top10_inclusion_freq", freq))
    df = df.sort("score", descending=True).with_columns(
        pl.col("score").round(SCORE_TIE_DECIMALS).alias("_tier"))
    df = df.with_columns(  # competition ranking on rounded score: 1, 1, 1, 4, ...
        (pl.col("_tier").rank("min", descending=True)).cast(pl.Int64).alias("rank")).drop("_tier")
    box_p33 = float(np.nanpercentile(df["median_box_area_px2"].to_numpy(), 33))
    dens_p67 = float(np.percentile(df["vehicles_per_frame_day"].to_numpy(), 67))
    rows = []
    for rw in df.iter_rows(named=True):
        rw["box_p33"], rw["dens_p67"] = box_p33, dens_p67
        f = rw["top10_inclusion_freq"]
        rows.append({
            "rank": rw["rank"], "camera_id": rw["camera_id"], "score": float(rw["score"]),
            "reasons": reasons_for(rw),
            "confidence": "high" if f >= CONF_HIGH else ("medium" if f >= CONF_MED else "low"),
        })
    top = pl.DataFrame(rows[:TOP_N], schema={"rank": pl.Int64, "camera_id": pl.String, "score": pl.Float64,
                                             "reasons": pl.List(pl.String), "confidence": pl.String})
    out.mkdir(parents=True, exist_ok=True)
    top.write_parquet(out / "survey_priority.parquet", compression="zstd")
    C.write_json(out / "survey_priority.json", rows[:TOP_N])
    full = df.select("rank", "camera_id", "street_type", "score", "top10_inclusion_freq",
                     "share_motorcycle_day", "ai_ready_pct", "vehicles_per_frame_day", "median_box_area_px2", "moto_crashes_500m",
                     "otp_match_id", *[c for c in df.columns if c.startswith("c_")])
    full.write_parquet(out / "survey_priority_all.parquet", compression="zstd")
    detail = {
        "provisional": C.PROVISIONAL, "note": C.PROVISIONAL_NOTE,
        "label": "Suggested sites for manual counts (for verification)",
        "weights": WEIGHTS, "components": {
            "moto_high": "percentile of daytime motorcycle share", "mix_unique": "distance of standardized CLR "
            "mix from the median camera, percentile", "detector_uncertainty": "mean of small median box, dense scenes, "
            "ai_ready shortfall below 0.97", "crash_context": "log1p(moto crashes within 500 m) / "
            "log1p(max); context only", "otp_gap": "1 if no OTP 2022 camera within 150 m"},
        "rank_note": "scores equal at 2 decimals share a rank (competition ranking); differences inside "
                     "the top group are not meaningful",
        "confidence_definition": "share of 2000 weight perturbations in which the camera is in the top 10 "
                                 "(>=0.8 high, >=0.5 medium, else low); rank stability, not accuracy",
        "sensitivity": sens, "top20": rows[:TOP_N],
        "n_high": sum(r["confidence"] == "high" for r in rows[:TOP_N]),
        "n_medium": sum(r["confidence"] == "medium" for r in rows[:TOP_N]),
    }
    C.write_json(out / "survey_priority_detail.json", detail)
    return {"top": rows[:TOP_N], "detail": detail}


def main() -> None:
    ap = argparse.ArgumentParser()
    C.add_common_args(ap)
    a = ap.parse_args()
    res = run(a.data_root, a.out)
    for r_ in res["top"][:10]:
        print(r_)
    print(res["detail"]["sensitivity"])


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()

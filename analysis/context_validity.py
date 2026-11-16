"""A15 / issue #64: re-use rain and road type for the reality check (exploratory, plan fixed in advance).

R1  Do rain hours coincide with fewer usable photos?  (frame_quality x camera_hourly_rain, no AI)
R2  Is the AI's motorcycle miss worse in rain, or on some road types?  (daytime subset of the 100 human frames, 55, vs yolo26m-640)
R3  Do far views (small vehicle boxes) make the AI miss more motorcycles?

Association only, camera = unit of analysis (camera-cluster bootstrap), missing image != zero traffic.

    python -m analysis.context_validity --data-root <data folder with bronze/silver> --out <folder>
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

import numpy as np
import polars as pl
from scipy.stats import spearmanr

from analysis import common as C
from analysis.rq1_figure import CONF, N_BOOT, SEED, VEHICLES, frame_rows, group_boot

PLAN = "issue #64 (A15), plan fixed 2026-11-16 before running"
FAIL_STATUSES = ["missing", "frozen", "blank", "blur", "corrupt"]
METRICS = ["ok", *FAIL_STATUSES]  # "ok" = usable share
MIN_HOURS = 3  # camera-hours of each kind needed for R1
OUTAGE_DATE, OUTAGE_HOURS = "2026-08-27", (6, 7, 8)
ROAD_GROUPS = ["primary", "secondary"]


# ---- R1 -----------------------------------------------------------------------------------------

def camera_rain_diffs(slots: pl.DataFrame, min_hours: int = MIN_HOURS) -> pl.DataFrame:
    """Per-camera (rain - dry) share difference in percentage points, within the same hour of day.

    ``slots``: one row per expected slot with camera_id, date, hour, is_rain (bool), status.
    A camera needs >= ``min_hours`` rain camera-hours and >= ``min_hours`` dry camera-hours. For every
    hour of day that has both rain and dry slots the per-hour difference is taken, then averaged with
    weights = number of rain slots in that hour. Returns camera_id, n_rain_hours, n_dry_hours and one
    column per status metric (``ok`` = usable)."""
    ch = slots.group_by("camera_id", "date", "hour").agg(pl.col("is_rain").first())
    elig = (ch.group_by("camera_id")
            .agg(pl.col("is_rain").sum().alias("n_rain_hours"), (~pl.col("is_rain")).sum().alias("n_dry_hours"))
            .filter((pl.col("n_rain_hours") >= min_hours) & (pl.col("n_dry_hours") >= min_hours)))
    s = slots.join(elig.select("camera_id"), on="camera_id")
    per = (s.group_by("camera_id", "hour", "is_rain")
           .agg(pl.len().alias("n"), *[(pl.col("status") == m).mean().alias(m) for m in METRICS]))
    rain = per.filter(pl.col("is_rain")).drop("is_rain")
    dry = per.filter(~pl.col("is_rain")).drop("is_rain")
    j = rain.join(dry, on=["camera_id", "hour"], suffix="_dry")
    j = j.with_columns([(100 * (pl.col(m) - pl.col(f"{m}_dry"))).alias(f"d_{m}") for m in METRICS])
    agg = j.group_by("camera_id").agg(
        pl.col("n").sum().alias("n_rain_slots_matched"),
        *[((pl.col(f"d_{m}") * pl.col("n")).sum() / pl.col("n").sum()).alias(m) for m in METRICS])
    return elig.join(agg, on="camera_id").sort("camera_id")


def summarize_diffs(vals: np.ndarray, n_boot: int = N_BOOT, seed: int = SEED) -> dict:
    """Median and mean of per-camera differences with a camera bootstrap 95% CI."""
    vals = np.asarray(vals, float)
    n = len(vals)
    if n == 0:
        return {"n_cameras": 0}
    rng = np.random.default_rng(seed)
    idx = rng.integers(0, n, (n_boot, n))
    med = np.median(vals[idx], axis=1)
    mean = vals[idx].mean(axis=1)

    def ci(x):
        return [round(float(np.percentile(x, 2.5)), 2), round(float(np.percentile(x, 97.5)), 2)]

    return {"n_cameras": n, "median_pp": round(float(np.median(vals)), 2), "median_ci95": ci(med),
            "mean_pp": round(float(vals.mean()), 2), "mean_ci95": ci(mean),
            "share_cameras_negative_pct": round(100 * float((vals < 0).mean()), 1)}


def r1_slots(data_root: Path) -> tuple[pl.DataFrame, dict]:
    q = pl.read_parquet(Path(data_root) / "bronze" / "frame_quality.parquet",
                        columns=["camera_id", "date", "hour", "status"])
    rain = (C.read_gold(data_root, "camera_hourly_rain")
            .select("camera_id", pl.col("date").str.to_date().alias("date"), "hour", "is_rain"))
    s = q.with_columns(pl.col("hour").cast(pl.Int64)).join(rain, on=["camera_id", "date", "hour"], how="left")
    gd = C.read_gold(data_root, "camera_hourly_rain").group_by("camera_id").agg(pl.col("gauge_dist_m").first())
    info = {"gauge_dist_median_m": round(float(gd["gauge_dist_m"].median()), 1),
            "n_slots": q.height, "n_slots_without_rain_row": int(s["is_rain"].null_count()),
            "n_rain_slots": int(s["is_rain"].fill_null(False).sum())}
    return s.filter(pl.col("is_rain").is_not_null()), info


def run_r1(data_root: Path, n_boot: int = N_BOOT) -> dict:
    s, info = r1_slots(data_root)
    out = {"definition": "per camera: mean over hours-of-day of (share in rain hours - share in dry hours), "
                         "weighted by rain slots; cameras with >=3 rain and >=3 dry camera-hours",
           **info}
    for name, sl in [("main", s),
                     ("sensitivity_excl_27aug_06_08h",
                      s.filter(~((pl.col("date") == pl.lit(OUTAGE_DATE).str.to_date())
                                 & pl.col("hour").is_in(list(OUTAGE_HOURS)))))]:
        d = camera_rain_diffs(sl)
        out[name] = {"n_cameras_eligible": d.height,
                     "metrics": {m: summarize_diffs(d[m].to_numpy(), n_boot) for m in METRICS}}
    return out


# ---- R2 / R3 ------------------------------------------------------------------------------------

def attach_context(rows: list[dict], rain: pl.DataFrame, road: dict[str, str]) -> list[dict]:
    """Add is_rain (camera-hour; None when no gauge row) and road_class to human-frame rows."""
    lk = {(c, str(d), int(h)): bool(v)
          for c, d, h, v in rain.select("camera_id", "date", "hour", "is_rain").iter_rows()}
    out = []
    for r in rows:
        _, ymd, hms = r["frame_id"].split("_")[:3]
        date = f"{ymd[:4]}-{ymd[4:6]}-{ymd[6:]}"
        out.append({**r, "is_rain": lk.get((r["camera_id"], date, int(hms[:2]))),
                    "road_class": road.get(r["camera_id"], "unknown")})
    return out


def run_r2(rows: list[dict], n_boot: int = N_BOOT, seed: int = SEED) -> dict:
    day = [r for r in rows if r["band"] == "day"]
    rng = np.random.default_rng(seed)
    known = [r for r in day if r["is_rain"] is not None]
    out = {"n_day_frames": len(day), "n_day_frames_without_rain_row": len(day) - len(known),
           "rain_vs_dry_day": {
               "dry": group_boot([r for r in known if not r["is_rain"]], rng, n_boot),
               "rain": group_boot([r for r in known if r["is_rain"]], rng, n_boot)},
           "road_class_day": {g: group_boot([r for r in day if r["road_class"] == g], rng, n_boot)
                              for g in ROAD_GROUPS}}
    rest: dict[str, dict] = {}
    for r in day:
        if r["road_class"] not in ROAD_GROUPS:
            k = rest.setdefault(r["road_class"], {"frames": 0, "cams": set()})
            k["frames"] += 1
            k["cams"].add(r["camera_id"])
    out["road_class_other_n_only"] = {k: {"n_frames": v["frames"], "n_cameras": len(v["cams"])}
                                      for k, v in sorted(rest.items())}
    return out


def tertile_labels(area: dict[str, float]) -> dict[str, str]:
    """Rank cameras by box area and cut into three near-equal groups: small (far view), mid, large."""
    cams = sorted((c for c, a in area.items() if np.isfinite(a)), key=lambda c: (area[c], c))
    lab = {}
    for name, part in zip(["small", "mid", "large"], np.array_split(np.array(cams, dtype=object), 3), strict=True):
        for c in part:
            lab[str(c)] = name
    return lab


def camera_ratio_spearman(rows: list[dict], area: dict[str, float], n_boot: int = N_BOOT,
                          seed: int = SEED) -> dict:
    """Camera-level Spearman between box area and AI/human motorcycle count ratio (cameras with
    >=1 human motorcycle), with a camera bootstrap CI."""
    M = VEHICLES.index("motorcycle")
    cams = sorted({r["camera_id"] for r in rows})
    xs, ys = [], []
    cams_area = [c for c in cams if np.isfinite(area.get(c, np.nan))]
    for c in cams:
        h = sum(r["H"][M] for r in rows if r["camera_id"] == c)
        y = sum(r["Y"][M] for r in rows if r["camera_id"] == c)
        if h > 0 and np.isfinite(area.get(c, np.nan)):
            xs.append(area[c])
            ys.append(y / h)
    x, y = np.array(xs), np.array(ys)
    if len(x) < 4:
        return {"n_cameras": len(x)}
    rho = float(spearmanr(x, y).statistic)
    if not np.isfinite(rho):  # constant x or y
        return {"n_cameras": len(x), "spearman_rho": None, "ci95": [None, None]}
    rng = np.random.default_rng(seed)
    b = []
    for _ in range(n_boot):
        i = rng.integers(0, len(x), len(x))
        if len(set(x[i])) > 1 and len(set(y[i])) > 1:
            b.append(float(spearmanr(x[i], y[i]).statistic))
    return {"n_cameras": len(x), "n_cameras_with_box_area": len(cams_area),
            "n_dropped_zero_human_moto": len(cams_area) - len(x),
            "n_boot_draws_used": len(b), "n_boot_draws_skipped_degenerate": n_boot - len(b),
            "deviation_note": "plan did not say how to handle cameras with 0 human motorcycles (ratio undefined): "
                              "they are dropped; bootstrap draws with no variation in x or y are skipped",
            "spearman_rho": round(rho, 2),
            "ci95": ([round(float(np.percentile(b, 2.5)), 2), round(float(np.percentile(b, 97.5)), 2)]
                     if b else [None, None])}


def run_r3(rows: list[dict], area: dict[str, float], n_boot: int = N_BOOT, seed: int = SEED) -> dict:
    out = {"n_labelled_cameras": len({r["camera_id"] for r in rows}),
           "n_labelled_cameras_with_box_area":
               len({r["camera_id"] for r in rows if np.isfinite(area.get(r["camera_id"], np.nan))}),
           "view_proxy": "median daytime vehicle box area per camera (px^2, active detector, conf "
                         f"{CONF}); small = far view"}
    for name, sel in [("all_labelled_frames", rows), ("sensitivity_day_frames_only", [r for r in rows if r["band"] == "day"])]:
        sel = [r for r in sel if np.isfinite(area.get(r["camera_id"], np.nan))]
        lab = tertile_labels({c: area[c] for c in {r["camera_id"] for r in sel}})
        rng = np.random.default_rng(seed)
        tert = {}
        for t in ["small", "mid", "large"]:
            g = [r for r in sel if lab[r["camera_id"]] == t]
            areas = [area[c] for c in {r["camera_id"] for r in g}]
            tert[t] = {**group_boot(g, rng, n_boot),
                       "box_area_px2_range": [round(min(areas)), round(max(areas))] if areas else None}
        out[name] = {"tertiles": tert, "spearman_area_vs_ai_over_human_ratio":
                     camera_ratio_spearman(sel, area, n_boot, seed)}
    return out


# ---- CLI ----------------------------------------------------------------------------------------

def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    C.add_common_args(ap)
    ap.add_argument("--n-boot", type=int, default=N_BOOT)
    a = ap.parse_args(argv)
    ctx = C.read_gold(a.data_root, "camera_context")
    road = dict(zip(ctx["camera_id"].to_list(), ctx["road_class"].to_list()))
    rain = C.read_gold(a.data_root, "camera_hourly_rain")
    rows = attach_context(frame_rows(), rain, road)
    cams = sorted({r["camera_id"] for r in rows})
    area = dict(zip(cams, C.camera_box_area(a.data_root, cams, CONF).tolist()))
    res = {"plan": PLAN, "claim": "association only; exploratory; no significance claims; "
           "overlapping CIs = no clear difference", "seed": SEED, "n_boot": a.n_boot,
           "detector": "yolo26m-640", "count_conf": CONF,
           "R1_usable_photos_in_rain": run_r1(a.data_root, a.n_boot),
           "R2_ai_moto_miss_by_rain_and_road": run_r2(rows, a.n_boot),
           "R3_ai_moto_miss_by_view_distance": run_r3(rows, area, a.n_boot)}
    C.write_json(Path(a.out) / "context_validity.json", res)
    print("written", Path(a.out) / "context_validity.json")
    return 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())

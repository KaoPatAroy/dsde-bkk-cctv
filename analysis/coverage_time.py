"""A17 (exploratory): crash-record TIME vs camera snapshot TIME (coverage in time, not risk).

Plan fixed on 16 Nov 2026 (issue #72) before running; not changed after seeing results.

Records: MOT TRAMS crash records (2025-26) within 500 m of a STUDY camera, assigned to the nearest
study camera (EPSG:32647). Hour of day of each record is local Asia/Bangkok. A record is "inside
the snapshot schedule" when its hour is 06..20 (06:00-20:59) and "outside" otherwise (21:00-05:59;
note that a few 21:xx slots exist in frame_quality, the plan still counts 21:xx as outside).
Per camera with >= 1 nearby record: share of its nearby records inside the schedule, and the camera's
usable share (status == "ok" over all expected slots, missing slots count as not usable) in the hours
of its inside-schedule records. Camera-cluster bootstrap CI (cameras resampled, 4000 draws).

Counts of records only: no rate, no risk. 2025-26 record times vs one August-2026 camera week;
records are never matched to individual images.

Usage: python -m analysis.coverage_time [--data-root DIR] [--out DIR] [--fig PATH] [--cameras CSV]
"""

from __future__ import annotations

import argparse
from pathlib import Path

import numpy as np
import pandas as pd
import polars as pl

from analysis import common as C
from analysis import coverage as cv
from pipeline import config

N_BOOT, SEED = 4000, 20261116
NEAR_M = 500
IN_FIRST, IN_LAST = 6, 20  # inside the snapshot schedule: 06:00-20:59
SLOT_HOUR_EXTRA = 21  # frame_quality has some 21:xx slots, outside the planned schedule


def boot_ratio(num: np.ndarray, den: np.ndarray, rng: np.random.Generator,
               n_boot: int = N_BOOT) -> dict:
    """Pooled ratio sum(num)/sum(den) over camera clusters with a 95% percentile interval from
    resampling cameras with replacement."""
    num, den = np.asarray(num, float), np.asarray(den, float)
    n = len(num)
    if n == 0 or den.sum() == 0:
        return {"n_cameras": n, "value": None, "ci95": [None, None]}
    idx = rng.integers(0, n, (n_boot, n))
    d = den[idx].sum(1)
    ok = d > 0
    b = num[idx].sum(1)[ok] / d[ok]
    return {"n_cameras": n, "value": C.r(num.sum() / den.sum()),
            "ci95": [C.r(np.percentile(b, 2.5)), C.r(np.percentile(b, 97.5))]}


def usable_by_cam_hour(fq: pl.DataFrame) -> pd.DataFrame:
    """Usable share per (camera, hour of day): status == 'ok' over all slots (missing counts as
    not usable). Columns: camera_id, hour, n_slots, usable_share."""
    g = fq.group_by("camera_id", "hour").agg(
        pl.len().alias("n_slots"), (pl.col("status") == "ok").sum().alias("n_ok")).to_pandas()
    g["usable_share"] = g.n_ok / g.n_slots
    return g[["camera_id", "hour", "n_slots", "usable_share"]]


def assign_records(rec: pd.DataFrame, study: pd.DataFrame) -> pd.DataFrame:
    """Valid-coordinate records within NEAR_M of a study camera, with nearest study camera id and
    local hour of day. Records with no timestamp are dropped (counted by the caller)."""
    rec = rec[cv.valid_coord_mask(rec.lat, rec.lon)].reset_index(drop=True)
    cxy = cv.project(study.latitude.values, study.longitude.values)
    d, i = cv.nearest(cv.project(rec.lat.values, rec.lon.values), cxy)
    rec = rec.assign(dist_m=d, camera_id=study.camera_id.astype(str).values[i])
    rec = rec[rec.dist_m <= NEAR_M]
    rec = rec[rec.ts.notna()].copy()
    rec["hour"] = rec.ts.dt.hour.astype(int)
    rec["inside"] = rec.hour.between(IN_FIRST, IN_LAST)
    rec["noslot"] = ~rec.inside & (rec.hour != SLOT_HOUR_EXTRA)  # 22:00-05:59, no slots at all
    rec["moto"] = rec.moto_involved.astype(bool)
    return rec.reset_index(drop=True)


def per_camera(rec: pd.DataFrame, usable: pd.DataFrame) -> pd.DataFrame:
    """One row per camera with >= 1 nearby record: counts and usable share in record hours."""
    u = usable.set_index(["camera_id", "hour"]).usable_share
    ins = rec[rec.inside].copy()
    ins["u"] = [u.get((c, h), np.nan) for c, h in zip(ins.camera_id, ins.hour)]
    cam = rec.groupby("camera_id").agg(n=("inside", "size"), n_in=("inside", "sum"),
                                       n_moto=("moto", "sum"),
                                       n_noslot=("noslot", "sum")).reset_index()
    cam["n_moto_noslot"] = cam.camera_id.map(
        rec[rec.moto].groupby("camera_id").noslot.sum()).fillna(0)
    cam["n_moto_in"] = cam.camera_id.map(rec[rec.moto].groupby("camera_id").inside.sum()).fillna(0)
    cam["n_out"] = cam.n - cam.n_in
    cam["share_inside"] = cam.n_in / cam.n
    agg = ins.groupby("camera_id").u.agg(usable_sum="sum", usable_n="count")
    cam = cam.merge(agg, left_on="camera_id", right_index=True, how="left")
    cam["usable_in_record_hours"] = cam.usable_sum / cam.usable_n
    return cam


def hour_profiles(rec: pd.DataFrame, usable: pd.DataFrame, cams: list[str]) -> dict:
    """Records per hour (all / moto) and the mean over cameras of usable share per hour."""
    allh = np.arange(24)
    n_all = rec.groupby("hour").size().reindex(allh, fill_value=0)
    n_moto = rec[rec.moto].groupby("hour").size().reindex(allh, fill_value=0)
    u = usable[usable.camera_id.isin(cams)].groupby("hour").usable_share.mean().reindex(allh)
    u100 = usable.groupby("hour").usable_share.mean().reindex(allh)
    return {"hour": allh.tolist(), "records_all": n_all.tolist(), "records_moto": n_moto.tolist(),
            "usable_share_mean_over_cameras": [C.r(x) for x in u.values],
            "usable_share_profile_label": f"mean over the {len(cams)} cameras with nearby records "
                                          "(not all 100 cameras)",
            "n_cameras_in_usable_share_profile": len(cams),
            "usable_share_mean_all_100_cameras": [C.r(x) for x in u100.values],
            "n_cameras_in_all_cameras_profile": int(usable.camera_id.nunique())}


def outside_block(cam: pd.DataFrame, moto: bool, rng, strict: bool = False) -> dict:
    """Share of records outside the planned 06:00-20:59 schedule; strict=True counts only records
    at 22:00-05:59 (hours with no frame_quality slots at all)."""
    n = cam.n_moto if moto else cam.n
    n_in = cam.n_moto_in if moto else cam.n_in
    sub = n > 0
    out = (n - n_in).values.astype(float)[sub.values]
    if strict:
        out = (cam.n_moto_noslot if moto else cam.n_noslot)[sub].values.astype(float)
    n, n_in = n[sub].values.astype(float), n_in[sub].values.astype(float)
    res = boot_ratio(out, n, rng)
    per_cam = out / n if len(n) else np.array([])
    res.update({"n_records": int(n.sum()),
                "n_no_slot_hours" if strict else "n_outside": int(out.sum()),
                "n_inside": int(n_in.sum()),
                "camera_mean_outside_share": C.r(per_cam.mean()) if len(per_cam) else None,
                "camera_median_outside_share": C.r(np.median(per_cam)) if len(per_cam) else None})
    return res


def run(data_root: Path, cameras_csv: Path) -> dict:
    data_root = Path(data_root)
    raw = pd.read_parquet(data_root / "silver" / "mot_trams.parquet")
    study = pd.read_csv(cameras_csv, dtype={"camera_id": str})
    fq = pl.read_parquet(data_root / "bronze" / "frame_quality.parquet")
    usable = usable_by_cam_hour(fq)
    rec = assign_records(raw, study)
    cam = per_camera(rec, usable)
    rng = np.random.default_rng(SEED)

    cams_with = cam.camera_id.tolist()
    ins = cam.dropna(subset=["usable_in_record_hours"])
    pooled_u = boot_ratio(ins.usable_sum.values, ins.usable_n.values, rng)
    slot_hours = sorted(fq.get_column("hour").unique().to_list())
    n_21 = int(fq.filter(pl.col("hour") == 21).height)
    in_hours_u = (usable[usable.hour.between(IN_FIRST, IN_LAST)].groupby("camera_id")
                  .usable_share.mean())
    summary = {
        "claim": "Coverage in time: hour of day of 2025-26 crash records near study cameras vs the "
                 "hours of one August-2026 camera week. Counts of records, no rate, no risk; "
                 "records are never matched to individual images.",
        "status": "exploratory",
        "plan_fixed": "2026-11-16 (issue #72), before running",
        "n_records": len(rec), "n_records_moto": int(rec.moto.sum()),
        "n_cameras": len(cam), "n_cameras_with_moto": int((cam.n_moto > 0).sum()),
        "n_records_in_input": len(raw),
        "n_records_no_timestamp_dropped": int(raw.ts.isna().sum()),
        "near_m": NEAR_M,
        "inside_hours": f"{IN_FIRST:02d}:00-{IN_LAST:02d}:59",
        "frame_quality_slot_hours": [int(h) for h in slot_hours],
        "n_slots_hour_21": n_21,
        "note_21h": "21:xx slots exist in frame_quality but records at 21:00-21:59 are counted as "
                    "outside the planned 06:00-20:59 schedule, per the fixed plan; "
                    "no_slot_hours_share is the strict 22:00-05:59 figure.",
        "outside_schedule_share": {
            "all": outside_block(cam, False, rng),
            "moto": outside_block(cam, True, rng)},
        "no_slot_hours_share": {
            "definition": "records at 22:00-05:59, hours with no frame_quality slots at all",
            "all": outside_block(cam, False, rng, strict=True),
            "moto": outside_block(cam, True, rng, strict=True)},
        "usable_share_in_record_hours": {
            "pooled_record_weighted": pooled_u,
            "camera_median": C.r(ins.usable_in_record_hours.median()) if len(ins) else None,
            "camera_min": C.r(ins.usable_in_record_hours.min()) if len(ins) else None,
            "n_cameras_with_inside_records": len(ins),
            "n_cameras_no_inside_records": int(len(cam) - len(ins)),
            "usable_share_06_20_all_cameras_with_records_mean": C.r(
                in_hours_u.reindex(cams_with).mean())},
        "cameras_all_records_outside": int((cam.n_in == 0).sum()),
        "hour_profile": hour_profiles(rec, usable, cams_with),
        "wording": "Hour is local Asia/Bangkok time of the record (2025-26); camera usable share is "
                   "from 25-31 Aug 2026 (status ok over all expected slots, missing counts as not "
                   "usable). Association only.",
    }
    return {"records": rec, "cameras": cam, "summary": summary}


def make_figure(summary: dict, path: Path) -> None:
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    p = summary["hour_profile"]
    h = np.array(p["hour"])
    fig, ax = plt.subplots(figsize=(9, 4.8))
    w = 0.4
    ax.bar(h - w / 2, p["records_all"], w, color="#4C78A8", label="All nearby records")
    ax.bar(h + w / 2, p["records_moto"], w, color="#E4572E", label="Motorcycle-involved")
    ax.set_xlabel("Hour of day of the crash record (local time)")
    ax.set_ylabel("Records within 500 m of a study camera")
    ax.set_xticks(range(0, 24, 2))
    ax.axvspan(-0.5, IN_FIRST - 0.5, color="#999", alpha=0.18)
    ax.axvspan(IN_LAST + 0.5, 23.5, color="#999", alpha=0.18)
    a2 = ax.twinx()
    u = np.array([np.nan if x is None else x for x in p["usable_share_mean_over_cameras"]], float)
    a2.plot(h, u, color="#222", marker="o", ms=3,
            label=f"Usable share, {p['n_cameras_in_usable_share_profile']} cameras with nearby "
                  "records (25-31 Aug 2026)")
    a2.set_ylim(0, 1.05)
    a2.set_ylabel("Mean usable share of snapshot slots\n(cameras with nearby records only)")
    ho, hm = ax.get_legend_handles_labels()
    h2, l2 = a2.get_legend_handles_labels()
    ax.legend(ho + h2, hm + l2, loc="upper left", fontsize=8, framealpha=0.95)
    o = summary["outside_schedule_share"]["all"]
    ax.set_title(f"Crash-record hours vs camera snapshot hours (grey = outside planned schedule; "
                 f"{100 * o['value']:.0f}% of {o['n_records']} records)", fontsize=10)
    fig.text(0.99, 0.005, "Records 2025-26 (MOT TRAMS) vs one August-2026 camera week; counts, not risk",
             ha="right", va="bottom", fontsize=7, color="#666")
    path.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(path, dpi=130, bbox_inches="tight")
    plt.close(fig)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--data-root", type=Path, default=config.DATA,
                    help="folder holding silver/mot_trams.parquet and bronze/frame_quality.parquet")
    ap.add_argument("--out", type=Path, default=config.ROOT / "data" / "gold" / "analysis")
    ap.add_argument("--cameras", type=Path, default=config.CAMERA_CSV)
    ap.add_argument("--fig", type=Path,
                    default=config.ROOT / "docs" / "findings" / "figures" / "coverage_time.png")
    a = ap.parse_args()
    res = run(a.data_root, a.cameras)
    C.write_json(Path(a.out) / "coverage_time.json", res["summary"])
    make_figure(res["summary"], a.fig)
    s = res["summary"]
    print({k: s[k] for k in ("n_records", "n_records_moto", "n_cameras", "n_cameras_with_moto")})
    print("outside", s["outside_schedule_share"])
    print("no-slot hours", s["no_slot_hours_share"])
    print("usable", s["usable_share_in_record_hours"])
    print("hours", s["hour_profile"])


if __name__ == "__main__":
    main()

"""Export contract JSON (+ thumbnails with detection boxes) to dashboard/public/data/.

Spec: data/contract/schema.md. Only writes inside the output directory (default
``config.DASHBOARD_DATA``). Output is PROVISIONAL until the detector is validated on human labels
(issue #6); ``meta.json`` says so. Sections that depend on later analysis (A8) are written as empty
arrays and listed in ``meta.sections_pending`` -- never filled with fake data.

Usage: python -m pipeline.export [--data-root DIR] [--out DIR] [--no-thumbs]
  --data-root: where bronze/ and silver/ live (default config.DATA); gold/ is read from config.GOLD.
"""

from __future__ import annotations

import argparse
import json
import math
import sys
from datetime import datetime
from pathlib import Path

import cv2
import numpy as np
import polars as pl

from pipeline import atlas, config, detector, findings
from pipeline.contract import CONTRACT_VERSION
from pipeline.ingest import decode_bytes

CLASSES = ["car", "motorcycle", "bus", "truck", "person"]
VEHICLES = CLASSES[:4]
PROVISIONAL_REASON = (
    "detector accuracy not yet validated against human labels (issue #6); "
    "motorcycle likely under-counted"
)
NOT_VALIDATED = ("Built on detector output that FAILED the human-label accuracy check (RQ1: it shows "
                 "motorcycles as ~12% of visible vehicles where people counted ~32%); read as what the AI "
                 "says, not as measured fact. ")
ANALYSIS_NOTES = {
    "street_types": NOT_VALIDATED + "Exploratory groups on a continuum (silhouette ~0.3, k-means vs Ward "
                    "agree poorly at k=3); shares are pooled over each type's cameras.",
    "rain_effect": NOT_VALIDATED + "Association in this week, not a causal effect of rain; the effect is "
                   "smaller than the detector's own motorcycle error. CI = camera/gauge bootstrap and ignores "
                   "date-level correlation (4 rain dates); per-date range in "
                   "data/gold/analysis/rain_effect_detail.json (by_date).",
    "survey_priority": "Suggested sites for manual counts (for verification): AI counts cannot replace them "
                       "(RQ1). Weights are judgment; ties at 2 decimals share a rank. confidence = share of "
                       "weight perturbations keeping the camera in the top 10 (>=0.8 high, >=0.5 medium), "
                       "i.e. rank stability, not accuracy.",
}
# A8 analysis outputs (gold/analysis parquet rows == contract JSON rows). Missing -> empty + pending.
ANALYSIS_DIR = "analysis"
ANALYSIS_FILES = {
    "street_types": "street_types.parquet",
    "rain_effect": "rain_effect.parquet",
    "survey_priority": "survey_priority.parquet",
}
# BGR box colours per class
COLORS = {
    "car": (230, 140, 40),
    "motorcycle": (30, 140, 255),
    "bus": (60, 190, 60),
    "truck": (50, 50, 230),
    "person": (200, 200, 200),
}
THUMB_HOURS = (10, 14)  # representative frame: ok daytime frame near the camera's median load
JPEG_QUALITY = 80
# Hourly photo strip (contract 0.4.0): one usable frame per camera per hour on one day, AI boxes drawn.
# 28 Aug 2026 (Fri): full coverage (no outage) and rain in some areas around midday.
FRAMES_DATE = "2026-08-28"
FRAMES_TARGET_MINUTE = 30  # pick the usable frame closest to HH:30
# Contract 0.7.0: the same photo for every study day (camera_frames_week.json). FRAMES_DATE keeps its
# 0.4.0 paths frames/{camera_id}/{HH}.jpg; other days go to frames/{camera_id}/{date}/{HH}.jpg.
FRAMES_DATES = [str(d) for d in pl.date_range(pl.date(2026, 8, 25), pl.date(2026, 8, 31), eager=True).to_list()]


def clean(v):
    """JSON-safe scalar: NaN/inf -> None, floats rounded to 3 decimals."""
    if isinstance(v, float):
        return None if (math.isnan(v) or math.isinf(v)) else round(v, 3)
    return v


def rows_json(df: pl.DataFrame) -> list[dict]:
    return [{k: clean(v) for k, v in r.items()} for r in df.iter_rows(named=True)]


def write_json(out: Path, name: str, obj) -> int:
    """Write compact JSON; returns the file size in bytes."""
    p = out / name
    p.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return p.stat().st_size


def street_type_map() -> pl.DataFrame:
    """camera_id -> street_type from the A8 clustering; empty (-> null street_type) if not run yet."""
    p = config.GOLD / ANALYSIS_DIR / "camera_street_type.parquet"
    if p.exists():
        return pl.read_parquet(p).select("camera_id", "street_type")
    return pl.DataFrame(schema={"camera_id": pl.String, "street_type": pl.String})


def build_cameras(thumbs: dict[str, str]) -> list[dict]:
    info = pl.read_csv(config.CAMERA_CSV, schema_overrides={"camera_id": pl.String})
    ctx = pl.read_parquet(config.GOLD / "camera_context.parquet")
    summ = pl.read_parquet(config.GOLD / "camera_summary.parquet")
    df = (
        info.select(
            "camera_id",
            pl.col("location").fill_null("").alias("name_th"),
            # contract says string, but some English fields are empty in cctv_info.csv: fall back
            pl.coalesce("location_en", "location").fill_null("").alias("name_en"),
            pl.col("location_detail").fill_null("").alias("detail_th"),
            pl.coalesce("location_detail_en", "location_detail").fill_null("").alias("detail_en"),
            pl.col("latitude").alias("lat"), pl.col("longitude").alias("lon"),
        )
        .join(
            ctx.select("camera_id", "road_class", "land_use", "district", "nearest_rain_station",
                       "rain_station_dist_m", "crashes_500m"),
            on="camera_id", how="left",
        )
        .join(
            summ.select(
                "camera_id", "n_frames_total", "n_frames_ok", "ai_ready_pct", "main_fail_reason",
                *[f"share_{c}" for c in VEHICLES], "person_mean",
            ),
            on="camera_id", how="left",
        )
        .join(street_type_map(), on="camera_id", how="left")  # null until A8 clustering exists
        .with_columns(
            pl.col("camera_id").map_elements(lambda c: thumbs.get(c), return_dtype=pl.String)
            .alias("thumb"),
            pl.col("crashes_500m").cast(pl.Int64),
            pl.col("n_frames_total").cast(pl.Int64),
            pl.col("n_frames_ok").cast(pl.Int64),
        )
        .select(
            "camera_id", "name_th", "name_en", "detail_th", "detail_en", "lat", "lon",
            "road_class", "land_use", "district", "n_frames_total", "n_frames_ok", "ai_ready_pct",
            "main_fail_reason", "street_type", *[f"share_{c}" for c in VEHICLES], "person_mean",
            "nearest_rain_station", "rain_station_dist_m", "crashes_500m", "thumb",
        )
        .sort("camera_id")
    )
    # keep lat/lon at full precision (rows_json rounds floats to 3 decimals)
    rows = rows_json(df.drop("lat", "lon"))
    ll = {r["camera_id"]: (r["lat"], r["lon"]) for r in df.select("camera_id", "lat", "lon").iter_rows(named=True)}
    for r in rows:
        r["lat"], r["lon"] = ll[r["camera_id"]]
    return rows


def build_hourly() -> list[dict]:
    h = pl.read_parquet(config.GOLD / "camera_hourly_mix.parquet")
    h = h.drop([c for c in h.columns if c.startswith("sum_")]).with_columns(
        pl.col("date").cast(pl.String), pl.col("hour").cast(pl.Int64)
    )
    return rows_json(h)


def build_frame_quality(root: Path) -> list[dict]:
    fq = pl.read_parquet(root / "bronze" / "frame_quality.parquet")
    fq = fq.select(
        "camera_id", pl.col("ts").dt.strftime("%Y-%m-%dT%H:%M:%S").alias("ts"), "status"
    ).sort("camera_id", "ts")
    return rows_json(fq)


def model_eval_placeholder() -> dict:
    return {
        "n_frames_labelled": None,
        "threshold_f1": None,
        "by_class": [],
        "by_lighting": [],
        "inter_annotator": {"n_overlap": None, "count_agreement": None},
        "note": "No human labels evaluated yet (issue #6); all values pending.",
    }


def build_coverage_points(gold: Path | None = None) -> dict | None:
    """Crash-record points + camera points for the coverage map layer (A14), or None if not computed."""
    gold = gold or config.GOLD
    rp, cp = gold / "camera_coverage_records.parquet", gold / "camera_coverage_cameras.parquet"
    if not (rp.exists() and cp.exists()):
        return None
    return {"cover_m": 500,
            "claim": "Counts of crash records near cameras; not exposure-adjusted, not a crash rate or risk.",
            "records": pl.read_parquet(rp).to_dicts(), "cameras": pl.read_parquet(cp).to_dicts()}


def evaluation_state(root: Path, eval_path: Path | None = None) -> dict:
    """model_eval to export + provisional flag, from the evaluation and the active detector.

    Pending (placeholder, provisional) unless gold/eval/model_eval.json exists and is not synthetic.
    Evaluated: the real model_eval is exported and dropped from sections_pending; still provisional if
    the active detector is not the evaluated winner, or motorcycle is not a valid class.
    """
    eval_path = eval_path or config.GOLD / "eval" / "model_eval.json"
    sel = detector.current(root)
    name = sel["detector"] if sel else detector.BASELINE
    conf = float(sel["count_conf"]) if sel else detector.DEFAULT_COUNT_CONF
    base = {"detector": {"name": name, "count_conf": conf,
                         "source": sel["source"] if sel else "default"},
            "count_conf_threshold": conf}
    me = json.loads(eval_path.read_text(encoding="utf-8")) if eval_path.exists() else None
    if not me or me.get("synthetic") or me.get("n_frames_labelled") is None:
        return {**base, "model_eval": model_eval_placeholder(), "pending": True,
                "provisional": True, "provisional_reason": PROVISIONAL_REASON}
    valid = me.get("valid_classes") or []
    if me.get("selected") is False:
        reason = ("no detector meets the pre-registered accuracy rule on human-labelled frames: "
                  "vehicle shares are detector output, not validated measurements (see "
                  "docs/reports/A6_eval_detector.md; exploratory calibration in "
                  "docs/reports/A6c_calibration_exploratory.md)")
    elif me.get("config") != name or conf != me.get("conf_threshold"):
        reason = (f"active detector {name} @ {conf} is not the evaluated winner "
                  f"{me.get('config')} @ {me.get('conf_threshold')}: run "
                  "`python -m pipeline.flows --cams all --skip-detect --detector auto`")
    elif "motorcycle" not in valid:
        reason = f"evaluated: {me.get('decision')}; motorcycle shares are not validated"
    else:
        reason = None
    return {**base, "model_eval": me, "pending": False, "provisional": reason is not None,
            "provisional_reason": reason}


def analysis_sections() -> tuple[dict[str, list[dict]], list[str]]:
    out, pending = {}, []
    for name, fn in ANALYSIS_FILES.items():
        p = config.GOLD / ANALYSIS_DIR / fn
        if p.exists():
            out[name] = rows_json(pl.read_parquet(p))
        else:
            out[name] = []
            pending.append(name)
    return out, pending


# ---- thumbnails -------------------------------------------------------------------------------

def pick_thumb_frames(counts: pl.DataFrame) -> pl.DataFrame:
    """One ok daytime frame per camera: vehicle count closest to the camera's median in 10-14h."""
    c = counts.filter(pl.col("ts").dt.hour().is_between(*THUMB_HOURS)).with_columns(
        pl.sum_horizontal([pl.col(f"n_{k}") for k in VEHICLES]).alias("nv")
    )
    c = c.with_columns(pl.col("nv").median().over("camera_id").alias("med"))
    c = c.with_columns((pl.col("nv") - pl.col("med")).abs().alias("dist"))
    return c.sort("camera_id", "dist", "ts").group_by("camera_id", maintain_order=True).first()


def draw_boxes(img: np.ndarray, boxes: list[tuple[str, float, float, float, float, float]]):
    out = img.copy()
    for cls, _conf, x1, y1, x2, y2 in boxes:
        col = COLORS.get(cls, (255, 255, 255))
        th = 1 if cls == "person" else 2
        cv2.rectangle(out, (int(x1), int(y1)), (int(x2), int(y2)), col, th)
    return out


def make_thumbs(root: Path, out: Path, conf: float | None = None) -> tuple[dict[str, str], list[str]]:
    """Write thumbs (boxes of the active detector); returns ({camera_id: path}, skip notes)."""
    det_path, _, active_conf = detector.active_paths(root)
    conf = active_conf if conf is None else conf
    counts = pl.read_parquet(root / "silver" / "frame_counts.parquet")
    det = pl.read_parquet(det_path)
    pick = pick_thumb_frames(counts)
    det = det.filter((pl.col("conf") >= conf) & pl.col("path").is_in(pick["path"].implode()))
    by_path = {k[0]: g for k, g in det.group_by("path")}
    tdir = out / "thumbs"
    tdir.mkdir(parents=True, exist_ok=True)
    done: dict[str, str] = {}
    notes: list[str] = []
    for r in pick.iter_rows(named=True):
        p = config.IMAGES_DIR / r["path"]
        if not p.exists():
            continue
        img, _fmt, _tr, err = decode_bytes(p.read_bytes())
        if img is None:
            notes.append(f"thumb skipped {r['camera_id']}: {err}")
            continue
        g = by_path.get(r["path"])
        boxes = [] if g is None else [
            (b["class_name"], b["conf"], b["x1"], b["y1"], b["x2"], b["y2"])
            for b in g.iter_rows(named=True) if b["class_name"] in COLORS
        ]
        ok, buf = cv2.imencode(".jpg", draw_boxes(img, boxes), [cv2.IMWRITE_JPEG_QUALITY, JPEG_QUALITY])
        if ok:
            (tdir / f"{r['camera_id']}.jpg").write_bytes(buf.tobytes())
            done[r["camera_id"]] = f"thumbs/{r['camera_id']}.jpg"
    return done, notes


def _boxes_by_path(det: pl.DataFrame, paths, conf: float) -> dict:
    det = det.filter((pl.col("conf") >= conf) & pl.col("path").is_in(list(paths)))
    return {k[0]: [(b["class_name"], b["conf"], b["x1"], b["y1"], b["x2"], b["y2"])
                   for b in g.iter_rows(named=True) if b["class_name"] in COLORS]
            for k, g in det.group_by("path")}


def pick_hourly_frames(counts: pl.DataFrame, date: str = FRAMES_DATE,
                       minute: int = FRAMES_TARGET_MINUTE) -> pl.DataFrame:
    """One usable frame per camera and hour on ``date``: the one closest to HH:``minute``."""
    # dt.minute()/dt.second() are Int8: widen before the arithmetic or minute*60 wraps (30*60 -> 8).
    sec_of_hour = pl.col("ts").dt.minute().cast(pl.Int32) * 60 + pl.col("ts").dt.second().cast(pl.Int32)
    c = counts.filter(pl.col("ts").dt.strftime("%Y-%m-%d") == date).with_columns(
        pl.col("ts").dt.hour().alias("hour"),
        (sec_of_hour - minute * 60).abs().alias("dist"))
    return (c.sort("camera_id", "hour", "dist", "ts")
            .group_by("camera_id", "hour", maintain_order=True).first())


def frame_rel_path(cam: str, date: str, hour: int) -> str:
    """FRAMES_DATE keeps its contract 0.4.0 path; other days sit in a per-date folder."""
    return f"frames/{cam}/{hour:02d}.jpg" if date == FRAMES_DATE else f"frames/{cam}/{date}/{hour:02d}.jpg"


def make_hourly_frames(root: Path, out: Path, cameras: list[str], conf: float | None = None,
                       dates: list[str] | None = None) -> tuple[list[dict], list[str]]:
    """One photo per camera x study hour x date (default: FRAMES_DATE only), boxes of the active
    detector drawn, + index rows; an hour with no usable frame gets ``path = null`` (missing, never zero)."""
    dates = dates or [FRAMES_DATE]
    det_path, _, active_conf = detector.active_paths(root)
    conf = active_conf if conf is None else conf
    counts = pl.read_parquet(root / "silver" / "frame_counts.parquet")
    pick = pl.concat([pick_hourly_frames(counts, d).with_columns(pl.lit(d).alias("date")) for d in dates])
    boxes = _boxes_by_path(pl.read_parquet(det_path), pick["path"].to_list(), conf)
    by_key = {(r["camera_id"], r["date"], r["hour"]): r for r in pick.iter_rows(named=True)}
    rows, notes = [], []
    for date in dates:
        for cam in cameras:
            for hour in range(config.HOUR_START, config.HOUR_END + 1):
                r = by_key.get((cam, date, hour))
                row = {"camera_id": cam, "date": date, "hour": hour, "path": None, "ts": None,
                       "ai_vehicles": None, "ai_motorcycles": None}
                if r is not None:
                    p = config.IMAGES_DIR / r["path"]
                    img = decode_bytes(p.read_bytes())[0] if p.exists() else None
                    if img is None:
                        notes.append(f"frame skipped {cam} {date} {hour:02d}h: unreadable")
                    else:
                        bx = boxes.get(r["path"], [])
                        ok, buf = cv2.imencode(".jpg", draw_boxes(img, bx),
                                               [cv2.IMWRITE_JPEG_QUALITY, JPEG_QUALITY])
                        if ok:
                            rel = frame_rel_path(cam, date, hour)
                            (out / rel).parent.mkdir(parents=True, exist_ok=True)
                            (out / rel).write_bytes(buf.tobytes())
                            row.update(path=rel, ts=r["ts"].isoformat(timespec="seconds"),
                                       ai_vehicles=sum(1 for b in bx if b[0] in VEHICLES),
                                       ai_motorcycles=sum(1 for b in bx if b[0] == "motorcycle"))
                rows.append(row)
    return rows, notes


def export_frames(root: Path, out: Path) -> list[str]:
    """camera_frames.json (FRAMES_DATE, contract 0.4.0) + camera_frames_week.json (all days, 0.7.0)."""
    cameras = sorted(pl.read_csv(config.CAMERA_CSV, schema_overrides={"camera_id": pl.String})["camera_id"].to_list())
    week, notes = make_hourly_frames(root, out, cameras, dates=FRAMES_DATES)
    one_day = [r for r in week if r["date"] == FRAMES_DATE]
    write_json(out, "camera_frames.json", one_day)
    write_json(out, "camera_frames_week.json", week)
    print(f"  frames: {sum(1 for f in one_day if f['path'])}/{len(one_day)} camera-hours on {FRAMES_DATE}; "
          f"{sum(1 for f in week if f['path'])}/{len(week)} over {len(FRAMES_DATES)} days")
    for n in notes:
        print(f"  {n}")
    return []


def build_traffic_counts(root: Path, gold: Path | None = None) -> list[dict] | None:
    """Per camera: nearest OTP 2022 sensor and nearest BMA 2026 intersection count (with its vehicle mix).
    Neither is the study week; BMA counts have no motorcycle class. None when the BMA layer is not built."""
    gold = gold or config.GOLD
    ctx_p, pts_p = gold / "camera_context.parquet", root / "silver" / "bma_traffic_points.parquet"
    if not ctx_p.exists() or not pts_p.exists():
        return None
    ctx = pl.read_parquet(ctx_p)
    if "bma_count_point" not in ctx.columns:
        return None
    otp = {r["otp_id"]: r for r in pl.read_parquet(root / "silver" / "otp_traffic_cameras.parquet").to_dicts()}
    pts = {r["point"]: r for r in pl.read_parquet(pts_p).to_dicts()}
    classes = ["car", "van", "bus", "minibus", "truck", "three_wheeler"]
    rows = []
    for r in ctx.sort("camera_id").to_dicts():
        o = otp.get(r["otp_nearest_id"], {})
        p = pts.get(r["bma_count_point"], {})
        rows.append({
            "camera_id": r["camera_id"],
            "otp": {"name": o.get("otp_name"), "dist_m": _num_or_none(r["otp_dist_m"]), "period": "2022-09-05..2022-09-11"},
            "bma": {"crossroads": p.get("crossroads"), "roads": p.get("roads"), "dist_m": _num_or_none(r["bma_count_dist_m"]),
                    "n_days": p.get("n_days"), "first_date": p.get("first_date"), "last_date": p.get("last_date"),
                    "shares": {c: _num_or_none(p.get(f"share_{c}")) for c in classes}},
        })
    return rows


def _num_or_none(value):
    return None if value is None or (isinstance(value, float) and math.isnan(value)) else round(float(value), 4)


README = """# Generated data

These files are generated by `python -m pipeline.export` (data contract: `data/contract/schema.md`).
Do not edit by hand; re-run the export instead. `meta.json` says whether the data is provisional.

`frame_quality.json` `ts` is the frame capture time (whole seconds, local Bangkok time) for frames that
exist, and the expected 10-minute slot time for `missing` slots; it is not snapped to a common slot start.
"""


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--data-root", type=Path, default=config.DATA)
    ap.add_argument("--out", type=Path, default=config.DASHBOARD_DATA)
    ap.add_argument("--no-thumbs", action="store_true")
    ap.add_argument("--frames-only", action="store_true",
                    help="only the hourly photos (camera_frames*.json + frames/); meta.json gets the contract version")
    a = ap.parse_args()
    out: Path = a.out
    out.mkdir(parents=True, exist_ok=True)
    print(f"Exporting to {out}")
    if a.frames_only:
        export_frames(a.data_root, out)
        meta_path = out / "meta.json"
        if meta_path.exists():
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
            meta["contract_version"] = CONTRACT_VERSION
            write_json(out, "meta.json", meta)
        return

    if a.no_thumbs:  # keep the thumbs already on disk referenced from cameras.json
        existing = {f.stem: f"thumbs/{f.name}" for f in sorted((out / "thumbs").glob("*.jpg"))}
        thumbs, notes = existing, []
    else:
        thumbs, notes = make_thumbs(a.data_root, out)
        notes += export_frames(a.data_root, out)
    for n in notes:
        print(f"  {n}")
    if not a.no_thumbs:
        print(f"  thumbs: {len(thumbs)}/100 cameras")
    sections, pending = analysis_sections()
    ev = evaluation_state(a.data_root)
    meta = {
        "contract_version": CONTRACT_VERSION,
        "generated_at": datetime.now().isoformat(timespec="seconds"),
        "is_mock": False,
        "date_start": config.DATE_START,
        "date_end": config.DATE_END,
        "classes": CLASSES,
        "provisional": ev["provisional"],
        "provisional_reason": ev["provisional_reason"],
        "count_conf_threshold": ev["count_conf_threshold"],
        "detector": ev["detector"],
        "sections_pending": pending + (["model_eval"] if ev["pending"] else []),
        "analysis_notes": {k: v for k, v in ANALYSIS_NOTES.items() if k not in pending},
    }
    files = {
        "meta.json": meta,
        "cameras.json": build_cameras(thumbs),
        "camera_hourly_mix.json": build_hourly(),
        "frame_quality.json": build_frame_quality(a.data_root),
        "model_eval.json": ev["model_eval"],
        "findings.json": findings.build(a.data_root),
        **({"coverage_points.json": cp} if (cp := build_coverage_points()) else {}),
        **({"traffic_counts.json": tc} if (tc := build_traffic_counts(a.data_root)) else {}),
        **({"atlas.json": atlas.build(config.GOLD)}
           if all(p.exists() for p in atlas.required_inputs(config.GOLD)) else {}),
        **{f"{name}.json": rows for name, rows in sections.items()},
    }
    for name, obj in files.items():
        print(f"  {name}  ({write_json(out, name, obj) / 1024:.0f} KB)")
    (out / "README.md").write_text(README, encoding="utf-8")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()

"""A20 Evidence-Gap Atlas data: three work queues built from gold files (issue #75).

Rules were fixed before building (issue #75 comment "Item rules fixed before building"):
no composite score; every item lists its reasons (code, text, source report id, value);
thresholds below are not tuned after seeing the lists.

Queue 1 "Check this camera"  (BMA camera operations)
    frozen >= 1 daytime hour | clock offset > 120 s (clock_status ok) | 10 lowest night
    visibility scores | camera-specific lost slots >= 2% of the camera's slots (A19, 20%).
Queue 2 "Count here by hand" (OTP / BMA planners)
    usable share >= 90% AND no OTP 2022 sensor within 150 m; reason primary_road if OSM
    primary/trunk. Non-detector facts only. survey_rank is NOT_VALIDATED context, never a reason.
Queue 3 "Data gap / field audit" (NGOs, researchers)
    10 districts with most crash records > 500 m from any of the 278 cameras (record counts,
    never risk) + share of records near study cameras outside the 06:00-20:59 schedule (A17).

Usage: python -m pipeline.atlas   (prints a summary of the queues)
"""

from __future__ import annotations

import json
import math
from datetime import datetime
from pathlib import Path

import polars as pl

from pipeline import config
from pipeline.contract import CONTRACT_VERSION

FROZEN_MIN_HOURS = 1.0
CLOCK_OFFSET_MIN_S = 120.0
NIGHT_LOWEST_N = 10
SPECIFIC_LOSS_MIN_SHARE = 0.02
TRIAGE_THRESHOLD = "20"
USABLE_MIN = 0.90
OTP_NEAR_M = 150.0
PRIMARY_CLASSES = ("primary", "trunk")
QUEUE2_CAP = 20
N_DISTRICTS = 10
COVER_M = 500

CAVEATS = [
    "Exploratory: 7 days, 100 cameras, one August 2026 week.",
    "The AI motorcycle counts are not validated; no item in any queue depends on them.",
    "Crash records are counts, not risk; coverage uses the 278-camera set (our 100 + BMA list).",
    "Night visibility is a screening score with weak validation, not a measurement.",
    "Survey ranks (queue 2) come from an unvalidated AI-based list and are context only.",
]


def _clean(v):
    """JSON-safe value: NaN/inf -> None, numpy/polars scalars -> python."""
    if isinstance(v, float) and not math.isfinite(v):
        return None
    if isinstance(v, dict):
        return {k: _clean(x) for k, x in v.items()}
    if isinstance(v, (list, tuple)):
        return [_clean(x) for x in v]
    return v


def _num(v) -> float | None:
    return None if v is None or (isinstance(v, float) and not math.isfinite(v)) else float(v)


def _cam_key(cid: str):
    return (0, int(cid)) if str(cid).isdigit() else (1, str(cid))


def _fmt_offset(sec: float) -> str:
    """Offset in minutes with one decimal; hours + whole minutes from 60 min."""
    m = round(sec / 60, 1)
    if m < 60:
        return f"{m:.1f} min"
    h, rest = divmod(round(sec / 60), 60)
    return f"{h} h {rest} min"


def _reason(code: str, text: str, source: str, value) -> dict:
    return {"code": code, "text": text, "source": source, "value": value}


def _camera_item(cid: str, info: dict, reasons: list[dict]) -> dict:
    return {"kind": "camera", "id": cid, "name": info.get("name"),
            "lat": info.get("lat"), "lon": info.get("lon"), "reasons": reasons}


def _cam_info(health: pl.DataFrame) -> dict[str, dict]:
    return {r["camera_id"]: {"name": r["location"], "lat": _num(r["latitude"]), "lon": _num(r["longitude"])}
            for r in health.to_dicts()}


def queue_check_camera(gold: Path, info: dict[str, dict]) -> dict:
    health = pl.read_parquet(gold / "camera_health.parquet")
    night = pl.read_parquet(gold / "night_visibility.parquet")
    triage = json.loads((gold / "failure_triage.json").read_text(encoding="utf-8"))
    nsum_p = gold / "night_visibility_summary.json"
    rho = None
    if nsum_p.exists():
        rho = ((json.loads(nsum_p.read_text(encoding="utf-8")).get("eye_agreement") or {}).get("rho"))
    val_txt = (f"eye-rank Spearman {rho:.2f}, AI reviewer" if isinstance(rho, (int, float))
               else "validation value unavailable")

    reasons: dict[str, list[dict]] = {}

    def add(cid: str, r: dict) -> None:
        reasons.setdefault(cid, []).append(r)

    for r in health.to_dicts():
        cid = r["camera_id"]
        hrs = _num(r["longest_frozen_hours"])
        if hrs is not None and hrs >= FROZEN_MIN_HOURS:
            add(cid, _reason("frozen", f"The image stayed unchanged for up to {hrs:.1f} daytime hours "
                             "(longest run), so those frames carry no new information.",
                             "A3b", round(hrs, 2)))
        off = _num(r["clock_offset_s"])
        if r["clock_status"] == "ok" and off is not None and abs(off) > CLOCK_OFFSET_MIN_S:
            add(cid, _reason("clock_setting", f"The printed time differs from the file-name time by "
                             f"{_fmt_offset(abs(off))}; the camera clock setting may be wrong.",
                             "A3b", round(off, 1)))

    scored = night.filter(pl.col("night_visibility_score").is_not_null()).sort(
        "night_visibility_score", "camera_id")
    for r in scored.head(NIGHT_LOWEST_N).to_dicts():
        add(r["camera_id"], _reason(
            "night_visibility",
            f"Night road visibility is among the {NIGHT_LOWEST_N} lowest of {scored.height} cameras "
            f"(score {r['night_visibility_score']:.3f}); screening score, weak validation "
            f"({val_txt}).",
            "A3c", round(r["night_visibility_score"], 4)))

    t = triage["thresholds"][TRIAGE_THRESHOLD]
    top = t.get("top_cameras_specific") or []
    for r in top:
        share = r["n_specific_lost"] / r["n_slots"] if r["n_slots"] else 0.0
        if share >= SPECIFIC_LOSS_MIN_SHARE:
            add(r["camera_id"], _reason(
                "camera_specific_loss",
                f"{r['n_specific_lost']} of {r['n_slots']} slots ({share:.1%}) were lost on this camera "
                "alone, outside network-wide outages.", "A3d", round(share, 4)))

    items = [_camera_item(cid, info.get(cid, {}), rs) for cid, rs in reasons.items()]
    items.sort(key=lambda i: (-len(i["reasons"]), _cam_key(i["id"])))
    return {
        "id": "check_camera", "title": "Check this camera", "user": "BMA camera operations",
        "summary": f"{len(items)} of {len(info)} study cameras have at least one reason to check "
                   "the camera itself (frozen image, clock setting, dark night view, or camera-specific loss).",
        "items": items,
    }


def queue_count_by_hand(gold: Path, info: dict[str, dict]) -> dict:
    summ = pl.read_parquet(gold / "camera_summary.parquet").select("camera_id", "ai_ready_pct")
    ctx_all = pl.read_parquet(gold / "camera_context.parquet")
    if "bma_count_dist_m" not in ctx_all.columns:  # BMA counts not fetched: OTP alone decides
        ctx_all = ctx_all.with_columns(pl.lit(None, dtype=pl.Float64).alias("bma_count_dist_m"), pl.lit(None, dtype=pl.String).alias("bma_count_crossroads"))
    ctx = ctx_all.select("camera_id", "road_class", "otp_dist_m", "bma_count_dist_m", "bma_count_crossroads")
    sp_p = gold / "analysis" / "survey_priority.parquet"
    ranks = {r["camera_id"]: int(r["rank"]) for r in pl.read_parquet(sp_p).to_dicts()} if sp_p.exists() else {}
    df = summ.join(ctx, on="camera_id", how="inner").filter(
        (pl.col("ai_ready_pct") >= USABLE_MIN)
        & (pl.col("otp_dist_m").is_null() | (pl.col("otp_dist_m") > OTP_NEAR_M))
        & (pl.col("bma_count_dist_m").is_null() | (pl.col("bma_count_dist_m") > OTP_NEAR_M)))
    rows = df.to_dicts()
    rows.sort(key=lambda r: (r["road_class"] not in PRIMARY_CLASSES, -r["ai_ready_pct"], _cam_key(r["camera_id"])))
    n_eligible = len(rows)
    items = []
    for r in rows[:QUEUE2_CAP]:
        cid = r["camera_id"]
        rs = [_reason("usable_share", f"{r['ai_ready_pct']:.1%} of this camera's slots gave a usable frame, "
                      "so a hand count can be compared with the snapshots.", "RQ0", round(r["ai_ready_pct"], 4))]
        d = _num(r["otp_dist_m"])
        b = _num(r["bma_count_dist_m"])
        text = "No traffic count within 150 m: OTP 2022 sensor" + (f" nearest {d:.0f} m" if d is not None else " not found")
        if b is not None:
            text += f"; BMA 2026 intersection count nearest {b:.0f} m ({r['bma_count_crossroads']})"
        rs.append(_reason("no_otp_sensor", text + ".", "A4", d))
        if r["road_class"] in PRIMARY_CLASSES:
            rs.append(_reason("primary_road", f"On a {r['road_class']} road, where the AI found only "
                              "12 of 95 hand-counted motorcycles (exploratory lead).", "A9", r["road_class"]))
        it = _camera_item(cid, info.get(cid, {}), rs)
        if cid in ranks:
            it["survey_rank"] = ranks[cid]
            it["survey_rank_label"] = "NOT_VALIDATED"
        items.append(it)
    return {
        "id": "count_by_hand", "title": "Count here by hand", "user": "OTP / BMA traffic planners",
        "summary": f"{len(items)} cameras listed (of {n_eligible} that qualify, cap {QUEUE2_CAP}): "
                   "usable share at least 90% and no traffic count within 150 m (OTP 2022 sensor or BMA 2026 "
                   "intersection count), primary/trunk roads first. "
                   "Built from non-detector facts only; survey_rank is NOT_VALIDATED context.",
        "items": items,
    }


def queue_data_gap(gold: Path) -> dict:
    rec = pl.read_parquet(gold / "camera_coverage_records.parquet")
    tot = rec.group_by("district").agg(total=pl.len())
    unc = (rec.filter(~pl.col("covered_500") & (pl.col("district") != "unassigned"))
           .group_by("district").agg(n=pl.len()).join(tot, on="district")
           .sort("n", "district", descending=[True, False]).head(N_DISTRICTS))
    items = []
    for r in unc.to_dicts():
        items.append({"kind": "district", "id": r["district"], "name": r["district"], "reasons": [
            _reason("uncovered_records", f"{r['n']} crash records (MOT 2025-26) lie more than {COVER_M} m "
                    "from any of the 278 cameras; a count of records, not a risk.", "A4b", r["n"]),
            _reason("district_total_records", f"{r['total']} crash records in total in this district.",
                    "A4b", r["total"])]})
    stats = {"outside_schedule_share": {
        "value": None, "ci95": None, "n_cameras": None, "n_records": None, "source": "A4c",
        "text": "Not available: A17 output missing."}}
    p = gold / "analysis" / "coverage_time.json"
    if p.exists():
        o = (json.loads(p.read_text(encoding="utf-8")).get("outside_schedule_share") or {}).get("all")
        if o:
            stats = {"outside_schedule_share": {
                "value": o["value"], "ci95": o["ci95"], "n_cameras": o["n_cameras"],
                "n_records": o["n_records"], "source": "A4c",
                "text": f"{o['value']:.1%} of crash records near study cameras (CI {o['ci95'][0]:.1%}-"
                        f"{o['ci95'][1]:.1%}, {o['n_cameras']} cameras) fall outside the planned "
                        "06:00-20:59 snapshot schedule."}}
    summary = (f"{len(items)} districts with the most crash records more than {COVER_M} m from any camera "
               "(record counts only).")
    summary += " " + stats["outside_schedule_share"]["text"]
    return {"id": "data_gap", "title": "Data gap / field audit", "user": "road-safety NGOs, researchers",
            "summary": summary, "items": items, "stats": stats}


def build(gold: Path | None = None, generated_at: str | None = None) -> dict:
    """Atlas JSON (contract 0.6.0 atlas.json) from gold files only."""
    gold = gold or config.GOLD
    health = pl.read_parquet(gold / "camera_health.parquet")
    info = _cam_info(health)
    return _clean({
        "contract_version": CONTRACT_VERSION,
        "generated_at": generated_at or datetime.now().isoformat(timespec="seconds"),
        "status": "exploratory",
        "queues": [queue_check_camera(gold, info), queue_count_by_hand(gold, info), queue_data_gap(gold)],
        "caveats": CAVEATS,
    })


def required_inputs(gold: Path) -> list[Path]:
    return [gold / f for f in ("camera_health.parquet", "night_visibility.parquet", "failure_triage.json",
                               "camera_summary.parquet", "camera_context.parquet",
                               "camera_coverage_records.parquet")]


if __name__ == "__main__":
    a = build()
    for q in a["queues"]:
        print(q["id"], len(q["items"]), q["summary"])
        for i in q["items"]:
            print("  ", i["id"], [r["code"] for r in i["reasons"]], i.get("survey_rank"))

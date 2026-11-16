"""Headline findings for the dashboard Story page -> contract ``findings.json`` (contract 0.3.0).

Built from outputs that already exist; a section whose source is missing is ``null`` / ``[]`` and listed in
``pending`` (never filled with made-up numbers):

* ``rq0``           trust layer, from ``bronze/frame_quality.parquet``
* ``rq1_by_band``   motorcycle share human vs dashboard detector by time of day (``analysis.rq1_figure``)
* ``rq1_verdict``   pre-registered verdict (``gold/eval/model_eval.json``, ``labeling/eval_set/ai_validation.json``)
* ``fix_attempts``  exploratory fixes: calibration (``gold/eval/calibration.json``) and, when present,
                    upscaling / open-vocabulary detectors (``gold/eval_a12/calibration.json``)
* ``camera_health`` ``gold/camera_health.parquet`` (issue #50)
* ``coverage``      ``gold/camera_coverage_summary.json`` (issue #51)
"""

from __future__ import annotations

import json
from pathlib import Path

import polars as pl

from pipeline import config

EVAL_DIR = config.ROOT / "labeling" / "eval_set"


def _json(p: Path):
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else None


def rq0(root: Path) -> dict | None:
    p = Path(root) / "bronze" / "frame_quality.parquet"
    if not p.exists():
        return None
    fq = pl.read_parquet(p, columns=["camera_id", "status"])
    per = (fq.group_by("camera_id").agg((pl.col("status") == "ok").mean().alias("ok"))
           .sort(["ok", "camera_id"]))
    worst = per.row(0, named=True)
    n_ok = int((fq["status"] == "ok").sum())
    return {"usable_pct": round(100 * n_ok / fq.height, 1), "n_slots": fq.height, "n_usable": n_ok,
            "worst_camera": str(worst["camera_id"]), "worst_usable_pct": round(100 * worst["ok"], 1)}


def rq1_by_band(gold: Path | None = None) -> list[dict]:
    try:
        from analysis import rq1_figure
        rows = rq1_figure.table()
    except (FileNotFoundError, ImportError, ValueError, ZeroDivisionError):
        return []
    boot = _json(Path(gold or config.GOLD) / "eval" / "rq1_bootstrap.json") or {}
    ci = {b["band"]: b for b in boot.get("bands", [])}
    return [{"band": r["band"], "n_frames": r["n_frames"],
             "n_cameras": ci.get(r["band"], {}).get("n_cameras"),
             "human_ci95": ci.get(r["band"], {}).get("human_ci95"),
             "ai_ci95": ci.get(r["band"], {}).get("ai_ci95"),
             "diff_ci95": ci.get(r["band"], {}).get("diff_ci95"),
             "human_moto_share_pct": round(r["human_moto_share_pct"], 1),
             "ai_moto_share_pct": round(r["detector_moto_share_pct"], 1),
             "human_moto_per_frame": round(r["human_moto_per_frame"], 2),
             "ai_moto_per_frame": round(r["detector_moto_per_frame"], 2)} for r in rows]


def rq1_verdict(gold: Path) -> dict | None:
    me = _json(Path(gold) / "eval" / "model_eval.json")
    full = _json(Path(gold) / "eval" / "model_eval_full.json")
    if not me or me.get("synthetic") or not full:
        return None
    ranking = [r for r in full.get("ranking", []) if r.get("status") == "ok"]
    ai = _json(EVAL_DIR / "ai_validation.json") or {}
    return {"detectors_tested": len(ranking),
            "detectors_passing": sum(1 for r in ranking if r.get("test_n_pass", 0) > 0),
            "decision": me.get("decision") or "",
            "ai_labeller_accepted": bool(ai.get("accepted_classes"))}


def fix_attempts(gold: Path) -> list[dict]:
    out, seen = [], set()
    for path, kind in ((Path(gold) / "eval" / "calibration.json", "calibration"),
                       (Path(gold) / "eval_a12" / "calibration.json", "upscale_or_open_vocab")):
        cal = _json(path)
        for name, r in ((cal or {}).get("configs") or {}).items():
            # A12 re-scores the original configs for comparison; list each config once
            if r.get("status") != "ok" or name in seen:
                continue
            seen.add(name)
            m = r["test_day"]["classes"]["motorcycle"]
            out.append({"id": f"{kind}:{name}", "label": f"{name} + calibration (exploratory)",
                        "exploratory": True, "moto_share_bias_pp": m.get("share_bias_pp"),
                        "moto_mae_pct": m.get("mae_pct"),
                        "passes_moto": bool(r["test_day_pass"].get("motorcycle")),
                        "valid_classes": list(r.get("valid_classes_test_day") or [])})
    return out


def camera_health(gold: Path) -> list[dict] | None:
    p = Path(gold) / "camera_health.parquet"
    if not p.exists():
        return None
    df = pl.read_parquet(p)
    keep = [c for c in ("camera_id", "score", "reasons") if c in df.columns]
    rows = df.select(keep).to_dicts()
    for r in rows:
        r["camera_id"] = str(r["camera_id"])
        r["reasons"] = list(r.get("reasons") or [])
    return rows


def context_validity(gold: Path) -> tuple[list[dict] | None, dict | None]:
    """A15 (issue #64, exploratory): where the AI misses most (road class / rain, day frames) and rain vs usable."""
    cv = _json(Path(gold) / "analysis" / "context_validity.json")
    if not cv:
        return None, None
    r2 = cv.get("R2_ai_moto_miss_by_rain_and_road") or {}
    rows = []
    for gtype, key in (("road_class", "road_class_day"), ("rain", "rain_vs_dry_day")):
        for g, r in (r2.get(key) or {}).items():
            rows.append({"group_type": gtype, "group": g, "n_cameras": r["n_cameras"],
                         "ai_over_human_moto_count": r["ai_over_human_moto_count"],
                         "ratio_ci95": r["ratio_ci95"], "diff_pp": r["diff_pp"], "diff_ci95": r["diff_ci95"]})
    m = (cv.get("R1_usable_photos_in_rain") or {}).get("main") or {}
    ok = (m.get("metrics") or {}).get("ok") or {}
    rain = ({"n_cameras": m.get("n_cameras_eligible"), "median_pp": ok.get("median_pp"),
             "mean_pp": ok.get("mean_pp"), "mean_ci95": ok.get("mean_ci95")} if ok else None)
    return rows or None, rain


def build(root: Path | None = None, gold: Path | None = None) -> dict:
    root = Path(root) if root is not None else config.DATA
    gold = Path(gold) if gold is not None else config.GOLD
    res = {"rq0": rq0(root), "rq1_by_band": rq1_by_band(gold), "rq1_verdict": rq1_verdict(gold),
           "fix_attempts": fix_attempts(gold), "camera_health": camera_health(gold),
           "coverage": _json(gold / "camera_coverage_summary.json")}
    res["where_ai_misses"], res["rain_usable"] = context_validity(gold)
    res["pending"] = [k for k, v in res.items() if v is None or v == []]
    return res

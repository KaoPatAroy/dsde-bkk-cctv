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
* ``human_agreement`` two-person check on the 20 shared frames (``ai_validation.json`` -> ``human_human_shared``, 0.10.0)
* ``error_taxonomy``  A16 where the AI motorcycle boxes go missing (``gold/analysis/error_taxonomy.json``, 0.10.0)
* ``clock_check``     A13 readable camera clocks vs the file-name time (``gold/camera_health.parquet``, 0.10.0)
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


HUMAN_VEHICLE_CLASSES = ("car", "motorcycle", "bus", "truck")


def human_agreement() -> dict | None:
    """Two-person check (FINAL, 0.10.0): numbers copied from ``human_human_shared``.

    The motorcycle shares are pooled means: motorcycle mean / sum of the car, motorcycle, bus and truck means
    (the 44% vs 39% of the RQ1 report); no new data is read.
    """
    hh = (_json(EVAL_DIR / "ai_validation.json") or {}).get("human_human_shared")
    if not hh or not hh.get("frames_compared"):
        return None
    classes = hh.get("classes") or {}
    out_classes = {}
    for c in ("motorcycle", "car"):
        m = classes.get(c)
        if not m:
            return None
        out_classes[c] = {k: m.get(k) for k in ("icc2_1", "weighted_kappa", "mean_a", "mean_b", "mae")}
    shares = {}
    for who in ("a", "b"):
        tot = sum((classes.get(c) or {}).get(f"mean_{who}") or 0 for c in HUMAN_VEHICLE_CLASSES)
        shares[who] = round(100 * out_classes["motorcycle"][f"mean_{who}"] / tot, 1) if tot else None
    return {"status": "final", "source": "labeling/eval_set/ai_validation.json", "n_labellers": 2,
            "n_frames": int(hh["frames_compared"]), "classes": out_classes,
            "moto_share_pct_a": shares["a"], "moto_share_pct_b": shares["b"]}


def error_taxonomy(gold: Path) -> dict | None:
    """A16 (EXPLORATORY, 0.10.0): of the motorcycles people boxed, how many got no AI box at all."""
    et = _json(Path(gold) / "analysis" / "error_taxonomy.json")
    overall = ((et or {}).get("results") or {}).get("overall") or {}
    missed = overall.get("missed_entirely")
    if not missed:
        return None

    def rate(r: dict | None) -> dict | None:
        return None if not r else {"n_hit": r.get("n_hit"), "rate_pct": r.get("rate_pct"), "ci95": r.get("ci95")}

    return {"status": "exploratory", "source": "data/gold/analysis/error_taxonomy.json",
            "n_boxes": missed["n_boxes"], "n_cameras": missed["n_cameras"],
            "n_box_frames": (et.get("data") or {}).get("n_box_frames"),
            "missed_entirely": rate(missed), "found": rate(overall.get("found")),
            "found_as_other_class": rate(overall.get("found_as_other_class")),
            "caveat": et.get("caveat")}


def clock_check(gold: Path) -> dict | None:
    """A13 (FINAL, 0.10.0): cameras whose printed clock could be read and how many are off by > threshold."""
    p = Path(gold) / "camera_health.parquet"
    if not p.exists():
        return None
    df = pl.read_parquet(p)
    if "clock_status" not in df.columns or "clock_offset_s" not in df.columns:
        return None
    from pipeline.camera_health import CLOCK_FLAG_S

    ok = df.filter(pl.col("clock_status") == "ok")
    if ok.height == 0:
        return None
    n_off = int((ok["clock_offset_s"].abs() > CLOCK_FLAG_S).sum())
    return {"status": "final", "source": "data/gold/camera_health.parquet", "n_cameras": df.height,
            "n_readable": ok.height, "n_off": n_off, "n_not_readable": df.height - ok.height,
            "threshold_s": CLOCK_FLAG_S}


def build(root: Path | None = None, gold: Path | None = None) -> dict:
    root = Path(root) if root is not None else config.DATA
    gold = Path(gold) if gold is not None else config.GOLD
    res = {"rq0": rq0(root), "rq1_by_band": rq1_by_band(gold), "rq1_verdict": rq1_verdict(gold),
           "fix_attempts": fix_attempts(gold), "camera_health": camera_health(gold),
           "coverage": _json(gold / "camera_coverage_summary.json")}
    res["where_ai_misses"], res["rain_usable"] = context_validity(gold)
    res["human_agreement"] = human_agreement()
    res["error_taxonomy"] = error_taxonomy(gold)
    res["clock_check"] = clock_check(gold)
    res["pending"] = [k for k, v in res.items() if v is None or v == []]
    return res

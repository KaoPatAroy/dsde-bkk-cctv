"""Validate a directory of contract JSON files against data/contract/schema.md.

Checks required fields and types for every file (rows must have exactly the contract keys; extra
keys are allowed only in meta.json and model_eval.json, where the contract allows additive
fields), plus a few semantic rules (shares in 0-1, hour 6-21, status enum, 100 unique cameras,
thumbs exist). Works for the mocks and for the real export.

Real exports (is_mock must be false, provisional flag present) vs mocks (is_mock must be true) are
distinguished by directory: the mock dir expects mocks, every other dir expects a real export.
Also checks row counts (hourly = cameras x days x 16 hours; frame_quality = sum of expected slots)
and that all dates fall inside the study window.

Usage: python -m pipeline.validate_contract [DIR ...]   (default: mock dir + dashboard data dir)
Exit code 1 if any directory has errors.
"""

from __future__ import annotations

import json
import re
import sys
from datetime import date
from pathlib import Path

from pipeline import config

STATUSES = {"ok", "missing", "blank", "frozen", "dark", "blur", "glare", "corrupt"}
CONF = {"high", "medium", "low"}
CLASSES = ["car", "motorcycle", "bus", "truck", "person"]

# type codes: s=str i=int n=number b=bool; trailing ? = nullable; [s] = list of str
META = {
    "contract_version": "s", "generated_at": "s", "is_mock": "b", "date_start": "s",
    "date_end": "s", "classes": "[s]",
}
CAMERAS = {
    "camera_id": "s", "name_th": "s", "name_en": "s", "detail_th": "s", "detail_en": "s",
    "lat": "n", "lon": "n", "road_class": "s?", "land_use": "s?", "district": "s?",
    "n_frames_total": "i", "n_frames_ok": "i", "ai_ready_pct": "n", "main_fail_reason": "s?",
    "street_type": "s?", "share_car": "n?", "share_motorcycle": "n?", "share_bus": "n?",
    "share_truck": "n?", "person_mean": "n?", "nearest_rain_station": "s?",
    "rain_station_dist_m": "n?", "crashes_500m": "i?", "thumb": "s?",
}
HOURLY = {
    "camera_id": "s", "date": "s", "hour": "i", "n_frames_expected": "i", "n_frames_ok": "i",
    **{f"mean_{c}": "n?" for c in CLASSES},
    **{f"share_{c}": "n?" for c in CLASSES[:4]},
    "rain_mm": "n?", "is_rain": "b?",
}
QUALITY = {"camera_id": "s", "ts": "s", "status": "s"}
MODEL_EVAL = {
    "n_frames_labelled": "i?", "threshold_f1": "n?", "by_class": "list", "by_lighting": "list",
    "inter_annotator": "dict",
}
# Present once human labels are evaluated (analysis.eval_detector); absent in the pending placeholder.
MODEL_EVAL_EVALUATED = {
    "decision": "s", "selected": "b", "valid_classes": "[s]", "synthetic": "b", "config": "s",
    "conf_threshold": "n",
}
BY_CLASS = {
    "class": "s", "precision": "n?", "recall": "n?", "f1": "n?", "support": "i?",
    "count_mae_pct_day": "n?", "share_bias_pp_day": "n?", "passed": "b?", "selected": "b?",
}
BY_LIGHT = {
    "lighting": "s", "class": "s", "precision": "n?", "recall": "n?", "f1": "n?",
    "count_mae_pct": "n?", "share_bias_pp": "n?",
}
FINDINGS = {"rq0": "dict?", "rq1_by_band": "list", "rq1_verdict": "dict?", "fix_attempts": "list",
            "camera_health": "list?", "coverage": "dict?", "where_ai_misses": "list?",
            "rain_usable": "dict?", "pending": "[s]"}
# added in contract 0.10.0; optional keys (a findings.json from before 0.10.0 lacks them)
FINDINGS_OPTIONAL = {"human_agreement": "dict?", "error_taxonomy": "dict?", "clock_check": "dict?"}
HUMAN_AGREEMENT = {"status": "s", "source": "s", "n_labellers": "i", "n_frames": "i", "classes": "dict",
                   "moto_share_pct_a": "n?", "moto_share_pct_b": "n?"}
AGREEMENT_CLASS = {"icc2_1": "n?", "weighted_kappa": "n?", "mean_a": "n?", "mean_b": "n?", "mae": "n?"}
TAXONOMY = {"status": "s", "source": "s", "n_boxes": "i", "n_cameras": "i", "n_box_frames": "i?",
            "missed_entirely": "dict", "found": "dict?", "found_as_other_class": "dict?", "caveat": "s?"}
TAXONOMY_RATE = {"n_hit": "i?", "rate_pct": "n?", "ci95": "list?"}
CLOCK_CHECK = {"status": "s", "source": "s", "n_cameras": "i", "n_readable": "i", "n_off": "i",
               "n_not_readable": "i", "threshold_s": "n"}
MISS = {"group_type": "s", "group": "s", "n_cameras": "i", "ai_over_human_moto_count": "n?",
        "ratio_ci95": "list?", "diff_pp": "n?", "diff_ci95": "list?"}
RQ0 = {"usable_pct": "n", "n_slots": "i", "n_usable": "i", "worst_camera": "s", "worst_usable_pct": "n"}
RQ1_BAND = {"band": "s", "n_frames": "i", "n_cameras": "i?", "human_ci95": "list?", "ai_ci95": "list?",
            "diff_ci95": "list?", "human_moto_share_pct": "n", "ai_moto_share_pct": "n",
            "human_moto_per_frame": "n", "ai_moto_per_frame": "n"}
RQ1_VERDICT = {"detectors_tested": "i", "detectors_passing": "i", "decision": "s",
               "ai_labeller_accepted": "b"}
FIX = {"id": "s", "label": "s", "exploratory": "b", "moto_share_bias_pp": "n?", "moto_mae_pct": "n?",
       "passes_moto": "b", "valid_classes": "[s]"}
HEALTH = {"camera_id": "s", "score": "n", "reasons": "[s]"}
COV_REC = {"lat": "n", "lon": "n", "moto_involved": "b", "dist_m": "n", "covered_500": "b",
           "district": "s", "source_year": "i"}
COV_CAM = {"lat": "n", "lon": "n", "source": "s"}
ATLAS = {"contract_version": "s", "generated_at": "s", "status": "s", "queues": "list", "caveats": "[s]"}
ATLAS_QUEUE = {"id": "s", "title": "s", "user": "s", "summary": "s", "items": "list"}
ATLAS_ITEM = {"kind": "s", "id": "s", "reasons": "list"}
ATLAS_REASON = {"code": "s", "text": "s", "source": "s", "value": "any"}
FRAMES = {"camera_id": "s", "date": "s", "hour": "i", "path": "s?", "ts": "s?", "ai_vehicles": "i?",
          "ai_motorcycles": "i?"}
STREET = {
    "street_type": "s", "n_cameras": "i", "description": "s",
    **{f"share_{c}": "n" for c in CLASSES[:4]},
}
RAIN = {
    "scope": "s", "n_cameras": "i", "moto_share_dry": "n", "moto_share_rain": "n",
    "diff_pp": "n", "ci_low_pp": "n", "ci_high_pp": "n",
}
SURVEY = {
    "rank": "i", "camera_id": "s", "score": "n", "reasons": "[s]", "confidence": "s",
}
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
TS_RE = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$")


def _is(v, code: str) -> bool:
    if code.endswith("?"):
        if v is None:
            return True
        code = code[:-1]
    if code == "any":
        return True
    if code == "s":
        return isinstance(v, str)
    if code == "b":
        return isinstance(v, bool)
    if code == "i":
        return isinstance(v, int) and not isinstance(v, bool)
    if code == "n":
        return isinstance(v, (int, float)) and not isinstance(v, bool)
    if code == "[s]":
        return isinstance(v, list) and all(isinstance(x, str) for x in v)
    if code == "list?":
        return v is None or isinstance(v, list)
    if code == "list":
        return isinstance(v, list)
    if code == "dict":
        return isinstance(v, dict)
    raise ValueError(code)


def check_obj(obj, spec: dict[str, str], where: str, errs: list[str], extra_ok: bool = False) -> None:
    if not isinstance(obj, dict):
        errs.append(f"{where}: not an object")
        return
    for k, code in spec.items():
        if k not in obj:
            errs.append(f"{where}: missing field '{k}'")
        elif not _is(obj[k], code):
            errs.append(f"{where}: field '{k}' = {obj[k]!r} is not {code}")
    if not extra_ok:
        for k in obj:
            if k not in spec:
                errs.append(f"{where}: unexpected field '{k}'")


class _Errs(list):
    """Error list that stops recording one message type after a few repeats per file."""

    def __init__(self, limit: int = 8) -> None:
        super().__init__()
        self.limit, self.dropped = limit, 0

    def append(self, item) -> None:
        if len(self) < self.limit:
            super().append(item)
        else:
            self.dropped += 1


def check_rows(rows, spec, name: str, errs: list[str], extra=None) -> None:
    if not isinstance(rows, list):
        errs.append(f"{name}: top level must be an array")
        return
    local = _Errs()
    for i, r in enumerate(rows):
        check_obj(r, spec, f"{name}[{i}]", local)
        if extra:
            extra(r, f"{name}[{i}]", local)
    errs.extend(local)
    if local.dropped:
        errs.append(f"{name}: ... {local.dropped} more errors")


def _shares(r: dict, where: str, errs, with_person: bool = False) -> None:
    vals = []
    for c in CLASSES[:4]:
        v = r.get(f"share_{c}")
        if v is not None:
            if not 0 <= v <= 1:
                errs.append(f"{where}: share_{c}={v} outside 0-1")
            vals.append(v)
    if vals and len(vals) == 4 and abs(sum(vals) - 1) > 0.01:
        errs.append(f"{where}: shares sum to {sum(vals):.3f}, expected 1")
    if vals and len(vals) < 4:
        errs.append(f"{where}: some shares null and some not")


def _hourly_extra(r, where, errs) -> None:
    if not isinstance(r.get("hour"), int) or not 6 <= r["hour"] <= 21:
        errs.append(f"{where}: hour {r.get('hour')!r} not in 6-21")
    if isinstance(r.get("date"), str) and not DATE_RE.match(r["date"]):
        errs.append(f"{where}: bad date {r['date']!r}")
    ok, exp = r.get("n_frames_ok"), r.get("n_frames_expected")
    if isinstance(ok, int) and isinstance(exp, int) and ok > exp:
        errs.append(f"{where}: n_frames_ok {ok} > n_frames_expected {exp}")
    if ok == 0:  # missing != zero: no frames means no means/shares
        bad = [k for k in r if (k.startswith(("mean_", "share_"))) and r[k] is not None]
        if bad:
            errs.append(f"{where}: n_frames_ok=0 but {bad} not null")
    _shares(r, where, errs)


def _camera_extra(r, where, errs) -> None:
    p = r.get("ai_ready_pct")
    if isinstance(p, (int, float)) and not 0 <= p <= 1:
        errs.append(f"{where}: ai_ready_pct {p} outside 0-1")
    _shares(r, where, errs)


SNAP = {"camera_id": "s", "date": "s", "video": "s", "fps": "i", "width": "i", "height": "i", "box_scale": "i",
        "classes": "[s]", "slots": "list"}
SNAP_SLOT = {"ts": "s", "status": "s", "frame": "i?", "boxes": "list?", "ai_vehicles": "i?", "ai_motorcycles": "i?"}


def check_snap_index(obj, where: str, d: Path, errs: list[str]) -> None:
    """One snaps/{camera}/{date}.json: shape, video present, frames 0..n-1 in order, boxes only on ok photos."""
    check_obj(obj, SNAP, where, errs)
    if not isinstance(obj, dict) or not isinstance(obj.get("slots"), list):
        return
    if isinstance(obj.get("video"), str) and not (d / obj["video"]).exists():
        errs.append(f"{where}: video {obj['video']} missing")
    expected, last_ts = 0, ""
    for i, s in enumerate(obj["slots"]):
        w = f"{where}.slots[{i}]"
        check_obj(s, SNAP_SLOT, w, errs)
        if not isinstance(s, dict):
            continue
        if s.get("status") not in STATUSES:
            errs.append(f"{w}: status {s.get('status')!r} unknown")
        if isinstance(s.get("ts"), str):
            if s["ts"] <= last_ts:
                errs.append(f"{w}: ts not after the slot before")
            if s["ts"][:10] != obj.get("date"):
                errs.append(f"{w}: ts not on the index date")
            last_ts = s["ts"]
        if s.get("frame") is not None:
            if s["frame"] != expected:
                errs.append(f"{w}: frame {s['frame']} out of order (expected {expected})")
            expected = (s["frame"] if isinstance(s["frame"], int) else expected) + 1
        if s.get("boxes") is not None and (s.get("status") != "ok" or s.get("frame") is None):
            errs.append(f"{w}: boxes on a slot without a usable photo")
        if s.get("status") == "missing" and s.get("frame") is not None:
            errs.append(f"{w}: missing slot has a frame")


def validate_dir(d: Path, expect_mock: bool | None = None) -> list[str]:
    """expect_mock: True for mocks, False for a real export, None = do not check."""
    errs: list[str] = []

    def load(name: str):
        p = d / name
        if not p.exists():
            errs.append(f"{name}: file missing")
            return None
        try:
            return json.loads(p.read_text(encoding="utf-8"))
        except json.JSONDecodeError as e:
            errs.append(f"{name}: invalid JSON ({e})")
            return None

    meta = load("meta.json")
    if meta is not None:
        check_obj(meta, META, "meta.json", errs, extra_ok=True)
        if isinstance(meta, dict) and meta.get("classes") != CLASSES:
            errs.append(f"meta.json: classes should be {CLASSES}")
        if isinstance(meta, dict) and expect_mock is not None:
            if meta.get("is_mock") is not expect_mock:
                errs.append(f"meta.json: is_mock is {meta.get('is_mock')!r}, expected {expect_mock}")
            if expect_mock is False and not isinstance(meta.get("provisional"), bool):
                errs.append("meta.json: real export must carry boolean 'provisional'")
            if expect_mock is False and meta.get("provisional") and not meta.get("provisional_reason"):
                errs.append("meta.json: provisional export needs 'provisional_reason'")
    cams = load("cameras.json")
    if cams is not None:
        check_rows(cams, CAMERAS, "cameras.json", errs, _camera_extra)
        if isinstance(cams, list):
            ids = [c.get("camera_id") for c in cams if isinstance(c, dict)]
            if len(ids) != len(set(ids)):
                errs.append("cameras.json: duplicate camera_id")
            if len(ids) != 100:
                errs.append(f"cameras.json: {len(ids)} cameras, expected 100")
            for c in cams:
                t = c.get("thumb") if isinstance(c, dict) else None
                if t and not (d / t).exists():
                    errs.append(f"cameras.json: thumb {t} does not exist")
    d0, d1 = config.DATE_START, config.DATE_END
    if isinstance(meta, dict):
        d0, d1 = meta.get("date_start", d0), meta.get("date_end", d1)
    n_days = (date.fromisoformat(d1) - date.fromisoformat(d0)).days + 1
    n_cams = len(cams) if isinstance(cams, list) else 0
    hourly = load("camera_hourly_mix.json")
    if hourly is not None:
        check_rows(hourly, HOURLY, "camera_hourly_mix.json", errs, _hourly_extra)
        if isinstance(hourly, list):
            keys = [(r.get("camera_id"), r.get("date"), r.get("hour")) for r in hourly if isinstance(r, dict)]
            if len(keys) != len(set(keys)):
                errs.append("camera_hourly_mix.json: duplicate camera/date/hour rows")
            want = n_cams * n_days * 16
            if len(hourly) != want:
                errs.append(f"camera_hourly_mix.json: {len(hourly)} rows, expected {want} "
                            f"({n_cams} cameras x {n_days} days x 16 hours)")
            bad = [r.get("date") for r in hourly if isinstance(r, dict)
                   and isinstance(r.get("date"), str) and not d0 <= r["date"] <= d1]
            if bad:
                errs.append(f"camera_hourly_mix.json: {len(bad)} dates outside {d0}..{d1}, e.g. {bad[0]}")
    fq = load("frame_quality.json")
    if fq is not None:

        def q_extra(r, where, e):
            if r.get("status") not in STATUSES:
                e.append(f"{where}: bad status {r.get('status')!r}")
            if isinstance(r.get("ts"), str) and not TS_RE.match(r["ts"]):
                e.append(f"{where}: bad ts {r['ts']!r}")

        check_rows(fq, QUALITY, "frame_quality.json", errs, q_extra)
        if isinstance(fq, list):
            bad = [r.get("ts") for r in fq if isinstance(r, dict) and isinstance(r.get("ts"), str)
                   and not d0 <= r["ts"][:10] <= d1]
            if bad:
                errs.append(f"frame_quality.json: {len(bad)} ts outside {d0}..{d1}, e.g. {bad[0]}")
            if isinstance(hourly, list):
                slots = sum(r.get("n_frames_expected", 0) for r in hourly
                            if isinstance(r, dict) and isinstance(r.get("n_frames_expected"), int))
                if len(fq) != slots:
                    errs.append(f"frame_quality.json: {len(fq)} rows != {slots} slots "
                                "(sum of camera_hourly_mix n_frames_expected)")
    me = load("model_eval.json")
    if me is not None:
        check_obj(me, MODEL_EVAL, "model_eval.json", errs, extra_ok=True)
        if isinstance(me, dict) and me.get("n_frames_labelled") is not None:
            check_obj(me, MODEL_EVAL_EVALUATED, "model_eval.json", errs, extra_ok=True)
        if isinstance(me, dict):
            check_rows(me.get("by_class", []), BY_CLASS, "model_eval.by_class", errs)
            check_rows(me.get("by_lighting", []), BY_LIGHT, "model_eval.by_lighting", errs)
            ia = me.get("inter_annotator")
            if isinstance(ia, dict):
                for k in ("n_overlap", "count_agreement"):
                    if k not in ia:
                        errs.append(f"model_eval.inter_annotator: missing '{k}'")
    st = load("street_types.json")
    if st is not None:
        check_rows(st, STREET, "street_types.json", errs)
    re_ = load("rain_effect.json")
    if re_ is not None:
        check_rows(re_, RAIN, "rain_effect.json", errs)
    sp = load("survey_priority.json")
    if sp is not None:

        def s_extra(r, where, e):
            if r.get("confidence") not in CONF:
                e.append(f"{where}: bad confidence {r.get('confidence')!r}")
            if isinstance(r.get("score"), (int, float)) and not 0 <= r["score"] <= 1:
                e.append(f"{where}: score outside 0-1")

        check_rows(sp, SURVEY, "survey_priority.json", errs, s_extra)
    if (d / "coverage_points.json").exists():  # added in contract 0.5.0
        cv = load("coverage_points.json")
        check_obj(cv, {"cover_m": "n", "claim": "s", "records": "list", "cameras": "list"},
                  "coverage_points.json", errs)
        if isinstance(cv, dict):
            def cov_extra(r, where, e):
                cm = cv.get("cover_m", 500)  # dist_m is rounded to whole metres: allow 1 m slack
                if isinstance(r.get("dist_m"), (int, float)) and isinstance(r.get("covered_500"), bool) and (
                        (r["covered_500"] and r["dist_m"] > cm + 1)
                        or (not r["covered_500"] and r["dist_m"] < cm - 1)):
                    e.append(f"{where}: covered_500 disagrees with dist_m")

            check_rows(cv.get("records") or [], COV_REC, "coverage_points.records", errs, cov_extra)
            check_rows(cv.get("cameras") or [], COV_CAM, "coverage_points.cameras", errs,
                       lambda r, w, e: r.get("source") in ("study", "registry")
                       or e.append(f"{w}: bad source {r.get('source')!r}"))
    if (d / "atlas.json").exists():  # added in contract 0.6.0
        at = load("atlas.json")
        check_obj(at, ATLAS, "atlas.json", errs)
        if isinstance(at, dict):
            if at.get("status") != "exploratory":
                errs.append("atlas.json: status must be 'exploratory'")
            for qi, q in enumerate(at.get("queues") or []):
                w = f"atlas.queues[{qi}]"
                check_obj(q, ATLAS_QUEUE, w, errs, extra_ok=True)  # optional: stats
                if isinstance(q, dict) and q.get("stats") is not None:
                    check_obj(q["stats"], {"outside_schedule_share": "dict"}, f"{w}.stats", errs, extra_ok=True)
                    o = q["stats"].get("outside_schedule_share") if isinstance(q["stats"], dict) else None
                    if isinstance(o, dict):
                        check_obj(o, {"value": "n?", "ci95": "list?", "n_cameras": "i?", "n_records": "i?",
                                      "source": "s", "text": "s"}, f"{w}.stats.outside_schedule_share", errs)
                for ii, it in enumerate(q.get("items") or [] if isinstance(q, dict) else []):
                    wi = f"{w}.items[{ii}]"
                    check_obj(it, ATLAS_ITEM, wi, errs, extra_ok=True)
                    if not isinstance(it, dict):
                        continue
                    if it.get("kind") not in ("camera", "district"):
                        errs.append(f"{wi}: bad kind {it.get('kind')!r}")
                    if it.get("reasons") == []:
                        errs.append(f"{wi}: no reasons")
                    for ri, r in enumerate(it.get("reasons") or []):
                        check_obj(r, ATLAS_REASON, f"{wi}.reasons[{ri}]", errs)
                    sr = it.get("survey_rank")
                    if sr is not None and (not isinstance(sr, int) or isinstance(sr, bool)
                                           or it.get("survey_rank_label") != "NOT_VALIDATED"):
                        errs.append(f"{wi}: survey_rank must be int with survey_rank_label NOT_VALIDATED")
    if (d / "camera_frames.json").exists():  # added in contract 0.4.0
        cf = load("camera_frames.json")

        def f_extra(r, where, e):
            if r.get("path") and not (d / r["path"]).exists():
                e.append(f"{where}: image {r['path']} missing")
            if r.get("path") is None and any(r.get(k) is not None for k in ("ts", "ai_vehicles")):
                e.append(f"{where}: no image but ts/counts set")
            if isinstance(r.get("hour"), int) and not config.HOUR_START <= r["hour"] <= config.HOUR_END:
                e.append(f"{where}: hour outside study window")

        check_rows(cf, FRAMES, "camera_frames.json", errs, f_extra)
    if (d / "camera_frames_week.json").exists():  # added in contract 0.7.0
        week = load("camera_frames_week.json")

        def w_extra(r, where, e):
            if r.get("path") and not (d / r["path"]).exists():
                e.append(f"{where}: image {r['path']} missing")
            if r.get("path") is None and any(r.get(k) is not None for k in ("ts", "ai_vehicles")):
                e.append(f"{where}: no image but ts/counts set")
            if isinstance(r.get("hour"), int) and not config.HOUR_START <= r["hour"] <= config.HOUR_END:
                e.append(f"{where}: hour outside study window")
            if isinstance(r.get("date"), str) and not config.DATE_START <= r["date"] <= config.DATE_END:
                e.append(f"{where}: date outside study week")
            if r.get("path") and isinstance(r.get("ts"), str) and r["ts"][:10] != r.get("date"):
                e.append(f"{where}: ts not on its date")

        check_rows(week, FRAMES, "camera_frames_week.json", errs, w_extra)
    if (d / "traffic_counts.json").exists():  # added in contract 0.9.0
        tc = load("traffic_counts.json")
        if not isinstance(tc, list):
            errs.append("traffic_counts.json: top level must be an array")
        else:
            for i, r in enumerate(tc[:200]):
                check_obj(r, {"camera_id": "s", "otp": "dict", "bma": "dict"}, f"traffic_counts[{i}]", errs)
                shares = (r.get("bma") or {}).get("shares") or {}
                vals = [v for v in shares.values() if isinstance(v, (int, float))]
                if vals and abs(sum(vals) - 1) > 0.02:
                    errs.append(f"traffic_counts[{i}]: bma shares sum to {sum(vals):.3f}, not 1")
    snaps = sorted((d / "snaps").glob("*/*.json")) if (d / "snaps").is_dir() else []
    if snaps:  # added in contract 0.8.0 (optional)
        se = _Errs()
        for p in snaps:
            check_snap_index(json.loads(p.read_text(encoding="utf-8")), p.relative_to(d).as_posix(), d, se)
        errs.extend(se)
        if se.dropped:
            errs.append(f"snaps: {se.dropped} more problems not shown")
    if (d / "findings.json").exists():  # added in contract 0.3.0
        fi = load("findings.json")
        check_obj(fi, {**FINDINGS, **{k: v for k, v in FINDINGS_OPTIONAL.items() if k in (fi or {})}},
                  "findings.json", errs)
        if isinstance(fi, dict):
            ha, et, cc = fi.get("human_agreement"), fi.get("error_taxonomy"), fi.get("clock_check")
            if isinstance(ha, dict):
                check_obj(ha, HUMAN_AGREEMENT, "findings.human_agreement", errs)
                if ha.get("status") != "final":
                    errs.append("findings.human_agreement: status must be 'final'")
                for c, m in (ha.get("classes") or {}).items():
                    check_obj(m, AGREEMENT_CLASS, f"findings.human_agreement.classes.{c}", errs)
            if isinstance(et, dict):
                check_obj(et, TAXONOMY, "findings.error_taxonomy", errs)
                for k in ("missed_entirely", "found", "found_as_other_class"):
                    if isinstance(et.get(k), dict):
                        check_obj(et[k], TAXONOMY_RATE, f"findings.error_taxonomy.{k}", errs)
                if et.get("status") != "exploratory":
                    errs.append("findings.error_taxonomy: status must stay 'exploratory'")
            if isinstance(cc, dict):
                check_obj(cc, CLOCK_CHECK, "findings.clock_check", errs)
                if cc.get("status") != "final":
                    errs.append("findings.clock_check: status must be 'final'")
                if all(isinstance(cc.get(k), int) for k in ("n_readable", "n_off")) and cc["n_off"] > cc["n_readable"]:
                    errs.append("findings.clock_check: n_off exceeds n_readable")
            if isinstance(fi.get("rq0"), dict):
                check_obj(fi["rq0"], RQ0, "findings.rq0", errs)
            if isinstance(fi.get("rq1_verdict"), dict):
                check_obj(fi["rq1_verdict"], RQ1_VERDICT, "findings.rq1_verdict", errs)
            check_rows(fi.get("rq1_by_band") or [], RQ1_BAND, "findings.rq1_by_band", errs)
            check_rows(fi.get("fix_attempts") or [], FIX, "findings.fix_attempts", errs)
            if isinstance(fi.get("where_ai_misses"), list):
                check_rows(fi["where_ai_misses"], MISS, "findings.where_ai_misses", errs)
            if isinstance(fi.get("camera_health"), list):
                check_rows(fi["camera_health"], HEALTH, "findings.camera_health", errs)
            for k in ("rq0", "rq1_verdict", "camera_health", "coverage", "where_ai_misses", "rain_usable",
                      *(k for k in FINDINGS_OPTIONAL if k in fi)):
                if fi.get(k) is None and k not in (fi.get("pending") or []):
                    errs.append(f"findings.json: '{k}' is null but not listed in pending")
    return errs


def main(argv: list[str]) -> int:
    dirs = [Path(a) for a in argv] or [config.MOCK_DIR, config.DASHBOARD_DATA]
    bad = 0
    for d in dirs:
        errs = validate_dir(d, expect_mock=d.resolve() == config.MOCK_DIR.resolve())
        print(f"{d}: {'OK' if not errs else f'{len(errs)} problem(s)'}")
        for e in errs:
            print("  -", e)
        bad += bool(errs)
    return 1 if bad else 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main(sys.argv[1:]))

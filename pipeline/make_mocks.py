"""Generate MOCK dashboard data that follows data/contract/schema.md.

Real camera IDs, names and coordinates (from cctv_info.csv) + fake numbers, so the
dashboard can be built before the pipeline produces real outputs.

Stdlib only, so it runs without the heavy pipeline dependencies:
    python -m pipeline.make_mocks
"""

from __future__ import annotations

import csv
import json
import random
from collections import Counter
from datetime import date, datetime, timedelta
from pathlib import Path

from pipeline.config import CAMERA_CSV, IMAGES_DIR, MOCK_DIR
from pipeline.contract import CONTRACT_VERSION

SEED = 2110403
DATES = [date(2026, 8, 25) + timedelta(days=i) for i in range(7)]
HOURS = list(range(6, 22))
CLASSES = ["car", "motorcycle", "bus", "truck"]

STREET_TYPES = {
    "car-dominant arterial": {"car": 0.62, "motorcycle": 0.25, "bus": 0.06, "truck": 0.07},
    "motorcycle-heavy": {"car": 0.35, "motorcycle": 0.55, "bus": 0.04, "truck": 0.06},
    "bus corridor": {"car": 0.48, "motorcycle": 0.30, "bus": 0.15, "truck": 0.07},
    "mixed local": {"car": 0.45, "motorcycle": 0.42, "bus": 0.03, "truck": 0.10},
}
ROAD_CLASSES = ["primary", "secondary", "tertiary", "trunk", "residential"]
LAND_USES = [
    "City, Town, Commercial",
    "Village",
    "Institutional land",
    "Recreation area",
    "Transportation",
]
# Rough rainy hours (Open-Meteo, inner Bangkok) — mock only.
RAIN_HOURS = {
    "2026-08-25": [16],
    "2026-08-27": [8, 12, 13, 17],
    "2026-08-28": [6, 7, 11, 12, 13, 14, 15, 16],
    "2026-08-29": [8, 9, 13, 14, 15, 16, 17, 18],
    "2026-08-30": [15, 16],
    "2026-08-31": [12, 13, 14, 15, 16, 17, 20],
}
FAIL_REASONS = ["dark", "glare", "frozen", "blur", "blank"]


def _jitter_shares(base: dict[str, float], rng: random.Random, sd: float) -> dict[str, float]:
    raw = {k: max(0.001, v + rng.gauss(0, sd)) for k, v in base.items()}
    s = sum(raw.values())
    return {k: round(v / s, 4) for k, v in raw.items()}


def _write(name: str, obj) -> None:
    path = MOCK_DIR / name
    path.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"  {path.relative_to(MOCK_DIR.parents[2])}  ({path.stat().st_size / 1024:.0f} KB)")


def _copy_thumb(cam_id: str, thumbs_dir: Path) -> str | None:
    """Copy one ~noon JPEG frame for the camera, trimming bytes after the JPEG EOI marker."""
    cam_dir = IMAGES_DIR / cam_id
    if not cam_dir.is_dir():
        return None
    files = sorted(cam_dir.glob("*_20260825_12*.jpg")) or sorted(cam_dir.glob("*.jpg"))
    for f in files:
        data = f.read_bytes()
        if not data.startswith(b"\xff\xd8"):
            continue  # PNG-signature placeholder or broken file
        eoi = data.rfind(b"\xff\xd9")
        if eoi == -1:
            continue
        (thumbs_dir / f"{cam_id}.jpg").write_bytes(data[: eoi + 2])
        return f"thumbs/{cam_id}.jpg"
    return None


def main() -> None:
    rng = random.Random(SEED)
    MOCK_DIR.mkdir(parents=True, exist_ok=True)
    thumbs_dir = MOCK_DIR / "thumbs"
    thumbs_dir.mkdir(exist_ok=True)

    with CAMERA_CSV.open(encoding="utf-8-sig", newline="") as fh:
        rows = list(csv.DictReader(fh))

    cameras, hourly, quality = [], [], []
    type_names = list(STREET_TYPES)
    for r in rows:
        cid = r["camera_id"].strip()
        stype = rng.choice(type_names)
        week = _jitter_shares(STREET_TYPES[stype], rng, 0.05)
        ai_ready = round(min(0.99, max(0.30, rng.gauss(0.82, 0.13))), 3)
        n_expected = len(DATES) * len(HOURS) * 6
        n_ok = int(n_expected * ai_ready)
        cameras.append(
            dict(
                camera_id=cid,
                name_th=r["location"],
                name_en=r["location_en"],
                detail_th=r["location_detail"],
                detail_en=r["location_detail_en"],
                lat=float(r["latitude"]),
                lon=float(r["longitude"]),
                road_class=rng.choice(ROAD_CLASSES),
                land_use=rng.choice(LAND_USES),
                district=None,
                n_frames_total=int(r["image_count"]),
                n_frames_ok=n_ok,
                ai_ready_pct=ai_ready,
                main_fail_reason=rng.choice(FAIL_REASONS),
                street_type=stype,
                **{f"share_{k}": v for k, v in week.items()},
                person_mean=round(abs(rng.gauss(2.0, 1.5)), 2),
                nearest_rain_station=None,
                rain_station_dist_m=round(rng.uniform(200, 3500)),
                crashes_500m=rng.randint(0, 12),
                thumb=_copy_thumb(cid, thumbs_dir),
            )
        )

        for d in DATES:
            ds = d.isoformat()
            for h in HOURS:
                rain = h in RAIN_HOURS.get(ds, [])
                rain_mm = round(rng.uniform(0.5, 6.0), 1) if rain else 0.0
                n_exp = 6
                if ds == "2026-08-27" and h <= 8:  # real shared outage that morning
                    n_ok_h = rng.randint(0, 2)
                else:
                    n_ok_h = sum(rng.random() < ai_ready for _ in range(n_exp))
                peak = 1.6 if h in (7, 8, 17, 18) else 1.0
                base = dict(week)
                if rain:  # mock: motorcycles drop a bit in rain
                    base["motorcycle"] *= 0.8
                shares = _jitter_shares(base, rng, 0.04) if n_ok_h else None
                total = rng.uniform(6, 18) * peak
                row = {
                    "camera_id": cid,
                    "date": ds,
                    "hour": h,
                    "n_frames_expected": n_exp,
                    "n_frames_ok": n_ok_h,
                }
                for k in CLASSES:
                    row[f"mean_{k}"] = round(total * shares[k], 2) if shares else None
                row["mean_person"] = round(abs(rng.gauss(2, 1.5)), 2) if n_ok_h else None
                for k in CLASSES:
                    row[f"share_{k}"] = shares[k] if shares else None
                row["rain_mm"] = rain_mm
                row["is_rain"] = rain_mm >= 0.5
                hourly.append(row)

                for m in range(0, 60, 10):
                    ts = datetime(d.year, d.month, d.day, h, m).isoformat()
                    if ds == "2026-08-27" and h <= 8 and rng.random() < 0.8:
                        status = "missing"
                    elif rng.random() < ai_ready:
                        status = "ok"
                    else:
                        status = "dark" if h >= 19 else rng.choice(FAIL_REASONS)
                    quality.append({"camera_id": cid, "ts": ts, "status": status})

    # street types summary
    counts = Counter(c["street_type"] for c in cameras)
    street_types = [
        dict(
            street_type=t,
            n_cameras=counts[t],
            description=f"MOCK description for {t}",
            **{f"share_{k}": v for k, v in STREET_TYPES[t].items()},
        )
        for t in type_names
    ]
    rain_effect = [
        {"scope": "all", "n_cameras": len(cameras), "moto_share_dry": 0.38, "moto_share_rain": 0.32,
             "diff_pp": -6.0, "ci_low_pp": -8.5, "ci_high_pp": -3.4}
    ] + [
        {"scope": t, "n_cameras": counts[t], "moto_share_dry": STREET_TYPES[t]["motorcycle"],
             "moto_share_rain": round(STREET_TYPES[t]["motorcycle"] * 0.85, 3),
             "diff_pp": round(-STREET_TYPES[t]["motorcycle"] * 15, 1),
             "ci_low_pp": round(-STREET_TYPES[t]["motorcycle"] * 25, 1),
             "ci_high_pp": round(-STREET_TYPES[t]["motorcycle"] * 5, 1)}
        for t in type_names
    ]
    # Evaluated shape (as written by analysis.eval_detector). Mock: synthetic=true, fake numbers.
    # (class, precision, recall, f1, support, count_mae_pct_day, share_bias_pp_day, passed)
    eval_rows = [
        ("car", 0.91, 0.84, 0.87, 410, 18.0, 3.1, True),
        ("motorcycle", 0.82, 0.61, 0.70, 290, 41.0, -6.2, False),
        ("bus", 0.88, 0.79, 0.83, 31, 24.0, 0.4, True),
        ("truck", 0.66, 0.58, 0.62, 42, 35.0, 2.7, False),
        ("person", 0.74, 0.49, 0.59, 150, 52.0, None, None),
        ("bicycle", None, None, None, 0, None, None, None),
    ]
    model_eval = {
        "n_frames_labelled": 600,
        "threshold_f1": 0.6,
        "decision": "MOCK: no detector meets the pre-registered rule for motorcycle, truck "
                    "(motorcycle fails); valid only for: car, bus",
        "selected": True,
        "valid_classes": ["car", "bus"],
        "synthetic": True,
        "config": "mock-detector",
        "conf_threshold": 0.25,
        "by_class": [
            {"class": c, "precision": p, "recall": rc, "f1": f1, "support": sup,
             "count_mae_pct_day": mae, "share_bias_pp_day": bias, "passed": ok,
             "selected": ok}
            for c, p, rc, f1, sup, mae, bias, ok in eval_rows
        ],
        "by_lighting": [
            dict(lighting=lt, **{"class": c}, precision=p, recall=rc,
                 f1=round(2 * p * rc / (p + rc), 2), count_mae_pct=mae, share_bias_pp=bias)
            for lt, c, p, rc, mae, bias in [
                ("day", "car", 0.93, 0.88, 15.0, 2.5), ("night", "car", 0.85, 0.72, 28.0, 4.0),
                ("day", "motorcycle", 0.85, 0.68, 38.0, -5.5),
                ("night", "motorcycle", 0.70, 0.41, 60.0, -9.0),
            ]
        ],
        "inter_annotator": {"n_overlap": 20, "count_agreement": 0.88},
    }
    ranked = sorted(cameras, key=lambda c: (c["share_motorcycle"] or 0) * (1.2 - c["ai_ready_pct"]),
                    reverse=True)[:10]
    survey = [
        {"rank": i + 1, "camera_id": c["camera_id"],
             "score": round(1 - i * 0.07, 2),
             "reasons": ["MOCK: high visible motorcycle share",
                      f"MOCK: only {c['ai_ready_pct']:.0%} of frames usable"],
             "confidence": ["low", "medium", "high"][i % 3]}
        for i, c in enumerate(ranked)
    ]
    findings = {
        "rq0": {"usable_pct": 90.0, "n_slots": 1000, "n_usable": 900, "worst_camera": cameras[0]["camera_id"],
                "worst_usable_pct": 50.0},
        "rq1_by_band": [
            {"band": b, "n_frames": n, "n_cameras": n, "human_ci95": [h - 5, h + 5],
             "ai_ci95": [a - 4, a + 4], "diff_ci95": [a - h - 6, a - h + 6],
             "human_moto_share_pct": h, "ai_moto_share_pct": a,
             "human_moto_per_frame": round(h / 10, 2), "ai_moto_per_frame": round(a / 10, 2)}
            for b, n, h, a in [("day", 10, 30.0, 15.0), ("dusk", 5, 25.0, 10.0), ("night", 5, 30.0, 5.0),
                               ("dawn", 5, 35.0, 20.0), ("all", 25, 30.0, 12.0)]],
        "rq1_verdict": {"detectors_tested": 2, "detectors_passing": 0,
                        "decision": "MOCK: no detector meets the rule", "ai_labeller_accepted": False},
        "fix_attempts": [{"id": "calibration:mock", "label": "MOCK detector + calibration (exploratory)",
                          "exploratory": True, "moto_share_bias_pp": -2.0, "moto_mae_pct": 60.0,
                          "passes_moto": False, "valid_classes": ["car"]}],
        "camera_health": [{"camera_id": c["camera_id"], "score": round(1 - i * 0.1, 2),
                           "reasons": [f"MOCK: reason {i + 1}"]} for i, c in enumerate(cameras[:5])],
        "coverage": {"note": "MOCK: coverage summary (shape documented when issue #51 lands)"},
        "where_ai_misses": [
            {"group_type": "road_class", "group": g, "n_cameras": 20, "ai_over_human_moto_count": r,
             "ratio_ci95": [max(0, r - 0.1), r + 0.1], "diff_pp": d, "diff_ci95": [d - 5, d + 5]}
            for g, r, d in [("primary", 0.2, -20.0), ("secondary", 0.4, -12.0)]],
        "rain_usable": {"n_cameras": 90, "median_pp": 0.0, "mean_pp": 0.5, "mean_ci95": [-0.5, 1.5]},
        "human_agreement": {
            "status": "final", "source": "MOCK", "n_labellers": 2, "n_frames": 20,
            "classes": {c: {"icc2_1": 0.85, "weighted_kappa": 0.85, "mean_a": 5.0, "mean_b": 5.5, "mae": 1.0}
                        for c in ("motorcycle", "car")},
            "moto_share_pct_a": 44.0, "moto_share_pct_b": 39.0},
        "error_taxonomy": {
            "status": "exploratory", "source": "MOCK", "n_boxes": 76, "n_cameras": 16, "n_box_frames": 20,
            "missed_entirely": {"n_hit": 64, "rate_pct": 84.2, "ci95": [69.0, 93.8]},
            "found": {"n_hit": 6, "rate_pct": 7.9, "ci95": [2.7, 17.7]},
            "found_as_other_class": {"n_hit": 6, "rate_pct": 7.9, "ci95": [1.4, 17.2]},
            "caveat": "MOCK: descriptive, not a population estimate"},
        "clock_check": {"status": "final", "source": "MOCK", "n_cameras": 100, "n_readable": 56, "n_off": 20,
                        "n_not_readable": 44, "threshold_s": 120},
        "pending": [],
    }
    meta = {
        "contract_version": CONTRACT_VERSION,
        "generated_at": datetime.now().isoformat(timespec="seconds"),
        "is_mock": True,
        "date_start": DATES[0].isoformat(),
        "date_end": DATES[-1].isoformat(),
        "classes": CLASSES + ["person"],
    }

    print(f"Writing mocks to {MOCK_DIR}")
    _write("meta.json", meta)
    _write("cameras.json", cameras)
    _write("camera_hourly_mix.json", hourly)
    _write("frame_quality.json", quality)
    _write("model_eval.json", model_eval)
    _write("street_types.json", street_types)
    _write("rain_effect.json", rain_effect)
    _write("survey_priority.json", survey)
    _write("findings.json", findings)
    # MOCK hourly strip: first 5 cameras, the camera's thumbnail reused for every hour; 21h missing.
    frames = [
        {"camera_id": c["camera_id"], "date": "2026-08-28", "hour": h,
         "path": None if (h == 21 or not c["thumb"]) else c["thumb"],
         "ts": None if (h == 21 or not c["thumb"]) else f"2026-08-28T{h:02d}:30:00",
         "ai_vehicles": None if (h == 21 or not c["thumb"]) else 10 - h % 5,
         "ai_motorcycles": None if (h == 21 or not c["thumb"]) else h % 3}
        for c in cameras[:5] for h in range(6, 22)
    ]
    _write("camera_frames.json", frames)
    # MOCK week of photos (contract 0.7.0): the 28 Aug rows plus the same thumbnail on 2 more days.
    frames_week = frames + [
        {**f, "date": day, "ts": f["ts"].replace("2026-08-28", day) if f["ts"] else None}
        for day in ("2026-08-25", "2026-08-31") for f in frames
    ]
    _write("camera_frames_week.json", frames_week)
    # MOCK coverage layer: a few points around the first cameras
    cov_recs = [{"lat": round(c["lat"] + 0.004 * (i % 3 - 1), 5), "lon": round(c["lon"] + 0.004, 5),
                 "moto_involved": i % 2 == 0, "dist_m": 300.0 + 200 * (i % 3), "covered_500": 300 + 200 * (i % 3) <= 500,
                 "district": "MOCK district", "source_year": 2025} for i, c in enumerate(cameras[:12])]
    _write("coverage_points.json", {"cover_m": 500, "claim": "MOCK: counts of records, not risk.",
                                    "records": cov_recs,
                                    "cameras": [{"lat": c["lat"], "lon": c["lon"], "source": "study"}
                                                for c in cameras[:12]]})
    # MOCK atlas (contract 0.6.0): obviously fake values on real camera ids
    def _mr(code, v):
        return {"code": code, "text": f"MOCK: {code} reason", "source": "MOCK", "value": v}

    atlas = {
        "contract_version": CONTRACT_VERSION, "generated_at": meta["generated_at"], "status": "exploratory",
        "queues": [
            {"id": "check_camera", "title": "Check this camera", "user": "MOCK camera operations",
             "summary": "MOCK: 2 cameras to check.",
             "items": [{"kind": "camera", "id": c["camera_id"], "name": c["name_en"], "lat": c["lat"],
                        "lon": c["lon"], "reasons": [_mr("frozen", 99.0), _mr("clock_setting", 999.0)][: 2 - i]}
                       for i, c in enumerate(cameras[:2])]},
            {"id": "count_by_hand", "title": "Count here by hand", "user": "MOCK planners",
             "summary": "MOCK: 2 cameras.",
             "items": [{"kind": "camera", "id": c["camera_id"], "name": c["name_en"], "lat": c["lat"],
                        "lon": c["lon"], "reasons": [_mr("usable_share", 0.99), _mr("primary_road", "primary")],
                        **({"survey_rank": 1, "survey_rank_label": "NOT_VALIDATED"} if i == 0 else {})}
                       for i, c in enumerate(cameras[2:4])]},
            {"id": "data_gap", "title": "Data gap / field audit", "user": "MOCK researchers",
             "summary": "MOCK: 1 district.",
             "stats": {"outside_schedule_share": {"value": 0.5, "ci95": [0.4, 0.6], "n_cameras": 9,
                                                  "n_records": 99, "source": "MOCK",
                                                  "text": "MOCK: 50% outside schedule."}},
             "items": [{"kind": "district", "id": "MOCK district", "name": "MOCK district",
                        "reasons": [_mr("uncovered_records", 99), _mr("district_total_records", 199)]}]},
        ],
        "caveats": ["MOCK: exploratory; fake numbers."],
    }
    _write("atlas.json", atlas)
    print(f"  thumbs: {sum(1 for c in cameras if c['thumb'])}/{len(cameras)} cameras")


if __name__ == "__main__":
    main()

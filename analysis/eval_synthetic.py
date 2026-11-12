"""SYNTHETIC labels + detections so analysis.eval_detector can be built and tested before real labels
exist. Everything written here carries ``"synthetic": true`` and the report is stamped SYNTHETIC.
Frame ids, assignments, strata and the rain gauge come from the real repo files; counts, boxes and
detections are random.

    python -m analysis.eval_detector --demo <scratch dir>
"""

from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path

import numpy as np
import polars as pl

from labeling.common import CLASSES, MANIFEST, read_manifest
from labeling.hybrid import ASSIGNMENTS, read_assignments
from labeling.sample import lighting_band

MEAN = {"car": 6.0, "motorcycle": 4.0, "bus": 0.7, "truck": 1.0, "person": 1.0, "bicycle": 0.3}
BAND_SCALE = {"day": 1.0, "dusk": 0.8, "night": 0.5, "dawn": 0.6}
# detection probability per class for each config (motorcycle is the weak class).
RECALL = {
    "yolo26m-640": {"car": .85, "motorcycle": .45, "bus": .85, "truck": .75, "person": .5, "bicycle": .3},
    "yolo26m-tile2x2": {"car": .85, "motorcycle": .6, "bus": .85, "truck": .75, "person": .6, "bicycle": .4},
    "yolo26x-640": {"car": .9, "motorcycle": .55, "bus": .9, "truck": .8, "person": .55, "bicycle": .35},
    "rtdetr-l-640": {"car": .85, "motorcycle": .5, "bus": .85, "truck": .75, "person": .5, "bicycle": .3},
    "rtdetr-x-640": {"car": .88, "motorcycle": .52, "bus": .88, "truck": .78, "person": .55, "bicycle": .3},
    "yolo26m-visdrone-640": {"car": .8, "motorcycle": .8, "bus": .8, "truck": .7, "person": .6,
                             "bicycle": .5},
}
W, H = 352, 288
COCO_ID = {"person": 0, "bicycle": 1, "car": 2, "motorcycle": 3, "bus": 5, "truck": 7}


def _truth_boxes(rng, counts: dict) -> list[dict]:
    out = []
    for c in CLASSES:
        for _ in range(counts[c]):
            w, h = rng.uniform(12, 70), rng.uniform(12, 60)
            x, y = rng.uniform(0, W - w), rng.uniform(0, H - h)
            out.append({"cls": c, "x": round(x, 1), "y": round(y, 1), "w": round(w, 1),
                        "h": round(h, 1)})
    return out


def _ts(r: dict) -> datetime:
    return datetime.strptime(r["ts"], "%Y-%m-%d %H:%M:%S")


def make_synthetic(dest: Path, seed: int = 7) -> None:
    rng = np.random.default_rng(seed)
    dest = Path(dest)
    manifest = read_manifest(MANIFEST)
    assign = read_assignments(ASSIGNMENTS)
    by_frame: dict[str, list[dict]] = {}
    for a in assign:
        by_frame.setdefault(a["frame_id"], []).append(a)
    truth = {r["frame_id"]: {c: int(rng.poisson(MEAN[c] * BAND_SCALE[lighting_band(_ts(r).hour)]))
                             for c in CLASSES} for r in manifest}

    def put(sub: str, fid: str, obj: dict) -> None:
        p = dest / "labels" / sub / f"{fid}.json"
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(json.dumps({**obj, "frame_id": fid, "synthetic": True}), encoding="utf-8")

    boxes_of: dict[str, list[dict]] = {}
    for fid, rows in by_frame.items():
        has_boxes = rows[0]["in_box_set"]
        if has_boxes:
            boxes_of[fid] = _truth_boxes(rng, truth[fid])
        for k, a in enumerate(rows):
            cnt = dict(truth[fid])
            if k == 1:  # second labeler on shared frames disagrees now and then
                cnt = {c: max(0, v + int(rng.choice([-1, 0, 0, 0, 1]))) for c, v in cnt.items()}
            obj = {"labeler": a["labeler"], "done": True, "unusable": False, "counts": cnt,
                   "boxes": None, "prefilled": False}
            if has_boxes:
                obj.update(boxes=boxes_of[fid], img_w=W, img_h=H, counts=truth[fid])
            put(a["labeler"], fid, obj)
    for fid, t in truth.items():
        noisy = {c: max(0, v + int(rng.choice([-1, 0, 0, 0, 0, 1]))) for c, v in t.items()}
        put("ai_codex", fid, {"labeler": "ai_codex", "failed": False, "unusable": False,
                              "counts": noisy})
    (dest / "ai_validation.json").write_text(json.dumps({
        "decision": "evaluated", "synthetic": True,
        "accepted_classes": ["car", "motorcycle", "bus", "truck", "person"]}), encoding="utf-8")

    out_dir = dest / "silver" / "eval_candidates"
    out_dir.mkdir(parents=True, exist_ok=True)
    for cfg, rec in RECALL.items():
        rows = []
        for r in manifest:
            ts = _ts(r)
            sc = BAND_SCALE[lighting_band(ts.hour)] ** 0.5
            tb = boxes_of.get(r["frame_id"]) or _truth_boxes(rng, truth[r["frame_id"]])
            for b in tb:
                if rng.random() < rec[b["cls"]] * sc:
                    j = rng.normal(0, 2, 4)
                    rows.append((b["cls"], b["x"] + j[0], b["y"] + j[1], b["x"] + b["w"] + j[2],
                                 b["y"] + b["h"] + j[3], float(rng.beta(5, 2)), r, ts))
            for c in CLASSES:
                for _ in range(rng.poisson(0.3)):
                    x, y = rng.uniform(0, W - 20), rng.uniform(0, H - 20)
                    rows.append((c, x, y, x + 20, y + 20, float(rng.beta(1.5, 6)), r, ts))
        det = pl.DataFrame({
            "camera_id": [str(x[6]["camera_id"]) for x in rows], "ts": [x[7] for x in rows],
            "path": [x[6]["path"] for x in rows], "class_name": [x[0] for x in rows],
            "class_id": [COCO_ID[x[0]] for x in rows], "conf": [x[5] for x in rows],
            "x1": [x[1] for x in rows], "y1": [x[2] for x in rows], "x2": [x[3] for x in rows],
            "y2": [x[4] for x in rows], "model": [cfg] * len(rows), "imgsz": [640] * len(rows)},
            schema_overrides={"ts": pl.Datetime("us"), "class_id": pl.Int16, "conf": pl.Float32,
                              "imgsz": pl.Int32})
        det.write_parquet(out_dir / f"{cfg}.parquet")
        pl.DataFrame({"camera_id": [str(r["camera_id"]) for r in manifest],
                      "ts": [_ts(r) for r in manifest], "path": [r["path"] for r in manifest],
                      "decode_failed": [False] * len(manifest)},
                     schema_overrides={"ts": pl.Datetime("us")}).write_parquet(
            out_dir / f"{cfg}_frames.parquet")

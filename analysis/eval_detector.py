"""A6 part 2: label-based detector scoring and the PRE-REGISTERED go/no-go decision (issue #6).

Pre-registered rule (set 2026-11-12 by the project lead, before any label existed; do not change):
a vehicle class may be used in conclusions only if, on DAY frames (lighting band ``day``), YOLO
share bias (pooled, among visible vehicles) is within +-5 pp AND per-frame count MAE <= 30 % of the
mean human count. Night / dusk / dawn are evaluated separately; a class failing in a band has that
band excluded for the class (reported, not hidden). Secondary: motorcycle box F1 >= 0.6 (day).

Reference set (see ``build_reference``): the 100 human frames (the labelers that are done: single
labeler, or the mean of both on shared frames; a frame any done labeler flags unusable is excluded) plus AI (Codex) labels on the
remaining frames, but only for classes accepted by ``labeling/eval_set/ai_validation.json``.

Design choices the issue leaves open (all documented in the report):
* Frames are split 50/50 into TUNE and TEST by a stable hash of frame_id within stratum x camera
  buckets, over the FULL manifest before any exclusion (partial labels never reshuffle the split).
  On TUNE: the confidence threshold per config is chosen (DAY frames; minimise
  ``sum_vehicle (|share bias| / 5pp + MAE% / 30%)``, with MAE% using ``max(mean human count, 0.2)`` so
  sparse classes cannot dominate) AND configs are ranked. The selected config's verdict is CONFIRMED
  on TEST only (issue #6, clarification 2). Test results of the other configs are shown as "not used
  for selection". Full-set numbers are in-sample. Box P/R/F1 are on TEST-half box frames.
* A selected config is "valid" only for the classes that pass on TEST; if none (or motorcycle fails)
  the output says so explicitly.
* Class counts use the frames where that class has a reference (AI frames only for accepted
  classes). The vehicle share uses frames where ALL four vehicle classes have a reference, so the
  denominator is consistent (in practice: AI frames join only if all four are accepted).
* Ranking score (on TUNE) = passed classes, motorcycle weighted 2 (others 1); tie -> lowest |motorcycle share bias|.
* Rain stratum = real gauge rain (camera_hourly_rain, rain_mm >= 0.5), not the provisional stratum.

    python -m analysis.eval_detector [--data-root D] [--labels-dir L] [--demo DIR]
"""

from __future__ import annotations

import argparse
import hashlib
import json
import string
from datetime import datetime
from pathlib import Path

import numpy as np
import polars as pl

from labeling import agreement
from labeling.common import CLASSES, EVAL_DIR, LABELS_DIR, MANIFEST, load_label, read_manifest
from labeling.hybrid import ASSIGNMENTS, read_assignments
from labeling.sample import lighting_band
from pipeline import config
from pipeline.boxes import clip_to_frame, load_inventory

VEHICLES = ["car", "motorcycle", "bus", "truck"]
NV = len(VEHICLES)
CONFIGS = ["yolo26m-640", "yolo26m-tile2x2", "yolo26x-640", "rtdetr-l-640", "rtdetr-x-640",
           "yolo26m-visdrone-640"]
BANDS = ["day", "dusk", "night", "dawn"]
SEED = 20261112
CONF_GRID = [round(0.10 + 0.05 * i, 2) for i in range(17)]  # 0.10 .. 0.90
# Pre-registered thresholds (issue #6).
SHARE_BIAS_MAX_PP = 5.0
MAE_PCT_MAX = 30.0
MOTO_F1_MIN = 0.6
RAIN_MM = 0.5
IOU_MATCH = 0.5
WEIGHTS = {"car": 1, "motorcycle": 2, "bus": 1, "truck": 1}
MIN_FRAMES_WARN = 20
SPARSE_MEAN = 0.2  # tune objective: MAE% denominator floor (mean human count per frame)
N_BOOT = 1000
OUT_DIR = config.GOLD / "eval"
REPORT = config.ROOT / "docs" / "reports" / "A6_eval_detector.md"
TEMPLATE = config.ROOT / "docs" / "reports" / "A6_eval_template.md"
AI_VALIDATION = EVAL_DIR / "ai_validation.json"


# ---- reference set -----------------------------------------------------------------------------

def frame_id_of(camera_id: str, ts: datetime) -> str:
    return f"{camera_id}_{ts:%Y%m%d_%H%M%S}"


def load_ai_label(fid: str, ai_dir: Path) -> dict | None:
    p = ai_dir / f"{fid}.json"
    if not p.exists():
        return None
    d = json.loads(p.read_text(encoding="utf-8"))
    return None if d.get("failed") or d.get("counts") is None else d


def accepted_ai_classes(path: Path = AI_VALIDATION) -> list[str]:
    """Classes accepted by validate_ai.py; empty if the file is missing or the decision incomplete."""
    if not Path(path).exists():
        return []
    d = json.loads(Path(path).read_text(encoding="utf-8"))
    if d.get("decision") != "evaluated":
        return []
    return [c for c in d.get("accepted_classes", []) if c in CLASSES]


def build_reference(manifest: list[dict], assignments: list[dict], labels_dir: Path,
                    accepted: list[str], ai_dir: Path | None = None) -> tuple[list[dict], dict]:
    """Reference frames with counts, source and boxes. Returns (frames, exclusion counts).

    human frames: every assigned labeler must be done; any unusable flag excludes the frame; counts
      are the mean over the DONE labelers (as validate_ai); ``box_sets`` lists every labeler's boxes (labeler, boxes, blind)
      so shared box frames are scored against each labeler separately.
    other frames: AI counts, kept only when at least one class is accepted; unusable/failed/missing
      AI frames are excluded. ``source`` is "human" or "ai"; for "ai" frames only classes in
      ``accepted`` are valid references (see ``availability``).
    """
    ai_dir = ai_dir or labels_dir / "ai_codex"
    by_frame: dict[str, list[str]] = {}
    for a in assignments:
        by_frame.setdefault(a["frame_id"], []).append(a["labeler"])
    excl = {"human_incomplete": 0, "human_unusable": 0, "ai_missing": 0, "ai_unusable": 0,
            "ai_not_accepted": 0}
    frames, synthetic = [], False
    for r in manifest:
        fid = r["frame_id"]
        ts = datetime.strptime(r["ts"], "%Y-%m-%d %H:%M:%S")
        base = {"frame_id": fid, "camera_id": str(r["camera_id"]), "ts": ts, "stratum": r["stratum"],
                "date": f"{ts:%Y-%m-%d}", "hour": ts.hour, "band": lighting_band(ts.hour),
                "box_sets": []}
        if fid in by_frame:
            names = sorted(by_frame[fid])
            loaded = [(n, load_label(n, fid, labels_dir)) for n in names]
            done = [(n, lab) for n, lab in loaded if lab and lab.get("done")]
            if not done:
                excl["human_incomplete"] += 1
                continue
            names, labs = [n for n, _ in done], [lab for _, lab in done]
            if any(lab["unusable"] for lab in labs):
                excl["human_unusable"] += 1
                continue
            synthetic |= any(lab.get("synthetic") for lab in labs)
            counts = {c: float(np.mean([lab["counts"][c] for lab in labs])) for c in CLASSES}
            box_sets = [{"labeler": n, "boxes": lab["boxes"], "blind": not lab.get("prefilled")}
                        for n, lab in zip(names, labs, strict=True)
                        if lab.get("boxes") is not None]
            frames.append({**base, "source": "human", "counts": counts, "box_sets": box_sets})
        else:
            if not accepted:
                excl["ai_not_accepted"] += 1
                continue
            ai = load_ai_label(fid, ai_dir)
            if ai is None:
                excl["ai_missing"] += 1
                continue
            if ai["unusable"]:
                excl["ai_unusable"] += 1
                continue
            synthetic |= bool(ai.get("synthetic"))
            frames.append({**base, "source": "ai", "counts": {c: float(ai["counts"][c]) for c in CLASSES}})
    excl["synthetic"] = synthetic
    return frames, excl


def availability(frames: list[dict], accepted: list[str]) -> np.ndarray:
    """[n, 6] bool: is there a reference for (frame, class)? AI frames only for accepted classes."""
    return np.array([[f["source"] == "human" or c in accepted for c in CLASSES] for f in frames],
                    dtype=bool).reshape(len(frames), len(CLASSES))


def counts_matrix(frames: list[dict]) -> np.ndarray:
    return np.array([[f["counts"][c] for c in CLASSES] for f in frames], float).reshape(
        len(frames), len(CLASSES))


def join_rain(frames: list[dict], rain: pl.DataFrame) -> None:
    """Set frame['rain'] to True / False from gauge rain (>= 0.5 mm in the hour), None if unknown."""
    look = {}
    for cam, date, hour, mm in rain.select(
            pl.col("camera_id").cast(pl.String), pl.col("date").cast(pl.String),
            pl.col("hour").cast(pl.Int64), "rain_mm").iter_rows():
        look[(cam, date, hour)] = None if mm is None else bool(mm >= RAIN_MM)
    for f in frames:
        f["rain"] = look.get((f["camera_id"], f["date"], f["hour"]))


def read_rain(data_root: Path) -> pl.DataFrame:
    g = Path(data_root) / "gold"
    p = g / "camera_hourly_rain.parquet"
    return pl.read_parquet(p if p.exists() else config.GOLD / "camera_hourly_rain.parquet")


# ---- deterministic tune/test split -----------------------------------------------------------

def _hash(text: str) -> int:
    return int(hashlib.sha256(text.encode("utf-8")).hexdigest(), 16)


def split_manifest(rows: list[dict], seed: int = SEED) -> dict[str, bool]:
    """frame_id -> is_test, for the FULL manifest. Within each (stratum, camera) bucket frames are
    ordered by a stable hash of frame_id; the first half is TEST (an odd bucket's extra frame goes
    to TEST or TUNE by the hash of the bucket key). Depends on ids only, never on labels, and a
    bucket's assignment does not change when other frames are excluded or added elsewhere."""
    buckets: dict[tuple, list[str]] = {}
    for r in rows:
        buckets.setdefault((r["stratum"], str(r["camera_id"])), []).append(r["frame_id"])
    out: dict[str, bool] = {}
    for key, fids in buckets.items():
        order = sorted(fids, key=lambda f: _hash(f"{seed}:{f}"))
        n_test = len(order) // 2 + (len(order) % 2) * (_hash(f"{seed}:{key}") % 2)
        for i, f in enumerate(order):
            out[f] = i < n_test
    return out


def split_halves(frames: list[dict], seed: int = SEED) -> np.ndarray:
    """Bool array, True = TEST, for frames carrying frame_id / stratum / camera_id."""
    m = split_manifest(frames, seed)
    return np.array([m[f["frame_id"]] for f in frames], bool)


# ---- candidate detections ----------------------------------------------------------------------

class Candidates:
    """Detections of one config keyed by frame_id (camera_id + ts), with the usable frame set."""

    def __init__(self, det: pl.DataFrame, frames: pl.DataFrame, name: str):
        self.name = name
        key = pl.col("camera_id").cast(pl.String) + "_" + pl.col("ts").dt.strftime("%Y%m%d_%H%M%S")
        self.ok_ids = set(frames.filter(~pl.col("decode_failed")).select(key.alias("k"))["k"])
        d = det.with_columns(key.alias("fid"))
        cls_idx = {c: i for i, c in enumerate(CLASSES)}
        self.by_frame: dict[str, tuple[np.ndarray, np.ndarray, np.ndarray]] = {}
        for (fid,), g in d.partition_by("fid", as_dict=True).items():
            self.by_frame[fid] = (
                g["conf"].to_numpy().astype(float),
                np.array([cls_idx[c] for c in g["class_name"]], int),
                g.select("x1", "y1", "x2", "y2").to_numpy().astype(float))

    def counts(self, ids: list[str], thr: float) -> np.ndarray:
        out = np.zeros((len(ids), len(CLASSES)))
        for i, fid in enumerate(ids):
            if fid in self.by_frame:
                conf, cls, _ = self.by_frame[fid]
                out[i] = np.bincount(cls[conf >= thr], minlength=len(CLASSES))[:len(CLASSES)]
        return out

    def boxes(self, fid: str, thr: float) -> list[tuple[int, float, float, float, float, float]]:
        if fid not in self.by_frame:
            return []
        conf, cls, bx = self.by_frame[fid]
        return [(int(c), *map(float, b), float(p)) for p, c, b in zip(conf, cls, bx, strict=True)
                if p >= thr]


def load_candidates(data_root: Path, name: str) -> Candidates | None:
    p = Path(data_root) / "silver" / "eval_candidates" / f"{name}.parquet"
    fp = p.with_name(p.stem + "_frames.parquet")
    if not (p.exists() and fp.exists()):
        return None
    det = clip_to_frame(pl.read_parquet(p), load_inventory(data_root))  # RT-DETR boxes can overflow
    return Candidates(det, pl.read_parquet(fp), name)


# ---- count metrics -----------------------------------------------------------------------------

def count_metrics(H: np.ndarray, Y: np.ndarray, avail: np.ndarray, rows: np.ndarray) -> dict:
    """Per-class MAE, bias and pooled vehicle share over the frames in ``rows``."""
    out: dict = {"n_frames": int(rows.sum()), "classes": {}}
    vr = rows & avail[:, :NV].all(axis=1)
    tH, tY = H[vr, :NV].sum(axis=0), Y[vr, :NV].sum(axis=0)
    for j, c in enumerate(CLASSES):
        m = rows & avail[:, j]
        n = int(m.sum())
        d: dict = {"n": n, "mean_human": None, "mean_yolo": None, "mae": None, "mae_pct": None,
                   "bias": None}
        if n:
            mh = float(H[m, j].mean())
            mae = float(np.abs(Y[m, j] - H[m, j]).mean())
            d.update(mean_human=mh, mean_yolo=float(Y[m, j].mean()), mae=mae,
                     mae_pct=100 * mae / mh if mh > 0 else None,
                     bias=float((Y[m, j] - H[m, j]).mean()))
        if j < NV:
            d["n_share_frames"] = int(vr.sum())
            sh = 100 * tH[j] / tH.sum() if tH.sum() > 0 else None
            sy = 100 * tY[j] / tY.sum() if tY.sum() > 0 else None
            d.update(share_human_pct=sh, share_yolo_pct=sy,
                     share_bias_pp=None if sh is None or sy is None else sy - sh)
        out["classes"][c] = d
    return out


def decide(share_bias_pp: float | None, mae_pct: float | None) -> bool:
    """Pre-registered per-class pass rule (inclusive limits). Missing metric -> fail."""
    return (share_bias_pp is not None and mae_pct is not None
            and abs(share_bias_pp) <= SHARE_BIAS_MAX_PP and mae_pct <= MAE_PCT_MAX)


def decisions(cm: dict) -> dict[str, bool]:
    return {c: decide(cm["classes"][c].get("share_bias_pp"), cm["classes"][c]["mae_pct"])
            for c in VEHICLES}


def tune_objective(H: np.ndarray, Y: np.ndarray, avail: np.ndarray,
                   rows: np.ndarray | None = None) -> float:
    """sum over vehicle classes of |share bias|/5pp + MAE%/30% on ``rows`` (default all frames).
    MAE% divides by max(mean human count, SPARSE_MEAN) so rare classes (bus, truck) are scaled
    absolute MAE instead of exploding; reporting still uses the plain MAE%. Undefined terms skipped."""
    rows = np.ones(len(H), bool) if rows is None else rows
    cm = count_metrics(H, Y, avail, rows)
    total = 0.0
    for c in VEHICLES:
        d = cm["classes"][c]
        if d.get("share_bias_pp") is not None:
            total += abs(d["share_bias_pp"]) / SHARE_BIAS_MAX_PP
        if d["n"]:
            total += 100 * d["mae"] / max(d["mean_human"], SPARSE_MEAN) / MAE_PCT_MAX
    return total


def choose_threshold(cand: Candidates, ids_tune: list[str], H_tune: np.ndarray,
                     avail_tune: np.ndarray, grid: list[float] = CONF_GRID,
                     day_tune: np.ndarray | None = None) -> tuple[float, dict]:
    """Argmin of the tune objective on the TUNE DAY frames (all tune frames if there are none).
    Receives TUNE frames only, so test labels cannot leak in."""
    rows = day_tune if day_tune is not None and day_tune.any() else None
    scores = {t: tune_objective(H_tune, cand.counts(ids_tune, t), avail_tune, rows) for t in grid}
    best = min(grid, key=lambda t: (scores[t], t))
    return best, scores


# ---- box metrics --------------------------------------------------------------------------------

def iou_xyxy(a, b) -> float:
    ix = max(0.0, min(a[2], b[2]) - max(a[0], b[0]))
    iy = max(0.0, min(a[3], b[3]) - max(a[1], b[1]))
    inter = ix * iy
    ua = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter
    return inter / ua if ua > 0 else 0.0


def match_greedy(gt: list[tuple], dets: list[tuple], thr: float = IOU_MATCH) -> tuple[int, int, int]:
    """One class, one frame. gt: (x1,y1,x2,y2); dets: (x1,y1,x2,y2,conf). Detections by descending
    confidence each take the unmatched GT with the highest IoU >= thr. Returns (tp, fp, fn)."""
    used: set[int] = set()
    tp = 0
    for d in sorted(dets, key=lambda t: -t[4]):
        best, best_i = thr, -1
        for i, g in enumerate(gt):
            if i in used:
                continue
            v = iou_xyxy(d[:4], g)
            if v >= best and (best_i < 0 or v > best):
                best, best_i = v, i
        if best_i >= 0:
            used.add(best_i)
            tp += 1
    return tp, len(dets) - tp, len(gt) - tp


def prf(tp: int, fp: int, fn: int) -> dict:
    p = tp / (tp + fp) if tp + fp else None
    r = tp / (tp + fn) if tp + fn else None
    f1 = 2 * p * r / (p + r) if p is not None and r is not None and p + r > 0 else (
        0.0 if p is not None and r is not None else None)
    return {"precision": p, "recall": r, "f1": f1, "tp": tp, "fp": fp, "fn": fn, "support": tp + fn}


def box_metrics(frames: list[dict], cand: Candidates, conf: float, blind: bool | None = None) -> dict:
    """Per-class P/R/F1 at IoU 0.5 against EACH labeler's boxes separately (pooled TP/FP/FN per
    labeler); the headline per-class P/R/F1 is the mean over labelers, ``per_labeler`` has each.
    ``blind`` filters box sets (True = not prefilled, False = prefilled, None = all)."""
    tot: dict[str, dict[str, list[int]]] = {}
    fids = set()
    for f in frames:
        det = cand.boxes(f["frame_id"], conf)
        for bs in f["box_sets"]:
            if blind is not None and bs["blind"] != blind:
                continue
            fids.add(f["frame_id"])
            t = tot.setdefault(bs["labeler"], {c: [0, 0, 0] for c in CLASSES})
            for j, c in enumerate(CLASSES):
                gt = [(b["x"], b["y"], b["x"] + b["w"], b["y"] + b["h"]) for b in bs["boxes"]
                      if b["cls"] == c]
                dd = [d[1:6] for d in det if d[0] == j]
                for k, v in enumerate(match_greedy(gt, dd)):
                    t[c][k] += v
    per = {lab: {c: prf(*v) for c, v in t.items()} for lab, t in sorted(tot.items())}
    classes = {}
    for c in CLASSES:
        ms = [per[lab][c] for lab in per]
        m = {}
        for k in ("precision", "recall", "f1"):
            vals = [x[k] for x in ms if x[k] is not None]
            m[k] = float(np.mean(vals)) if vals else None
        m.update({k: sum(x[k] for x in ms) for k in ("tp", "fp", "fn", "support")})
        classes[c] = m
    return {"n_frames": len(fids), "n_labelers": len(per), "classes": classes, "per_labeler": per}


# ---- bias correction (report only) -------------------------------------------------------------

def bias_correction(H: np.ndarray, Y: np.ndarray, cams: np.ndarray, n_boot: int = N_BOOT,
                    seed: int = SEED) -> dict:
    """Per-class ratio human/YOLO counts and the share it implies, with a camera-bootstrap 95% CI.
    ``H``/``Y`` are [n, 4] vehicle counts over frames where all four classes have a reference."""
    ucam, inv = np.unique(cams, return_inverse=True)
    sH = np.zeros((len(ucam), NV))
    sY = np.zeros((len(ucam), NV))
    np.add.at(sH, inv, H)
    np.add.at(sY, inv, Y)

    def stat(h, y):
        with np.errstate(divide="ignore", invalid="ignore"):
            ratio = np.where(y > 0, h / y, np.nan)
        corr = ratio * y
        share = corr / np.nansum(corr) * 100 if np.nansum(corr) > 0 else np.full(NV, np.nan)
        return ratio, share

    ratio, share = stat(sH.sum(0), sY.sum(0))
    rng = np.random.default_rng(seed)
    br, bs = [], []
    for _ in range(n_boot if len(ucam) else 0):
        i = rng.integers(0, len(ucam), len(ucam))
        r, s = stat(sH[i].sum(0), sY[i].sum(0))
        br.append(r)
        bs.append(s)
    out = {"n_cameras": len(ucam), "n_boot": len(br), "classes": {}}
    def ci(arr, j):
        col = np.array(arr)[:, j] if arr else np.array([np.nan])
        col = col[~np.isnan(col)]
        return [float(np.percentile(col, 2.5)), float(np.percentile(col, 97.5))] if len(col) else None

    for j, c in enumerate(VEHICLES):
        out["classes"][c] = {
            "ratio_human_over_yolo": None if np.isnan(ratio[j]) else float(ratio[j]),
            "ratio_ci95": ci(br, j),
            "share_corrected_pct": None if np.isnan(share[j]) else float(share[j]),
            "share_corrected_ci95": ci(bs, j)}
    return out


# ---- inter-annotator (human-human on shared frames) ---------------------------------------------

def inter_annotator(assignments: list[dict], labels_dir: Path) -> dict:
    by_frame: dict[str, list[str]] = {}
    for a in assignments:
        by_frame.setdefault(a["frame_id"], []).append(a["labeler"])
    pairs = []
    for fid, labs in by_frame.items():
        if len(labs) < 2:
            continue
        ls = [load_label(n, fid, labels_dir) for n in sorted(labs)[:2]]
        if all(lab and lab.get("done") and not lab["unusable"] for lab in ls):
            pairs.append(ls)
    out: dict = {"n_overlap": len(pairs), "count_agreement": None, "classes": {}}
    if pairs:
        eq = []
        for c in CLASSES:
            a = np.array([p[0]["counts"][c] for p in pairs], float)
            b = np.array([p[1]["counts"][c] for p in pairs], float)
            out["classes"][c] = {"exact_agreement": float((a == b).mean()),
                                 "icc2_1": agreement.icc2_1(a, b)}
            if c in VEHICLES:
                eq.append(float((a == b).mean()))
        out["count_agreement"] = float(np.mean(eq))
    return out


# ---- one config -------------------------------------------------------------------------------

def evaluate_config(cand: Candidates, frames: list[dict], avail_all: np.ndarray, H_all: np.ndarray,
                    test_all: np.ndarray, n_boot: int = N_BOOT) -> dict:
    keep = [i for i, f in enumerate(frames) if f["frame_id"] in cand.ok_ids]
    if not keep:
        return {"status": "no_frames"}
    fr = [frames[i] for i in keep]
    ids = [f["frame_id"] for f in fr]
    H, avail, test = H_all[keep], avail_all[keep], test_all[keep]
    band = np.array([f["band"] for f in fr])
    rain = np.array([{True: "rain", False: "dry", None: "unknown"}[f.get("rain")] for f in fr])
    cams = np.array([f["camera_id"] for f in fr])
    tune = ~test

    thr, scores = choose_threshold(cand, [i for i, t in zip(ids, tune, strict=True) if t],
                                   H[tune], avail[tune], day_tune=(band == "day")[tune])
    Y = cand.counts(ids, thr)
    allrows = np.ones(len(fr), bool)
    res: dict = {"status": "ok", "conf_threshold": thr, "n_frames": len(fr),
                 "n_tune": int(tune.sum()), "n_test": int(test.sum()),
                 "tune_objective": {f"{t:.2f}": s for t, s in scores.items()}}

    def block(rows):
        cm = count_metrics(H, Y, avail, rows)
        cm["pass"] = decisions(cm)
        return cm

    res["tune_day"] = block(tune & (band == "day"))
    res["test"] = block(test)
    res["test_day"] = block(test & (band == "day"))
    res["test_by_lighting"] = {b: block(test & (band == b)) for b in BANDS}
    res["test_by_rain"] = {k: block(test & (rain == k)) for k in ("rain", "dry", "unknown")}
    res["full_set_in_sample"] = {"note": "tuned on half of these frames: secondary only",
                                 "all": block(allrows),
                                 "day": block(band == "day"),
                                 "by_lighting": {b: block(band == b) for b in BANDS}}
    res["small_sample_warnings"] = [
        f"{b}: only {res['test_by_lighting'][b]['n_frames']} test frames"
        for b in BANDS if res["test_by_lighting"][b]["n_frames"] < MIN_FRAMES_WARN]
    # Night rule: a class failing in a non-day band has that band excluded for the class.
    res["excluded_bands"] = {c: [b for b in BANDS[1:] if res["test_by_lighting"][b]["n_frames"]
                                 and not res["test_by_lighting"][b]["pass"][c]] for c in VEHICLES}
    # Boxes: TEST-half human box frames (primary); all box frames reported as in-sample.
    boxf = [f for f in fr if f.get("box_sets")]
    is_test = {f["frame_id"]: bool(t) for f, t in zip(fr, test, strict=True)}
    boxf_test = [f for f in boxf if is_test[f["frame_id"]]]

    def box_block(sel):
        out = {"conf_threshold": thr}
        for name, flag in (("blind", True), ("prefilled", False)):
            out[name] = {"all": box_metrics(sel, cand, thr, flag),
                         "by_lighting": {b: box_metrics([f for f in sel if f["band"] == b],
                                                        cand, thr, flag) for b in BANDS}}
        return out

    res["box"] = box_block(boxf_test)
    res["box_full_in_sample"] = {"note": "all box frames incl. the TUNE half: secondary only",
                                 **box_block(boxf)}

    def moto_f1(bb):
        d = bb["blind"]["by_lighting"]["day"]
        return d["classes"]["motorcycle"]["f1"] if d["n_frames"] else None
    f1, f1_in = moto_f1(res["box"]), moto_f1(res["box_full_in_sample"])
    res["motorcycle_f1_day_blind"] = f1
    res["motorcycle_f1_target_met"] = None if f1 is None else bool(f1 >= MOTO_F1_MIN)
    res["motorcycle_f1_day_blind_in_sample"] = f1_in
    # Bias-correction option (report only, never applied).
    vr = test & (band == "day") & avail[:, :NV].all(axis=1)
    res["bias_correction_day_test"] = bias_correction(H[vr, :NV], Y[vr, :NV], cams[vr], n_boot)
    # SELECTION basis: TUNE day frames (config ranking uses only this).
    tp = res["tune_day"]["pass"]
    tm = res["tune_day"]["classes"]["motorcycle"].get("share_bias_pp")
    res["selection"] = {
        "basis": "TUNE half, day frames", "n_day_tune_frames": res["tune_day"]["n_frames"],
        "pass": tp, "n_pass": int(sum(tp.values())),
        "score": int(sum(WEIGHTS[c] for c, v in tp.items() if v)),
        "motorcycle_pass": bool(tp["motorcycle"]),
        "motorcycle_abs_share_bias_pp": None if tm is None else abs(tm)}
    # Pre-registered VERDICT on TEST day frames (confirmation; never used for selection).
    passed = res["test_day"]["pass"]
    res["decision"] = {
        "basis": "TEST half, day frames",
        "rule": f"day frames: |share bias| <= {SHARE_BIAS_MAX_PP} pp and count MAE <= "
                f"{MAE_PCT_MAX}% of mean human count",
        "n_day_test_frames": res["test_day"]["n_frames"],
        "pass": passed, "n_pass": int(sum(passed.values())),
        "score": int(sum(WEIGHTS[c] for c, v in passed.items() if v)),
        "motorcycle_pass": bool(passed["motorcycle"]),
        "motorcycle_abs_share_bias_pp": (
            None if res["test_day"]["classes"]["motorcycle"]["share_bias_pp"] is None
            else abs(res["test_day"]["classes"]["motorcycle"]["share_bias_pp"])),
        "valid_classes": [c for c in VEHICLES if passed[c]]}
    return res


def rank_configs(results: dict[str, dict]) -> list[dict]:
    """Rank on TUNE-half metrics: most weighted passes first (motorcycle x2); tie -> lowest
    |motorcycle share bias| on tune. TEST pass/fail is attached for confirmation only."""
    rows = []
    for name, r in results.items():
        if r.get("status") != "ok":
            rows.append({"config": name, "status": r.get("status", "missing")})
            continue
        d, t = r["selection"], r["decision"]
        rows.append({"config": name, "status": "ok", "score": d["score"], "n_pass": d["n_pass"],
                     "motorcycle_pass": d["motorcycle_pass"], "conf_threshold": r["conf_threshold"],
                     "motorcycle_abs_share_bias_pp": d["motorcycle_abs_share_bias_pp"],
                     "pass": d["pass"],
                     "test_pass": t["pass"], "test_n_pass": t["n_pass"],
                     "test_motorcycle_pass": t["motorcycle_pass"],
                     "test_motorcycle_abs_share_bias_pp": t["motorcycle_abs_share_bias_pp"],
                     "test_note": "not used for selection"})
    ok = sorted((r for r in rows if r["status"] == "ok"),
                key=lambda r: (-r["score"], float("inf") if r["motorcycle_abs_share_bias_pp"] is None
                               else r["motorcycle_abs_share_bias_pp"], r["config"]))
    for i, r in enumerate(ok, 1):
        r["rank"] = i
    return ok + [r for r in rows if r["status"] != "ok"]


def verdict(decision: dict) -> tuple[str, list[str], bool]:
    """(text, valid_classes, selected). Valid = passes the pre-registered rule on TEST day frames."""
    valid = list(decision["valid_classes"])
    fails = [c for c in VEHICLES if c not in valid]
    if not valid:
        return ("no detector meets the pre-registered rule for " + ", ".join(VEHICLES), valid, False)
    if "motorcycle" not in valid:
        return ((f"no detector meets the pre-registered rule for {', '.join(fails)} "
                f"(motorcycle fails); valid only for: {', '.join(valid)}"), valid, True)
    msg = f"selected config meets the pre-registered rule for: {', '.join(valid)} (TEST day frames)"
    if fails:
        msg += f"; no detector meets it for {', '.join(fails)}"
    return msg, valid, True


# ---- outputs ----------------------------------------------------------------------------------

def contract_model_eval(win: dict, name: str, n_ref: int, ia: dict, sources: dict, synthetic: bool,
                        accepted: list[str]) -> dict:
    box = win["box"]["blind"]
    text, valid, selected = verdict(win["decision"])
    by_class = []
    for c in CLASSES:
        b = box["all"]["classes"][c]
        d = win["test_day"]["classes"][c]
        by_class.append({
            "class": c, "precision": b["precision"], "recall": b["recall"], "f1": b["f1"],
            "support": b["support"], "count_mae_pct_day": d["mae_pct"],
            "share_bias_pp_day": d.get("share_bias_pp"),
            "passed": win["decision"]["pass"].get(c),
            "selected": (c in valid) if c in VEHICLES else None})
    by_light = []
    for band in BANDS:
        for c in CLASSES:
            b = box["by_lighting"][band]["classes"][c]
            d = win["test_by_lighting"][band]["classes"][c]
            by_light.append({"lighting": band, "class": c, "precision": b["precision"],
                             "recall": b["recall"], "f1": b["f1"], "count_mae_pct": d["mae_pct"],
                             "share_bias_pp": d.get("share_bias_pp")})
    return {
        "n_frames_labelled": n_ref, "threshold_f1": MOTO_F1_MIN,
        "by_class": by_class, "by_lighting": by_light,
        "inter_annotator": {"n_overlap": ia["n_overlap"], "count_agreement": ia["count_agreement"]},
        "config": name, "conf_threshold": win["conf_threshold"], "reference_source": sources,
        "ai_accepted_classes": accepted, "decision": text, "selected": selected,
        "valid_classes": valid, "decision_detail": win["decision"],
        "selection_basis": "config and threshold chosen on the TUNE half; verdict on the TEST half",
        "motorcycle_f1_day_blind": win["motorcycle_f1_day_blind"], "synthetic": synthetic,
        "note": "Box P/R/F1 from blind human box frames in the TEST half only (small n); count "
                "fields from the TEST half. null = no data. A class is usable only if selected=true.",
    }


def _f(v, nd=2, pct=False):
    if v is None:
        return "n/a"
    return f"{v:.{nd}f}" + ("%" if pct else "")


def md_table(head: list[str], rows: list[list]) -> str:
    out = ["| " + " | ".join(head) + " |", "|" + "|".join("---" for _ in head) + "|"]
    out += ["| " + " | ".join(str(x) for x in r) + " |" for r in rows]
    return "\n".join(out)


def render_report(full: dict, template: Path = TEMPLATE) -> str:
    cfgs = full["configs"]
    rank = full["ranking"]
    win = full["winner"]
    banner = ("> **SYNTHETIC DATA: these numbers come from generated labels and detections and mean "
              "nothing. Do not cite or commit.**\n" if full["synthetic"] else "")
    rank_t = md_table(
        ["TUNE rank", "config", "status", "conf thr", "TUNE score (moto x2)", "TUNE passed",
         "TUNE moto", "TUNE \\|moto bias\\| pp", "TEST passed (not used for selection)", "TEST moto"],
        [[r.get("rank", "-"), r["config"], r["status"], _f(r.get("conf_threshold")),
          r.get("score", "-"), r.get("n_pass", "-"),
          "PASS" if r.get("motorcycle_pass") else ("FAIL" if r["status"] == "ok" else "-"),
          _f(r.get("motorcycle_abs_share_bias_pp")), r.get("test_n_pass", "-"),
          "PASS" if r.get("test_motorcycle_pass") else ("FAIL" if r["status"] == "ok" else "-")]
         for r in rank])

    def class_rows(cm, with_pass=True):
        rows = []
        for c in VEHICLES + ["person", "bicycle"]:
            d = cm["classes"][c]
            rows.append([c, d["n"], _f(d["mean_human"]), _f(d["mean_yolo"]), _f(d["mae"]),
                         _f(d["mae_pct"], 1, True), _f(d["bias"]), _f(d.get("share_human_pct"), 1),
                         _f(d.get("share_yolo_pct"), 1), _f(d.get("share_bias_pp"), 1),
                         ("PASS" if cm["pass"][c] else "FAIL") if with_pass and c in VEHICLES else ""])
        return rows
    head = ["class", "n", "mean human", "mean YOLO", "MAE", "MAE %", "bias", "share human %",
            "share YOLO %", "share bias pp", "rule"]
    sections = []
    for name, r in cfgs.items():
        if r.get("status") != "ok":
            sections.append(f"### {name}\n\nNot scored: {r.get('status', 'missing candidates')}.\n")
            continue
        s = [(f"### {name}  (conf {r['conf_threshold']:.2f}; tune {r['n_tune']}, "
             f"test {r['n_test']} frames)"), "", "**TEST half, day frames (pre-registered decision)**", "",
             md_table(head, class_rows(r["test_day"])), "",
             "**TEST half, all frames**", "", md_table(head, class_rows(r["test"])), ""]
        for b in BANDS:
            cm = r["test_by_lighting"][b]
            s += [(f"**TEST, {b}** ({cm['n_frames']} frames; excluded for: "
                  f"{', '.join(c for c in VEHICLES if b in r['excluded_bands'][c]) or 'none'})"), "",
                  md_table(head, class_rows(cm)), ""]
        for k in ("rain", "dry"):
            cm = r["test_by_rain"][k]
            s += [f"**TEST, {k} (gauge)** ({cm['n_frames']} frames)", "",
                  md_table(head, class_rows(cm)), ""]
        bx = r["box"]
        for g in ("blind", "prefilled"):
            allb = bx[g]["all"]
            s += [f"**Boxes, IoU 0.5, {g}, TEST-half box frames** ({allb['n_frames']} frames)", "",
                  md_table(["class", "precision", "recall", "F1", "TP", "FP", "FN"],
                           [[c, _f(m["precision"]), _f(m["recall"]), _f(m["f1"]), m["tp"], m["fp"],
                             m["fn"]] for c, m in allb["classes"].items()]), ""]
        s += [(f"Motorcycle F1 (day, blind, TEST half): {_f(r['motorcycle_f1_day_blind'])} "
              f"(target {MOTO_F1_MIN}; met: {r['motorcycle_f1_target_met']}). In-sample, all box "
              f"frames: {_f(r['motorcycle_f1_day_blind_in_sample'])}."), ""]
        bc = r["bias_correction_day_test"]
        s += [f"**Bias correction (not applied; day test, {bc['n_cameras']} cameras, camera bootstrap)**",
              "", md_table(["class", "ratio human/YOLO", "95% CI", "corrected share %", "95% CI"],
                           [[c, _f(v["ratio_human_over_yolo"]),
                             "n/a" if v["ratio_ci95"] is None else
                             f"{v['ratio_ci95'][0]:.2f} to {v['ratio_ci95'][1]:.2f}",
                             _f(v["share_corrected_pct"], 1),
                             "n/a" if v["share_corrected_ci95"] is None else
                             f"{v['share_corrected_ci95'][0]:.1f} to {v['share_corrected_ci95'][1]:.1f}"]
                            for c, v in bc["classes"].items()]), ""]
        if r["small_sample_warnings"]:
            s += ["Small samples: " + "; ".join(r["small_sample_warnings"]), ""]
        sections.append("\n".join(s))
    src = full["reference"]
    tmpl = string.Template(Path(template).read_text(encoding="utf-8"))
    return tmpl.substitute(
        synthetic_banner=banner, generated=full["generated"],
        n_ref=src["n_frames"], n_human=src["by_source"]["human"], n_ai=src["by_source"]["ai"],
        accepted=", ".join(full["ai_accepted_classes"]) or "none (human frames only)",
        exclusions=json.dumps({k: v for k, v in src["excluded"].items() if k != "synthetic"}),
        n_tune=full["split"]["n_tune"], n_test=full["split"]["n_test"],
        winner=win["config"] if win else "none", ranking=rank_t,
        winner_decision=((verdict(win["decision"])[0] + " [" + ", ".join(
            f"{c}: {'PASS' if v else 'FAIL'}" for c, v in win["decision"]["pass"].items()) + "]")
            if win else "n/a"),
        agreement=json.dumps(full["inter_annotator"], default=float), per_config="\n".join(sections),
        share_limit=SHARE_BIAS_MAX_PP, mae_limit=MAE_PCT_MAX, moto_f1=MOTO_F1_MIN)


def _json_default(o):
    if isinstance(o, (np.integer,)):
        return int(o)
    if isinstance(o, (np.floating,)):
        return float(o)
    if isinstance(o, (np.bool_,)):
        return bool(o)
    if isinstance(o, datetime):
        return o.isoformat()
    raise TypeError(type(o))


def run(data_root: Path = config.DATA, labels_dir: Path = LABELS_DIR, out: Path = OUT_DIR,
        report: Path | None = REPORT, configs: list[str] | None = None,
        ai_validation: Path = AI_VALIDATION, manifest_path: Path = MANIFEST,
        assignments_path: Path = ASSIGNMENTS, n_boot: int = N_BOOT) -> dict:
    manifest = read_manifest(manifest_path)
    assignments = read_assignments(assignments_path)
    accepted = accepted_ai_classes(ai_validation)
    frames, excl = build_reference(manifest, assignments, labels_dir, accepted)
    synthetic = bool(excl.pop("synthetic"))
    excl["synthetic"] = synthetic
    join_rain(frames, read_rain(data_root))
    H, avail = counts_matrix(frames), availability(frames, accepted)
    test_map = split_manifest(manifest)  # full manifest, before exclusions
    test = np.array([test_map[f["frame_id"]] for f in frames], bool)
    results = {}
    for name in configs or CONFIGS:
        cand = load_candidates(data_root, name)
        results[name] = ({"status": "missing_candidates"} if cand is None or not frames
                         else evaluate_config(cand, frames, avail, H, test, n_boot))
    ranking = rank_configs(results)
    win_name = next((r["config"] for r in ranking if r["status"] == "ok"), None)
    win = results.get(win_name)
    src = {"n_frames": len(frames), "excluded": excl,
           "by_source": {s: sum(f["source"] == s for f in frames) for s in ("human", "ai")}}
    ia = inter_annotator(assignments, labels_dir)
    full = {"generated": datetime.now().isoformat(timespec="seconds"), "synthetic": synthetic,
            "rule": {"share_bias_max_pp": SHARE_BIAS_MAX_PP, "mae_pct_max": MAE_PCT_MAX,
                     "moto_f1_min": MOTO_F1_MIN, "day_band": "lighting_band == day (hour 7..16)",
                     "rain_mm": RAIN_MM, "seed": SEED, "conf_grid": CONF_GRID,
                     "weights": WEIGHTS},
            "ai_accepted_classes": accepted, "reference": src,
            "split": {"n_tune": int((~test).sum()), "n_test": int(test.sum()), "seed": SEED},
            "inter_annotator": ia, "ranking": ranking,
            "winner": ({"config": win_name, "selection": win["selection"], "decision": win["decision"],
                        "valid_classes": win["decision"]["valid_classes"],
                        "selected": verdict(win["decision"])[2]} if win else None),
            "configs": results}
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    (out / "model_eval_full.json").write_text(
        json.dumps(full, indent=1, default=_json_default) + "\n", encoding="utf-8")
    if win:
        contract = contract_model_eval(win, win_name, len(frames), ia, src["by_source"], synthetic,
                                       accepted)
        (out / "model_eval.json").write_text(
            json.dumps(contract, indent=1, default=_json_default) + "\n", encoding="utf-8")
    if report:
        Path(report).write_text(render_report(full), encoding="utf-8")
    return full


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--data-root", type=Path, default=config.DATA,
                    help="folder with silver/eval_candidates (and gold/camera_hourly_rain)")
    ap.add_argument("--labels-dir", type=Path, default=LABELS_DIR)
    ap.add_argument("--ai-validation", type=Path, default=AI_VALIDATION)
    ap.add_argument("--out", type=Path, default=OUT_DIR)
    ap.add_argument("--report", type=Path, default=REPORT)
    ap.add_argument("--configs", nargs="*", default=None)
    ap.add_argument("--demo", type=Path, default=None, metavar="DIR",
                    help="generate SYNTHETIC labels/detections in DIR and score them there "
                         "(never touches the committed outputs)")
    a = ap.parse_args()
    if a.demo:
        from analysis.eval_synthetic import make_synthetic
        make_synthetic(a.demo)
        full = run(a.demo, a.demo / "labels", a.demo / "out", a.demo / "A6_eval_SYNTHETIC.md",
                   a.configs, a.demo / "ai_validation.json")
    else:
        full = run(a.data_root, a.labels_dir, a.out, a.report, a.configs, a.ai_validation)
    print(f"reference frames: {full['reference']['n_frames']} {full['reference']['by_source']}; "
          f"synthetic={full['synthetic']}; accepted AI classes: {full['ai_accepted_classes']}")
    for r in full["ranking"]:
        print(r)
    print("winner:", full["winner"] and full["winner"]["config"])


if __name__ == "__main__":
    main()

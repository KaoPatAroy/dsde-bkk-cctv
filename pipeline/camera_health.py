"""A13 camera health report: which cameras should an operator fix first, and why.

Images only, no human labels. Four checks per camera, then one explainable score:

1. view shift   - each usable daytime frame is compared with the camera's reference view
                  (pixel-wise median of day-1 daytime frames) by the correlation of blurred
                  edge maps (``edge_signature`` / ``edge_ncc``). Sustained low similarity
                  (>= ``SHIFT_MIN_RUN`` consecutive frames) is a view-shift event.
2. frozen       - longest run of frames the A3 gate marked ``frozen`` (identical to the one before).
3. duplicates   - pairs of cameras whose reference views correlate strongly (and their distance).
4. camera clock - OCR of the timestamp burned into the picture vs the file-name time.

Stages are cached so the (slow) OCR and the (medium) frame pass run once:

    python -m pipeline.camera_health --data-root <data> --out data/gold/camera_health.parquet

Reads bronze (inventory, frame_quality) from ``--data-root``; never writes next to the images.
OCR needs the optional dependency group: ``python -m uv sync --group ocr`` (use ``--skip-ocr``
without it). ``--reuse-cache`` is refused (cache rebuilt) if the stored parameters differ.
Imports of OCR libraries are lazy so CI can import this module without the OCR models.
"""

from __future__ import annotations

import argparse
import json
import math
import re
import sys
import time
from concurrent.futures import ProcessPoolExecutor
from datetime import datetime
from pathlib import Path

import cv2
import numpy as np
import polars as pl

from pipeline import config
from pipeline.ingest import decode_bytes

# --------------------------------------------------------------------------------------------
# Parameters (evidence for each is in docs/reports/A3b_camera_health.md)
# --------------------------------------------------------------------------------------------
SIG_W, SIG_H = 176, 144  # all frames are shrunk to this size before comparison
MASK_BOTTOM_FRAC = 0.20  # the on-image text strip is ignored (static text would hide a turn)
DAY_HOURS = (7, 17)  # inclusive hours used for view-shift checks (lit, comparable scenes)
REF_DAY = "2026-08-25"
REF_HOURS = (8, 16)
REF_MIN_FRAMES = 12  # extend the reference window to the next day if day 1 has fewer
REF_MAX_FRAMES = 48
GRID = (4, 4)  # blocks (rows, cols) for the traffic-tolerant similarity
BLOCK_MIN_STD = 0.35  # skip reference blocks flatter than this x the whole-map std
BLOCK_QUANTILE = 0.7  # score = this quantile of the block correlations
SHIFT_NCC = 0.5  # frame similarity to the reference below this = "looks different"
SHIFT_MIN_RUN = 12  # ... for this many consecutive daytime frames (~2 h) = a view-shift event
SHIFT_MAX_GAP_S = 1800  # frames in one run may not be further apart than this (no spanning gaps)
NET_BIN = "30m"  # frames are also compared with what the whole network did in the same bin
NET_OK = 0.88  # bins where the network-median similarity is below this are weather/light dips
BAD_STATUS = {"missing", "blank", "corrupt", "frozen"}
DUP_NCC = 0.80  # reference-view correlation to call two cameras duplicates
DUP_MAX_PHASH = 14  # and perceptual-hash distance (of 64 bits) must also be small
NEAR_M = 100.0  # cameras closer than this are listed in the pairs table
LOOK_NCC = 0.5  # as are pairs with at least this reference-view correlation
CLOCK_FLAG_S = 120  # |offset| above this is reported as a clock problem
CLOCK_MIN_SAMPLES = 3
CLOCK_MAX_MAD_S = 30  # samples that disagree more than this -> OCR not trusted
CLOCK_STRIP = 0.25  # fraction of image height OCR'd (bottom, fallback top)
OCR_PER_DAY = 2
OCR_HOURS = (10, 15)
OCR_GIVE_UP_AFTER = 6  # samples without any readable time -> "no overlay"
EXPECTED_YEAR = 2026
YEAR_OCR_TOLERANCE = 5  # years within this of 2026 are treated as OCR digit confusion
SLOT_MINUTES = config.SLOT_MINUTES

# Only ":" (or the OCR look-alike ";") separates a time. "." is NOT accepted: dates such as
# "10.08.26" must not be read as 10:08:26. A match must not run into a further digit.
_TIME_RE = re.compile(r"(\d{2})\s?[:;]\s?(\d{2})\s?[:;]\s?(\d{2})(?!\d)")
_YEAR_RE = re.compile(r"(?<!\d)(19\d\d|20\d\d)(?!\d)")


# --------------------------------------------------------------------------------------------
# 1. view shift
# --------------------------------------------------------------------------------------------
def to_signature_gray(img: np.ndarray) -> np.ndarray:
    """BGR/gray image -> float32 gray at the common comparison size."""
    gray = img if img.ndim == 2 else cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    return cv2.resize(gray, (SIG_W, SIG_H), interpolation=cv2.INTER_AREA).astype(np.float32)


def edge_map(gray: np.ndarray) -> np.ndarray:
    """Blurred gradient-magnitude map of the scene (bottom text strip removed).

    Gradients ignore overall brightness; the second blur tolerates a pixel or two of wind jitter.
    """
    g = cv2.GaussianBlur(gray, (0, 0), 1.5)
    gx = cv2.Sobel(g, cv2.CV_32F, 1, 0)
    gy = cv2.Sobel(g, cv2.CV_32F, 0, 1)
    mag = cv2.GaussianBlur(cv2.magnitude(gx, gy), (0, 0), 2.0)
    return mag[: int(mag.shape[0] * (1 - MASK_BOTTOM_FRAC))]


def edge_signature(gray: np.ndarray) -> np.ndarray:
    """``edge_map`` made zero-mean and unit-norm so a dot product is the correlation."""
    mag = edge_map(gray)
    mag = mag - mag.mean()
    n = float(np.linalg.norm(mag))
    return mag / n if n > 1e-6 else np.zeros_like(mag)


def edge_ncc(a: np.ndarray, b: np.ndarray) -> float:
    """Correlation of two ``edge_signature`` maps (1 = same structure, ~0 = unrelated)."""
    return float((a * b).sum())


def block_similarity(ref_map: np.ndarray, frame_map: np.ndarray) -> float:
    """Traffic-tolerant similarity of a frame to the reference, from two ``edge_map`` arrays.

    The map is cut into ``GRID`` blocks; each block with real structure in the reference gets a
    correlation. Vehicles spoil some blocks but not the fixed background (buildings, poles, lane
    paint, road edge), so the score is a high quantile of the block correlations. A turned or
    zoomed camera spoils all blocks.
    """
    gy, gx = GRID
    h, w = ref_map.shape
    ys, xs = np.linspace(0, h, gy + 1).astype(int), np.linspace(0, w, gx + 1).astype(int)
    ref_std = float(ref_map.std())
    vals = []
    for i in range(gy):
        for j in range(gx):
            r = ref_map[ys[i] : ys[i + 1], xs[j] : xs[j + 1]]
            f = frame_map[ys[i] : ys[i + 1], xs[j] : xs[j + 1]]
            if r.std() < BLOCK_MIN_STD * ref_std or f.std() < 1e-6:
                continue
            vals.append(float(np.corrcoef(r.ravel(), f.ravel())[0, 1]))
    return float(np.quantile(vals, BLOCK_QUANTILE)) if vals else 0.0


def reference_gray(grays: list[np.ndarray]) -> np.ndarray:
    """Pixel-wise median: moving vehicles drop out, fixed scene stays."""
    return np.median(np.stack(grays), axis=0).astype(np.float32)


def phase_shift(ref_gray: np.ndarray, gray: np.ndarray) -> tuple[float, float]:
    """Global translation (dx, dy in signature pixels) of ``gray`` relative to ``ref_gray``."""
    win = cv2.createHanningWindow((ref_gray.shape[1], ref_gray.shape[0]), cv2.CV_32F)
    (dx, dy), _ = cv2.phaseCorrelate(ref_gray, gray, win)
    return float(dx), float(dy)


def find_runs(flags: list[bool] | np.ndarray, min_len: int) -> list[tuple[int, int]]:
    """Inclusive (start, end) index pairs of runs of True with length >= min_len."""
    runs, start = [], None
    for i, f in enumerate(list(flags) + [False]):
        if f and start is None:
            start = i
        elif not f and start is not None:
            if i - start >= min_len:
                runs.append((start, i - 1))
            start = None
    return runs


def shift_events(
    ts: list[datetime], ncc: list[float], thr: float = SHIFT_NCC, min_run: int = SHIFT_MIN_RUN,
    max_gap_s: float = SHIFT_MAX_GAP_S,
) -> list[dict]:
    """View-shift events from a time-ordered series of reference similarities.

    A run is consecutive low frames whose neighbours are at most ``max_gap_s`` apart, so it
    cannot bridge dropped bins, outages, nights or days.
    """
    n = len(ncc)
    runs, start = [], None
    for i in range(n):
        if ncc[i] < thr:
            if start is None:
                start = i
            elif (ts[i] - ts[i - 1]).total_seconds() > max_gap_s:
                runs.append((start, i - 1))
                start = i
        elif start is not None:
            runs.append((start, i - 1))
            start = None
    if start is not None:
        runs.append((start, n - 1))
    return [
        {"start": ts[s], "end": ts[e], "n_frames": e - s + 1, "i0": s, "i1": e,
         "median_ncc": float(np.median(ncc[s : e + 1])), "persists": e == n - 1}
        for s, e in runs if e - s + 1 >= min_run
    ]


def add_network_baseline(scores: pl.DataFrame) -> pl.DataFrame:
    """Add ``net`` = median similarity of ALL cameras in the same 30-min bin.

    Low similarity coincides with rainy / dusk hours on many cameras at once (cause not
    tested); a turned camera would be a one-camera event. Frames in bins with ``net`` < NET_OK are not used for shift events.
    """
    s = scores.with_columns(pl.col("ts").dt.truncate(NET_BIN).alias("bin"))
    net = s.group_by("bin").agg(pl.col("ncc").median().alias("net"), pl.len().alias("n_cams"))
    return s.join(net, on="bin", how="left")


def camera_shift_events(g: pl.DataFrame, min_run: int = SHIFT_MIN_RUN) -> list[dict]:
    """View-shift events of one camera from its (ts-sorted) scored frames incl. ``net``."""
    g = g.filter((pl.col("net") >= NET_OK) | (pl.col("n_cams") < 20)).sort("ts")
    if g.height == 0:
        return []
    ev = shift_events(g["ts"].to_list(), g["ncc"].to_list(), SHIFT_NCC, min_run)
    paths, dx, dy = g["path"].to_list(), g["dx"].to_list(), g["dy"].to_list()
    for e in ev:
        mid = (e["i0"] + e["i1"]) // 2
        e.update(example_path=paths[mid], dx=float(np.median(dx[e["i0"]: e["i1"] + 1])),
                 dy=float(np.median(dy[e["i0"]: e["i1"] + 1])))
    return ev


def _is_day(ts: datetime) -> bool:
    return DAY_HOURS[0] <= ts.hour <= DAY_HOURS[1]


def _frames_task(args: tuple[str, list[tuple[str, datetime]], str]) -> dict:
    """One camera: reference view + similarity of every usable daytime frame to it."""
    cam, items, root = args
    root_p = Path(root)

    def load(rel: str) -> np.ndarray | None:
        try:
            img, *_ = decode_bytes((root_p / rel).read_bytes())
        except OSError:
            return None
        return None if img is None else to_signature_gray(img)

    day = [(p, t) for p, t in items if _is_day(t)]
    ref_items: list[tuple[str, datetime]] = []
    for d in sorted({t.date() for _, t in day}):
        ref_items += [
            (p, t) for p, t in day if t.date() == d and REF_HOURS[0] <= t.hour <= REF_HOURS[1]
        ]
        if len(ref_items) >= REF_MIN_FRAMES or str(d) > REF_DAY:
            break
    if len(ref_items) > REF_MAX_FRAMES:
        idx = np.linspace(0, len(ref_items) - 1, REF_MAX_FRAMES).astype(int)
        ref_items = [ref_items[i] for i in idx]
    grays = [g for g in (load(p) for p, _ in ref_items) if g is not None]
    out: dict = {"camera_id": cam, "ref_n": len(grays), "rows": [], "ref": None}
    if len(grays) < 3:
        return out
    ref = reference_gray(grays)
    ref_map = edge_map(ref)
    out["ref"] = ref
    for p, t in day:
        g = load(p)
        if g is None:
            continue
        dx, dy = phase_shift(ref, g)
        out["rows"].append(
            {"camera_id": cam, "path": p, "ts": t, "ncc": block_similarity(ref_map, edge_map(g)),
             "dx": dx, "dy": dy}
        )
    return out


def _low_priority() -> None:
    """Worker initializer: keep the user's machine responsive (below-normal priority)."""
    try:
        if sys.platform == "win32":
            import ctypes

            ctypes.windll.kernel32.SetPriorityClass(
                ctypes.windll.kernel32.GetCurrentProcess(), 0x00004000)  # BELOW_NORMAL
        else:
            import os

            os.nice(10)
    except (OSError, AttributeError):  # priority is a courtesy, never fatal
        return


def usable_frames(fq: pl.DataFrame) -> pl.DataFrame:
    return fq.filter(~pl.col("is_missing") & ~pl.col("status").is_in(BAD_STATUS))


def run_frames(fq: pl.DataFrame, root: Path, workers: int) -> tuple[pl.DataFrame, dict, dict]:
    """Per-frame reference similarity for all cameras. Returns (scores, refs, ref_counts)."""
    uf = usable_frames(fq).sort(["camera_id", "ts"])
    tasks = [
        (cam, list(zip(g["path"].to_list(), g["ts"].to_list(), strict=True)), str(root))
        for (cam,), g in uf.group_by("camera_id", maintain_order=True)
    ]
    rows, refs, counts = [], {}, {}
    with ProcessPoolExecutor(workers, initializer=_low_priority) as ex:
        for r in ex.map(_frames_task, tasks):
            rows += r["rows"]
            counts[r["camera_id"]] = r["ref_n"]
            if r["ref"] is not None:
                refs[r["camera_id"]] = r["ref"]
    schema = {"camera_id": pl.String, "path": pl.String, "ts": pl.Datetime("us"),
              "ncc": pl.Float64, "dx": pl.Float64, "dy": pl.Float64}
    return pl.DataFrame(rows, schema=schema), refs, counts


# --------------------------------------------------------------------------------------------
# 2. frozen streaks
# --------------------------------------------------------------------------------------------
def frozen_stats(status: list[str], ts: list[datetime]) -> dict:
    """Longest run of consecutive ``frozen`` slots and total frozen count for one camera.

    ``longest_frozen_hours`` is OBSERVED time = slots x 10 min (a run of N frozen slots means
    N+1 identical frames). ``longest_frozen_wall_hours`` is first-to-last timestamp and can be
    longer because nothing is captured between 21 h and 06 h.
    """
    longest, wall = 0, 0.0
    for s, e in find_runs([x == "frozen" for x in status], 1):
        n = e - s + 1
        if n > longest:
            t0 = ts[s - 1] if s > 0 else ts[s]
            longest, wall = n, (ts[e] - t0).total_seconds() / 3600
    return {"n_frozen": sum(x == "frozen" for x in status), "longest_frozen_frames": longest,
            "longest_frozen_hours": round(longest * SLOT_MINUTES / 60, 2),
            "longest_frozen_wall_hours": round(wall, 2)}


# --------------------------------------------------------------------------------------------
# 3. duplicate views
# --------------------------------------------------------------------------------------------
def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = (math.sin((p2 - p1) / 2) ** 2
         + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lon2 - lon1) / 2) ** 2)
    return 2 * r * math.asin(math.sqrt(a))


def _phash_bits(gray: np.ndarray) -> np.ndarray:
    small = cv2.resize(gray, (32, 32), interpolation=cv2.INTER_AREA)
    dct = cv2.dct(small)[:8, :8]
    return (dct > np.median(dct[1:].ravel())).ravel()


def candidate_pairs(
    refs: dict[str, np.ndarray],
    coords: dict[str, tuple[float, float]] | None = None,
    ncc_thr: float = DUP_NCC,
    phash_thr: int = DUP_MAX_PHASH,
    near_m: float = NEAR_M,
    look_ncc: float = LOOK_NCC,
) -> list[dict]:
    """Pairs worth a look: similar reference views or cameras close together.

    ``is_duplicate`` = edge correlation >= ``ncc_thr`` AND pHash distance <= ``phash_thr``
    (the same picture). Pairs that are only close (<= ``near_m`` m) or moderately similar
    (>= ``look_ncc``) are listed with ``is_duplicate`` False, e.g. two views of one junction.
    """
    ids = sorted(refs)
    sigs = {c: edge_signature(refs[c]) for c in ids}
    bits = {c: _phash_bits(refs[c]) for c in ids}
    pairs = []
    for i, a in enumerate(ids):
        for b in ids[i + 1 :]:
            ncc = edge_ncc(sigs[a], sigs[b])
            ham = int((bits[a] != bits[b]).sum())
            d = None
            if coords and a in coords and b in coords:
                d = round(haversine_m(*coords[a], *coords[b]), 1)
            dup = ncc >= ncc_thr and ham <= phash_thr
            if dup or ncc >= look_ncc or (d is not None and d <= near_m):
                pairs.append({"a": a, "b": b, "ncc": round(ncc, 3), "phash_dist": ham,
                              "distance_m": d, "is_duplicate": dup})
    return pairs


# --------------------------------------------------------------------------------------------
# 4. camera clock (OCR)
# --------------------------------------------------------------------------------------------
def parse_overlay(texts: list[str]) -> tuple[int | None, int | None]:
    """(seconds since midnight, year) read from OCR text pieces; None where not readable."""
    joined = " ".join(texts)
    sod = None
    for h, m, s in _TIME_RE.findall(joined):
        if int(h) < 24 and int(m) < 60 and int(s) < 60:
            sod = int(h) * 3600 + int(m) * 60 + int(s)
            break
    ym = _YEAR_RE.search(_TIME_RE.sub(" ", joined))
    return sod, int(ym.group(1)) if ym else None


def clock_offset_s(overlay_sod: int, file_ts: datetime) -> int:
    """overlay time - file-name time, wrapped to (-12h, 12h]."""
    d = overlay_sod - (file_ts.hour * 3600 + file_ts.minute * 60 + file_ts.second)
    return (d + 43200) % 86400 - 43200


def clock_summary(samples: list[dict], n_text: int = 0) -> dict:
    """Per-camera clock result from OCR samples [{offset_s, year}] (empty list = no overlay).

    ``n_text`` = frames where OCR saw text-like content. Statuses: ok |
    no_overlay (no readable time and no text seen) |
    unreadable (text seen but < 3 readable times) |
    inconsistent (readable but the samples disagree by > CLOCK_MAX_MAD_S, so no offset is given).
    """
    empty = {"clock_offset_s": None, "clock_mad_s": None, "clock_year": None,
             "clock_year_obs": None}
    if len(samples) < CLOCK_MIN_SAMPLES:
        status = "unreadable" if (samples or n_text >= 2) else "no_overlay"
        return {"clock_status": status, "clock_n": len(samples), **empty}
    off = np.array([s["offset_s"] for s in samples], dtype=float)
    med = float(np.median(off))
    mad = float(np.median(np.abs(off - med)))
    if mad > CLOCK_MAX_MAD_S:
        return {"clock_status": "inconsistent", "clock_n": len(samples), **empty,
                "clock_mad_s": mad}
    years = [s["year"] for s in samples if s["year"]]
    obs = max(set(years), key=years.count) if years else None
    # scored only if most readable samples agree (a 3-vote reading out of 13 is just noise)
    # ... and only if far from 2026: the small font makes OCR read 2026 as 2023 or 2028 (cam 395)
    far = obs is not None and abs(obs - EXPECTED_YEAR) > YEAR_OCR_TOLERANCE
    year = obs if far and years.count(obs) > len(samples) / 2 else None
    return {"clock_status": "ok", "clock_offset_s": med, "clock_mad_s": mad,
            "clock_n": len(samples), "clock_year": year, "clock_year_obs": obs}


def summarize_clock_log(log: pl.DataFrame, cameras: list[str]) -> pl.DataFrame:
    """Per-camera clock table from the OCR sample log. Re-parses the stored text, so a parser
    change needs no new OCR run."""
    rows = []
    for cam in cameras:
        samples, n_text = [], 0
        for r in log.filter(pl.col("camera_id") == cam).to_dicts():
            text = r["text"] or ""
            n_text += sum(c.isalnum() for c in text) >= 8
            sod, year = parse_overlay(text.split(" | "))
            if sod is not None:
                samples.append({"offset_s": clock_offset_s(sod, r["ts"]), "year": year})
        rows.append({"camera_id": cam, **clock_summary(samples, n_text)})
    return pl.DataFrame(rows)


def _make_ocr():
    from rapidocr_onnxruntime import RapidOCR  # lazy: CI has no OCR models

    return RapidOCR(det_intra_op_num_threads=1, cls_intra_op_num_threads=1,
                    rec_intra_op_num_threads=1)


def _read_strip(ocr, img: np.ndarray, top: bool, enhance: bool = False) -> list[str]:
    h = img.shape[0]
    strip = img[: int(h * CLOCK_STRIP)] if top else img[int(h * (1 - CLOCK_STRIP)) :]
    if enhance:  # second pass for faint / small text: grey + local contrast + 4x
        g = cv2.cvtColor(strip, cv2.COLOR_BGR2GRAY)
        g = cv2.createCLAHE(clipLimit=3.0, tileGridSize=(4, 4)).apply(g)
        strip = cv2.cvtColor(cv2.resize(g, None, fx=4, fy=4, interpolation=cv2.INTER_CUBIC),
                             cv2.COLOR_GRAY2BGR)
    else:
        strip = cv2.resize(strip, None, fx=3, fy=3, interpolation=cv2.INTER_CUBIC)
    res, _ = ocr(strip)
    return [r[1] for r in res] if res else []


def pick_ocr_frames(df: pl.DataFrame) -> list[tuple[str, datetime]]:
    """~2 frames per day near 10h and 15h (daylight, text legible)."""
    out = []
    for d, g in df.group_by(pl.col("ts").dt.date(), maintain_order=True):
        for hr in range(OCR_PER_DAY):
            target = OCR_HOURS[hr % len(OCR_HOURS)] * 3600
            sod = (g["ts"].dt.hour().cast(pl.Int64) * 3600
                   + g["ts"].dt.minute().cast(pl.Int64) * 60
                   + g["ts"].dt.second().cast(pl.Int64)).to_numpy()
            if len(sod) == 0:
                continue
            i = int(np.argmin(np.abs(sod - target)))
            out.append((g["path"][i], g["ts"][i]))
    return out


def _ocr_task(args: tuple) -> tuple[list[dict], list[dict]]:
    cam, items, root, enhance = args
    ocr = _make_ocr()
    samples, log, top_mode = [], [], False
    for k, (rel, t) in enumerate(items):
        if k >= OCR_GIVE_UP_AFTER and not samples:
            break
        try:
            img, *_ = decode_bytes((Path(root) / rel).read_bytes())
        except OSError:
            continue  # one unreadable file must not kill the pass
        if img is None:
            continue
        texts = _read_strip(ocr, img, top=top_mode, enhance=enhance)
        sod, year = parse_overlay(texts)
        if sod is None and not top_mode and k == 1 and not samples:
            top_mode = True  # fallback: maybe the overlay is at the top
            texts = _read_strip(ocr, img, top=True, enhance=enhance)
            sod, year = parse_overlay(texts)
            if sod is None:
                top_mode = False
        log.append({"camera_id": cam, "path": rel, "ts": t, "text": " | ".join(texts),
                    "overlay_sod": sod, "year": year,
                    "offset_s": None if sod is None else clock_offset_s(sod, t)})
        if sod is not None:
            samples.append({"offset_s": clock_offset_s(sod, t), "year": year})
    return samples, log


def run_clock(
    fq: pl.DataFrame, root: Path, workers: int, cameras: list[str] | None = None,
    enhance: bool = False,
) -> pl.DataFrame:
    """OCR sample log (one row per OCR'd frame) for ``cameras`` (default all)."""
    uf = usable_frames(fq).filter(pl.col("status") == "ok").sort(["camera_id", "ts"])
    tasks = [(cam, pick_ocr_frames(g), str(root), enhance)
             for (cam,), g in uf.group_by("camera_id", maintain_order=True)
             if cameras is None or cam in cameras]
    logs = []
    with ProcessPoolExecutor(workers, initializer=_low_priority) as ex:
        for _samples, log in ex.map(_ocr_task, tasks):
            logs += log
    log_schema = {"camera_id": pl.String, "path": pl.String, "ts": pl.Datetime("us"),
                  "text": pl.String, "overlay_sod": pl.Int64, "year": pl.Int64,
                  "offset_s": pl.Int64}
    return pl.DataFrame(logs, schema=log_schema)


# --------------------------------------------------------------------------------------------
# score + assembly
# --------------------------------------------------------------------------------------------
# Score = 100 minus penalties, floored at 0; EVERY penalty adds one reason string.
#   view shift        persists to end of week -30 | any event but not persisting -15
#                     (+10 more if > 20 % of daytime frames are shifted)
#   frozen            -min(25, 250 x share of slots frozen)  (one term; long runs are in the text)
#   duplicate view    -10 (the pair is reported for both cameras)
#   clock             |offset| > 120 s -10 | clock year != 2026 (majority of samples) -15
#   unusable          -min(20, 40 x share of slots missing/blank/corrupt)
def health_score(r: dict) -> tuple[int, list[str]]:
    score, why = 100.0, []
    if r["n_shift_events"] > 0:
        if r["shift_persists"]:
            score -= 30
            why.append(f"view changed and never returned (since {r['first_shift_start']:%d %b %H:%M})")
        else:
            score -= 15
            why.append(f"view shifted {r['n_shift_events']}x (first {r['first_shift_start']:%d %b %H:%M})")
        if r["shift_frac"] > 0.20:
            score -= 10
            why.append(f"{r['shift_frac']:.0%} of daytime frames differ from the reference view")
    if r["frozen_share"] > 0:
        score -= min(25.0, 250 * r["frozen_share"])
        why.append(f"frozen {r['frozen_share']:.1%} of slots ({r['n_frozen']} slots); longest run "
                   f"{r['longest_frozen_frames']} slots = {r['longest_frozen_hours']:.1f} h observed")
    if r["duplicate_of"]:
        score -= 10
        why.append(f"same view as camera {r['duplicate_of']}")
    if r["clock_offset_s"] is not None and abs(r["clock_offset_s"]) > CLOCK_FLAG_S:
        score -= 10
        why.append(f"clock off by {r['clock_offset_s']:+.0f} s")
    if r["clock_year"] and r["clock_year"] != EXPECTED_YEAR:
        score -= 15
        why.append(f"clock shows year {r['clock_year']}")
    if r["unusable_share"] > 0:
        score -= min(20.0, 40 * r["unusable_share"])
        why.append(f"{r['unusable_share']:.1%} of slots missing/blank/corrupt")
    return max(0, round(score)), why


def assemble(
    fq: pl.DataFrame, scores: pl.DataFrame, ref_counts: dict,
    dup: list[dict], clock: pl.DataFrame | None, cameras: pl.DataFrame,
) -> pl.DataFrame:
    dup_of: dict[str, list[str]] = {}
    for p in dup:
        dup_of.setdefault(p["a"], []).append(p["b"])
        dup_of.setdefault(p["b"], []).append(p["a"])
    clock_by = {r["camera_id"]: r for r in clock.to_dicts()} if clock is not None else {}
    rows = []
    for (cam,), g in fq.sort(["camera_id", "ts"]).group_by("camera_id", maintain_order=True):
        st, ts = g["status"].to_list(), g["ts"].to_list()
        n = len(g)
        fz = frozen_stats(st, ts)
        s = scores.filter(pl.col("camera_id") == cam).sort("ts")
        ev = camera_shift_events(s)
        n_shifted = sum(e["n_frames"] for e in ev)
        unusable = sum(x in ("missing", "blank", "corrupt") for x in st)
        c = clock_by.get(cam, {})
        row = {
            "camera_id": cam,
            "n_slots": n,
            "unusable_share": unusable / n,
            "n_frozen": fz["n_frozen"],
            "frozen_share": fz["n_frozen"] / n,
            "longest_frozen_frames": fz["longest_frozen_frames"],
            "longest_frozen_hours": fz["longest_frozen_hours"],
            "longest_frozen_wall_hours": fz["longest_frozen_wall_hours"],
            "ref_frames": ref_counts.get(cam, 0),
            "n_daytime_scored": len(s),
            "median_ncc": float(s["ncc"].median()) if len(s) else None,
            "n_shift_events": len(ev),
            "shift_frac": n_shifted / len(s) if len(s) else 0.0,
            "shift_persists": bool(ev and ev[-1]["persists"]),
            "first_shift_start": ev[0]["start"] if ev else None,
            "first_shift_end": ev[0]["end"] if ev else None,
            "longest_shift_frames": max((e["n_frames"] for e in ev), default=0),
            "shift_example_path": ev[0]["example_path"] if ev else None,
            "shift_dx_dy": f"{ev[0]['dx']:+.1f},{ev[0]['dy']:+.1f}" if ev else None,
            "shift_events": "; ".join(
                f"{e['start']:%Y-%m-%d %H:%M}->{e['end']:%Y-%m-%d %H:%M} ({e['n_frames']} frames)"
                for e in ev
            ),
            "duplicate_of": ",".join(sorted(dup_of.get(cam, []))) or None,
            "clock_status": c.get("clock_status", "not_run"),
            "clock_offset_s": c.get("clock_offset_s"),
            "clock_mad_s": c.get("clock_mad_s"),
            "clock_n": c.get("clock_n"),
            "clock_year": c.get("clock_year"),
            "clock_year_obs": c.get("clock_year_obs"),
        }
        row["health_score"], row["reasons"] = health_score(row)
        row["score"] = row["health_score"] / 100  # contract: 0-1, 1 = healthy
        rows.append(row)
    df = pl.DataFrame(rows, infer_schema_length=None)
    df = df.with_columns(pl.col("reasons").cast(pl.List(pl.String)))
    df = df.join(cameras.select("camera_id", "location", "latitude", "longitude"),
                 on="camera_id", how="left")
    return df.sort(["health_score", "camera_id"])


def load_cameras() -> pl.DataFrame:
    return pl.read_csv(config.CAMERA_CSV, schema_overrides={"camera_id": pl.String}).select(
        "camera_id", "location", "latitude", "longitude")


def cache_params(data_root: Path, n_slots: int) -> dict:
    """Everything the cached frame scores / references depend on; compared on --reuse-cache."""
    return {"sig": [SIG_W, SIG_H], "mask_bottom": MASK_BOTTOM_FRAC, "day_hours": list(DAY_HOURS),
            "ref": [REF_DAY, list(REF_HOURS), REF_MIN_FRAMES, REF_MAX_FRAMES],
            "grid": list(GRID), "block": [BLOCK_MIN_STD, BLOCK_QUANTILE],
            "ocr": [CLOCK_STRIP, OCR_PER_DAY, list(OCR_HOURS), OCR_GIVE_UP_AFTER],
            "data_root": str(Path(data_root).resolve()), "n_slots": n_slots,
            "images_dir": str(config.IMAGES_DIR)}


def run(data_root: Path, out: Path, cache: Path, workers: int = 4, skip_ocr: bool = False,
        reuse: bool = False, retry_unread: bool = False) -> pl.DataFrame:
    root = config.IMAGES_DIR
    fq = pl.read_parquet(data_root / "bronze" / "frame_quality.parquet")
    cache.mkdir(parents=True, exist_ok=True)
    t0 = time.time()
    sc_p, ref_p, clk_p, log_p = (cache / n for n in
                                 ("view_scores.parquet", "reference_views.npz",
                                  "clock_summary.parquet", "clock_samples.parquet"))
    meta_p = cache / "params.json"
    meta = cache_params(data_root, fq.height)
    if reuse and not (meta_p.exists() and json.loads(meta_p.read_text()) == meta):
        print("cache params differ from the current ones (or missing): rebuilding", flush=True)
        reuse = False
    meta_p.write_text(json.dumps(meta, indent=1, sort_keys=True))
    if reuse and sc_p.exists() and ref_p.exists():
        scores = pl.read_parquet(sc_p)
        z = np.load(ref_p)
        refs = {k: z[k] for k in z.files}
        ref_counts = {k: 0 for k in refs}
        if (cache / "ref_counts.parquet").exists():
            rc = pl.read_parquet(cache / "ref_counts.parquet")
            ref_counts = dict(zip(rc["camera_id"], rc["ref_n"], strict=True))
    else:
        scores, refs, ref_counts = run_frames(fq, root, workers)
        scores.write_parquet(sc_p)
        np.savez_compressed(ref_p, **refs)
        pl.DataFrame({"camera_id": list(ref_counts), "ref_n": list(ref_counts.values())}
                     ).write_parquet(cache / "ref_counts.parquet")
    print(f"frames stage done {time.time() - t0:.0f}s", flush=True)
    cams = load_cameras()
    coords = {r["camera_id"]: (r["latitude"], r["longitude"]) for r in cams.to_dicts()}
    pairs = candidate_pairs(refs, coords)
    dup = [p for p in pairs if p["is_duplicate"]]
    clock = None
    if not skip_ocr:
        all_cams = sorted(fq["camera_id"].unique())
        if reuse and log_p.exists():
            log = pl.read_parquet(log_p)
        else:
            log = run_clock(fq, root, workers)
            log.write_parquet(log_p)
        clock = summarize_clock_log(log, all_cams)
        if retry_unread:  # second OCR pass (contrast-enhanced) on cameras without a clock yet
            todo = clock.filter(pl.col("clock_status").is_in(["no_overlay", "unreadable"]))
            extra = run_clock(fq, root, workers, todo["camera_id"].to_list(), enhance=True)
            log = pl.concat([log, extra])
            log.write_parquet(log_p)
            clock = summarize_clock_log(log, all_cams)
        clock.write_parquet(clk_p)
    print(f"clock stage done {time.time() - t0:.0f}s", flush=True)
    df = assemble(fq, add_network_baseline(scores), ref_counts, dup, clock, cams)
    out.parent.mkdir(parents=True, exist_ok=True)
    df.write_parquet(out)
    pl.DataFrame(pairs, schema={"a": pl.String, "b": pl.String, "ncc": pl.Float64,
                                "phash_dist": pl.Int64, "distance_m": pl.Float64,
                                "is_duplicate": pl.Boolean}
                 ).sort("ncc", descending=True).write_parquet(
        out.with_name(out.stem + "_pairs.parquet"))
    print(f"wrote {out} ({df.height} cameras, {len(dup)} duplicate pairs) "
          f"in {time.time() - t0:.0f}s")
    return df


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--data-root", type=Path, default=config.DATA)
    ap.add_argument("--out", type=Path, default=config.GOLD / "camera_health.parquet")
    ap.add_argument("--cache", type=Path, default=config.DATA / "cache" / "camera_health")
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--skip-ocr", action="store_true")
    ap.add_argument("--reuse-cache", action="store_true")
    ap.add_argument("--retry-unread", action="store_true",
                    help="second, contrast-enhanced OCR pass on cameras without a readable clock")
    a = ap.parse_args(argv)
    run(a.data_root, a.out, a.cache, min(a.workers, 4), a.skip_ocr, a.reuse_cache,
        retry_unread=a.retry_unread)


if __name__ == "__main__":
    sys.exit(main())

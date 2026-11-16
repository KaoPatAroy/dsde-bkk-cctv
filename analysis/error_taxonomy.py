"""A16 (issue #71): which human-boxed motorcycles does the AI miss, and how do they differ from the found ones?

Plan fixed on 16 Nov 2026 before running (see the issue and docs/reports/A10_error_taxonomy.md).
Data: Kao's box frames (labeling/labels/kao, frames that carry boxes) vs yolo26m-640 at conf 0.25, boxes clipped
to the frame. Matching is greedy IoU >= 0.5 within class (mirrors ``analysis.eval_detector.match_greedy``).
A human motorcycle box is "found" if it matches an AI motorcycle box, "found as another class" if it only
matches an AI box of another class, otherwise "missed". Found rates carry camera-cluster bootstrap 95% CIs
(cameras are resampled, 4000 draws, seed 20261116). Exploratory, descriptive, not a population estimate.

    python -m analysis.error_taxonomy [--out-root DIR]

Reads data/images from the normal locations (env CCTV_DATA_DIR / CCTV_IMAGES_DIR); writes under --out-root
(default: this repo checkout).
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import polars as pl
from PIL import Image, ImageDraw

from analysis.eval_detector import IOU_MATCH, iou_xyxy
from labeling.common import CLASSES, LABELS_DIR, read_manifest
from labeling.sample import lighting_band
from pipeline import config
from pipeline.boxes import clip_to_frame, load_inventory

CONF = 0.25
OCC_IOU = 0.1
N_BOOT, SEED = 4000, 20261116
MODEL = "yolo26m-640"
REPO = Path(__file__).resolve().parents[1]
BANDS = ["day", "dusk", "night", "dawn"]
POS = ["top", "middle", "bottom"]
SIZE = ["small", "medium", "large"]
SURFACE, INK, INK2 = "#fcfcfb", "#0b0b0b", "#52514e"
FOUND_C, MISS_C = "#2a78d6", "#eb6834"


def match_flags(gt: list[tuple], dets: list[tuple], thr: float = IOU_MATCH) -> list[bool]:
    """Same greedy rule as ``eval_detector.match_greedy`` (one class, one frame; detections by descending
    confidence each take the unmatched GT with the highest IoU >= thr) but returns, per GT box,
    whether it was matched. ``sum(flags)`` equals match_greedy's tp."""
    used: set[int] = set()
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
    return [i in used for i in range(len(gt))]


def _clip(b: tuple, w: float, h: float) -> tuple:
    return (max(0.0, b[0]), max(0.0, b[1]), min(float(w), b[2]), min(float(h), b[3]))


def load_frames(data_root: Path = config.DATA, labels_dir: Path = LABELS_DIR) -> list[dict]:
    """Box frames (done, usable, at least one box) with human boxes and AI boxes (conf >= CONF, clipped)."""
    man = {r["frame_id"]: r for r in read_manifest()}
    det = pl.read_parquet(Path(data_root) / "silver" / "eval_candidates" / f"{MODEL}.parquet").filter(
        pl.col("conf") >= CONF)
    det = clip_to_frame(det, load_inventory(data_root))
    by_path: dict[str, list[tuple]] = {}
    for p, c, cf, x1, y1, x2, y2 in det.select("path", "class_name", "conf", "x1", "y1", "x2", "y2").iter_rows():
        by_path.setdefault(p, []).append((c, float(x1), float(y1), float(x2), float(y2), float(cf)))
    frames = []
    for p in sorted((Path(labels_dir) / "kao").glob("*.json")):
        r = json.loads(p.read_text(encoding="utf-8"))
        if not (r.get("done") and not r.get("unusable") and r.get("boxes")):
            continue
        w, h = r.get("img_w", 352), r.get("img_h", 288)
        boxes = [(b["cls"], *_clip((b["x"], b["y"], b["x"] + b["w"], b["y"] + b["h"]), w, h))
                 for b in r["boxes"]]
        fid = r["frame_id"]
        frames.append({"frame_id": fid, "camera_id": fid.split("_")[0], "path": man[fid]["path"],
                       "band": lighting_band(int(fid.split("_")[2][:2])), "w": w, "h": h,
                       "prefilled": bool(r.get("prefilled")), "human": boxes,
                       "ai": by_path.get(man[fid]["path"], [])})
    return frames


def moto_rows(frames: list[dict]) -> list[dict]:
    """One row per human motorcycle box with its outcome and descriptors."""
    rows = []
    for f in frames:
        human, ai = f["human"], f["ai"]
        idx = [i for i, b in enumerate(human) if b[0] == "motorcycle"]
        if not idx:
            continue
        gt = [human[i][1:5] for i in idx]
        found = match_flags(gt, [a[1:6] for a in ai if a[0] == "motorcycle"])
        other = {}
        for c in CLASSES:
            if c != "motorcycle":
                other[c] = match_flags(gt, [a[1:6] for a in ai if a[0] == c])
        for k, i in enumerate(idx):
            x1, y1, x2, y2 = human[i][1:5]
            occ = any(j != i and iou_xyxy(human[i][1:5], human[j][1:5]) > OCC_IOU for j in range(len(human)))
            as_other = [c for c in other if other[c][k]]
            outcome = "found" if found[k] else ("other_class" if as_other else "missed")
            rows.append({"frame_id": f["frame_id"], "camera_id": f["camera_id"], "band": f["band"],
                         "path": f["path"], "box": (x1, y1, x2, y2), "area": (x2 - x1) * (y2 - y1),
                         "height": y2 - y1, "cx": (x1 + x2) / 2 / f["w"], "cy": (y1 + y2) / 2 / f["h"],
                         "occluded": bool(occ), "outcome": outcome, "as_other": as_other})
    return rows


def add_groups(rows: list[dict]) -> tuple[float, float]:
    """Add size tertile (pooled over all motorcycle boxes, by area) and image-position third; returns the
    two area cut points."""
    area = np.array([r["area"] for r in rows])
    q1, q2 = np.quantile(area, [1 / 3, 2 / 3])
    for r in rows:
        r["size"] = SIZE[0] if r["area"] <= q1 else (SIZE[1] if r["area"] <= q2 else SIZE[2])
        r["pos"] = POS[0] if r["cy"] < 1 / 3 else (POS[1] if r["cy"] < 2 / 3 else POS[2])
    return float(q1), float(q2)


def boot_rate(sel: list[dict], pred, rng: np.random.Generator, n_boot: int = N_BOOT,
              denom=None) -> dict:
    """Rate = (#boxes with pred) / (#boxes in sel passing denom) with a camera-cluster bootstrap CI."""
    denom = denom or (lambda r: True)
    sel = [r for r in sel if denom(r)]
    cams = sorted({r["camera_id"] for r in sel})
    k = sum(1 for r in sel if pred(r))
    out = {"n_boxes": len(sel), "n_cameras": len(cams), "n_hit": k,
           "rate_pct": round(100 * k / len(sel), 1) if sel else None, "ci95": [None, None]}
    if len(cams) < 2:
        return out
    num = np.array([sum(1 for r in sel if r["camera_id"] == c and pred(r)) for c in cams], float)
    den = np.array([sum(1 for r in sel if r["camera_id"] == c) for c in cams], float)
    vals = []
    for _ in range(n_boot):
        i = rng.integers(0, len(cams), len(cams))
        d = den[i].sum()
        if d > 0:
            vals.append(100 * num[i].sum() / d)
    out["ci95"] = [round(float(np.percentile(vals, 2.5)), 1), round(float(np.percentile(vals, 97.5)), 1)]
    return out


def analyse(rows: list[dict], n_boot: int = N_BOOT, seed: int = SEED) -> dict:
    rng = np.random.default_rng(seed)
    found = lambda r: r["outcome"] == "found"
    groupings = {
        "size": ("size", SIZE), "band": ("band", BANDS), "position": ("pos", POS),
        "occlusion": ("occluded", [False, True]),
    }
    out: dict = {"overall": {"found": boot_rate(rows, found, rng, n_boot),
                             "found_as_other_class": boot_rate(rows, lambda r: r["outcome"] == "other_class",
                                                               rng, n_boot),
                             "missed_entirely": boot_rate(rows, lambda r: r["outcome"] == "missed",
                                                          rng, n_boot)}}
    for name, (key, levels) in groupings.items():
        out[name] = {}
        for lv in levels:
            sel = [r for r in rows if r[key] == lv]
            label = ("occluded" if lv else "not_occluded") if name == "occlusion" else lv
            g = boot_rate(sel, found, rng, n_boot)
            g["found_or_other_class"] = boot_rate(sel, lambda r: r["outcome"] != "missed", rng, n_boot)
            out[name][label] = g
    misses = [r for r in rows if not found(r)]
    out["misses"] = {"share_found_as_other_class": boot_rate(
        misses, lambda r: r["outcome"] == "other_class", rng, n_boot),
        "by_other_class": {c: sum(1 for r in misses if c in r["as_other"]) for c in CLASSES
                           if c != "motorcycle"}}
    return out


def clean(o):
    """JSON-safe: NaN/inf -> None, numpy scalars -> python."""
    if isinstance(o, dict):
        return {k: clean(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [clean(v) for v in o]
    if isinstance(o, (np.floating, float)):
        return None if not np.isfinite(o) else float(o)
    if isinstance(o, np.integer):
        return int(o)
    return o


def crop_tile(row: dict, side: int = 96, scale: int = 3) -> Image.Image:
    img = Image.open(config.IMAGES_DIR / row["path"]).convert("RGB")
    x1, y1, x2, y2 = row["box"]
    cx, cy = (x1 + x2) / 2, (y1 + y2) / 2
    half = max(side / 2, max(x2 - x1, y2 - y1) * 0.8)
    l, t = int(cx - half), int(cy - half)
    box = (l, t, int(cx + half), int(cy + half))
    tile = img.crop(box)  # pads black outside the frame
    s = side * scale / tile.width
    tile = tile.resize((side * scale, side * scale), Image.NEAREST)
    d = ImageDraw.Draw(tile)
    col = (42, 120, 214) if row["outcome"] == "found" else (235, 104, 52)
    d.rectangle([(x1 - l) * s, (y1 - t) * s, (x2 - l) * s, (y2 - t) * s], outline=col, width=2)
    d.rectangle([0, 0, tile.width - 1, tile.height - 1], outline=col, width=1)
    note = f"{row['camera_id']} {row['band']}" + (" ->" + "/".join(row["as_other"]) if row["as_other"] else "")
    d.text((3, 3), note, fill=(255, 255, 255), stroke_width=1, stroke_fill=(0, 0, 0))
    return tile


def contact_sheet(rows: list[dict], out: Path, seed: int = SEED, n: int = 12) -> dict:
    rng = np.random.default_rng(seed)
    miss = [r for r in rows if r["outcome"] != "found"]
    hit = [r for r in rows if r["outcome"] == "found"]
    pick = {}
    for name, pool in (("missed", miss), ("found", hit)):
        ix = sorted(rng.choice(len(pool), size=min(n, len(pool)), replace=False)) if pool else []
        pick[name] = [pool[i] for i in ix]
    cols = 6
    fig, axes = plt.subplots(4, cols, figsize=(cols * 2.1, 4 * 2.0), dpi=150)
    fig.patch.set_facecolor(SURFACE)
    for ax in axes.ravel():
        ax.axis("off")
    for part, (name, r0) in enumerate((("missed", 0), ("found", 2))):
        for k, row in enumerate(pick[name]):
            ax = axes[r0 + k // cols, k % cols]
            ax.imshow(crop_tile(row))
    axes[0, 0].set_title(f"Missed by the AI (orange; {len(pick['missed'])} of {len(miss)} shown, random)",
                         loc="left", color=INK, fontsize=10)
    axes[2, 0].set_title(f"Found by the AI (blue; {len(pick['found'])} of {len(hit)} shown, random)",
                         loc="left", color=INK, fontsize=10)
    fig.subplots_adjust(left=0.01, right=0.99, bottom=0.01, top=0.95, wspace=0.03, hspace=0.22)
    out.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(out, facecolor=SURFACE)
    plt.close(fig)
    return {"missed_shown": len(pick["missed"]), "found_shown": len(pick["found"])}


def rates_figure(res: dict, out: Path) -> None:
    labels, vals, lo, hi, ns = [], [], [], [], []
    for sect, title in (("size", "size"), ("band", "light"), ("position", "position"),
                        ("occlusion", "")):
        for k, g in res[sect].items():
            if g["n_boxes"] == 0:
                continue
            labels.append(f"{title + ': ' if title else ''}{k}".replace("_", " "))
            vals.append(g["rate_pct"])
            lo.append(g["ci95"][0] if g["ci95"][0] is not None else g["rate_pct"])
            hi.append(g["ci95"][1] if g["ci95"][1] is not None else g["rate_pct"])
            ns.append(f"{g['n_boxes']} boxes, {g['n_cameras']} cams")
    y = np.arange(len(labels))[::-1]
    fig, ax = plt.subplots(figsize=(8, 0.42 * len(labels) + 1.4), dpi=150)
    fig.patch.set_facecolor(SURFACE)
    ax.set_facecolor(SURFACE)
    ov = res["overall"]["found"]
    ax.axvline(ov["rate_pct"], color="#c9c8c2", lw=1, ls="--")
    ax.errorbar(vals, y, xerr=[np.array(vals) - np.array(lo), np.array(hi) - np.array(vals)], fmt="o",
                color=FOUND_C, ecolor=FOUND_C, capsize=3, lw=1.4)
    for yi, v, n in zip(y, vals, ns, strict=True):
        ax.text(101, yi, f"{v:.0f}%  ({n})", va="center", fontsize=8, color=INK2)
    ax.set_yticks(y, labels, color=INK2)
    ax.set_xlim(0, 100)
    ax.set_xlabel("Human-boxed motorcycles the AI finds (%), 95% camera bootstrap CI; dashed = all", color=INK2)
    ax.xaxis.grid(True, color="#e6e5e0", lw=0.8)
    ax.set_axisbelow(True)
    for s in ("top", "right", "left"):
        ax.spines[s].set_visible(False)
    ax.tick_params(colors=INK2, length=0)
    ax.set_title("Motorcycle found rate by box group (20 frames, exploratory)", loc="left", fontsize=11, color=INK)
    fig.subplots_adjust(left=0.2, right=0.72)
    out.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(out, facecolor=SURFACE)
    plt.close(fig)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out-root", type=Path, default=REPO)
    a = ap.parse_args(argv)
    frames = load_frames()
    rows = moto_rows(frames)
    q1, q2 = add_groups(rows)
    res = analyse(rows)
    meta = {"n_box_frames": len(frames), "n_prefilled_frames": sum(f["prefilled"] for f in frames),
            "n_human_boxes_by_class": {c: sum(1 for f in frames for b in f["human"] if b[0] == c)
                                       for c in CLASSES},
            "n_ai_boxes_in_frames": sum(len(f["ai"]) for f in frames),
            "count_ratio_these_frames": {
                "ai_motorcycle_boxes": sum(1 for f in frames for a in f["ai"] if a[0] == "motorcycle"),
                "human_motorcycle_boxes": len(rows),
                "ratio": round(sum(1 for f in frames for a in f["ai"] if a[0] == "motorcycle")
                               / len(rows), 3) if rows else None,
                "note": ("AI motorcycle boxes (conf >= 0.25) / human motorcycle boxes over these box frames; "
                         "no location match needed, so it is >= the box-level found rate. The project "
                         "headline count ratio uses all 100 labelled frames and is a different measure.")},
            "n_motorcycle_boxes": len(rows), "n_cameras": len({r["camera_id"] for r in rows}),
            "size_tertile_area_px2": {"small_max": round(q1, 1), "medium_max": round(q2, 1)}}
    out = a.out_root
    fig_dir = out / "docs" / "findings" / "figures"
    sheet = contact_sheet(rows, fig_dir / "error_taxonomy_examples.png")
    rates_figure(res, fig_dir / "error_taxonomy_rates.png")
    per_box = [{k: ([round(v, 1) for v in r[k]] if k == "box" else
                    (round(r[k], 3) if isinstance(r[k], float) else r[k]))
                for k in ("frame_id", "camera_id", "band", "box", "area", "height", "cx", "cy",
                          "size", "pos", "occluded", "outcome", "as_other")} for r in rows]
    doc = {"status": "exploratory; plan fixed 2026-11-16 before running (issue #71)",
           "method": "greedy IoU>=0.5 within class; camera-cluster bootstrap percentile 95% CI",
           "detector": MODEL, "conf": CONF, "n_boot": N_BOOT, "seed": SEED, "occlusion_iou": OCC_IOU,
           "caveat": "20 box frames, one labeller; descriptive, not a population estimate",
           "data": meta, "results": res, "contact_sheet": sheet, "boxes": per_box}
    p = out / "data" / "gold" / "analysis" / "error_taxonomy.json"
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(clean(doc), indent=1, ensure_ascii=False, allow_nan=False) + "\n", encoding="utf-8")
    print(json.dumps(clean({"data": meta, "results": res}), indent=1))
    print("written", p)
    return 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())

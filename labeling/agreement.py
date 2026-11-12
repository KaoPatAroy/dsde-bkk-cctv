"""Inter-annotator agreement on the overlap frames -> labeling/eval_set/agreement.json.

Uses frames whose manifest lists both labelers, and that both marked done and usable.
Per class: exact-match rate, MAE, bias (A - B), quadratic-weighted Cohen's kappa, ICC(2,1).
Box frames (overlap and in box set) also get a class-aware box F1 at IoU 0.5 (A as reference).
Also reports how often the two disagree on "unusable".

    python -m labeling.agreement [--a kao --b boomudm]
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np

from labeling.common import CLASSES, EVAL_DIR, LABELER_NAMES, load_label, read_manifest


def weighted_kappa(a: np.ndarray, b: np.ndarray) -> float | None:
    """Quadratic-weighted Cohen's kappa for non-negative integer ratings."""
    a, b = np.asarray(a, int), np.asarray(b, int)
    k = int(max(a.max(), b.max())) + 1
    if k < 2:
        return 1.0 if (a == b).all() else None  # no variation: perfect (or undefined)
    obs = np.zeros((k, k))
    for i, j in zip(a, b, strict=True):
        obs[i, j] += 1
    obs /= obs.sum()
    exp = np.outer(obs.sum(1), obs.sum(0))
    w = (np.subtract.outer(np.arange(k), np.arange(k)) ** 2) / (k - 1) ** 2
    den = (w * exp).sum()
    return None if den == 0 else float(1 - (w * obs).sum() / den)


def icc2_1(a: np.ndarray, b: np.ndarray) -> float | None:
    """ICC(2,1): two-way random, absolute agreement, single rater."""
    x = np.column_stack([a, b]).astype(float)
    n, k = x.shape
    if n < 2:
        return None
    gm = x.mean()
    msr = k * ((x.mean(1) - gm) ** 2).sum() / (n - 1)
    msc = n * ((x.mean(0) - gm) ** 2).sum() / (k - 1)
    sse = ((x - x.mean(1, keepdims=True) - x.mean(0, keepdims=True) + gm) ** 2).sum()
    mse = sse / ((n - 1) * (k - 1))
    den = msr + (k - 1) * mse + k * (msc - mse) / n
    return None if den == 0 else float((msr - mse) / den)


def class_stats(a: np.ndarray, b: np.ndarray) -> dict:
    return {
        "n": len(a),
        "exact_match": float((a == b).mean()),
        "mae": float(np.abs(a - b).mean()),
        "bias_a_minus_b": float((a - b).mean()),
        "weighted_kappa": weighted_kappa(a, b),
        "icc2_1": icc2_1(a, b),
        "mean_a": float(a.mean()),
        "mean_b": float(b.mean()),
    }


def iou(p: dict, q: dict) -> float:
    ix = max(0.0, min(p["x"] + p["w"], q["x"] + q["w"]) - max(p["x"], q["x"]))
    iy = max(0.0, min(p["y"] + p["h"], q["y"] + q["h"]) - max(p["y"], q["y"]))
    inter = ix * iy
    union = p["w"] * p["h"] + q["w"] * q["h"] - inter
    return inter / union if union > 0 else 0.0


def match_boxes(ref: list[dict], other: list[dict], thr: float = 0.5) -> int:
    """Greedy class-aware one-to-one matching by IoU; returns the number of matches."""
    pairs = sorted(
        ((iou(r, o), i, j) for i, r in enumerate(ref) for j, o in enumerate(other)
         if r["cls"] == o["cls"]), reverse=True)
    used_r: set[int] = set()
    used_o: set[int] = set()
    n = 0
    for v, i, j in pairs:
        if v < thr:
            break
        if i not in used_r and j not in used_o:
            used_r.add(i)
            used_o.add(j)
            n += 1
    return n


def compute(a_name: str, b_name: str, labels_dir: Path | None = None, manifest=None) -> dict:
    kw = {"labels_dir": labels_dir} if labels_dir else {}
    manifest = manifest if manifest is not None else read_manifest()
    both = [r for r in manifest if a_name in r["labelers"] and b_name in r["labelers"]]
    pairs, unusable_disagree, n_unusable_any = [], 0, 0
    for r in both:
        la = load_label(a_name, r["frame_id"], **kw)
        lb = load_label(b_name, r["frame_id"], **kw)
        if not (la and lb and la.get("done") and lb.get("done")):
            continue
        if la["unusable"] != lb["unusable"]:
            unusable_disagree += 1
        if la["unusable"] or lb["unusable"]:
            n_unusable_any += 1
            continue
        pairs.append((r, la, lb))
    out: dict = {
        "labelers": [a_name, b_name], "overlap_frames_in_manifest": len(both),
        "frames_labelled_by_both": len(pairs) + n_unusable_any,
        "frames_compared": len(pairs), "unusable_disagreements": unusable_disagree,
        "unusable_by_either": n_unusable_any, "classes": {},
    }
    if pairs:
        for c in CLASSES:
            a = np.array([p[1]["counts"][c] for p in pairs])
            b = np.array([p[2]["counts"][c] for p in pairs])
            out["classes"][c] = class_stats(a, b)
        tot_a = np.array([sum(p[1]["counts"].values()) for p in pairs])
        tot_b = np.array([sum(p[2]["counts"].values()) for p in pairs])
        out["total_vehicles_and_persons"] = class_stats(tot_a, tot_b)
    tp = na = nb = nf = 0
    for _, la, lb in pairs:
        if la.get("boxes") is not None and lb.get("boxes") is not None:
            m = match_boxes(la["boxes"], lb["boxes"])
            tp, na, nb, nf = tp + m, na + len(la["boxes"]), nb + len(lb["boxes"]), nf + 1
    if nf:
        p_, r_ = tp / nb if nb else 0.0, tp / na if na else 0.0
        out["boxes_iou50"] = {"frames": nf, "boxes_a": na, "boxes_b": nb, "matched": tp,
                              "f1": 2 * p_ * r_ / (p_ + r_) if p_ + r_ else 0.0}
    return out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--a", default=LABELER_NAMES[0])
    ap.add_argument("--b", default=LABELER_NAMES[1])
    args = ap.parse_args()
    res = compute(args.a, args.b)
    EVAL_DIR.mkdir(parents=True, exist_ok=True)
    (EVAL_DIR / "agreement.json").write_text(json.dumps(res, indent=2) + "\n", encoding="utf-8")
    print(f"overlap frames: {res['overlap_frames_in_manifest']} in manifest, "
          f"{res['frames_labelled_by_both']} labelled by both, {res['frames_compared']} compared "
          f"({res['unusable_disagreements']} unusable-flag disagreements)")
    f = lambda v: "  n/a" if v is None else f"{v:5.2f}"
    print(f"{'class':<11}{'exact':>6}{'MAE':>6}{'bias':>6}{'wκ':>6}{'ICC':>6}")
    for c, s in res["classes"].items():
        print(f"{c:<11}{s['exact_match']:6.2f}{s['mae']:6.2f}{s['bias_a_minus_b']:6.2f}"
              f"{f(s['weighted_kappa'])}{f(s['icc2_1'])}")
    if "boxes_iou50" in res:
        print("box F1 @IoU0.5:", round(res["boxes_iou50"]["f1"], 3))
    print("written", EVAL_DIR / "agreement.json")


if __name__ == "__main__":
    main()

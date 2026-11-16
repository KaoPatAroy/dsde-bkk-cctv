"""A13 validation of the view-shift check: how big a camera move does it notice?

Real frames are warped on purpose (pan, zoom, rotation) and scored against the same camera's
reference view. This gives (a) the share of frames that fall below ``SHIFT_NCC`` for each size of
move and (b) the same share for untouched frames. Run after ``pipeline.camera_health`` (it needs
the cached ``view_scores.parquet`` and ``reference_views.npz``).

    python -m analysis.camera_health_validation --cache <cache dir> --out <csv>
"""

from __future__ import annotations

import argparse
from pathlib import Path

import cv2
import numpy as np
import polars as pl

from pipeline import camera_health as ch
from pipeline import config
from pipeline.ingest import decode_bytes

PERTURBATIONS = {
    "pan 1% of width": ("pan", 0.01),
    "pan 2%": ("pan", 0.02),
    "pan 4%": ("pan", 0.04),
    "pan 8%": ("pan", 0.08),
    "zoom x1.05": ("zoom", 1.05),
    "zoom x1.10": ("zoom", 1.10),
    "zoom x1.20": ("zoom", 1.20),
    "tilt 1% of height": ("tilt", 0.01),
    "tilt 3%": ("tilt", 0.03),
    "rotate 1 deg": ("rot", 1.0),
    "rotate 3 deg": ("rot", 3.0),
}


def warp(gray: np.ndarray, kind: str, amount: float) -> np.ndarray:
    h, w = gray.shape
    if kind == "pan":
        m = np.float32([[1, 0, amount * w], [0, 1, 0]])
    elif kind == "tilt":
        m = np.float32([[1, 0, 0], [0, 1, amount * h]])
    elif kind == "zoom":
        m = cv2.getRotationMatrix2D((w / 2, h / 2), 0, amount)
    else:
        m = cv2.getRotationMatrix2D((w / 2, h / 2), amount, 1.0)
    return cv2.warpAffine(gray, m, (w, h), borderMode=cv2.BORDER_REFLECT)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", type=Path, required=True)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--cameras", type=int, default=40)
    ap.add_argument("--per-camera", type=int, default=8)
    a = ap.parse_args()
    rng = np.random.default_rng(0)
    sc = ch.add_network_baseline(pl.read_parquet(a.cache / "view_scores.parquet"))
    sc = sc.filter(pl.col("net") >= ch.NET_OK)  # normal conditions: the shift check's own domain
    z = np.load(a.cache / "reference_views.npz")
    cams = sorted(z.files)
    cams = [cams[i] for i in rng.choice(len(cams), min(a.cameras, len(cams)), replace=False)]
    names = ["unmodified", *PERTURBATIONS]
    res: dict[str, dict[str, list[float]]] = {k: {} for k in names}  # change -> camera -> scores
    for c in cams:
        ref_map = ch.edge_map(z[c])
        for k in names:
            res[k][c] = []
        g = sc.filter(pl.col("camera_id") == c)
        for i in rng.choice(g.height, min(a.per_camera, g.height), replace=False):
            img, *_ = decode_bytes((config.IMAGES_DIR / g["path"][int(i)]).read_bytes())
            gray = ch.to_signature_gray(img)
            res["unmodified"][c].append(ch.block_similarity(ref_map, ch.edge_map(gray)))
            for name, (kind, amt) in PERTURBATIONS.items():
                res[name][c].append(ch.block_similarity(ref_map, ch.edge_map(warp(gray, kind, amt))))
    rows = []
    for k, per_cam in res.items():
        shares = np.array([np.mean(np.array(v) < ch.SHIFT_NCC) for v in per_cam.values()])
        rows.append({"change": k, "n_cameras": len(shares),
                     "median_similarity": float(np.median([x for v in per_cam.values() for x in v])),
                     "share_below_median_cam": float(np.median(shares)),
                     "share_below_min_cam": float(shares.min()),
                     "share_below_max_cam": float(shares.max()),
                     "share_below_mean_cam": float(shares.mean())})
    out = pl.DataFrame(rows)
    out.write_csv(a.out)
    print(out)


if __name__ == "__main__":
    main()

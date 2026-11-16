"""A13 figures for docs/reports/A3b_camera_health.md.

    python -m analysis.camera_health_figure --cache <cache dir> --health data/gold/camera_health.parquet
"""

from __future__ import annotations

import argparse
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import polars as pl

from analysis.camera_health_validation import warp
from pipeline import camera_health as ch
from pipeline import config
from pipeline.ingest import decode_bytes

FIG_DIR = Path(__file__).resolve().parents[1] / "docs" / "findings" / "figures"


def overview(cache: Path, health: pl.DataFrame, out: Path) -> None:
    sc = ch.add_network_baseline(pl.read_parquet(cache / "view_scores.parquet"))
    net = sc.group_by("bin").agg(pl.col("net").first()).sort("bin")
    fig, ax = plt.subplots(1, 2, figsize=(12, 3.8), gridspec_kw={"width_ratios": [3, 2]})
    ax[0].plot(net["bin"], net["net"], lw=1, color="#1f77b4")
    ax[0].axhline(ch.NET_OK, color="#d62728", ls="--", lw=1)
    ax[0].text(net["bin"][0], ch.NET_OK + 0.005, "below this line: weather / light dip", fontsize=8,
               color="#d62728")
    ax[0].set_ylabel("median view similarity, all cameras")
    ax[0].set_title("Most low similarity is shared by the whole network (rain, dusk)")
    ax[0].tick_params(axis="x", rotation=30)
    ok = health.filter(pl.col("clock_status") == "ok").sort("clock_offset_s")
    ax[1].bar(range(ok.height), ok["clock_offset_s"], color="#4c78a8")
    ax[1].axhspan(-ch.CLOCK_FLAG_S, ch.CLOCK_FLAG_S, color="#2ca02c", alpha=0.15)
    ax[1].set_xlabel("cameras with a readable clock (sorted)")
    ax[1].set_ylabel("overlay time - file time (s)")
    ax[1].set_title("Camera clock offsets (green band = within 2 min)")
    fig.tight_layout()
    fig.savefig(out, dpi=140)
    plt.close(fig)


def examples(cache: Path, out: Path) -> None:
    """Reference view next to: a rainy frame, a queue frame and a synthetic 4 % pan."""
    sc = pl.read_parquet(cache / "view_scores.parquet")
    z = np.load(cache / "reference_views.npz")

    def frame(cam: str, ts: str) -> tuple[np.ndarray, float]:
        r = sc.filter((pl.col("camera_id") == cam) & (pl.col("ts") >= pl.lit(ts).str.to_datetime())
                      ).sort("ts").row(0, named=True)
        img, *_ = decode_bytes((config.IMAGES_DIR / r["path"]).read_bytes())
        return ch.to_signature_gray(img), r["ncc"]

    tiles, titles = [], []
    for cam, ts, what in [("239", "2026-08-29 15:30:00", "rain + queue"), ("11", "2026-08-28 12:55:00", "queue")]:
        g, s = frame(cam, ts)
        tiles.append((z[cam], g))
        titles.append(f"cam {cam} {what}: similarity {s:.2f} (same view)")
    g, _ = frame("239", "2026-08-26 11:00:00")
    pan = warp(g, "pan", 0.04)
    s = ch.block_similarity(ch.edge_map(z["239"]), ch.edge_map(pan))
    tiles.append((z["239"], pan))
    titles.append(f"cam 239 synthetic 4% pan: similarity {s:.2f}")
    fig, axes = plt.subplots(3, 2, figsize=(7, 8))
    for i, ((ref, fr), t) in enumerate(zip(tiles, titles, strict=True)):
        axes[i, 0].imshow(ref, cmap="gray", vmin=0, vmax=255)
        axes[i, 0].set_title("reference view (median of day 1)", fontsize=8)
        axes[i, 1].imshow(fr, cmap="gray", vmin=0, vmax=255)
        axes[i, 1].set_title(t, fontsize=8)
        for a in axes[i]:
            a.axis("off")
    fig.tight_layout()
    fig.savefig(out, dpi=140)
    plt.close(fig)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", type=Path, required=True)
    ap.add_argument("--health", type=Path, required=True)
    a = ap.parse_args()
    FIG_DIR.mkdir(parents=True, exist_ok=True)
    overview(a.cache, pl.read_parquet(a.health), FIG_DIR / "camera_health_overview.png")
    examples(a.cache, FIG_DIR / "camera_health_examples.png")
    print("figures written to", FIG_DIR)


if __name__ == "__main__":
    main()

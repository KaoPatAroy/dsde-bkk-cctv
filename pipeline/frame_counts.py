"""Per-frame class counts from detections -> data/silver/frame_counts.parquet.

One row per ok frame (frames with no detection get zeros). Counts use detections with
conf >= ``COUNT_CONF`` (0.25 default; provisional until the threshold is tuned on labels, #5).
Usage: python -m pipeline.frame_counts [--conf 0.25] [--det PATH] [--out PATH]
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

import polars as pl

from pipeline import config
from pipeline.detect import COCO_KEEP

COUNT_CONF = 0.25
COUNT_COLS = [f"n_{c}" for c in ("car", "motorcycle", "bus", "truck", "person", "bicycle")]


def count_frames(det: pl.DataFrame, frames: pl.DataFrame, conf: float = COUNT_CONF) -> pl.DataFrame:
    """Counts per class per frame. ``frames`` (camera_id, ts, path) defines the rows."""
    d = det.filter(pl.col("conf") >= conf)
    agg = d.group_by("path").agg(
        [(pl.col("class_name") == c).sum().cast(pl.Int32).alias(f"n_{c}")
         for c in COCO_KEEP.values()]
    )
    out = frames.join(agg, on="path", how="left")
    return out.with_columns(
        [pl.col(c).fill_null(0).cast(pl.Int32) for c in COUNT_COLS]
    ).select("camera_id", "ts", "path", *COUNT_COLS).sort("camera_id", "ts")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--conf", type=float, default=COUNT_CONF)
    ap.add_argument("--det", type=Path, default=config.SILVER / "detections.parquet")
    ap.add_argument("--out", type=Path, default=config.SILVER / "frame_counts.parquet")
    a = ap.parse_args()
    fq = pl.read_parquet(config.BRONZE / "frame_quality.parquet")
    frames = fq.filter(pl.col("status") == "ok").select("camera_id", "ts", "path")
    fc = count_frames(pl.read_parquet(a.det), frames, a.conf)
    fc.write_parquet(a.out)
    print(f"frame_counts: {fc.height} frames at conf>={a.conf}")
    print(fc.select(COUNT_COLS).sum())


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()

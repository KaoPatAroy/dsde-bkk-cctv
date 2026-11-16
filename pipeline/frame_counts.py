"""Per-frame class counts from detections -> data/silver/frame_counts.parquet.

One row per ok frame (frames with no detection get zeros). Detections and the count threshold come
from the active detector (``pipeline.detector``: silver/active/, set by the label-based evaluation);
without one, the baseline ``silver/detections.parquet`` at conf >= ``COUNT_CONF`` (0.25, provisional).
Usage: python -m pipeline.frame_counts [--conf C] [--det PATH] [--out PATH]
"""

from __future__ import annotations

import argparse
import logging
import sys
from pathlib import Path

import polars as pl

from pipeline import config
from pipeline.detect import COCO_KEEP, frames_file

log = logging.getLogger(__name__)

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


def usable_frames(ok: pl.DataFrame, coverage: pl.DataFrame) -> pl.DataFrame:
    """ok frames that were actually processed by the detector.

    ``coverage`` is the ``*_frames.parquet`` written by ``detect.run`` (path, decode_failed).
    Raises if any ok frame is missing from it (partial run: no silent zeros); frames that failed
    to decode are excluded, not counted as zero.
    """
    missing = ok.join(coverage.select("path"), on="path", how="anti").height
    if missing:
        raise ValueError(
            f"{missing} ok frames are not covered by the detections run; re-run pipeline.detect"
        )
    failed = coverage.filter(pl.col("decode_failed")).select("path")
    return ok.join(failed, on="path", how="anti")


def run(conf: float | None = None, det: Path | None = None, out: Path | None = None,
        coverage: Path | None = None) -> None:
    from pipeline.detector import active_paths

    a_det, a_cov, a_conf = active_paths()
    if det is None:
        det, coverage = a_det, coverage or a_cov
    coverage = coverage or frames_file(det)
    conf = a_conf if conf is None else conf
    out = out or config.SILVER / "frame_counts.parquet"
    fq = pl.read_parquet(config.BRONZE / "frame_quality.parquet")
    ok = fq.filter(pl.col("status") == "ok").select("camera_id", "ts", "path")
    frames = usable_frames(ok, pl.read_parquet(coverage))
    fc = count_frames(pl.read_parquet(det), frames, conf)
    fc.write_parquet(out)
    log.info("frame_counts: %d frames at conf>=%s (%d excluded)", fc.height, conf, ok.height - fc.height)
    log.info("%s", fc.select(COUNT_COLS).sum())


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--conf", type=float, default=None, help="default: active detector's threshold")
    ap.add_argument("--det", type=Path, default=None, help="default: active detector's detections")
    ap.add_argument("--out", type=Path, default=config.SILVER / "frame_counts.parquet")
    a = ap.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    run(a.conf, a.det, a.out)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()

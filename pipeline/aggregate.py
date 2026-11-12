"""Gold aggregation: frame counts -> camera x date x hour mix and per-camera week summary.

Outputs (committed, small): data/gold/camera_hourly_mix.parquet, data/gold/camera_summary.parquet.

Semantics (what "missing" means is the whole point of this module):
- ``n_frames_expected`` = slots in the 10-min grid for that camera-hour (bronze/slots).
- ``n_frames_ok`` = frames that passed the trust gate AND were processed by the detector
  (rows of silver/frame_counts). A frame with zero detections is a real zero.
- Mean count per class = sum of counts / n_frames_ok; null when n_frames_ok == 0 (never 0).
- Share of class c = sum(c) / sum(car+motorcycle+bus+truck) over the ok frames; null when there
  are no ok frames or no visible vehicles (never 0 for "unknown"). Shares are ratios of sums,
  not means of per-frame ratios (frames with 0 vehicles have no ratio).
- ``camera_summary`` share_* = ratio of sums over all ok frames of the week (headline);
  ``share_*_hourlymean`` = unweighted mean of the non-null hourly shares (alt, weights every
  camera-hour equally; sensitive to sparse hours). Day = hour 07-17, night = the rest
  (day matches the daytime window pre-registered for the label evaluation, issue #6).
- ``sum_*`` columns are kept in the hourly table so shares can be re-pooled exactly downstream.

Counts use conf >= frame_counts.COUNT_CONF (0.25), PROVISIONAL until tuned on labels (#6).
Usage: python -m pipeline.aggregate [--data-root DIR]   (inputs from DIR, outputs to config.GOLD)
"""

from __future__ import annotations

import argparse
import sys
from datetime import date, timedelta
from pathlib import Path

import polars as pl

from pipeline import config

VEHICLES = ["car", "motorcycle", "bus", "truck"]
CLASSES = VEHICLES + ["person"]
DAY_HOURS = (7, 17)  # inclusive


def study_dates() -> list[date]:
    d0, d1 = date.fromisoformat(config.DATE_START), date.fromisoformat(config.DATE_END)
    return [d0 + timedelta(days=i) for i in range((d1 - d0).days + 1)]


def share_exprs(prefix: str = "sum_", out: str = "share_") -> list[pl.Expr]:
    """Share of each vehicle class among visible vehicles; null if no vehicles (incl. no frames)."""
    tot = pl.sum_horizontal([pl.col(f"{prefix}{c}") for c in VEHICLES])
    return [
        pl.when(tot > 0).then(pl.col(f"{prefix}{c}") / tot).otherwise(None).alias(f"{out}{c}")
        for c in VEHICLES
    ]


def hourly_mix(
    counts: pl.DataFrame, slots: pl.DataFrame, rain: pl.DataFrame, cameras: list[str]
) -> pl.DataFrame:
    """One row per camera x study date x hour (grid is complete even when nothing was observed)."""
    hours = list(range(config.HOUR_START, config.HOUR_END + 1))
    grid = (
        pl.DataFrame({"camera_id": cameras})
        .join(pl.DataFrame({"date": study_dates()}), how="cross")
        .join(pl.DataFrame({"hour": hours}, schema={"hour": pl.Int64}), how="cross")
    )
    exp = slots.group_by("camera_id", "date", pl.col("hour").cast(pl.Int64)).agg(
        pl.len().cast(pl.Int64).alias("n_frames_expected")
    )
    c = counts.with_columns(
        pl.col("ts").dt.date().alias("date"), pl.col("ts").dt.hour().cast(pl.Int64).alias("hour")
    )
    agg = c.group_by("camera_id", "date", "hour").agg(
        pl.len().cast(pl.Int64).alias("n_frames_ok"),
        *[pl.col(f"n_{k}").sum().cast(pl.Int64).alias(f"sum_{k}") for k in CLASSES],
    )
    out = (
        grid.join(exp, on=["camera_id", "date", "hour"], how="left")
        .join(agg, on=["camera_id", "date", "hour"], how="left")
        .with_columns(pl.col("n_frames_expected").fill_null(0), pl.col("n_frames_ok").fill_null(0))
    )
    ok = pl.col("n_frames_ok") > 0
    out = out.with_columns(
        *[
            pl.when(ok).then(pl.col(f"sum_{k}") / pl.col("n_frames_ok")).otherwise(None).alias(f"mean_{k}")
            for k in CLASSES
        ],
        *share_exprs(),
    )
    r = rain.select(
        "camera_id", pl.col("date").str.to_date(), pl.col("hour").cast(pl.Int64), "rain_mm", "is_rain"
    )
    out = out.join(r, on=["camera_id", "date", "hour"], how="left")
    return out.select(
        "camera_id", "date", "hour", "n_frames_expected", "n_frames_ok",
        *[f"mean_{k}" for k in CLASSES], *[f"share_{k}" for k in VEHICLES],
        "rain_mm", "is_rain", *[f"sum_{k}" for k in CLASSES],
    ).sort("camera_id", "date", "hour")


def _pooled_shares(df: pl.DataFrame, suffix: str) -> pl.DataFrame:
    """Ratio-of-sums vehicle shares per camera for a subset of hours, columns share_<c><suffix>."""
    g = df.group_by("camera_id").agg(
        pl.col("n_frames_ok").sum().alias(f"n_ok{suffix}"),
        *[pl.col(f"sum_{k}").sum() for k in VEHICLES],
    )
    g = g.with_columns(share_exprs("sum_", "tmp_"))
    return g.select(
        "camera_id", f"n_ok{suffix}", *[pl.col(f"tmp_{k}").alias(f"share_{k}{suffix}") for k in VEHICLES]
    )


def camera_summary(hourly: pl.DataFrame, cam_quality: pl.DataFrame) -> pl.DataFrame:
    """Per-camera week summary from the hourly table + bronze camera_quality."""
    is_day = pl.col("hour").is_between(*DAY_HOURS)
    whole = hourly.group_by("camera_id").agg(
        pl.col("n_frames_ok").sum().alias("n_ok_counted"),
        *[pl.col(f"sum_{k}").sum() for k in CLASSES],
        *[pl.col(f"share_{k}").mean().alias(f"share_{k}_hourlymean") for k in VEHICLES],
    )
    whole = whole.with_columns(
        *share_exprs(),
        pl.when(pl.col("n_ok_counted") > 0)
        .then(pl.col("sum_person") / pl.col("n_ok_counted"))
        .otherwise(None)
        .alias("person_mean"),
        pl.sum_horizontal([pl.col(f"sum_{k}") for k in VEHICLES]).alias("vehicles_total"),
    ).drop([f"sum_{k}" for k in CLASSES])
    day = _pooled_shares(hourly.filter(is_day), "_day")
    night = _pooled_shares(hourly.filter(~is_day), "_night")
    q = cam_quality.select(
        "camera_id",
        pl.col("n_expected").cast(pl.Int64).alias("n_frames_expected"),
        pl.col("n_frames_total").cast(pl.Int64),
        pl.col("n_frames_ok").cast(pl.Int64),
        "ai_ready_pct",
        "main_fail_reason",
    )
    return (
        q.join(whole, on="camera_id", how="left")
        .join(day, on="camera_id", how="left")
        .join(night, on="camera_id", how="left")
        .sort("camera_id")
    )


def build(root: Path) -> tuple[pl.DataFrame, pl.DataFrame]:
    counts = pl.read_parquet(root / "silver" / "frame_counts.parquet")
    slots = pl.read_parquet(root / "bronze" / "slots.parquet")
    cq = pl.read_parquet(root / "bronze" / "camera_quality.parquet")
    rain = pl.read_parquet(config.GOLD / "camera_hourly_rain.parquet")
    hourly = hourly_mix(counts, slots, rain, sorted(cq["camera_id"].to_list()))
    return hourly, camera_summary(hourly, cq)


def run(data_root: Path | None = None) -> None:
    hourly, summary = build(data_root or config.DATA)
    config.GOLD.mkdir(parents=True, exist_ok=True)
    hourly.write_parquet(config.GOLD / "camera_hourly_mix.parquet", compression="zstd")
    summary.write_parquet(config.GOLD / "camera_summary.parquet", compression="zstd")
    print(f"camera_hourly_mix: {hourly.shape}; camera_summary: {summary.shape}")
    bad = summary.filter(pl.col("n_ok_counted") != pl.col("n_frames_ok")).height
    print(f"cameras where counted ok frames != camera_quality.n_frames_ok: {bad}")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--data-root", type=Path, default=config.DATA)
    a = ap.parse_args()
    run(a.data_root)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()

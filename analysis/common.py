"""Shared helpers for the A8 analysis package (RQ2-RQ5).

Everything here is PROVISIONAL: counts come from a detector that is not yet validated against human
labels (issue #6) and that likely under-counts motorcycles. The modules are written to re-run on
whatever detector config / gold tables are final; every JSON/parquet detail output carries
``provisional=True`` until ``PROVISIONAL`` is flipped (or the gold ``meta`` says otherwise).

Inputs (read-only): gold parquet tables (camera_hourly_mix, camera_summary, camera_context,
camera_hourly_rain) and silver tables (frame_counts, detections, otp_traffic_cameras,
bma_cctv_registry, ...). ``--data-root`` points at the folder that holds ``silver/`` (and ``gold/``
when it exists there; otherwise the repo's committed ``config.GOLD`` is used).
Outputs go to ``<repo>/data/gold/analysis/`` by default (``--out``).
"""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

import numpy as np
import polars as pl

from pipeline import config

PROVISIONAL = True
PROVISIONAL_NOTE = (
    "Provisional: detector accuracy not yet validated against human labels (issue #6); "
    "motorcycle likely under-counted. Re-run after the final detector config is chosen."
)
VEHICLES = ["car", "motorcycle", "bus", "truck"]
DAY_HOURS = (7, 17)  # pre-registered daytime window (issue #6)
SEED = 20261112
PSEUDO_SHARE = 0.005  # additive pseudocount in share space before CLR (0.5 percentage points)
OUT_DIR = config.GOLD / "analysis"


def add_common_args(ap: argparse.ArgumentParser) -> None:
    ap.add_argument("--data-root", type=Path, default=config.DATA,
                    help="folder holding silver/ (and gold/ if present)")
    ap.add_argument("--out", type=Path, default=OUT_DIR, help="analysis output folder")


def gold_dir(data_root: Path) -> Path:
    g = Path(data_root) / "gold"
    return g if (g / "camera_summary.parquet").exists() else config.GOLD


def read_gold(data_root: Path, name: str) -> pl.DataFrame:
    return pl.read_parquet(gold_dir(data_root) / f"{name}.parquet")


def read_silver(data_root: Path, name: str) -> pl.DataFrame:
    return pl.read_parquet(Path(data_root) / "silver" / f"{name}.parquet")


def write_json(path: Path, obj) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, ensure_ascii=False, indent=1, default=_json_default),
                    encoding="utf-8")


def _json_default(o):
    if isinstance(o, (np.integer,)):
        return int(o)
    if isinstance(o, (np.floating,)):
        v = float(o)
        return None if (math.isnan(v) or math.isinf(v)) else v
    if isinstance(o, np.ndarray):
        return o.tolist()
    if isinstance(o, (np.bool_,)):
        return bool(o)
    raise TypeError(f"not JSON serialisable: {type(o)}")


def r(x, nd: int = 3):
    """Round for JSON/report; NaN -> None."""
    if x is None:
        return None
    x = float(x)
    return None if (math.isnan(x) or math.isinf(x)) else round(x, nd)


# ---- composition maths -------------------------------------------------------------------------

def clr(shares: np.ndarray, pseudo: float = PSEUDO_SHARE) -> np.ndarray:
    """Centred log-ratio of compositions (rows). Adds ``pseudo`` to every share, re-closes, then
    log(x) - mean(log x) per row. Rows of the result sum to 0."""
    x = np.asarray(shares, dtype=float) + pseudo
    x = x / x.sum(axis=1, keepdims=True)
    lx = np.log(x)
    return lx - lx.mean(axis=1, keepdims=True)


def standardize(x: np.ndarray) -> np.ndarray:
    sd = x.std(axis=0, ddof=0)
    sd = np.where(sd > 0, sd, 1.0)
    return (x - x.mean(axis=0)) / sd


def counts_to_shares(counts: np.ndarray) -> np.ndarray:
    tot = counts.sum(axis=1, keepdims=True)
    return counts / np.where(tot > 0, tot, np.nan)


def hourly_day(hourly: pl.DataFrame) -> pl.DataFrame:
    return hourly.filter(pl.col("hour").is_between(*DAY_HOURS) & (pl.col("n_frames_ok") > 0))


def camera_counts(hourly: pl.DataFrame, dates=None) -> pl.DataFrame:
    """Per-camera summed vehicle counts over ok DAYTIME frames (optionally a subset of dates), plus
    person count and number of ok frames. Ratio-of-sums shares are derived from these sums."""
    h = hourly_day(hourly)
    if dates is not None:
        h = h.filter(pl.col("date").is_in(list(dates)))
    return (
        h.group_by("camera_id")
        .agg(
            pl.col("n_frames_ok").sum().alias("n_ok"),
            *[pl.col(f"sum_{c}").sum().alias(c) for c in VEHICLES + ["person"]],
        )
        .sort("camera_id")
    )


def vehicle_matrix(cc: pl.DataFrame, moto_scale: float | np.ndarray = 1.0) -> np.ndarray:
    """(n_cameras, 4) vehicle counts [car, motorcycle, bus, truck]; motorcycle column optionally
    scaled (scalar or per-camera) to simulate under-detection."""
    m = cc.select(VEHICLES).to_numpy().astype(float)
    m[:, 1] = m[:, 1] * moto_scale
    return m


def percentile_rank(x: np.ndarray) -> np.ndarray:
    """Average-rank percentile in [0, 1] (ties get the mean rank)."""
    from scipy.stats import rankdata

    x = np.asarray(x, dtype=float)
    if len(x) <= 1:
        return np.zeros(len(x))
    return (rankdata(x, method="average") - 1) / (len(x) - 1)


def bootstrap_ci(values: np.ndarray, stat, n_boot: int = 2000, seed: int = SEED,
                 alpha: float = 0.05) -> tuple[float, float]:
    """Percentile bootstrap CI of ``stat(values_resampled)`` resampling rows (cameras)."""
    rng = np.random.default_rng(seed)
    n = len(values)
    out = np.empty(n_boot)
    for i in range(n_boot):
        out[i] = stat(values[rng.integers(0, n, n)])
    return float(np.nanpercentile(out, 100 * alpha / 2)), float(np.nanpercentile(out, 100 * (1 - alpha / 2)))


def camera_box_area(data_root: Path, cams: list[str], conf: float) -> np.ndarray:
    """Median vehicle box area (px^2, detections with conf >= ``conf`` in daytime frames) per camera:
    a proxy for how far/small the view is (small boxes -> motorcycles most likely missed).
    NaN for cameras without detections."""
    from pipeline.detector import active_paths

    d = (
        pl.scan_parquet(active_paths(Path(data_root))[0])
        .filter(pl.col("class_name").is_in(VEHICLES) & (pl.col("conf") >= conf)
                & pl.col("ts").dt.hour().is_between(*DAY_HOURS))
        .select("camera_id", ((pl.col("x2") - pl.col("x1")) * (pl.col("y2") - pl.col("y1"))).alias("area"))
        .group_by("camera_id").agg(pl.col("area").median())
        .collect()
    )
    m = dict(zip(d["camera_id"].to_list(), d["area"].to_list()))
    return np.array([m.get(c, np.nan) for c in cams], dtype=float)

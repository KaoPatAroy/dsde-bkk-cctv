"""Box utilities shared by detection consumers.

RT-DETR (ultralytics) can emit boxes that extend past the image (negative coordinates, x2 beyond
the width). Any consumer that matches or draws boxes must clip them to the frame first.
"""

from __future__ import annotations

from pathlib import Path

import polars as pl

DEFAULT_WH = (352, 288)  # most common frame size; used when a path is missing from inventory
MIN_SIDE_PX = 1.0  # boxes thinner than this after clipping are dropped


def clip_to_frame(det: pl.DataFrame, inventory: pl.DataFrame | None) -> pl.DataFrame:
    """Clip x1..y2 to each frame's own width/height (joined on ``path``) and drop degenerate boxes.

    ``inventory`` needs columns path, width, height (bronze/inventory.parquet). Paths missing from it
    fall back to ``DEFAULT_WH``.
    """
    if det.is_empty():
        return det
    if inventory is not None:
        sizes = inventory.select("path", pl.col("width").alias("_w"), pl.col("height").alias("_h"))
        det = det.join(sizes, on="path", how="left")
    else:
        det = det.with_columns(_w=pl.lit(None, pl.Int32), _h=pl.lit(None, pl.Int32))
    w = pl.col("_w").fill_null(DEFAULT_WH[0]).cast(pl.Float32)
    h = pl.col("_h").fill_null(DEFAULT_WH[1]).cast(pl.Float32)
    clipped = det.with_columns(
        x1=pl.col("x1").clip(0.0, w), x2=pl.col("x2").clip(0.0, w),
        y1=pl.col("y1").clip(0.0, h), y2=pl.col("y2").clip(0.0, h),
    )
    keep = ((pl.col("x2") - pl.col("x1")) >= MIN_SIDE_PX) & ((pl.col("y2") - pl.col("y1")) >= MIN_SIDE_PX)
    return clipped.filter(keep).drop("_w", "_h")


def load_inventory(data_root: Path) -> pl.DataFrame | None:
    """Frame sizes from bronze inventory, or None if not available."""
    p = Path(data_root) / "bronze" / "inventory.parquet"
    return pl.read_parquet(p, columns=["path", "width", "height"]) if p.exists() else None

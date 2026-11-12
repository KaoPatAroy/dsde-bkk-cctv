"""A3 trust gate: per-frame quality metrics and an ok / failure-reason status.

Two stages, so thresholds can be re-tuned without re-reading 61k images:

1. ``compute_metrics``  -> data/bronze/frame_metrics.parquet (one row per file, raw metrics)
2. ``apply_gate``       -> data/bronze/frame_quality.parquet (one row per expected slot, incl.
                           ``missing`` slots) and data/bronze/camera_quality.parquet

Frames are decoded from bytes in memory (``pipeline.ingest.decode_bytes``). Work is split by
camera (one task per camera) so the previous frame of the same camera is available for the
frozen-frame metrics. Thresholds are the named constants below, each with the evidence behind
it; the full tuning log is in docs/reports/A2_A3_pilot_quality.md.
"""

from __future__ import annotations

import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import cv2
import imagehash
import numpy as np
import polars as pl
from PIL import Image

from pipeline import config
from pipeline.ingest import decode_bytes, is_truncated_jpeg

# ---------------------------------------------------------------------------------------------
# Thresholds. Chosen from the full-week metric distributions plus visual inspection of frames
# around/beyond each cut (montages; list of checked frames in docs/reports/A2_A3_pilot_quality.md).
# ---------------------------------------------------------------------------------------------
# Blank: all 504 white PNG placeholders have gray std 0.0; every other frame has std >= 17.8
# (p1 = 17.8), so any cut in 1..17 gives the same result. 6 leaves margin.
BLANK_STD = 6.0
# Colour-bar "no signal" test pattern (SMPTE bars, cameras 1804/432, 33 frames): ~48 % of pixels
# are pure saturated primaries; the highest real frame is 7 % (a red bus filling the view).
COLORBAR_PURE_FRAC = 0.30
# Truncated / partly decoded JPEG: decoder fills missing data with (B,G,R)=(0,~135,0). Real frames
# have 0 % of such pixels; the 17 affected frames (4 cameras, mostly 500) range 2.3 %..91 %.
# Even 2 % marks a smeared, corrupt region (visually confirmed), so the cut is 2 %.
GREEN_FILL_FRAC = 0.02
CORRUPT_FLAT_ROWS = 0.30  # trailing constant rows (grey-filled truncation); unused in practice
# Frozen: mean |gray - previous gray| of the same camera. 599 frames have 0.0 (byte-identical
# decode); the next lowest in the whole week is 2.4, nothing lies in 0.35..2.2, so the cut is
# not sensitive. The dHash condition is a safety net against a rare same-pixels coincidence.
FROZEN_MAD = 0.35
FROZEN_HASH_DIST = 2
# Dark: night is NOT automatically unusable. Even the darkest frames (cam 1028 at 19-20h,
# mean gray 29-35) show lit vehicles/headlights (visual check), so "dark" needs both a low mean
# AND a low 99th percentile (no light sources at all). 0 frames in the week meet that: the
# lowest p99 is 117 (hazy but vehicles visible).
DARK_MEAN = 35.0
DARK_P99 = 90.0
# Glare/washout: judged on the lower 60 % of the frame (sky is often saturated on overcast
# days and is harmless). Max in the week is 23 % and that frame is a white bus, not glare, so a
# cut at 40 % flags 0 frames but would catch true sun-glare/white-out.
# A global-brightness rule (mean gray > 200) was tried and dropped: its one hit (cam 170, bright
# haze) still shows clear vehicles.
GLARE_ROAD_PCT = 40.0
# Blur/fog: Laplacian variance. Typical frames are 100..30000 (p1 = 97). The ~25 frames below 45
# are almost all night fog/lens condensation on cam 370 plus rain haze on cams 126/529. Below 25
# no vehicle is discernible (checked); 25..45 are hazy but a car/motorcycle is still visible
# (e.g. cam 370 L=30, L=46), so the cut stays at 25 to avoid rejecting usable frames.
BLUR_LAP_VAR = 25.0


def _gray_metrics(gray: np.ndarray, img: np.ndarray) -> dict:
    h = gray.shape[0]
    road = gray[int(h * 0.4):]  # lower 60 %: road surface (the upper part is mostly sky)
    b, g, r = (img[..., k] for k in range(3))
    mx, mn = img.max(axis=-1).astype(np.int16), img.min(axis=-1).astype(np.int16)
    lap = cv2.Laplacian(gray, cv2.CV_64F)
    p = np.percentile(gray, [1, 50, 99])
    # trailing run of (near) constant rows -> truncated / grey-filled JPEG
    row_std = gray.std(axis=1)
    flat = row_std < 1.0
    run = 0
    for v in flat[::-1]:
        if not v:
            break
        run += 1
    return {
        "gray_mean": float(gray.mean()),
        "gray_std": float(gray.std()),
        "gray_p01": float(p[0]),
        "gray_p50": float(p[1]),
        "gray_p99": float(p[2]),
        "lap_var": float(lap.var()),
        "sat_pct": float((gray >= 250).mean() * 100),
        "flat_tail_frac": run / gray.shape[0],
        "sat_pct_road": float((road >= 250).mean() * 100),
        # JPEG decoders fill missing (truncated) data with (B,G,R)=(0,~135,0)
        "green_fill_frac": float(((b <= 10) & (r <= 10) & (g >= 120) & (g <= 150)).mean()),
        # share of pure saturated primaries (SMPTE colour-bar "no signal" pattern is ~50 %)
        "pure_color_frac": float(
            (
                ((mx - mn) >= 150)
                & np.all((img <= 40) | (img >= 215), axis=-1)
            ).mean()
        ),
    }


def _is_unusable(row: dict) -> bool:
    """Blank / colour-bar / partly decoded / truncated frame: never a reference for 'frozen'."""
    return bool(
        row["gray_std"] < BLANK_STD
        or row["pure_color_frac"] > COLORBAR_PURE_FRAC
        or row["green_fill_frac"] > GREEN_FILL_FRAC
        or row["flat_tail_frac"] > CORRUPT_FLAT_ROWS
        or row["jpeg_truncated"]
    )


def _camera_task(args: tuple[str, list[tuple[str, str]], str]) -> list[dict]:
    cam, items, root = args
    rows = []
    prev_gray = None
    prev_dhash = None
    for rel, ts in items:
        row: dict = {"path": rel, "camera_id": cam}
        try:
            data = (Path(root) / rel).read_bytes()
        except OSError:
            row["decode_ok"] = False
            rows.append(row)
            continue
        img, _fmt, _trailer, _err = decode_bytes(data)
        if img is None:
            row["decode_ok"] = False
            rows.append(row)
            prev_gray = prev_dhash = None
            continue
        gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        row["decode_ok"] = True
        row["jpeg_truncated"] = is_truncated_jpeg(data)
        row.update(_gray_metrics(gray, img))
        pil = Image.fromarray(gray)
        dh = imagehash.dhash(pil)
        ph = imagehash.phash(pil)
        row["dhash"] = str(dh)
        row["phash"] = str(ph)
        if prev_gray is not None:
            row["dhash_dist_prev"] = int(dh - prev_dhash[0])
            row["phash_dist_prev"] = int(ph - prev_dhash[1])
            if prev_gray.shape == gray.shape:
                row["mad_prev"] = float(np.abs(gray.astype(np.int16) - prev_gray).mean())
        if not _is_unusable(row):  # keep the last good frame as the frozen reference
            prev_gray = gray.astype(np.int16)
            prev_dhash = (dh, ph)
        rows.append(row)
    return rows


def compute_metrics(workers: int = 16) -> pl.DataFrame:
    inv = pl.read_parquet(config.BRONZE / "inventory.parquet").sort(["camera_id", "ts"])
    tasks = []
    for (cam,), g in inv.group_by("camera_id", maintain_order=True):
        tasks.append((cam, list(zip(g["path"].to_list(), g["ts"].cast(pl.String).to_list(),
                                    strict=True)), str(config.IMAGES_DIR)))
    with ProcessPoolExecutor(workers) as ex:
        rows = [r for part in ex.map(_camera_task, tasks) for r in part]
    schema = {
        "path": pl.String, "camera_id": pl.String, "decode_ok": pl.Boolean,
        "gray_mean": pl.Float64, "gray_std": pl.Float64, "gray_p01": pl.Float64,
        "gray_p50": pl.Float64, "gray_p99": pl.Float64, "lap_var": pl.Float64,
        "sat_pct": pl.Float64, "flat_tail_frac": pl.Float64,
        "sat_pct_road": pl.Float64, "green_fill_frac": pl.Float64,
        "pure_color_frac": pl.Float64, "jpeg_truncated": pl.Boolean, "dhash": pl.String,
        "phash": pl.String, "dhash_dist_prev": pl.Int32, "phash_dist_prev": pl.Int32,
        "mad_prev": pl.Float64,
    }
    m = pl.DataFrame(rows, schema=schema)
    return inv.select("path", "ts", "format", "width", "height").join(m, on="path", how="left")


def classify(r: dict) -> str:
    """Status of one frame from its metrics (first matching rule wins).

    corrupt (undecodable) > blank (white placeholder, colour bars) >
    corrupt (partial decode, no EOI)
    > frozen > dark > glare > blur > ok.
    """
    if not r["decode_ok"]:
        return "corrupt"
    if r["gray_std"] < BLANK_STD or r["pure_color_frac"] > COLORBAR_PURE_FRAC:
        return "blank"
    if (
        r["green_fill_frac"] > GREEN_FILL_FRAC
        or r["flat_tail_frac"] > CORRUPT_FLAT_ROWS
        or r["jpeg_truncated"]
    ):
        return "corrupt"
    if (
        r["mad_prev"] is not None
        and r["mad_prev"] < FROZEN_MAD
        and r["dhash_dist_prev"] is not None
        and r["dhash_dist_prev"] <= FROZEN_HASH_DIST
    ):
        return "frozen"
    if r["gray_mean"] < DARK_MEAN and r["gray_p99"] < DARK_P99:
        return "dark"
    if r["sat_pct_road"] > GLARE_ROAD_PCT:
        return "glare"
    if r["lap_var"] < BLUR_LAP_VAR:
        return "blur"
    return "ok"


def apply_gate(metrics: pl.DataFrame, slots: pl.DataFrame) -> tuple[pl.DataFrame, pl.DataFrame]:
    status = [classify(r) for r in metrics.iter_rows(named=True)]
    m = metrics.with_columns(pl.Series("status", status))
    fq = slots.join(m.drop("ts"), on=["camera_id", "path"], how="left").with_columns(
        pl.when(pl.col("is_missing")).then(pl.lit("missing")).otherwise(pl.col("status"))
        .alias("status")
    )
    cq = camera_summary(fq)
    return fq, cq


def camera_summary(fq: pl.DataFrame) -> pl.DataFrame:
    base = fq.group_by("camera_id").agg(
        pl.len().alias("n_expected"),
        (pl.col("status") != "missing").sum().alias("n_frames_total"),
        (pl.col("status") == "ok").sum().alias("n_frames_ok"),
    )
    fails = (
        fq.filter(~pl.col("status").is_in(["ok"]))
        .group_by(["camera_id", "status"]).len()
        .sort(["camera_id", "len"], descending=[False, True])
        .group_by("camera_id", maintain_order=True)
        .agg(pl.col("status").first().alias("main_fail_reason"))
    )
    wide = (
        fq.group_by(["camera_id", "status"]).len()
        .pivot(on="status", index="camera_id", values="len").fill_null(0)
    )
    out = base.join(fails, on="camera_id", how="left").join(wide, on="camera_id", how="left")
    return out.with_columns(
        (pl.col("n_frames_ok") / pl.col("n_expected")).alias("ai_ready_pct")
    ).sort("camera_id")


def run(gate_only: bool = False, metrics_only: bool = False, workers: int = 16) -> None:
    """Frame metrics (from the bronze inventory) then the quality gate."""
    config.BRONZE.mkdir(parents=True, exist_ok=True)
    mpath = config.BRONZE / "frame_metrics.parquet"
    if gate_only:
        metrics = pl.read_parquet(mpath)
    else:
        metrics = compute_metrics(workers)
        metrics.write_parquet(mpath)
    if metrics_only:
        return
    slots = pl.read_parquet(config.BRONZE / "slots.parquet")
    fq, cq = apply_gate(metrics, slots)
    fq.write_parquet(config.BRONZE / "frame_quality.parquet")
    cq.write_parquet(config.BRONZE / "camera_quality.parquet")
    print(fq.group_by("status").len().sort("len", descending=True))
    print(cq.select("ai_ready_pct").describe())


def main() -> None:
    run("--gate-only" in sys.argv, "--metrics-only" in sys.argv)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()

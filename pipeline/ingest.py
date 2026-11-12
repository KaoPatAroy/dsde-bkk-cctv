"""A2 ingest: file inventory -> data/bronze/inventory.parquet and slot grid -> slots.parquet.

Inventory: one row per image file (all of them, including undecodable ones). Raw files are only
read, never written. Decoding happens from bytes in memory: JPEGs are trimmed after the last EOI
marker (FF D9) because most files carry ~600 bytes of HTML after it; PNG-with-.jpg-name files are
detected by magic bytes and decoded as PNG.

Slot rule (``build_slots``). Observed capture pattern: the network is swept in ~80 s batches
every 5 minutes, each batch covering about half of the cameras, so every camera is captured every
~10 min (540-660 s, stable phase per camera) rather than on a shared 10-min grid. A fixed
10-min grid would therefore create fake gaps, and network-wide "rounds" do not exist at a
10-min level. We use a per-camera grid instead:

* interior gap between two consecutive files of one camera (same day) of g seconds hides
  ``max(0, floor((g + 150) / 600) - 1)`` slots: gaps below 1050 s are not missing slots, 1050-1649 s
  is one, 1650-2249 s two, ... Evidence: the per-camera gap histogram has a distinct spike at
  890-910 s (~650 gaps, 485 at exactly 900 s) between normal ~600 s neighbours, i.e. a one-time
  +5 min phase shift of that camera, not a lost frame (almost nothing near 1200 s; per camera-day
  span/600 + 1 - n is only ~0.6 slots). Such gaps get no fake slot row;
* leading / trailing slots: the camera's expected first / last capture of the day is its median
  time-of-day over the 7 days; slots missing before the first / after the last file are counted
  with the same rule against that expectation. This is what exposes the 27 Aug morning outage;
* the grid is not clipped to a fixed hour range: every capture on disk is a slot, so the last
  captures of the evening (up to 21:0x, hour 21: 354 files) are included as the final slot of
  each day, and ``ai_ready`` denominators are the stored slots.
Missing slots get an interpolated timestamp. ``cluster_rounds`` (single-linkage on the sorted
network-wide timestamps) is kept to recover the 5-min batches for network-level outage checks.
"""

from __future__ import annotations

import re
import sys
from concurrent.futures import ProcessPoolExecutor
from datetime import datetime, timedelta
from pathlib import Path

import cv2
import numpy as np
import polars as pl

from pipeline import config

JPEG_SOI = b"\xff\xd8\xff"
PNG_SIG = b"\x89PNG\r\n\x1a\n"
EOI = b"\xff\xd9"

# Filename: {camera_id}_{location}_{detail}_{YYYYMMDD}_{HHMMSS}.jpg ; location may contain "_".
_TS_RE = re.compile(r"_(\d{8})_(\d{6})$")

# Batches (~80 s sweeps every 5 min) are separated by gaps larger than this.
BATCH_GAP_SECONDS = 100
SLOT_S = 600  # nominal per-camera capture period
# A gap g hides floor((g + 150) / 600) - 1 slots: 900 s gaps are NOT missing slots (see docstring).
SLOT_TOLERANCE_S = 150


def parse_filename(name: str) -> tuple[str, datetime] | None:
    """Return (camera_id, naive local datetime) from an image filename, or None if unparsable."""
    stem = name.rsplit(".", 1)[0] if "." in name else name
    m = _TS_RE.search(stem)
    if not m:
        return None
    cam = stem.split("_", 1)[0]
    try:
        ts = datetime.strptime(m.group(1) + m.group(2), "%Y%m%d%H%M%S")
    except ValueError:
        return None
    return cam, ts


def sniff_format(data: bytes) -> str:
    if data.startswith(PNG_SIG):
        return "png"
    if data.startswith(JPEG_SOI):
        return "jpeg"
    return "unknown"


def trim_jpeg(data: bytes) -> tuple[bytes, bool]:
    """Cut anything after the last EOI marker. Returns (trimmed, had_trailer)."""
    i = data.rfind(EOI)
    if i < 0:
        return data, False
    end = i + 2
    return data[:end], end < len(data)


def is_truncated_jpeg(data: bytes) -> bool:
    """JPEG without an EOI marker (cut off mid-stream)."""
    return sniff_format(data) == "jpeg" and data.rfind(EOI) < 0


def decode_bytes(data: bytes) -> tuple[np.ndarray | None, str, bool, str | None]:
    """Decode image bytes in memory. Returns (BGR array|None, format, has_trailer, error)."""
    fmt = sniff_format(data)
    trailer = False
    if fmt == "unknown":
        return None, fmt, False, "unknown magic bytes"
    if fmt == "jpeg":
        data, trailer = trim_jpeg(data)
    img = cv2.imdecode(np.frombuffer(data, dtype=np.uint8), cv2.IMREAD_COLOR)
    if img is None:
        return None, fmt, trailer, "decode failed"
    return img, fmt, trailer, None


def _inspect(args: tuple[str, str]) -> dict:
    rel, root = args
    p = Path(root) / rel
    parsed = parse_filename(p.name)
    row = {
        "camera_id": parsed[0] if parsed else p.parent.name,
        "path": rel,
        "ts": parsed[1] if parsed else None,
        "format": "unknown",
        "size_bytes": 0,
        "has_trailer": False,
        "jpeg_truncated": False,
        "decode_ok": False,
        "width": None,
        "height": None,
        "error": None,
    }
    try:
        data = p.read_bytes()
    except OSError as e:
        row["error"] = f"read: {e}"
        return row
    row["size_bytes"] = len(data)
    img, fmt, trailer, err = decode_bytes(data)
    row.update(format=fmt, has_trailer=trailer, error=err)
    row["jpeg_truncated"] = is_truncated_jpeg(data)
    if img is not None:
        row.update(decode_ok=True, height=int(img.shape[0]), width=int(img.shape[1]))
    if parsed is None:
        row["error"] = (row["error"] + "; " if row["error"] else "") + "unparsable filename"
    return row


def list_files(root: Path, cameras: list[str] | None = None) -> list[str]:
    out = []
    keep = set(cameras) if cameras else None
    for d in sorted(p for p in root.iterdir() if p.is_dir()):
        if keep is not None and d.name not in keep:
            continue
        for f in sorted(d.iterdir()):
            if f.is_file():
                out.append(f"{d.name}/{f.name}")
    return out


def build_inventory(
    root: Path = config.IMAGES_DIR, workers: int = 16, cameras: list[str] | None = None
) -> pl.DataFrame:
    files = list_files(root, cameras)
    with ProcessPoolExecutor(workers) as ex:
        rows = list(ex.map(_inspect, [(f, str(root)) for f in files], chunksize=256))
    schema = {
        "camera_id": pl.String, "path": pl.String, "ts": pl.Datetime("us"),
        "format": pl.String, "size_bytes": pl.Int64, "has_trailer": pl.Boolean,
        "jpeg_truncated": pl.Boolean,
        "decode_ok": pl.Boolean, "width": pl.Int32, "height": pl.Int32, "error": pl.String,
    }
    return pl.DataFrame(rows, schema=schema)


def cluster_rounds(times: list[datetime], gap_seconds: int = BATCH_GAP_SECONDS) -> list[int]:
    """Assign a batch index (0-based, in time order) to each timestamp (single-linkage on gaps).

    Input need not be sorted; output is aligned with input order.
    """
    order = sorted(range(len(times)), key=lambda i: times[i])
    rounds = [0] * len(times)
    r = 0
    for k, i in enumerate(order):
        if k and (times[i] - times[order[k - 1]]).total_seconds() > gap_seconds:
            r += 1
        rounds[i] = r
    return rounds


def _tod(t: datetime) -> int:
    return t.hour * 3600 + t.minute * 60 + t.second


def missing_between(gap_seconds: float) -> int:
    """Number of whole capture slots hidden in a gap between two consecutive files."""
    return max(0, int((gap_seconds + SLOT_TOLERANCE_S) // SLOT_S) - 1)


def build_slots(inv: pl.DataFrame) -> pl.DataFrame:
    """One row per expected (camera, slot): ts, path (null if missing), is_missing, date, hour."""
    df = inv.filter(pl.col("ts").is_not_null()).sort(["camera_id", "ts"])
    rows: list[dict] = []
    for (cam,), g in df.group_by("camera_id", maintain_order=True):
        ts_list = g["ts"].to_list()
        paths = g["path"].to_list()
        by_day: dict = {}
        for t, p in zip(ts_list, paths, strict=True):
            by_day.setdefault(t.date(), []).append((t, p))
        exp_first = float(np.median([_tod(v[0][0]) for v in by_day.values()]))
        exp_last = float(np.median([_tod(v[-1][0]) for v in by_day.values()]))
        for items in by_day.values():
            lead = missing_between(_tod(items[0][0]) - exp_first)
            for k in range(lead, 0, -1):
                rows.append((cam, items[0][0] - timedelta(seconds=SLOT_S * k), None))
            for i, (t, p) in enumerate(items):
                rows.append((cam, t, p))
                if i + 1 < len(items):
                    t2 = items[i + 1][0]
                    gap = (t2 - t).total_seconds()
                    m = missing_between(gap)
                    for k in range(1, m + 1):
                        rows.append((cam, t + timedelta(seconds=gap * k / (m + 1)), None))
            trail = missing_between(exp_last - _tod(items[-1][0]))
            for k in range(1, trail + 1):
                rows.append((cam, items[-1][0] + timedelta(seconds=SLOT_S * k), None))
    slots = pl.DataFrame(
        rows, schema={"camera_id": pl.String, "ts": pl.Datetime("us"), "path": pl.String},
        orient="row",
    )
    return (
        slots.with_columns(
            pl.col("path").is_null().alias("is_missing"),
            pl.col("ts").dt.date().alias("date"),
            pl.col("ts").dt.hour().cast(pl.Int8).alias("hour"),
        )
        .sort(["camera_id", "ts"])
    )


def run(slots_only: bool = False, cameras: list[str] | None = None, workers: int = 16) -> None:
    """Build bronze inventory + slots (optionally for a camera subset)."""
    config.BRONZE.mkdir(parents=True, exist_ok=True)
    if slots_only:
        inv = pl.read_parquet(config.BRONZE / "inventory.parquet")
    else:
        inv = build_inventory(workers=workers, cameras=cameras)
        inv.write_parquet(config.BRONZE / "inventory.parquet")
    slots = build_slots(inv)
    slots.write_parquet(config.BRONZE / "slots.parquet")
    print(f"inventory rows: {inv.height}")
    print(inv.group_by("format").len().sort("len", descending=True))
    n_fail = int((~inv["decode_ok"]).sum())
    print("truncated jpeg:", int(inv["jpeg_truncated"].sum()))
    print("trailers:", int(inv["has_trailer"].sum()), "decode failures:", n_fail)
    print(f"slots: {slots.height}, missing: {int(slots['is_missing'].sum())}")


def main() -> None:
    run(slots_only="--slots-only" in sys.argv)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()

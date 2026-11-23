"""Every snapshot on the site (contract 0.8.0): one H.264 video per camera-day + one index per camera-day.

``snaps/{camera_id}/{date}.mp4``: every decodable photo of that camera-day, in time order, one frame per
second (frame ``n`` = seconds ``[n, n+1)``), full size (no thumbnails). ``snaps/{camera_id}/{date}.json``:
one row per planned 10-minute slot (``bronze/frame_quality``) with its status, the frame number in the
video (``null`` = no photo: missing or undecodable) and the active detector's boxes on usable frames.
Missing photo is not zero traffic. Videos compress the near-identical CCTV frames to ~37% of the JPEGs.

Reads ``cctv_images`` read-only; needs ``ffmpeg`` on PATH. Run:
``python -m uv run python -m pipeline.snapshots [--cams 938 395] [--dates 2026-08-27] [--workers 4]``
"""

from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import sys
from collections import Counter
from concurrent.futures import ProcessPoolExecutor, as_completed
from pathlib import Path

import cv2
import numpy as np
import polars as pl

from pipeline import config, detector
from pipeline.ingest import decode_bytes

CLASSES = ["car", "motorcycle", "bus", "truck", "person"]  # box class codes 0..4 in the index
VEHICLES = set(CLASSES[:4])
BOX_SCALE = 1000  # box coordinates are 0..1000 of the photo's width / height
CRF = 28  # checked by eye on CAM-938: looks like the JPEG at ~37% of its size
GOP = 12  # a keyframe every 12 frames: a seek decodes at most 11 frames


def snap_rel(cam: str, date: str, ext: str) -> str:
    return f"snaps/{cam}/{date}.{ext}"


def slot_rows(day: pl.DataFrame, boxes: dict[str, list], decodable: set[str]) -> tuple[list[dict], list[str]]:
    """Index rows for one camera-day (``day`` = frame_quality rows, sorted by ts) + the video's frame order.

    ``boxes``: path -> [[class_code, x1, y1, x2, y2]] (0..1000), usable frames only; ``decodable``: paths
    that decode. A slot gets a frame number only when its photo decodes; boxes only when it is usable.
    """
    rows, order = [], []
    for r in day.iter_rows(named=True):
        path = r["path"]
        frame = None
        if path is not None and path in decodable:
            frame = len(order)
            order.append(path)
        bx = boxes.get(path, []) if (frame is not None and r["status"] == "ok") else []
        rows.append({
            "ts": r["ts"].strftime("%Y-%m-%dT%H:%M:%S"),
            "status": r["status"],
            "frame": frame,
            "boxes": bx if r["status"] == "ok" and frame is not None else None,
            "ai_vehicles": sum(1 for b in bx if CLASSES[b[0]] in VEHICLES) if r["status"] == "ok" and frame is not None else None,
            "ai_motorcycles": sum(1 for b in bx if b[0] == 1) if r["status"] == "ok" and frame is not None else None,
        })
    return rows, order


def target_size(sizes: list[tuple[int, int]]) -> tuple[int, int]:
    """The camera-day's most common photo size, rounded up to even numbers (H.264 4:2:0 needs even)."""
    w, h = Counter(sizes).most_common(1)[0][0]
    return w + w % 2, h + h % 2


def _encode(task: dict) -> tuple[str, str, int, int, str | None]:
    """Worker: decode the photos, pipe them to ffmpeg, write the video and the index."""
    out = Path(task["out"])
    decoded = [decode_bytes((config.IMAGES_DIR / path).read_bytes())[0] for path in task["order"]]
    sizes = [(f.shape[1], f.shape[0]) for f in decoded if f is not None]
    if not sizes:
        return task["cam"], task["date"], 0, 0, "no photo decoded"
    w, h = target_size(sizes)
    # A photo the inventory called decodable but that fails now keeps its place as a gray frame,
    # so every later slot still points at its own frame.
    frames = [f if f is not None else np.full((h, w, 3), 128, np.uint8) for f in decoded]
    video = out / snap_rel(task["cam"], task["date"], "mp4")
    video.parent.mkdir(parents=True, exist_ok=True)
    cmd = [task["ffmpeg"], "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{w}x{h}",
           "-r", "1", "-i", "-", "-c:v", "libx264", "-crf", str(CRF), "-preset", "slow", "-g", str(GOP),
           "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(video)]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stderr=subprocess.PIPE)
    for img in frames:
        if img.ndim == 2:
            img = cv2.cvtColor(img, cv2.COLOR_GRAY2BGR)
        if (img.shape[1], img.shape[0]) != (w, h):
            img = cv2.resize(img, (w, h), interpolation=cv2.INTER_AREA)
        proc.stdin.write(np.ascontiguousarray(img[:, :, :3]).tobytes())
    proc.stdin.close()
    err = proc.stderr.read().decode(errors="replace")
    if proc.wait() != 0:
        return task["cam"], task["date"], 0, 0, err.strip()[:300]
    index = {"camera_id": task["cam"], "date": task["date"], "video": snap_rel(task["cam"], task["date"], "mp4"),
             "fps": 1, "width": w, "height": h, "box_scale": BOX_SCALE, "classes": CLASSES,
             "slots": task["rows"]}
    (out / snap_rel(task["cam"], task["date"], "json")).write_text(
        json.dumps(index, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return task["cam"], task["date"], len(frames), video.stat().st_size, None


def build_tasks(root: Path, out: Path, cams: list[str] | None, dates: list[str] | None) -> list[dict]:
    fq = pl.read_parquet(root / "bronze" / "frame_quality.parquet").select("camera_id", "ts", "path", "status", "date")
    fq = fq.with_columns(pl.col("ts").dt.strftime("%Y-%m-%d").alias("day"))
    if cams:
        fq = fq.filter(pl.col("camera_id").is_in(cams))
    if dates:
        fq = fq.filter(pl.col("day").is_in(dates))
    inv = pl.read_parquet(root / "bronze" / "inventory.parquet").select("path", "decode_ok", "width", "height")
    decodable = set(inv.filter(pl.col("decode_ok"))["path"].to_list())
    size = {r["path"]: (r["width"], r["height"]) for r in inv.iter_rows(named=True)}
    det_path, _, conf = detector.active_paths(root)
    det = (pl.read_parquet(det_path, columns=["path", "class_name", "conf", "x1", "y1", "x2", "y2"])
           .filter((pl.col("conf") >= conf) & pl.col("class_name").is_in(CLASSES) & pl.col("path").is_in(fq["path"].drop_nulls().to_list())))
    boxes: dict[str, list] = {}
    for b in det.iter_rows(named=True):
        w, h = size.get(b["path"], (352, 288))
        boxes.setdefault(b["path"], []).append([
            CLASSES.index(b["class_name"]),
            round(b["x1"] / w * BOX_SCALE), round(b["y1"] / h * BOX_SCALE),
            round(b["x2"] / w * BOX_SCALE), round(b["y2"] / h * BOX_SCALE)])
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        raise SystemExit("ffmpeg not found on PATH")
    tasks = []
    for (cam, day), g in fq.sort("camera_id", "ts").group_by(["camera_id", "day"], maintain_order=True):
        rows, order = slot_rows(g, boxes, decodable)
        if order:
            tasks.append({"cam": cam, "date": day, "rows": rows, "order": order, "out": str(out), "ffmpeg": ffmpeg})
    return tasks


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--data-root", type=Path, default=config.DATA)
    ap.add_argument("--out", type=Path, default=config.DASHBOARD_DATA)
    ap.add_argument("--cams", nargs="*")
    ap.add_argument("--dates", nargs="*")
    ap.add_argument("--workers", type=int, default=4)
    a = ap.parse_args()
    tasks = build_tasks(a.data_root, a.out, a.cams, a.dates)
    print(f"{len(tasks)} camera-days -> {a.out / 'snaps'}", flush=True)
    total, frames, failed = 0, 0, []
    with ProcessPoolExecutor(max_workers=a.workers) as pool:
        futures = [pool.submit(_encode, t) for t in tasks]
        for i, f in enumerate(as_completed(futures), 1):
            cam, day, n, size, err = f.result()
            if err:
                failed.append(f"{cam} {day}: {err}")
            total += size
            frames += n
            if i % 50 == 0 or i == len(tasks):
                print(f"  {i}/{len(tasks)}  {frames} frames  {total / 1e6:.0f} MB", flush=True)
    for line in failed:
        print("  FAILED", line)
    print(f"done: {frames} frames in {len(tasks) - len(failed)} videos, {total / 1e6:.0f} MB")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()

"""A6 detection run: COCO-pretrained YOLO over ``ok`` frames -> data/silver/detections.parquet.

Input : data/bronze/frame_quality.parquet (frames with status ``ok`` only; the trust gate).
Output: one row per detection (camera_id, ts, path, class_name, class_id, conf, x1..y2 in
        ORIGINAL pixels, model, imgsz). Detections are kept at a low confidence floor
        (``CONF_FLOOR``) so the operating threshold can be chosen later from labels (issue #5).

Frames are decoded with ``pipeline.ingest.decode_bytes`` (trailer trim, PNG sniff). The run is
resumable: frames are processed in fixed chunks, each chunk writes its own part file
(``data/silver/_parts/<tag>/``) and finished chunks are skipped on restart.

Accuracy is NOT measured here (no labels yet). Usage:
    python -m pipeline.detect --model yolo11s --imgsz 640                # all ok frames
    python -m pipeline.detect --pilot --model yolo11m --imgsz 960        # 10 pilot cameras
Pilot / comparison runs write to data/silver/detections_cmp/<tag>.parquet.
"""

from __future__ import annotations

import argparse
import hashlib
import logging
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import polars as pl

from pipeline import config
from pipeline.ingest import decode_bytes

log = logging.getLogger("pipeline.detect")

# COCO class id -> name for the six classes we keep.
COCO_KEEP: dict[int, str] = {
    0: "person", 1: "bicycle", 2: "car", 3: "motorcycle", 5: "bus", 7: "truck",
}
CONF_FLOOR = 0.10  # stored at this floor; choose the real threshold later from labels
DEFAULT_MODEL = "yolo26m"  # chosen on the pilot comparison, see docs/reports/A6_detection_run.md
DEFAULT_IMGSZ = 640  # larger sizes (960/1280) lost motorcycles and added car->truck confusion
CHUNK = 1024  # frames per resumable part file
BATCH = 32
READ_WORKERS = 8  # image decode threads
DEVICE = 0  # CUDA device index
MODEL_DIR = config.DATA / "cache" / "models"
CMP_DIR = config.SILVER / "detections_cmp"
PARTS_DIR = config.SILVER / "_parts"

SCHEMA = {
    "camera_id": pl.String, "ts": pl.Datetime("us"), "path": pl.String,
    "class_name": pl.String, "class_id": pl.Int16, "conf": pl.Float32,
    "x1": pl.Float32, "y1": pl.Float32, "x2": pl.Float32, "y2": pl.Float32,
    "model": pl.String, "imgsz": pl.Int32,
}


def keep_detection(class_id: int, conf: float, floor: float = CONF_FLOOR) -> bool:
    """True for the kept COCO classes with conf >= floor."""
    return class_id in COCO_KEEP and conf >= floor


def boxes_to_rows(meta: dict, cls, conf, xyxy, model: str, imgsz: int) -> list[dict]:
    """Turn one frame's raw model output (parallel sequences) into detection rows."""
    rows = []
    for c, p, b in zip(cls, conf, xyxy, strict=True):
        c = int(c)
        if not keep_detection(c, float(p)):
            continue
        rows.append({
            **meta, "class_name": COCO_KEEP[c], "class_id": c, "conf": float(p),
            "x1": float(b[0]), "y1": float(b[1]), "x2": float(b[2]), "y2": float(b[3]),
            "model": model, "imgsz": imgsz,
        })
    return rows


def ok_frames(pilot: bool = False) -> pl.DataFrame:
    fq = pl.read_parquet(config.BRONZE / "frame_quality.parquet")
    df = (
        fq.filter(pl.col("status") == "ok").select("camera_id", "ts", "path")
        .sort("camera_id", "ts")
    )
    if pilot:
        df = df.filter(pl.col("camera_id").is_in(config.PILOT_CAMERAS))
    return df


def load_model(name: str):
    from ultralytics import YOLO

    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    return YOLO(str(MODEL_DIR / f"{name}.pt"))


def _read(rel: str):
    data = (config.IMAGES_DIR / rel).read_bytes()
    return decode_bytes(data)[0]


def _chunk_id(paths: list[str]) -> str:
    return hashlib.md5("\n".join(paths).encode()).hexdigest()[:12]


def part_tag(model: str, imgsz: int, scope: str) -> str:
    """Part-directory name. Includes everything that changes the output (model, size, floor)."""
    return f"{model}_{imgsz}_c{round(CONF_FLOOR * 100):03d}_{scope}"


def chunk_ids(paths: list[str], chunk: int = CHUNK) -> list[str]:
    """Ids of the chunks the current frame list is split into (order preserved)."""
    return [_chunk_id(paths[i:i + chunk]) for i in range(0, len(paths), chunk)]


def collect_parts(parts: Path, ids: list[str]) -> pl.DataFrame:
    """Concatenate ONLY the expected chunk files (stale parts from an older frame list are
    ignored) and drop exact duplicate boxes as a backstop."""
    frames = [pl.read_parquet(parts / f"{i}.parquet") for i in ids]
    det = pl.concat(frames) if frames else pl.DataFrame(schema=SCHEMA)
    return det.unique(
        subset=["path", "class_id", "x1", "y1", "x2", "y2"], keep="first", maintain_order=True
    )


def split_decoded(batch: list[tuple], imgs: list) -> tuple[list[tuple], list[str]]:
    """Separate (meta, image) pairs that decoded from the paths that did not."""
    valid = [(m, im) for m, im in zip(batch, imgs, strict=True) if im is not None]
    failed = [m[2] for m, im in zip(batch, imgs, strict=True) if im is None]
    return valid, failed


def frames_file(det_path: Path) -> Path:
    """Companion file listing the frames a detections file covers."""
    return det_path.with_name(det_path.stem + "_frames.parquet")


def run(frames: pl.DataFrame, model_name: str, imgsz: int, out: Path, tag: str) -> dict:
    """Detect on ``frames`` (camera_id, ts, path); write ``out`` and ``<out>_frames.parquet``.

    The frames file lists every frame of the run with ``decode_failed``; ``frame_counts`` uses it
    to tell "no detection" (zero counts) from "never processed / undecodable" (excluded).
    """
    model = load_model(model_name)
    parts = PARTS_DIR / tag
    parts.mkdir(parents=True, exist_ok=True)
    rows_all = frames.rows()
    n = len(rows_all)
    t_infer, n_done, n_infer = 0.0, 0, 0
    t_start = time.time()
    pool = ThreadPoolExecutor(READ_WORKERS)
    for ci in range(0, n, CHUNK):
        chunk = rows_all[ci:ci + CHUNK]
        cid = _chunk_id([r[2] for r in chunk])
        pf = parts / f"{cid}.parquet"
        if pf.exists():
            n_done += len(chunk)
            continue
        out_rows: list[dict] = []
        chunk_failed: list[str] = []
        for bi in range(0, len(chunk), BATCH):
            batch = chunk[bi:bi + BATCH]
            imgs = list(pool.map(_read, [r[2] for r in batch]))
            valid, failed = split_decoded(batch, imgs)
            for f in failed:
                log.warning("decode failed, frame excluded: %s", f)
            chunk_failed += failed
            if not valid:
                continue
            t0 = time.time()
            res = model.predict(
                [im for _, im in valid], imgsz=imgsz, conf=CONF_FLOOR, classes=list(COCO_KEEP),
                half=True, device=DEVICE, verbose=False,
            )
            t_infer += time.time() - t0
            n_infer += len(valid)
            for (m, _), r in zip(valid, res, strict=True):
                meta = {"camera_id": m[0], "ts": m[1], "path": m[2]}
                b = r.boxes
                out_rows += boxes_to_rows(
                    meta, b.cls.cpu().numpy(), b.conf.cpu().numpy(),
                    b.xyxy.cpu().numpy(), model_name, imgsz,
                )
        # failed list first, part last: the part file marks the chunk as done
        (parts / f"{cid}.failed").write_text("\n".join(chunk_failed), encoding="utf-8")
        pl.DataFrame(out_rows, schema=SCHEMA).write_parquet(pf)
        n_done += len(chunk)
        log.info("[%s] %d/%d frames, %.0fs elapsed", tag, n_done, n, time.time() - t_start)
    pool.shutdown()
    ids = chunk_ids([r[2] for r in rows_all])
    det = collect_parts(parts, ids).sort("camera_id", "ts", "conf")
    failed_all: set[str] = set()
    for i in ids:
        ff = parts / f"{i}.failed"
        if ff.exists():
            failed_all.update(x for x in ff.read_text(encoding="utf-8").split("\n") if x)
    out.parent.mkdir(parents=True, exist_ok=True)
    det.write_parquet(out)
    covered = frames.with_columns(pl.col("path").is_in(list(failed_all)).alias("decode_failed"))
    covered.write_parquet(frames_file(out))
    if failed_all:
        log.warning("%d frames failed to decode and are excluded", len(failed_all))
    return {
        "frames": n, "detections": det.height, "decode_failed": len(failed_all),
        "infer_s": round(t_infer, 1),
        "img_per_s_infer_only": round(n_infer / t_infer, 1) if t_infer else None,
        "wall_s": round(time.time() - t_start, 1),
    }


def run_default(
    model: str = DEFAULT_MODEL, imgsz: int = DEFAULT_IMGSZ, pilot: bool = False
) -> dict:
    """Detect on all ok frames (pilot: 10 cameras -> detections_cmp/). Resumable via _parts."""
    tag = part_tag(model, imgsz, "pilot" if pilot else "all")
    out = (
        CMP_DIR / f"{model}_{imgsz}_pilot.parquet"
        if pilot else config.SILVER / "detections.parquet"
    )
    stats = run(ok_frames(pilot), model, imgsz, out, tag)
    log.info("%s %s", tag, stats)
    return stats


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", default=DEFAULT_MODEL)
    ap.add_argument("--imgsz", type=int, default=DEFAULT_IMGSZ)
    ap.add_argument("--pilot", action="store_true", help="10 pilot cameras -> detections_cmp/")
    a = ap.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")
    run_default(a.model, a.imgsz, a.pilot)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()

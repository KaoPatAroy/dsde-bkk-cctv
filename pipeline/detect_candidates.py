"""A6b: candidate detection configs for motorcycle recall, run on the 600 eval-manifest frames.

Produces ``data/silver/eval_candidates/<config>.parquet`` (same schema as detections.parquet, conf floor
0.10, ``model`` column = config name) and appends timing to ``eval_candidates/timing.json``.
Nothing here is scored: accuracy needs the human labels (issue #5/#6). Configs:

* ``yolo26m-640``      baseline (re-run here so the timing is comparable)
* ``yolo26m-tile2x2``  full frame + 2x2 overlapping tiles (``TILE_OVERLAP``), each tile upscaled to 640,
                       merged with class-wise NMS (IoU ``MERGE_IOU``); no new dependencies
* ``yolo26x-640``      larger model, same size
* ``<name>`` for a fine-tuned weights file via ``--weights`` (see docs/reports/A6b_moto_candidates.md)

Usage: python -m uv run --frozen python -m pipeline.detect_candidates --config yolo26m-tile2x2

``--full`` runs a config on ALL ok frames (same frame list as ``pipeline.detect``) into
``data/silver/candidates_full/<config>/`` (``detections.parquet``, ``frames.parquet``, ``timing.json``),
resumable per 1024-frame chunk in ``<config>/_parts/``. This is the input ``pipeline.flows --detector``
reads once the label-based evaluation has picked a winner.
"""

from __future__ import annotations

import argparse
import json
import logging
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import polars as pl
import torch
from torchvision.ops import batched_nms

from pipeline import config
from pipeline.detect import (
    BATCH,
    COCO_KEEP,
    CONF_FLOOR,
    DEVICE,
    MODEL_DIR,
    READ_WORKERS,
    SCHEMA,
    _read,
    boxes_to_rows,
    chunk_ids,
    collect_parts,
    frames_file,
    ok_frames,
    split_decoded,
)

log = logging.getLogger("pipeline.detect_candidates")

MANIFEST = config.ROOT / "labeling" / "eval_set" / "manifest.csv"
OUT_DIR = config.SILVER / "eval_candidates"
FULL_DIR = config.SILVER / "candidates_full"
TILE_GRID = 2  # 2x2 tiles
TILE_OVERLAP = 0.20  # fraction of a tile shared with its neighbour
MERGE_IOU = 0.5  # class-wise NMS when merging tile and full-frame boxes
CONTAIN_IOS = 0.7  # tiled merge: drop a box covered >70 % (of the smaller area) by a better box
IMGSZ = 640
REPORT_CONF = 0.25  # conf used for the summary counts in timing.json / the report
WARMUP_HW = (288, 352)  # typical frame (h, w) for the CUDA warm-up pass

CONFIGS: dict[str, dict] = {
    "yolo26m-640": {"weights": "yolo26m", "tile": False},
    "yolo26m-tile2x2": {"weights": "yolo26m", "tile": True},
    "yolo26x-640": {"weights": "yolo26x", "tile": False},
    "rtdetr-l-640": {"weights": "rtdetr-l", "tile": False},
    "rtdetr-x-640": {"weights": "rtdetr-x", "tile": False},
}


def manifest_frames(path: Path = MANIFEST) -> pl.DataFrame:
    m = pl.read_csv(path)
    return m.select(
        "camera_id", pl.col("ts").str.to_datetime("%Y-%m-%d %H:%M:%S").alias("ts"), "path"
    ).with_columns(pl.col("camera_id").cast(pl.String))


def tile_boxes(
    w: int, h: int, grid: int = TILE_GRID, overlap: float = TILE_OVERLAP
) -> list[tuple[int, int, int, int]]:
    """Tile rectangles (x0, y0, x1, y1) covering the frame; neighbours share ``overlap`` of a tile."""
    tw = round(w / (grid - (grid - 1) * overlap))
    th = round(h / (grid - (grid - 1) * overlap))
    xs = [round(i * (w - tw) / (grid - 1)) for i in range(grid)]
    ys = [round(i * (h - th) / (grid - 1)) for i in range(grid)]
    return [(x, y, x + tw, y + th) for y in ys for x in xs]


def merge_nms(
    boxes: np.ndarray, conf: np.ndarray, cls: np.ndarray, iou: float = MERGE_IOU
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Class-wise NMS over concatenated detections from several passes."""
    if len(boxes) == 0:
        return boxes, conf, cls
    keep = batched_nms(
        torch.as_tensor(boxes, dtype=torch.float32), torch.as_tensor(conf, dtype=torch.float32),
        torch.as_tensor(cls, dtype=torch.int64), iou,
    ).numpy()
    return boxes[keep], conf[keep], cls[keep]


def _predict(model, imgs: list[np.ndarray]):
    res = model.predict(
        imgs, imgsz=IMGSZ, conf=CONF_FLOOR, classes=list(COCO_KEEP), half=True, device=DEVICE,
        verbose=False,
    )
    return [
        (r.boxes.cls.cpu().numpy(), r.boxes.conf.cpu().numpy(), r.boxes.xyxy.cpu().numpy())
        for r in res
    ]


def suppress_contained(
    boxes: np.ndarray, conf: np.ndarray, cls: np.ndarray, ios: float = CONTAIN_IOS
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Drop a box when a higher-confidence box of the same class covers most of it.

    Intersection-over-smaller-area catches the partial boxes a tile cut leaves on one object,
    which plain IoU-NMS keeps. Risk: a genuinely occluded small bike inside a bigger one is lost.
    """
    order = np.argsort(-conf)
    kept: list[int] = []
    for i in order:
        bi = boxes[i]
        ai = max((bi[2] - bi[0]) * (bi[3] - bi[1]), 1e-6)
        dup = False
        for j in kept:
            if cls[j] != cls[i]:
                continue
            bj = boxes[j]
            iw = min(bi[2], bj[2]) - max(bi[0], bj[0])
            ih = min(bi[3], bj[3]) - max(bi[1], bj[1])
            if iw <= 0 or ih <= 0:
                continue
            aj = max((bj[2] - bj[0]) * (bj[3] - bj[1]), 1e-6)
            if iw * ih / min(ai, aj) > ios:
                dup = True
                break
        if not dup:
            kept.append(int(i))
    k = np.array(sorted(kept), dtype=int)
    return boxes[k], conf[k], cls[k]


def detect_frame_tiled(model, img: np.ndarray, predict_fn=_predict):
    """Full frame + tiles; tile boxes are shifted back to frame coordinates, then merged."""
    h, w = img.shape[:2]
    tiles = tile_boxes(w, h)
    outs = predict_fn(model, [img] + [img[y0:y1, x0:x1] for x0, y0, x1, y1 in tiles])
    cls_all, conf_all, box_all = [outs[0][0]], [outs[0][1]], [outs[0][2]]
    for (x0, y0, _, _), (c, p, b) in zip(tiles, outs[1:], strict=True):
        if len(b):
            b = b + np.array([x0, y0, x0, y0], dtype=np.float32)
        cls_all.append(c)
        conf_all.append(p)
        box_all.append(b.reshape(-1, 4))
    boxes, conf, cls = merge_nms(
        np.concatenate(box_all), np.concatenate(conf_all), np.concatenate(cls_all)
    )
    boxes, conf, cls = suppress_contained(boxes, conf, cls)
    return cls, conf, boxes


def run_config(name: str, weights: str, tile: bool, frames: pl.DataFrame,
               model=None, predict_fn=_predict, imgsz: int = IMGSZ) -> dict:
    """Run one config on ``frames`` -> eval_candidates/<name>.parquet.

    ``model``/``predict_fn`` let another backend (pipeline.detect_resolution) reuse this loop; a
    ``predict_fn(model, imgs)`` returns one (cls, conf, xyxy) per image in ORIGINAL frame pixels.
    """
    if model is None:
        model = _load(weights)
    rows_all = frames.rows()
    pool = ThreadPoolExecutor(READ_WORKERS)
    out_rows: list[dict] = []
    failed: list[str] = []
    t_infer = 0.0
    # warm-up so CUDA init / cudnn autotune is not billed to the first batch
    predict_fn(model, [np.zeros((*WARMUP_HW, 3), dtype=np.uint8)])
    t_start = time.time()
    for bi in range(0, len(rows_all), BATCH):
        batch = rows_all[bi:bi + BATCH]
        imgs = list(pool.map(_read, [r[2] for r in batch]))
        valid = [(m, im) for m, im in zip(batch, imgs, strict=True) if im is not None]
        failed += [m[2] for m, im in zip(batch, imgs, strict=True) if im is None]
        t0 = time.time()
        if tile:
            outs = [detect_frame_tiled(model, im, predict_fn) for _, im in valid]
        else:
            outs = predict_fn(model, [im for _, im in valid])
        t_infer += time.time() - t0
        for (m, _), (c, p, b) in zip(valid, outs, strict=True):
            meta = {"camera_id": m[0], "ts": m[1], "path": m[2]}
            out_rows += boxes_to_rows(meta, c, p, b, name, imgsz)
    pool.shutdown()
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    det = pl.DataFrame(out_rows, schema=SCHEMA).sort("camera_id", "ts", "conf")
    out = OUT_DIR / f"{name}.parquet"
    det.write_parquet(out)
    frames.with_columns(pl.col("path").is_in(failed).alias("decode_failed")).write_parquet(
        frames_file(out)
    )
    n_ok = len(rows_all) - len(failed)
    stats = {
        "config": name, "frames": len(rows_all), "decode_failed": len(failed),
        "detections": det.height,
        "motorcycle_conf025": int(det.filter((pl.col("class_name") == "motorcycle")
                                             & (pl.col("conf") >= REPORT_CONF)).height),
        "infer_s": round(t_infer, 1), "img_per_s": round(n_ok / t_infer, 1),
        "wall_s": round(time.time() - t_start, 1),
    }
    tp = OUT_DIR / "timing.json"
    allt = json.loads(tp.read_text()) if tp.exists() else {}
    allt[name] = stats
    tp.write_text(json.dumps(allt, indent=1))
    return stats


def _load(weights: str):
    from ultralytics import RTDETR, YOLO

    wpath = Path(weights) if Path(weights).suffix == ".pt" else MODEL_DIR / f"{weights}.pt"
    return (RTDETR if "rtdetr" in wpath.name else YOLO)(str(wpath))


def run_config_full(name: str, weights: str, tile: bool, frames: pl.DataFrame,
                    out_dir: Path | None = None, model=None, predict_fn=_predict) -> dict:
    """Run one config on ``frames`` in resumable chunks -> ``<out_dir>/<name>/``.

    Finished chunks (``_parts/<chunk_id>.parquet``) are skipped on restart; the chunk id is a hash of
    its frame paths, so a changed frame list never reuses stale parts.
    """
    from pipeline.detect import CHUNK, _chunk_id

    dest = (out_dir or FULL_DIR) / name
    parts = dest / "_parts"
    parts.mkdir(parents=True, exist_ok=True)
    model = model if model is not None else _load(weights)
    rows_all = frames.rows()
    pool = ThreadPoolExecutor(READ_WORKERS)
    predict_fn(model, [np.zeros((*WARMUP_HW, 3), dtype=np.uint8)])  # CUDA warm-up
    t_start, t_infer, n_infer, skipped = time.time(), 0.0, 0, 0
    for ci in range(0, len(rows_all), CHUNK):
        chunk = rows_all[ci:ci + CHUNK]
        cid = _chunk_id([r[2] for r in chunk])
        pf = parts / f"{cid}.parquet"
        if pf.exists():
            skipped += 1
            continue
        out_rows: list[dict] = []
        chunk_failed: list[str] = []
        for bi in range(0, len(chunk), BATCH):
            batch = chunk[bi:bi + BATCH]
            valid, failed = split_decoded(batch, list(pool.map(_read, [r[2] for r in batch])))
            chunk_failed += failed
            if not valid:
                continue
            t0 = time.time()
            if tile:
                outs = [detect_frame_tiled(model, im, predict_fn) for _, im in valid]
            else:
                outs = predict_fn(model, [im for _, im in valid])
            t_infer += time.time() - t0
            n_infer += len(valid)
            for (m, _), (c, p, b) in zip(valid, outs, strict=True):
                meta = {"camera_id": m[0], "ts": m[1], "path": m[2]}
                out_rows += boxes_to_rows(meta, c, p, b, name, IMGSZ)
        # failed list first, part last: the part file marks the chunk as done
        (parts / f"{cid}.failed").write_text("\n".join(chunk_failed), encoding="utf-8")
        pl.DataFrame(out_rows, schema=SCHEMA).write_parquet(pf)
        log.info("[%s] %d/%d frames, %.0fs", name, min(ci + CHUNK, len(rows_all)), len(rows_all),
                 time.time() - t_start)
    pool.shutdown()
    ids = chunk_ids([r[2] for r in rows_all])
    det = collect_parts(parts, ids).sort("camera_id", "ts", "conf")
    failed_all: set[str] = set()
    for i in ids:
        ff = parts / f"{i}.failed"
        if ff.exists():
            failed_all.update(x for x in ff.read_text(encoding="utf-8").split("\n") if x)
    det.write_parquet(dest / "detections.parquet")
    frames.with_columns(pl.col("path").is_in(list(failed_all)).alias("decode_failed")).write_parquet(
        dest / "frames.parquet")
    stats = {
        "config": name, "frames": len(rows_all), "decode_failed": len(failed_all),
        "detections": det.height,
        "motorcycle_conf025": int(det.filter((pl.col("class_name") == "motorcycle")
                                             & (pl.col("conf") >= REPORT_CONF)).height),
        "infer_s_this_session": round(t_infer, 1),
        "wall_s_this_session": round(time.time() - t_start, 1),
        "img_per_s_infer": round(n_infer / t_infer, 1) if t_infer else None,
        "chunks_skipped_resume": skipped,
    }
    (dest / "timing.json").write_text(json.dumps(stats, indent=1), encoding="utf-8")
    return stats


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--config", required=True, help="|".join(CONFIGS) + " or a custom name")
    ap.add_argument("--weights", help="path to a .pt file for a custom config")
    ap.add_argument("--tile", action="store_true", help="tiling for a custom config")
    ap.add_argument("--full", action="store_true",
                    help="all ok frames -> data/silver/candidates_full/<config>/ (resumable)")
    a = ap.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")
    if a.weights:
        cfg = {"weights": a.weights, "tile": a.tile}
    else:
        cfg = CONFIGS[a.config]
    if a.full:
        stats = run_config_full(a.config, cfg["weights"], cfg["tile"], ok_frames())
    else:
        stats = run_config(a.config, cfg["weights"], cfg["tile"], manifest_frames())
    log.info("%s", stats)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()

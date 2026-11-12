"""A6b candidate (f): fine-tune yolo26m from COCO weights on VisDrone2019-DET (public, no account).

VisDrone (elevated drone views, dense motorcycles/cars) is NOT in-domain for fixed CCTV: the
domain gap is bridged by (1) shrinking images to ``TRAIN_LONG_SIDE`` px and re-encoding as low
quality JPEG so objects are a few tens of pixels with compression artefacts, as in 352x288 CCTV,
and (2) random scale augmentation at training time. Only the dataset's own train/val splits are
used (val for model selection); our eval frames are never read here.

Class mapping to our COCO ids (head stays 80-class, only these ids carry labels):
pedestrian, people -> person(0); bicycle -> 1; car, van -> car(2); motor -> motorcycle(3);
bus -> 5; truck -> 7; tricycle, awning-tricycle, others, ignored regions -> dropped.

Licence: the VisDrone repo states no formal licence; terms are academic research use, cite
Zhu et al., "Detection and Tracking Meet Drones Challenge", TPAMI 2021. Never commit the data.

    python -m uv run --frozen python -m pipeline.finetune_visdrone prepare
    python -m uv run --frozen python -m pipeline.finetune_visdrone train
"""

from __future__ import annotations

import logging
import shutil
import sys
import zipfile
from pathlib import Path

import cv2
import numpy as np

from pipeline import config

log = logging.getLogger("pipeline.finetune_visdrone")

SRC = config.DATA / "cache" / "datasets" / "visdrone"
DST = config.DATA / "cache" / "datasets" / "visdrone_yolo"
TRAIN_LONG_SIDE = 640  # px; native ~2000x1500 -> ~0.32 scale
JPEG_QUALITY = 60
MIN_BOX_PX = 3  # drop boxes smaller than this after downscaling
IMGSZ = 640
EPOCHS = 30
TIME_LIMIT_H = 1.7  # hard wall-clock cap passed to ultralytics (<= ~2 h budget)
WORKERS = 4
BATCH = 8  # batch 16 needs ~9.7 GB and thrashes on the 8 GB card (3.8 s/it)

# VisDrone category id -> COCO id (see module docstring); missing = drop
VISDRONE_TO_COCO = {1: 0, 2: 0, 3: 1, 4: 2, 5: 2, 6: 7, 9: 5, 10: 3}


def convert_label(lines: list[str], w: int, h: int) -> list[str]:
    """VisDrone rows ``x,y,w,h,score,cat,trunc,occl`` (pixels) -> YOLO rows, mapped classes only."""
    out = []
    for ln in lines:
        p = ln.strip().split(",")
        if len(p) < 6:
            continue
        x, y, bw, bh, _score, cat = (int(float(v)) for v in p[:6])
        c = VISDRONE_TO_COCO.get(cat)
        if c is None or bw <= 0 or bh <= 0:
            continue
        out.append(
            f"{c} {(x + bw / 2) / w:.6f} {(y + bh / 2) / h:.6f} {bw / w:.6f} {bh / h:.6f}"
        )
    return out


def _prepare_split(zip_path: Path, split: str) -> int:
    ex = SRC / f"{split}_x"
    if not ex.exists():
        with zipfile.ZipFile(zip_path) as z:
            z.extractall(ex)
    root = next(p for p in ex.iterdir() if p.is_dir())
    (DST / "images" / split).mkdir(parents=True, exist_ok=True)
    (DST / "labels" / split).mkdir(parents=True, exist_ok=True)
    n = 0
    for img_p in sorted((root / "images").glob("*.jpg")):
        img = cv2.imread(str(img_p))
        if img is None:
            continue
        h, w = img.shape[:2]
        s = TRAIN_LONG_SIDE / max(h, w)
        small = cv2.resize(img, (round(w * s), round(h * s)), interpolation=cv2.INTER_AREA)
        cv2.imwrite(
            str(DST / "images" / split / img_p.name), small,
            [cv2.IMWRITE_JPEG_QUALITY, JPEG_QUALITY],
        )
        ann = root / "annotations" / (img_p.stem + ".txt")
        rows = convert_label(ann.read_text().splitlines(), w, h) if ann.exists() else []
        kept = []
        for r in rows:  # drop boxes that became tiny after downscaling
            _, _, _, bw, bh = (float(v) for v in r.split())
            if bw * small.shape[1] >= MIN_BOX_PX and bh * small.shape[0] >= MIN_BOX_PX:
                kept.append(r)
        (DST / "labels" / split / (img_p.stem + ".txt")).write_text("\n".join(kept))
        n += 1
    return n


def prepare() -> Path:
    for split, name in [("train", "VisDrone2019-DET-train.zip"), ("val", "VisDrone2019-DET-val.zip")]:
        n = _prepare_split(SRC / name, split)
        log.info("%s: %d images", split, n)
    from ultralytics import YOLO

    names = YOLO(str(config.DATA / "cache" / "models" / "yolo26m.pt")).names
    yaml = DST / "data.yaml"
    lines = [f"path: {DST.as_posix()}", "train: images/train", "val: images/val", "names:"]
    lines += [f"  {i}: {n}" for i, n in names.items()]
    yaml.write_text("\n".join(lines) + "\n")
    return yaml


def train() -> Path:
    from ultralytics import YOLO

    model = YOLO(str(config.DATA / "cache" / "models" / "yolo26m.pt"))
    model.train(
        data=str(DST / "data.yaml"), imgsz=IMGSZ, epochs=EPOCHS, time=TIME_LIMIT_H,
        batch=BATCH, workers=WORKERS, device=0, scale=0.7, project=str(config.DATA / "cache" / "runs"),
        name="yolo26m_visdrone", exist_ok=True, seed=0, plots=False,
    )
    best = config.DATA / "cache" / "runs" / "yolo26m_visdrone" / "weights" / "best.pt"
    out = config.DATA / "cache" / "models" / "yolo26m-visdrone.pt"
    shutil.copy(best, out)
    return out


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd == "prepare":
        prepare()
    elif cmd == "train":
        log.info("weights: %s", train())
    else:
        raise SystemExit(__doc__)


if __name__ == "__main__":
    np.random.seed(0)
    main()

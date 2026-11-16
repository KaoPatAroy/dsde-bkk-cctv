"""A12 (issue #49, exploratory): is resolution the motorcycle bottleneck? Upscaling + open-vocabulary.

Five configs, fixed in advance, run on the 600 eval frames (output = the same
``data/silver/eval_candidates/<id>.parquet`` as ``pipeline.detect_candidates``, conf floor 0.10,
boxes in ORIGINAL frame pixels, ``model`` column = config id):

* ``yolo26m-up2-1280`` / ``yolo26x-up2-1280``  Lanczos x2 upscale, then YOLO at imgsz 1280
* ``yolo26m-sr4``       Real-ESRGAN x4plus (official xinntao/Real-ESRGAN v0.1.0 weights, via
                        ``spandrel``), then yolo26m at imgsz 1280
* ``yoloworld-l``       ultralytics YOLO-World v2 large, prompts car/motorcycle/bus/truck/person/bicycle
* ``owlv2-base``        HF transformers ``google/owlv2-base-patch16-ensemble``, same prompts, fp16

Optional imports (spandrel, transformers, CLIP) happen inside the loaders so importing this module
works on a CPU-only CI box.

    python -m uv run python -m pipeline.detect_resolution --config yolo26m-up2-1280
"""

from __future__ import annotations

import argparse
import logging
import sys
import urllib.request
from pathlib import Path

import cv2
import numpy as np

from pipeline.detect import COCO_KEEP, CONF_FLOOR, DEVICE, MODEL_DIR
from pipeline.detect_candidates import MERGE_IOU, _load, manifest_frames, merge_nms, run_config

log = logging.getLogger("pipeline.detect_resolution")

PROMPTS = ["car", "motorcycle", "bus", "truck", "person", "bicycle"]
NAME_TO_COCO = {v: k for k, v in COCO_KEEP.items()}
PROMPT_TO_COCO = np.array([NAME_TO_COCO[p] for p in PROMPTS])
ESRGAN_URL = ("https://github.com/xinntao/Real-ESRGAN/releases/download/v0.1.0/"
              "RealESRGAN_x4plus.pth")
ESRGAN_FILE = "RealESRGAN_x4plus.pth"
YOLOWORLD_FILE = "yolov8l-worldv2.pt"
OWL_REPO = "google/owlv2-base-patch16-ensemble"
IMGSZ_UP = 1280

CONFIGS: dict[str, dict] = {
    "yolo26m-up2-1280": {"backend": "yolo", "weights": "yolo26m", "scale": 2, "imgsz": IMGSZ_UP},
    "yolo26x-up2-1280": {"backend": "yolo", "weights": "yolo26x", "scale": 2, "imgsz": IMGSZ_UP},
    "yolo26m-sr4": {"backend": "yolo-sr", "weights": "yolo26m", "scale": 4, "imgsz": IMGSZ_UP},
    "yoloworld-l": {"backend": "yoloworld", "weights": YOLOWORLD_FILE, "scale": 1, "imgsz": 640},
    "owlv2-base": {"backend": "owlv2", "weights": OWL_REPO, "scale": 1, "imgsz": 960},
}

Out = tuple[np.ndarray, np.ndarray, np.ndarray]  # cls (coco ids), conf, xyxy


def upscale_lanczos(img: np.ndarray, factor: int) -> np.ndarray:
    h, w = img.shape[:2]
    return cv2.resize(img, (w * factor, h * factor), interpolation=cv2.INTER_LANCZOS4)


def rescale_boxes(boxes: np.ndarray, factor_x: float, factor_y: float) -> np.ndarray:
    """Map boxes from the processed (upscaled) image back to original frame pixels."""
    b = np.asarray(boxes, dtype=np.float32).reshape(-1, 4)
    return b / np.array([factor_x, factor_y, factor_x, factor_y], dtype=np.float32)


def prompt_to_coco(idx: np.ndarray) -> np.ndarray:
    """Prompt index (order of ``PROMPTS``) -> COCO class id used everywhere else."""
    return PROMPT_TO_COCO[np.asarray(idx, dtype=int)]


def _empty() -> Out:
    return np.zeros(0, int), np.zeros(0, np.float32), np.zeros((0, 4), np.float32)


# --- backends: each build_* returns (model_obj, predict_fn(model_obj, imgs) -> [Out]) -------------

def yolo_predict_fn(imgsz: int, scale: int = 1, enhance=None):
    """predict_fn for ultralytics models. ``enhance(img)`` -> bigger image (default: Lanczos)."""
    def predict(model, imgs: list[np.ndarray]) -> list[Out]:
        if enhance is not None:
            big = [enhance(im) for im in imgs]
        elif scale > 1:
            big = [upscale_lanczos(im, scale) for im in imgs]
        else:
            big = imgs
        res = model.predict(big, imgsz=imgsz, conf=CONF_FLOOR, classes=list(COCO_KEEP), half=True,
                            device=DEVICE, verbose=False)
        outs = []
        for im, bg, r in zip(imgs, big, res, strict=True):
            fx, fy = bg.shape[1] / im.shape[1], bg.shape[0] / im.shape[0]
            outs.append((r.boxes.cls.cpu().numpy(), r.boxes.conf.cpu().numpy(),
                         rescale_boxes(r.boxes.xyxy.cpu().numpy(), fx, fy)))
        return outs
    return predict


def esrgan_weights() -> Path:
    path = MODEL_DIR / ESRGAN_FILE
    if not path.exists():
        MODEL_DIR.mkdir(parents=True, exist_ok=True)
        log.info("downloading %s", ESRGAN_URL)
        urllib.request.urlretrieve(ESRGAN_URL, path)
    return path


def build_sr4(cfg: dict):
    import torch
    from spandrel import ModelLoader

    desc = ModelLoader().load_from_file(str(esrgan_weights()))
    assert desc.scale == 4, desc.scale
    sr = desc.model.eval().to(f"cuda:{DEVICE}").half()

    def enhance(img: np.ndarray) -> np.ndarray:  # BGR uint8 -> BGR uint8, 4x
        t = torch.from_numpy(np.ascontiguousarray(img[:, :, ::-1])).permute(2, 0, 1)
        t = (t.float() / 255.0).unsqueeze(0).to(f"cuda:{DEVICE}").half()
        with torch.inference_mode():
            o = sr(t).float().clamp_(0, 1)[0].permute(1, 2, 0).cpu().numpy()
        return np.ascontiguousarray((o * 255.0 + 0.5).astype(np.uint8)[:, :, ::-1])

    return _load(cfg["weights"]), yolo_predict_fn(cfg["imgsz"], enhance=enhance)


def build_yoloworld(cfg: dict):
    from ultralytics import YOLOWorld

    wpath = MODEL_DIR / cfg["weights"]
    if not wpath.exists():
        MODEL_DIR.mkdir(parents=True, exist_ok=True)
        # ultralytics fetches the official asset by bare name into the CWD; move it to the cache
        YOLOWorld(cfg["weights"])
        local = Path(cfg["weights"])
        if local.exists():
            local.replace(wpath)
    model = YOLOWorld(str(wpath))
    model.set_classes(PROMPTS)

    def predict(m, imgs: list[np.ndarray]) -> list[Out]:
        res = m.predict(imgs, imgsz=cfg["imgsz"], conf=CONF_FLOOR, half=True, device=DEVICE,
                        verbose=False)
        return [(prompt_to_coco(r.boxes.cls.cpu().numpy()), r.boxes.conf.cpu().numpy(),
                 r.boxes.xyxy.cpu().numpy()) for r in res]

    return model, predict


def owl_outputs(boxes: np.ndarray, scores: np.ndarray, labels: np.ndarray, floor: float,
                iou: float = MERGE_IOU) -> Out:
    """Floor + class-wise NMS (OWLv2 returns thousands of overlapping boxes) -> COCO ids."""
    keep = scores >= floor
    if not keep.any():
        return _empty()
    b, p, c = merge_nms(np.asarray(boxes, np.float32)[keep], np.asarray(scores, np.float32)[keep],
                        prompt_to_coco(np.asarray(labels)[keep]), iou)
    return c, p, b


def build_owlv2(cfg: dict):
    import torch
    from transformers import Owlv2ForObjectDetection, Owlv2Processor

    proc = Owlv2Processor.from_pretrained(cfg["weights"])
    model = Owlv2ForObjectDetection.from_pretrained(
        cfg["weights"], torch_dtype=torch.float16).to(f"cuda:{DEVICE}").eval()

    def predict(m, imgs: list[np.ndarray]) -> list[Out]:
        rgb = [np.ascontiguousarray(im[:, :, ::-1]) for im in imgs]
        inp = proc(text=[PROMPTS] * len(rgb), images=rgb, return_tensors="pt")
        inp = {k: (v.to(f"cuda:{DEVICE}").half() if v.dtype == torch.float32
                   else v.to(f"cuda:{DEVICE}")) for k, v in inp.items()}
        with torch.inference_mode():
            out = m(**inp)
        # OWLv2 pads the image to a square (bottom/right) before resizing: boxes are relative to
        # the padded square, so target size = (side, side) gives original pixel coordinates.
        sizes = torch.tensor([[max(im.shape[:2])] * 2 for im in imgs], device=f"cuda:{DEVICE}")
        res = proc.post_process_grounded_object_detection(out, threshold=CONF_FLOOR, target_sizes=sizes)
        return [owl_outputs(r["boxes"].float().cpu().numpy(), r["scores"].float().cpu().numpy(),
                            r["labels"].cpu().numpy(), CONF_FLOOR) for r in res]

    return model, predict


def build(name: str):
    cfg = CONFIGS[name]
    be = cfg["backend"]
    if be == "yolo":
        return _load(cfg["weights"]), yolo_predict_fn(cfg["imgsz"], cfg["scale"])
    if be == "yolo-sr":
        return build_sr4(cfg)
    if be == "yoloworld":
        return build_yoloworld(cfg)
    if be == "owlv2":
        return build_owlv2(cfg)
    raise KeyError(be)


def run(name: str) -> dict:
    model, predict = build(name)
    return run_config(name, CONFIGS[name]["weights"], False, manifest_frames(), model=model,
                      predict_fn=predict, imgsz=CONFIGS[name]["imgsz"])


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--config", required=True, choices=list(CONFIGS))
    a = ap.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")
    log.info("%s", run(a.config))


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()

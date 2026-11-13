"""Active detector: which detections feed counts, thumbs and analysis -> data/silver/active/.

The label-based evaluation (``analysis.eval_detector``, issue #6) picks a detector config and a count
confidence threshold. This module turns that choice into ONE place every consumer reads:

    data/silver/active/detections.parquet   boxes of the chosen config, clipped to the frame
    data/silver/active/frames.parquet       frames covered (camera_id, ts, path, decode_failed)
    data/silver/active/selection.json       {detector, count_conf, source, ...}

Sources: ``yolo26m-640`` (baseline) = ``silver/detections.parquet`` from ``pipeline.detect``; any other
config = ``silver/candidates_full/<config>/`` from ``pipeline.detect_candidates --full``.

    python -m pipeline.detector --show                   # what is active now
    python -m pipeline.detector --use auto               # winner + threshold from gold/eval/model_eval.json
    python -m pipeline.detector --use rtdetr-l-640 --conf 0.3
    python -m pipeline.flows --cams all --skip-detect --detector auto   # same, then rerun downstream
"""

from __future__ import annotations

import argparse
import json
import logging
import sys
from dataclasses import asdict, dataclass
from datetime import datetime
from pathlib import Path

import polars as pl

from pipeline import config
from pipeline.boxes import clip_to_frame, load_inventory

log = logging.getLogger(__name__)

BASELINE = "yolo26m-640"  # what pipeline.detect produces (yolo26m, imgsz 640, conf floor 0.10)
DEFAULT_COUNT_CONF = 0.25  # provisional threshold until the evaluation tunes one


@dataclass(frozen=True)
class Selection:
    detector: str
    count_conf: float
    source: str  # "default" | "manual" | "auto (model_eval.json)"
    evaluated: bool = False  # True only when taken from a real (non-synthetic) evaluation
    eval_selected: bool | None = None  # model_eval "selected": does any vehicle class pass the rule
    valid_classes: tuple[str, ...] = ()


def _root(data_root: Path | None) -> Path:
    return Path(data_root) if data_root is not None else config.DATA


def active_dir(data_root: Path | None = None) -> Path:
    return _root(data_root) / "silver" / "active"


def source_paths(detector: str, data_root: Path | None = None) -> tuple[Path, Path]:
    """(detections, frames) files of a detector config."""
    silver = _root(data_root) / "silver"
    if detector == BASELINE:
        return silver / "detections.parquet", silver / "detections_frames.parquet"
    d = silver / "candidates_full" / detector
    return d / "detections.parquet", d / "frames.parquet"


def from_model_eval(path: Path) -> Selection:
    """Winner config + count threshold from the contract ``model_eval.json`` (refuses synthetic)."""
    if not path.exists():
        raise FileNotFoundError(f"{path} not found: run `python -m analysis.eval_detector` first")
    me = json.loads(path.read_text(encoding="utf-8"))
    if me.get("synthetic"):
        raise ValueError(f"{path} is synthetic (demo labels): refusing to select a detector from it")
    if not me.get("config") or me.get("conf_threshold") is None:
        raise ValueError(f"{path} has no config / conf_threshold (evaluation pending?)")
    return Selection(me["config"], float(me["conf_threshold"]), "auto (model_eval.json)",
                     evaluated=True, eval_selected=me.get("selected"),
                     valid_classes=tuple(me.get("valid_classes") or ()))


def resolve(use: str, conf: float | None = None, data_root: Path | None = None) -> Selection:
    if use == "auto":
        sel = from_model_eval(_root(data_root) / "gold" / "eval" / "model_eval.json")
        if conf is not None and conf != sel.count_conf:
            raise ValueError("--conf conflicts with the evaluated threshold; drop it with --use auto")
        return sel
    return Selection(use, DEFAULT_COUNT_CONF if conf is None else conf,
                     "default" if use == BASELINE and conf is None else "manual")


def activate(sel: Selection, data_root: Path | None = None) -> dict:
    """Write active/ for ``sel``: clipped detections, frames file, selection.json."""
    det_p, fr_p = source_paths(sel.detector, data_root)
    missing = [p for p in (det_p, fr_p) if not p.exists()]
    if missing:
        hint = ("python -m pipeline.detect" if sel.detector == BASELINE else
                f"python -m pipeline.detect_candidates --config {sel.detector} --full")
        raise FileNotFoundError(f"missing {[str(p) for p in missing]}; run `{hint}`")
    raw = pl.read_parquet(det_p)
    det = clip_to_frame(raw, load_inventory(_root(data_root)))
    out = active_dir(data_root)
    out.mkdir(parents=True, exist_ok=True)
    det.write_parquet(out / "detections.parquet")
    pl.read_parquet(fr_p).write_parquet(out / "frames.parquet")
    info = {**asdict(sel), "valid_classes": list(sel.valid_classes),
            "detections_source": det_p.relative_to(_root(data_root)).as_posix(),
            "n_detections_raw": raw.height, "n_dropped_by_clip": raw.height - det.height,
            "activated_at": datetime.now().isoformat(timespec="seconds")}
    (out / "selection.json").write_text(json.dumps(info, indent=1), encoding="utf-8")
    log.info("active detector: %s (count conf %s, %s); %d boxes, %d dropped by clipping",
             sel.detector, sel.count_conf, sel.source, det.height, info["n_dropped_by_clip"])
    return info


def current(data_root: Path | None = None) -> dict | None:
    """selection.json of the active detector, or None if nothing was activated yet."""
    p = active_dir(data_root) / "selection.json"
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else None


def active_paths(data_root: Path | None = None) -> tuple[Path, Path, float]:
    """(detections, frames, count_conf) every consumer should read.

    Falls back to the baseline files at the default threshold when nothing was activated (keeps old
    data folders and tests working).
    """
    cur = current(data_root)
    if cur is None:
        det, fr = source_paths(BASELINE, data_root)
        return det, fr, DEFAULT_COUNT_CONF
    a = active_dir(data_root)
    return a / "detections.parquet", a / "frames.parquet", float(cur["count_conf"])


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Choose the detector that feeds counts and analysis")
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--use", help=f"'auto', '{BASELINE}' or a candidates_full config name")
    g.add_argument("--show", action="store_true")
    ap.add_argument("--conf", type=float, help=f"count threshold (default {DEFAULT_COUNT_CONF})")
    a = ap.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    if a.show:
        print(json.dumps(current(), indent=1) if current() else f"none active (fallback {BASELINE})")
        return 0
    print(json.dumps(activate(resolve(a.use, a.conf)), indent=1))
    return 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())

"""Shared constants and small helpers for the labeling package (stdlib only)."""

from __future__ import annotations

import csv
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LABELING = ROOT / "labeling"
EVAL_DIR = LABELING / "eval_set"
MANIFEST = EVAL_DIR / "manifest.csv"
FRAMES_DIR = LABELING / "frames"
LABELS_DIR = LABELING / "labels"

# Order matters: index + 1 is the number key in box mode. bicycle is optional.
CLASSES = ["car", "motorcycle", "bus", "truck", "person", "bicycle"]
LABELER_NAMES = ("kao", "boomudm")
_NAME_RE = re.compile(r"^[a-z0-9_-]{1,32}$")


def valid_name(name: str) -> bool:
    return bool(_NAME_RE.match(name))


def read_manifest(path: Path = MANIFEST) -> list[dict]:
    with open(path, newline="", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    for r in rows:
        r["in_box_set_600plan"] = str(r["in_box_set_600plan"]).lower() in ("true", "1")
        r["labelers"] = [x for x in r["labelers"].split(";") if x]
    return rows


def label_path(labeler: str, frame_id: str, labels_dir: Path = LABELS_DIR) -> Path:
    return labels_dir / labeler / f"{frame_id}.json"


def load_label(labeler: str, frame_id: str, labels_dir: Path = LABELS_DIR) -> dict | None:
    p = label_path(labeler, frame_id, labels_dir)
    if not p.exists():
        return None
    return json.loads(p.read_text(encoding="utf-8"))

"""Central paths and constants. Override image location with env var CCTV_IMAGES_DIR."""

from __future__ import annotations

import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

# Raw inputs (never modified, never committed)
IMAGES_DIR = Path(os.environ.get("CCTV_IMAGES_DIR", ROOT / "cctv_images"))
CAMERA_CSV = ROOT / "cctv_info.csv"

# Medallion layers
DATA = ROOT / "data"
RAW_WEB = DATA / "raw" / "web"  # cached scraper responses
BRONZE = DATA / "bronze"  # file inventory + frame quality
SILVER = DATA / "silver"  # detections, enriched joins
GOLD = DATA / "gold"  # analysis tables (committed)

# Contract
CONTRACT_DIR = DATA / "contract"
MOCK_DIR = CONTRACT_DIR / "mock"
DASHBOARD_DATA = ROOT / "dashboard" / "public" / "data"

# Study window (Asia/Bangkok local time)
DATE_START = "2026-08-25"
DATE_END = "2026-08-31"
HOUR_START, HOUR_END = 6, 21
SLOT_MINUTES = 10

# 10-camera pilot: diverse views (filled in after pilot camera selection, issue A2)
PILOT_CAMERAS: list[str] = []

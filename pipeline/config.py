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

# 10-camera pilot: diverse views, areas and quality (chosen by viewing frames, issue A2).
PILOT_CAMERAS: list[str] = [
    "915",  # Wong Wian Yai roundabout, Thonburi: wide far view, clean daylight reference
    "500",  # Mittraphap junction, Sukhumvit: dense motorcycle-heavy intersection, decode glitches (green fill)
    "126",  # Ratchadaphisek north straight road: far view, rain haze, very low-contrast night
    "370",  # Thewet junction: close view, night lens fog (worst blur cases)
    "150",  # Samsen school footbridge: lit junction + straight road, longest frozen runs (79% ai_ready)
    "1028",  # Saphan Daeng junction (north): night glare from billboard, traffic-light intersection
    "1815",  # Rama 9 elevated view, CBD east: very far view, small vehicles
    "1188",  # Phutthamonthon Sai 2 (west edge): overpass/expressway, yellow sodium night light
    "603",  # Silom-Narathiwat junction: near view, motorcycle-dominated central intersection
    "75",  # Ratchada-Narathiwat (south): near straight multi-lane road, dense queueing cars
]

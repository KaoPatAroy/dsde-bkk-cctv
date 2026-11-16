"""Central paths and constants.

Path rules (inputs may live elsewhere; committed outputs always follow the running code's repo):
- GOLD, CONTRACT_DIR, MOCK_DIR: ROOT/data/..., ROOT = repo of this code. Only CCTV_GOLD_DIR moves GOLD.
- RAW_WEB, BRONZE, SILVER, DATA (inputs, never committed): CCTV_DATA_DIR if set; else ROOT/data;
  else, in a git worktree without data/bronze, the main checkout's data/.
- IMAGES_DIR: CCTV_IMAGES_DIR if set; else ROOT/cctv_images; else (worktree) the main checkout's.
"""

from __future__ import annotations

import os
import subprocess
from functools import lru_cache
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


@lru_cache(maxsize=1)
def main_checkout() -> Path | None:
    """Root of the main checkout when ROOT is a linked git worktree, else None (cheap, cached)."""
    try:
        out = subprocess.run(
            ["git", "-C", str(ROOT), "rev-parse", "--path-format=absolute", "--git-common-dir"],
            capture_output=True, text=True, timeout=10, check=True,
        ).stdout.strip()
    except (OSError, subprocess.SubprocessError):
        return None
    main = Path(out).parent if out else None
    return main if main and main.resolve() != ROOT.resolve() else None


def _fallback(local: Path, rel: str) -> Path:
    """`local` if it exists, else the same relative path in the main checkout (if there)."""
    if local.exists():
        return local
    main = main_checkout()
    alt = main / rel if main else None
    return alt if alt is not None and alt.exists() else local


# Raw inputs (never modified, never committed)
IMAGES_DIR = (Path(os.environ["CCTV_IMAGES_DIR"]) if os.environ.get("CCTV_IMAGES_DIR")
              else _fallback(ROOT / "cctv_images", "cctv_images"))
CAMERA_CSV = ROOT / "cctv_info.csv"

# Input layers (not committed). CCTV_DATA_DIR relocates them (`python -m pipeline.flows --cams
# pilot` uses it so a pilot run never overwrites the full-run bronze/silver).
DEFAULT_DATA = _fallback(ROOT / "data" / "bronze", "data/bronze").parent
DATA = Path(os.environ["CCTV_DATA_DIR"]) if os.environ.get("CCTV_DATA_DIR") else DEFAULT_DATA
RAW_WEB = DATA / "raw" / "web"  # cached scraper responses
BRONZE = DATA / "bronze"  # file inventory + frame quality
SILVER = DATA / "silver"  # detections, enriched joins

# Committed outputs: always the repo of the running code (CCTV_GOLD_DIR is the one override).
GOLD = Path(os.environ["CCTV_GOLD_DIR"]) if os.environ.get("CCTV_GOLD_DIR") else ROOT / "data" / "gold"
CONTRACT_DIR = ROOT / "data" / "contract"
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
    "500",  # Mittraphap junction: dense motorcycle intersection, decode glitches
    "126",  # Ratchadaphisek north straight road: far view, rain haze
    "370",  # Thewet junction: close view, night lens fog (worst blur cases)
    "150",  # Samsen school footbridge: lit junction, longest frozen runs
    "1028",  # Saphan Daeng junction (north): night glare from billboard, traffic-light intersection
    "1815",  # Rama 9 elevated view, CBD east: very far view, small vehicles
    "1188",  # Phutthamonthon Sai 2 (west edge): overpass/expressway, yellow sodium night light
    "603",  # Silom-Narathiwat junction: near view, motorcycle-dominated central intersection
    "75",  # Ratchada-Narathiwat (south): near straight multi-lane road, dense queueing cars
]

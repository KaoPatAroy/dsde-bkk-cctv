"""Copy only the manifest frames (decoded, HTML trailer trimmed) as JPEG to labeling/frames/.

Run by the person who has the raw images, then commit labeling/frames/ so the other labeler
can label after a plain pull. Raw images are only read. Re-running skips existing files.

    python -m labeling.export_frames [--quality 85] [--force]
"""

from __future__ import annotations

import argparse
import sys

import cv2

from labeling.common import FRAMES_DIR, read_manifest
from pipeline import config
from pipeline.ingest import decode_bytes


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--quality", type=int, default=85)
    ap.add_argument("--force", action="store_true")
    a = ap.parse_args()
    FRAMES_DIR.mkdir(parents=True, exist_ok=True)
    rows = read_manifest()
    n_new = n_skip = 0
    failed = []
    for r in rows:
        out = FRAMES_DIR / f"{r['frame_id']}.jpg"
        if out.exists() and not a.force:
            n_skip += 1
            continue
        src = config.IMAGES_DIR / r["path"]
        try:
            img, *_ = decode_bytes(src.read_bytes())
        except OSError:
            img = None
        if img is None:
            failed.append(r["frame_id"])
            continue
        ok, buf = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, a.quality])
        if not ok:
            failed.append(r["frame_id"])
            continue
        out.write_bytes(buf.tobytes())
        n_new += 1
    total = sum(p.stat().st_size for p in FRAMES_DIR.glob("*.jpg"))
    print(f"exported {n_new}, skipped {n_skip}, failed {len(failed)}; "
          f"{len(list(FRAMES_DIR.glob('*.jpg')))} files, {total / 1e6:.1f} MB in {FRAMES_DIR}")
    if failed:
        print("failed:", failed[:10])
        sys.exit(1)


if __name__ == "__main__":
    main()

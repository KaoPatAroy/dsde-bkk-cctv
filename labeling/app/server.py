"""Tiny local labeling server. Run: python -m labeling.app --labeler <name>.

Pure stdlib for counting. Optional extras: polars (only to pre-fill boxes from a detections file)
and opencv (only to decode raw images when labeling/frames/ is missing).

API (all JSON unless noted):
  GET  /                         the single-page tool
  GET  /api/frames               this labeler's frames in order, with done flags
  GET  /api/frame/<id>/image     JPEG bytes (labeling/frames/ first, else decoded from the raw dir)
  GET  /api/label/<id>           saved label, or null
  GET  /api/yolo/<id>            pre-fill boxes (data/silver/detections.parquet, conf >= 0.25).
                                 Always [] unless the frame is a box frame that is NOT an overlap frame.
  POST /api/label/<id>           save label (autosave) to labeling/labels/<labeler>/<id>.json;
                                 400 on invalid payload; only localhost Origin/Host accepted.
"""

from __future__ import annotations

import json
import math
import re
import sys
import threading
import webbrowser
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

from labeling.common import (
    CLASSES,
    FRAMES_DIR,
    LABELS_DIR,
    ROOT,
    label_path,
    load_label,
    read_manifest,
    valid_name,
)

STATIC = Path(__file__).parent / "static"
DETECTIONS = ROOT / "data" / "silver" / "detections.parquet"
PREFILL_MIN_CONF = 0.25
MIN_BOX_PX = 1.0  # boxes with w or h <= this (after clamping) are dropped
MAX_IMG_SIDE = 5000
_ID_RE = re.compile(r"^[A-Za-z0-9_-]+$")
_LOCAL_HOSTS = {"localhost", "127.0.0.1"}


def warn(msg: str) -> None:
    print(f"[labeling] {msg}", file=sys.stderr)


def prefill_allowed(row: dict) -> bool:
    """Pre-fill only on box frames labelled by one person; overlap frames stay blind.

    Hybrid-plan rows carry ``no_prefill`` and are never pre-filled."""
    return row["in_box_set"] and len(row["labelers"]) == 1 and not row.get("no_prefill")


class YoloBoxes:
    """Lookup of pre-filled boxes for the given manifest paths. Works without the file ([])."""

    _BOX_SETS = (("x1", "y1", "x2", "y2"), ("xmin", "ymin", "xmax", "ymax"))
    _CLS = ("class_name", "cls_name", "label", "class")

    def __init__(self, paths: set[str], path: Path = DETECTIONS):
        self.path = path
        self.paths = paths
        self._by_path: dict[str, list[dict]] | None = None

    def _load(self) -> dict[str, list[dict]]:
        out: dict[str, list[dict]] = {}
        if not self.path.exists():
            return out
        try:
            import polars as pl

            lf = pl.scan_parquet(self.path)
            cols = set(lf.collect_schema().names())
            box = next((b for b in self._BOX_SETS if set(b) <= cols), None)
            cls = next((c for c in self._CLS if c in cols), None)
            if box is None or cls is None or "path" not in cols:
                warn(f"{self.path.name}: expected columns path, class_name, x1,y1,x2,y2 (pixels); "
                     "starting with empty boxes")
                return out
            conf_col = next((c for c in ("conf", "confidence") if c in cols), None)
            lf = lf.filter(pl.col("path").str.replace_all("\\\\", "/").is_in(sorted(self.paths)))
            if conf_col:
                lf = lf.filter(pl.col(conf_col).is_null() | (pl.col(conf_col) >= PREFILL_MIN_CONF))
            for r in lf.collect().iter_rows(named=True):
                name = str(r[cls])
                if name not in CLASSES:
                    continue
                x1, y1, x2, y2 = (float(r[c]) for c in box)
                conf = r.get(conf_col) if conf_col else None
                out.setdefault(str(r["path"]).replace("\\", "/"), []).append(
                    {"cls": name, "x": x1, "y": y1, "w": x2 - x1, "h": y2 - y1,
                     "conf": None if conf is None else float(conf)})
        except Exception as e:  # noqa: BLE001 - never block labeling on a bad file
            warn(f"could not read detections ({e}); starting with empty boxes")
        return out

    def get(self, rel_path: str) -> list[dict]:
        if self._by_path is None:
            self._by_path = self._load()
        return self._by_path.get(rel_path, [])


def frame_jpeg(row: dict, frames_dir: Path = FRAMES_DIR) -> bytes | None:
    p = frames_dir / f"{row['frame_id']}.jpg"
    if p.exists():
        return p.read_bytes()
    from pipeline import config  # lazy: heavy imports only needed without exported frames
    from pipeline.ingest import decode_bytes

    raw = config.IMAGES_DIR / row["path"]
    if not raw.exists():
        return None
    import cv2

    img, *_ = decode_bytes(raw.read_bytes())
    if img is None:
        return None
    ok, buf = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, 90])
    return buf.tobytes() if ok else None


def _num(v, what: str) -> float:
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v):
        raise ValueError(f"{what} must be a finite number")
    return float(v)


def clean_label(row: dict, labeler: str, data) -> dict:
    """Validate a POSTed label strictly. Raises ValueError on bad input.

    Box frames: boxes are clamped to the image, boxes with w or h <= 1 px dropped, and counts are
    derived from the boxes here (the client's counts are ignored). Count frames: counts must be a
    dict of non-negative integers for known classes. ``prefilled`` is forced false on frames where
    pre-fill is not allowed (overlap and count frames).
    """
    if not isinstance(data, dict):
        raise ValueError("payload must be an object")  # noqa: TRY004
    for key in ("done", "unusable"):
        if key in data and not isinstance(data[key], bool):
            raise ValueError(f"{key} must be a boolean")
    has_boxes = row["in_box_set"]
    out = {
        "frame_id": row["frame_id"], "labeler": labeler, "done": bool(data.get("done")),
        "unusable": bool(data.get("unusable")),
        "saved_at": datetime.now().isoformat(timespec="seconds"),
    }
    if has_boxes:
        w, h = data.get("img_w"), data.get("img_h")
        if isinstance(w, bool) or isinstance(h, bool) or not isinstance(w, int) \
                or not isinstance(h, int) or not (0 < w <= MAX_IMG_SIDE and 0 < h <= MAX_IMG_SIDE):
            raise ValueError("img_w/img_h must be positive integers")
        raw_boxes = data.get("boxes", [])
        if not isinstance(raw_boxes, list):
            raise ValueError("boxes must be a list")
        boxes = []
        for b in raw_boxes:
            if not isinstance(b, dict) or b.get("cls") not in CLASSES:
                raise ValueError("each box needs a known cls")
            x, y, bw, bh = (_num(b.get(k), k) for k in "xywh")
            x0, y0 = max(0.0, x), max(0.0, y)
            x1, y1 = min(float(w), x + bw), min(float(h), y + bh)
            if x1 - x0 <= MIN_BOX_PX or y1 - y0 <= MIN_BOX_PX:
                continue
            boxes.append({"cls": b["cls"], "x": round(x0, 1), "y": round(y0, 1),
                          "w": round(x1 - x0, 1), "h": round(y1 - y0, 1)})
        counts = {c: 0 for c in CLASSES}
        for b in boxes:
            counts[b["cls"]] += 1
        prefilled = data.get("prefilled", False)
        if not isinstance(prefilled, bool):
            raise ValueError("prefilled must be a boolean")
        out.update(counts=counts, boxes=boxes, img_w=w, img_h=h,
                   prefilled=prefilled and prefill_allowed(row))
    else:
        raw_counts = data.get("counts")
        if not isinstance(raw_counts, dict):
            raise ValueError("counts must be an object")
        counts = {}
        for c in CLASSES:
            v = raw_counts.get(c, 0)
            if isinstance(v, bool) or not isinstance(v, int) or not 0 <= v <= 999:
                raise ValueError(f"count for {c} must be an integer 0..999")
            counts[c] = v
        out.update(counts=counts, boxes=None, prefilled=False)
    return out


def local_request_ok(headers) -> bool:
    """Reject cross-site and DNS-rebinding requests: Host and Origin must be localhost."""
    host = (headers.get("Host") or "").rsplit(":", 1)[0].strip("[]")
    if host not in _LOCAL_HOSTS:
        return False
    origin = headers.get("Origin")
    return origin is None or (urlparse(origin).hostname in _LOCAL_HOSTS)


def make_handler(labeler: str, manifest: list[dict], labels_dir: Path = LABELS_DIR,
                 frames_dir: Path = FRAMES_DIR, yolo: YoloBoxes | None = None):
    mine = [r for r in manifest if labeler in r["labelers"]]
    by_id = {r["frame_id"]: r for r in mine}
    yolo = yolo or YoloBoxes({r["path"] for r in mine if prefill_allowed(r)})
    lock = threading.Lock()

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, fmt, *args):  # quiet
            pass

        def _send(self, code: int, body: bytes, ctype: str):
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def _json(self, obj, code: int = 200):
            self._send(code, json.dumps(obj).encode(), "application/json")

        def _row(self, fid: str):
            return by_id.get(fid) if _ID_RE.match(fid) else None

        def do_GET(self):
            if not local_request_ok(self.headers):
                return self._json({"error": "forbidden"}, 403)
            path = self.path.split("?")[0]
            if path in ("/", "/index.html"):
                return self._send(200, (STATIC / "index.html").read_bytes(), "text/html")
            if path == "/api/frames":
                out = []
                for r in mine:
                    lab = load_label(labeler, r["frame_id"], labels_dir)
                    out.append({
                        "frame_id": r["frame_id"], "camera_id": r["camera_id"], "ts": r["ts"],
                        "stratum": r["stratum"], "in_box_set": r["in_box_set"],
                        "overlap": len(r["labelers"]) > 1, "done": bool(lab and lab.get("done")),
                    })
                return self._json({"labeler": labeler, "classes": CLASSES, "frames": out})
            parts = path.strip("/").split("/")
            if len(parts) >= 3 and parts[0] == "api":
                row = self._row(parts[2])
                if row is None:
                    return self._json({"error": "unknown frame"}, 404)
                if parts[1] == "frame" and len(parts) == 4 and parts[3] == "image":
                    data = frame_jpeg(row, frames_dir)
                    if data is None:
                        return self._json({"error": "image not available"}, 404)
                    return self._send(200, data, "image/jpeg")
                if parts[1] == "label":
                    return self._json(load_label(labeler, row["frame_id"], labels_dir))
                if parts[1] == "yolo":
                    return self._json(yolo.get(row["path"]) if prefill_allowed(row) else [])
            self._json({"error": "not found"}, 404)

        def do_POST(self):
            if not local_request_ok(self.headers):
                return self._json({"error": "forbidden"}, 403)
            parts = self.path.split("?")[0].strip("/").split("/")
            if len(parts) != 3 or parts[:2] != ["api", "label"]:
                return self._json({"error": "not found"}, 404)
            row = self._row(parts[2])
            if row is None:
                return self._json({"error": "unknown frame"}, 404)
            try:
                n = int(self.headers.get("Content-Length", 0))
                if not 0 < n <= 1_000_000:
                    raise ValueError("bad body size")
                lab = clean_label(row, labeler, json.loads(self.rfile.read(n)))
            except (ValueError, TypeError) as e:  # JSONDecodeError is a ValueError
                return self._json({"error": f"bad label: {e}"}, 400)
            p = label_path(labeler, row["frame_id"], labels_dir)
            with lock:
                p.parent.mkdir(parents=True, exist_ok=True)
                tmp = p.with_suffix(".tmp")
                tmp.write_text(json.dumps(lab, indent=1) + "\n", encoding="utf-8")
                tmp.replace(p)
            self._json({"ok": True})

    return Handler


def serve(labeler: str, port: int = 8077, open_browser: bool = True, manifest_path=None,
          plan: str = "hybrid", assignments_path=None) -> None:
    if plan not in ("hybrid", "full"):
        raise SystemExit("plan must be 'hybrid' or 'full'")
    manifest = read_manifest(manifest_path) if manifest_path else read_manifest()
    if plan == "hybrid":
        from labeling.hybrid import ASSIGNMENTS, hybrid_manifest, read_assignments

        assignments = read_assignments(assignments_path or ASSIGNMENTS)
        manifest = hybrid_manifest(manifest, assignments)
    else:  # full 600-frame plan: box frames are the original plan's flag
        for r in manifest:
            r["in_box_set"] = r["in_box_set_600plan"]
    names = sorted({x for r in manifest for x in r["labelers"]})
    if not valid_name(labeler) or labeler not in names:
        raise SystemExit(f"unknown labeler '{labeler}'. Use one of: {', '.join(names)}")
    handler = make_handler(labeler, manifest)
    srv = ThreadingHTTPServer(("127.0.0.1", port), handler)
    url = f"http://localhost:{port}/"
    n = sum(1 for r in manifest if labeler in r["labelers"])
    print(f"Labeling as '{labeler}' (plan: {plan}): {n} frames. Open {url}  (Ctrl+C to stop)")
    if open_browser:
        webbrowser.open(url)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\nbye")

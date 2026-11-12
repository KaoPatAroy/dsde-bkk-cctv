"""Tiny local labeling server (stdlib only). Run: python -m labeling.app --labeler <name>.

API (all JSON unless noted):
  GET  /                         the single-page tool
  GET  /api/frames               this labeler's frames in order, with done flags
  GET  /api/frame/<id>/image     JPEG bytes (labeling/frames/ first, else decoded from the raw dir)
  GET  /api/label/<id>           saved label, or null
  GET  /api/yolo/<id>            pre-fill boxes from data/silver/detections.parquet (may be [])
  POST /api/label/<id>           save label (autosave), written to labeling/labels/<labeler>/<id>.json
"""

from __future__ import annotations

import json
import re
import threading
import webbrowser
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from labeling.common import (
    CLASSES,
    FRAMES_DIR,
    LABELS_DIR,
    ROOT,
    label_path,
    load_label,
    read_manifest,
)

STATIC = Path(__file__).parent / "static"
DETECTIONS = ROOT / "data" / "silver" / "detections.parquet"
_ID_RE = re.compile(r"^[A-Za-z0-9_-]+$")


class YoloBoxes:
    """Lazy lookup of pre-filled boxes. Works without the file (returns [])."""

    # tolerated column names (the detect step is not fixed yet)
    _BOX_SETS = (("x1", "y1", "x2", "y2"), ("xmin", "ymin", "xmax", "ymax"))
    _CLS = ("class_name", "cls_name", "label", "class")

    def __init__(self, path: Path = DETECTIONS):
        self.path = path
        self._by_path: dict[str, list[dict]] | None = None

    def _load(self) -> dict[str, list[dict]]:
        out: dict[str, list[dict]] = {}
        if not self.path.exists():
            return out
        try:
            import polars as pl

            df = pl.read_parquet(self.path)
            cols = set(df.columns)
            box = next((b for b in self._BOX_SETS if set(b) <= cols), None)
            cls = next((c for c in self._CLS if c in cols), None)
            if box is None or cls is None or "path" not in cols:
                print(f"[labeling] {self.path.name}: expected columns path, class_name, "
                      "x1,y1,x2,y2 (pixels); starting with empty boxes")
                return out
            for r in df.iter_rows(named=True):
                name = str(r[cls])
                if name not in CLASSES:
                    continue
                x1, y1, x2, y2 = (float(r[c]) for c in box)
                conf = r.get("conf", r.get("confidence"))
                out.setdefault(str(r["path"]).replace("\\", "/"), []).append(
                    {"cls": name, "x": x1, "y": y1, "w": x2 - x1, "h": y2 - y1,
                     "conf": None if conf is None else float(conf)})
        except Exception as e:  # noqa: BLE001 - never block labeling on a bad file
            print(f"[labeling] could not read detections ({e}); starting with empty boxes")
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


def clean_label(frame_id: str, labeler: str, data: dict) -> dict:
    counts = {c: max(0, int(data.get("counts", {}).get(c, 0))) for c in CLASSES}
    boxes = []
    for b in data.get("boxes") or []:
        if b.get("cls") in CLASSES:
            boxes.append({"cls": b["cls"], **{k: round(float(b[k]), 1) for k in "xywh"}})
    return {
        "frame_id": frame_id, "labeler": labeler,
        "done": bool(data.get("done")), "unusable": bool(data.get("unusable")),
        "counts": counts, "boxes": boxes if data.get("has_boxes") else None,
        "img_w": int(data.get("img_w", 0)), "img_h": int(data.get("img_h", 0)),
        "saved_at": datetime.now().isoformat(timespec="seconds"),
    }


def make_handler(labeler: str, manifest: list[dict], labels_dir: Path = LABELS_DIR,
                 frames_dir: Path = FRAMES_DIR, yolo: YoloBoxes | None = None):
    mine = [r for r in manifest if labeler in r["labelers"]]
    by_id = {r["frame_id"]: r for r in mine}
    yolo = yolo or YoloBoxes()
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
                    return self._json(yolo.get(row["path"]))
            self._json({"error": "not found"}, 404)

        def do_POST(self):
            parts = self.path.split("?")[0].strip("/").split("/")
            if len(parts) != 3 or parts[:2] != ["api", "label"]:
                return self._json({"error": "not found"}, 404)
            row = self._row(parts[2])
            if row is None:
                return self._json({"error": "unknown frame"}, 404)
            try:
                n = int(self.headers.get("Content-Length", 0))
                if n > 1_000_000:
                    raise ValueError("too large")
                lab = clean_label(row["frame_id"], labeler, json.loads(self.rfile.read(n)))
            except (ValueError, TypeError, KeyError) as e:
                return self._json({"error": f"bad label: {e}"}, 400)
            p = label_path(labeler, row["frame_id"], labels_dir)
            with lock:
                p.parent.mkdir(parents=True, exist_ok=True)
                tmp = p.with_suffix(".tmp")
                tmp.write_text(json.dumps(lab, indent=1) + "\n", encoding="utf-8")
                tmp.replace(p)
            self._json({"ok": True})

    return Handler


def serve(labeler: str, port: int = 8765, open_browser: bool = True, manifest_path=None) -> None:
    manifest = read_manifest(manifest_path) if manifest_path else read_manifest()
    names = sorted({x for r in manifest for x in r["labelers"]})
    if labeler not in names:
        raise SystemExit(f"unknown labeler '{labeler}'. Use one of: {', '.join(names)}")
    handler = make_handler(labeler, manifest)
    srv = ThreadingHTTPServer(("127.0.0.1", port), handler)
    url = f"http://localhost:{port}/"
    n = sum(1 for r in manifest if labeler in r["labelers"])
    print(f"Labeling as '{labeler}': {n} frames. Open {url}  (Ctrl+C to stop)")
    if open_browser:
        webbrowser.open(url)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\nbye")

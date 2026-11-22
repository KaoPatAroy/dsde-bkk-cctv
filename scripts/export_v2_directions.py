"""Write dashboard-v2/src/assets/camera_directions.json: APPROXIMATE traffic direction per camera.

Basis: the camera's own English detail text ("From X towards Y", "Towards Y", "From X") in
dashboard/public/data/cameras.json. X and Y are looked up with OpenStreetMap Nominatim
(https://nominatim.openstreetmap.org/search, (c) OSM contributors, ODbL), bounded to 6 km around
the camera; raw responses cached under data/raw/web/nominatim_directions/ (<=1 req/s).

Direction = traffic direction, not the camera's view direction (the data has no lens angle or range):
  from X        -> bearing X -> camera
  towards Y     -> bearing camera -> Y
  both          -> mean of the two, kept only when they agree within MAX_DISAGREE_DEG
A place is accepted only between MIN_DIST_M and MAX_DIST_M from the camera (closer = the camera's own
junction, which gives no direction). Display asset for dashboard-v2 only, not part of data/contract.
Run: python -m uv run python -m scripts.export_v2_directions
"""

from __future__ import annotations

import json
import math
import re
from pathlib import Path

from pipeline.sources import _http

ROOT = Path(__file__).resolve().parents[1]
CAMERAS = ROOT / "dashboard" / "public" / "data" / "cameras.json"
OUT = ROOT / "dashboard-v2" / "src" / "assets" / "camera_directions.json"
SOURCE = "nominatim_directions"
URL = "https://nominatim.openstreetmap.org/search"
BOX_DEG = 0.055  # about 6 km each side
MIN_DIST_M, MAX_DIST_M = 150, 6000
MAX_DISAGREE_DEG = 60


def parse(text: str) -> tuple[str | None, str | None]:
    """('X', 'Y') from 'From X towards Y' / 'Towards Y' / 'From X' / 'The car comes from X.'."""
    t = re.sub(r"\s+", " ", (text or "").strip().rstrip("."))
    t = re.sub(r"^the car comes from ", "From ", t, flags=re.IGNORECASE)
    m = re.match(r"^from (.+?) (?:towards|to) (.+)$", t, flags=re.IGNORECASE)
    if m:
        return m.group(1), m.group(2)
    m = re.match(r"^towards (.+)$", t, flags=re.IGNORECASE)
    if m:
        return None, m.group(1)
    m = re.match(r"^from (.+)$", t, flags=re.IGNORECASE)
    if m:
        return m.group(1), None
    return None, None


def dist_m(lat1, lon1, lat2, lon2) -> float:
    k = math.pi / 180
    x = (lon2 - lon1) * k * math.cos((lat1 + lat2) / 2 * k)
    y = (lat2 - lat1) * k
    return math.hypot(x, y) * 6371000


def bearing(lat1, lon1, lat2, lon2) -> float:
    k = math.pi / 180
    y = math.sin((lon2 - lon1) * k) * math.cos(lat2 * k)
    x = math.cos(lat1 * k) * math.sin(lat2 * k) - math.sin(lat1 * k) * math.cos(lat2 * k) * math.cos((lon2 - lon1) * k)
    return (math.atan2(y, x) / k + 360) % 360


LINEAR_ROADS = {"motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "residential",
                "service", "living_street", "motorway_link", "trunk_link", "primary_link", "secondary_link"}
GENERIC = r"\b(intersection|junction|interchange|road|the|traffic|lights?|control|room|cabinet)\b"


def core(text: str) -> str:
    """'Tak Sin Intersection' -> 'taksin': spelling-insensitive key for name matching."""
    return re.sub(r"[^a-z0-9]", "", re.sub(GENERIC, "", text.lower()))


def same_place(asked: str, found: str) -> bool:
    a, f = core(asked), core(found)
    return bool(a) and a in f


def lookup(name: str, lat: float, lon: float) -> dict | None:
    """Closest Nominatim hit for `name` in the camera's 6 km box, inside the accepted distance band."""
    viewbox = f"{lon - BOX_DEG},{lat + BOX_DEG},{lon + BOX_DEG},{lat - BOX_DEG}"
    params = {"q": name, "format": "jsonv2", "viewbox": viewbox, "bounded": 1, "limit": 8, "accept-language": "en"}
    raw = _http.fetch(SOURCE, URL, params=params, key=_http.cache_key(name, viewbox), ext="json")
    hits = []
    for hit in json.loads(raw):
        if hit.get("category") in ("boundary", "place") or (hit.get("category") == "highway" and hit.get("type") in LINEAR_ROADS):
            continue  # an area or a whole road has no single point to take a direction from
        if not same_place(name, hit.get("display_name", "").split(",")[0]):
            continue  # Nominatim's nearest guess under another name (e.g. a different junction)
        d = dist_m(lat, lon, float(hit["lat"]), float(hit["lon"]))
        if MIN_DIST_M <= d <= MAX_DIST_M:
            hits.append((d, hit))
    if not hits:
        return None
    d, hit = min(hits, key=lambda pair: pair[0])
    return {"name": name, "osm_name": hit.get("display_name", "").split(",")[0], "lat": float(hit["lat"]),
            "lon": float(hit["lon"]), "dist_m": round(d)}


def angle_diff(a: float, b: float) -> float:
    return abs((a - b + 180) % 360 - 180)


def mean_bearing(a: float, b: float) -> float:
    k = math.pi / 180
    return (math.atan2(math.sin(a * k) + math.sin(b * k), math.cos(a * k) + math.cos(b * k)) / k + 360) % 360


def main() -> None:
    data = json.loads(CAMERAS.read_text(encoding="utf-8"))
    cams = data["cameras"] if isinstance(data, dict) else data
    out: dict[str, dict] = {}
    counts = {"arrow": 0, "no_text": 0, "not_found": 0, "disagree": 0}
    for cam in cams:
        x_name, y_name = parse(cam.get("detail_en") or "")
        if not x_name and not y_name:
            counts["no_text"] += 1
            continue
        lat, lon = cam["lat"], cam["lon"]
        x = lookup(x_name, lat, lon) if x_name else None
        y = lookup(y_name, lat, lon) if y_name else None
        b_from = bearing(x["lat"], x["lon"], lat, lon) if x else None
        b_to = bearing(lat, lon, y["lat"], y["lon"]) if y else None
        entry = {"text_en": cam.get("detail_en"), "from": x, "towards": y}
        if b_from is not None and b_to is not None:
            entry["disagree_deg"] = round(angle_diff(b_from, b_to))
            if entry["disagree_deg"] > MAX_DISAGREE_DEG:
                counts["disagree"] += 1
                out[str(cam["camera_id"])] = {**entry, "bearing": None, "basis": "disagree"}
                continue
            entry |= {"bearing": round(mean_bearing(b_from, b_to)), "basis": "from+towards"}
        elif b_from is not None:
            entry |= {"bearing": round(b_from), "basis": "from"}
        elif b_to is not None:
            entry |= {"bearing": round(b_to), "basis": "towards"}
        else:
            counts["not_found"] += 1
            out[str(cam["camera_id"])] = {**entry, "bearing": None, "basis": "not_found"}
            continue
        counts["arrow"] += 1
        out[str(cam["camera_id"])] = entry
    doc = {
        "note": "Approximate TRAFFIC direction from the camera's text, places looked up on OpenStreetMap. Not the camera's view direction or range.",
        "source": f"{URL} (OpenStreetMap contributors, ODbL); text from cameras.json detail_en",
        "fetched_at": _http.fetched_at(SOURCE),
        "counts": counts,
        "cameras": out,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(doc, ensure_ascii=False, indent=1), encoding="utf-8")
    print(counts, "->", OUT)


if __name__ == "__main__":
    main()

"""OSM Overpass: road (class/lanes/name) at each camera + amenity counts within 300 m.

Output: data/silver/osm_camera.parquet (one row per camera).
Run: python -m pipeline.sources.osm [--refresh]
"""

from __future__ import annotations

import argparse
import json
import re

import numpy as np
import pandas as pd
from pyproj import Transformer
from shapely.geometry import LineString, Point

from pipeline import config
from pipeline.sources import _http

SOURCE = "osm"
URL = "https://overpass-api.de/api/interpreter"
ROAD_R = 60
POI_R = 300
RAIL_R = 5000
BATCH = 20

CLASS_RANK = {
    "motorway": 1, "trunk": 2, "primary": 3, "secondary": 4, "tertiary": 5,
    "motorway_link": 6, "trunk_link": 6, "primary_link": 6, "secondary_link": 7,
    "tertiary_link": 7, "unclassified": 8, "residential": 9, "living_street": 10,
    "service": 11, "pedestrian": 12, "footway": 13, "path": 13, "cycleway": 13,
    "steps": 14, "track": 13,
}
MAJOR = {"motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "residential"}
_to_m = Transformer.from_crs(4326, 32647, always_xy=True)

POI_FILTERS = {
    "bus_stops": ['nwr["highway"="bus_stop"]', 'nwr["public_transport"="platform"]["bus"="yes"]',
                  'nwr["public_transport"="platform"][!"railway"][!"train"][!"subway"]'],
    "schools": ['nwr["amenity"="school"]'],
    "hospitals": ['nwr["amenity"="hospital"]'],
    "markets": ['nwr["amenity"="marketplace"]', 'nwr["shop"="market"]'],
}


def norm_name(s: str) -> str:
    s = s.lower()
    s = re.sub(r"\b(road|rd\.?|thanon|th\.|street|st\.|soi)\b", " ", s)
    return re.sub(r"[^a-z0-9ก-๙]+", "", s)


def road_names_in_text(text: str) -> str:
    return re.sub(r"[^a-z0-9ก-๙]+", "", text.lower())


def name_matches(way_tags: dict, cam_text_en: str, cam_text_th: str) -> bool:
    en = way_tags.get("name:en") or ""
    if len(norm_name(en)) >= 4 and norm_name(en) in road_names_in_text(cam_text_en):
        return True
    th = way_tags.get("name") or ""
    th_core = re.sub(r"^(ถนน|ซอย)", "", th).strip()
    return len(th_core) >= 3 and th_core in cam_text_th.replace(" ", "")


def choose_road(cands: list[dict], cam_text_en: str, cam_text_th: str) -> dict | None:
    """cands: [{tags, dist}] ways within ROAD_R. Returns chosen dict + confidence."""
    if not cands:
        return None
    named = [c for c in cands if name_matches(c["tags"], cam_text_en, cam_text_th)]
    if named:
        best = min(named, key=lambda c: (c["dist"]))
        return {**best, "confidence": "name_match"}
    pool = [c for c in cands if c["tags"].get("highway") in MAJOR] or cands
    pool = sorted(pool, key=lambda c: (c["dist"]))
    best = pool[0]
    # ambiguous: another differently-named road of comparable class within 15 m of the nearest
    rivals = [
        c for c in pool[1:]
        if c["dist"] - best["dist"] <= 15
        and (c["tags"].get("name") or c["tags"].get("ref")) != (best["tags"].get("name") or best["tags"].get("ref"))
        and abs(CLASS_RANK.get(c["tags"].get("highway"), 99) - CLASS_RANK.get(best["tags"].get("highway"), 99)) <= 2
    ]
    # prefer higher class among near-tied candidates
    near = [best, *rivals]
    best = min(near, key=lambda c: (CLASS_RANK.get(c["tags"].get("highway"), 99), c["dist"]))
    return {**best, "confidence": "ambiguous" if rivals else "nearest"}


def _around(cams: pd.DataFrame, filt: str, r: int) -> str:
    return "\n".join(f"{filt}(around:{r},{la},{lo});" for la, lo in zip(cams.latitude, cams.longitude, strict=True))


def roads_query(cams: pd.DataFrame) -> str:
    return f'[out:json][timeout:180];\n(\n{_around(cams, "way[highway]", ROAD_R)}\n);\nout tags geom;'


def poi_query(cams: pd.DataFrame) -> str:
    parts = [_around(cams, f, POI_R) for fs in POI_FILTERS.values() for f in fs]
    parts.append(_around(cams, 'nwr["railway"="station"]', RAIL_R))
    return "[out:json][timeout:180];\n(\n" + "\n".join(parts) + "\n);\nout tags center;"


def run_query(q: str, refresh: bool = False) -> list[dict]:
    raw = _http.fetch(SOURCE, URL, method="POST", data={"data": q}, ext="json", refresh=refresh)
    return json.loads(raw)["elements"]


def poi_kind(tags: dict) -> list[str]:
    k = []
    if tags.get("highway") == "bus_stop" or (
        tags.get("public_transport") == "platform" and not (tags.get("railway") or tags.get("train") or tags.get("subway"))
    ):
        k.append("bus_stops")
    if tags.get("amenity") == "school":
        k.append("schools")
    if tags.get("amenity") == "hospital":
        k.append("hospitals")
    if tags.get("amenity") == "marketplace" or tags.get("shop") == "market":
        k.append("markets")
    if tags.get("railway") == "station":
        k.append("rail")
    return k


def element_xy(e: dict) -> tuple[float, float] | None:
    if "lat" in e:
        return _to_m.transform(e["lon"], e["lat"])
    c = e.get("center")
    return _to_m.transform(c["lon"], c["lat"]) if c else None


def process(cams: pd.DataFrame, road_els: list[dict], poi_els: list[dict]) -> list[dict]:
    ways = []
    for e in road_els:
        g = e.get("geometry")
        if e.get("type") != "way" or not g or len(g) < 2 or e.get("tags", {}).get("highway") not in CLASS_RANK:
            continue
        xs, ys = _to_m.transform([p["lon"] for p in g], [p["lat"] for p in g])
        ways.append((e["id"], e.get("tags", {}), LineString(list(zip(xs, ys, strict=True)))))
    pois: dict[str, dict[int, tuple[float, float]]] = {k: {} for k in [*POI_FILTERS, "rail"]}
    for e in poi_els:
        xy = element_xy(e)
        if xy is None:
            continue
        for k in poi_kind(e.get("tags", {})):
            pois[k][(e["type"], e["id"])] = xy
    out = []
    for r in cams.itertuples():
        cx, cy = _to_m.transform(r.longitude, r.latitude)
        p = Point(cx, cy)
        cands = []
        for wid, tags, line in ways:
            d = line.distance(p)
            if d <= ROAD_R:
                cands.append({"id": wid, "tags": tags, "dist": d})
        txt_en = f"{r.location_en or ''} {r.location_detail_en or ''}"
        txt_th = f"{r.location or ''}{r.location_detail or ''}".replace(" ", "")
        ch = choose_road(cands, txt_en, txt_th)
        row = {"camera_id": str(r.camera_id), "n_roads_60m": len(cands)}
        if ch:
            t = ch["tags"]
            row |= {
                "osm_way_id": ch["id"], "road_name": t.get("name:en") or t.get("name"),
                "road_name_th": t.get("name"), "road_class": t.get("highway"),
                "lanes": pd.to_numeric(t.get("lanes"), errors="coerce"),
                "oneway": t.get("oneway"), "road_ref": t.get("ref"),
                "road_dist_m": round(ch["dist"], 1), "road_match_confidence": ch["confidence"],
            }
        else:
            row |= {"road_match_confidence": "none"}
        for k in POI_FILTERS:
            row[f"{k}_300m"] = sum(1 for (x, y) in pois[k].values() if np.hypot(x - cx, y - cy) <= POI_R)
        rd = [np.hypot(x - cx, y - cy) for (x, y) in pois["rail"].values()]
        row["dist_rail_station_m"] = round(min(rd), 0) if rd else np.nan
        out.append(row)
    return out


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--refresh", action="store_true")
    a = ap.parse_args(argv)
    cams = pd.read_csv(config.CAMERA_CSV, dtype={"camera_id": str}).fillna("")
    rows: list[dict] = []
    for i in range(0, len(cams), BATCH):
        b = cams.iloc[i : i + BATCH]
        print(f"batch {i // BATCH + 1}/{-(-len(cams) // BATCH)}", flush=True)
        roads = run_query(roads_query(b), a.refresh)
        pois = run_query(poi_query(b), a.refresh)
        rows += process(b, roads, pois)
    df = pd.DataFrame(rows)
    _http.SILVER.mkdir(parents=True, exist_ok=True)
    df.to_parquet(_http.SILVER / "osm_camera.parquet", index=False)
    print(df.road_match_confidence.value_counts().to_string())


if __name__ == "__main__":
    main()

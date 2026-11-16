"""Bangkok district (khet) boundary polygons from OpenStreetMap (Overpass).

Source: https://overpass-api.de/api/interpreter  (OpenStreetMap data (c) OSM contributors, ODbL).
Query: administrative relations inside the Bangkok province area whose name starts with
"เขต" (khet). Raw response is cached (data/raw/web/bma_districts/, with fetch timestamp sidecar).

Output: data/silver/bma_districts.parquet - one row per district: name_th (without the
"เขต" prefix), name_en, osm_relation_id, wkt (WGS84 polygon / multipolygon).
Run: python -m pipeline.sources.bma_districts [--refresh]
"""

from __future__ import annotations

import argparse
import json

import pandas as pd
from shapely.geometry import LineString
from shapely.ops import linemerge, polygonize, unary_union

from pipeline.sources import _http

SOURCE = "bma_districts"
URL = "https://overpass-api.de/api/interpreter"
BANGKOK_RELATION = 92277  # OSM relation of Bangkok province
QUERY = f"""[out:json][timeout:120];
area({3600000000 + BANGKOK_RELATION})->.bkk;
rel(area.bkk)["boundary"="administrative"]["name"~"^เขต"];
out geom;"""


def relation_polygon(rel: dict):
    """Assemble a (multi)polygon from the outer way members of an Overpass relation (out geom)."""
    lines = [
        LineString([(p["lon"], p["lat"]) for p in m["geometry"]])
        for m in rel.get("members", [])
        if m.get("type") == "way" and m.get("role") in ("outer", "") and len(m.get("geometry", [])) > 1
    ]
    if not lines:
        return None
    poly = unary_union(list(polygonize(linemerge(lines))))
    return None if poly.is_empty else poly


def parse(raw: dict) -> pd.DataFrame:
    rows = []
    for el in raw.get("elements", []):
        if el.get("type") != "relation":
            continue
        tags = el.get("tags", {})
        name = tags.get("name", "")
        poly = relation_polygon(el)
        if not name.startswith("เขต") or poly is None:
            continue
        rows.append({
            "name_th": name.replace("เขต", "", 1).strip(),
            "name_en": tags.get("name:en", ""),
            "osm_relation_id": el["id"],
            "wkt": poly.wkt,
        })
    return pd.DataFrame(rows).drop_duplicates("name_th").sort_values("name_th").reset_index(drop=True)


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--refresh", action="store_true")
    a = ap.parse_args(argv)
    raw = json.loads(_http.fetch(SOURCE, URL, method="POST", data={"data": QUERY}, key="khet_boundaries",
                                 ext="json", refresh=a.refresh))
    df = parse(raw)
    _http.SILVER.mkdir(parents=True, exist_ok=True)
    df.to_parquet(_http.SILVER / "bma_districts.parquet", index=False)
    print(f"{len(df)} districts; fetched_at {_http.fetched_at(SOURCE)}")


if __name__ == "__main__":
    main()

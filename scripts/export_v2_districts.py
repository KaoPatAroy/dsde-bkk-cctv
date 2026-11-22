"""Write dashboard-v2/src/assets/districts.geojson: simplified Bangkok district (khet) outlines for the v2 map.

Input: data/silver/bma_districts.parquet (pipeline.sources.bma_districts, OpenStreetMap via Overpass,
(c) OSM contributors, ODbL). Display asset for dashboard-v2 only, not part of data/contract.
Names follow cameras.json, which spells one district differently from OSM (ALIASES).
Run: python -m uv run python -m scripts.export_v2_districts
"""

from __future__ import annotations

import json
from pathlib import Path

import pandas as pd
from shapely import wkt
from shapely.geometry import mapping

from pipeline.config import SILVER

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "dashboard-v2" / "src" / "assets" / "districts.geojson"  # fetched on demand via ?url
TOLERANCE = 0.0003  # degrees, about 30 m: enough for a hover outline at district zoom
ALIASES = {"สาทร": "สาธร"}  # OSM name -> name used in cameras.json


def rounded(geom: dict) -> dict:
    def r(c):
        return [round(c[0], 5), round(c[1], 5)] if isinstance(c[0], float) else [r(x) for x in c]

    return {"type": geom["type"], "coordinates": r(geom["coordinates"])}


def main() -> None:
    df = pd.read_parquet(SILVER / "bma_districts.parquet")
    features = []
    for row in df.itertuples():
        geom = wkt.loads(row.wkt).simplify(TOLERANCE, preserve_topology=True)
        name = ALIASES.get(row.name_th, row.name_th)
        features.append({
            "type": "Feature",
            "properties": {"name": name, "name_osm": row.name_th, "name_en": row.name_en},
            "geometry": rounded(mapping(geom)),
        })
    out = {
        "type": "FeatureCollection",
        "attribution": "District boundaries: OpenStreetMap contributors (ODbL), via Overpass",
        "features": features,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{len(features)} districts -> {OUT} ({OUT.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()

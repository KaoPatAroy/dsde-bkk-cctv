"""LDD (Land Development Department) land use, Bangkok ArcGIS FeatureServer.

Per camera: land-use polygon at the point, plus area shares inside a 200 m buffer
(layer fetched once in EPSG:32647, buffers cut locally).
Output: data/silver/ldd_landuse.parquet.  Run: python -m pipeline.sources.ldd_landuse [--refresh]
"""

from __future__ import annotations

import argparse
import json

import pandas as pd
from pyproj import Transformer
from shapely import STRtree
from shapely.geometry import MultiPolygon, Point, Polygon
from shapely.ops import unary_union

from pipeline import config
from pipeline.sources import _http

SOURCE = "ldd"
URL = "https://mapportal.ldd.go.th/arcgis/rest/services/Hosted/BKK_gdb/FeatureServer/0/query"
BUFFER_M = 200
PAGE = 2000
_to_m = Transformer.from_crs(4326, 32647, always_xy=True)
L1 = {"U": "urban", "A": "agri", "F": "forest", "W": "water", "M": "misc"}


def _geom(lon: float, lat: float) -> str:
    return json.dumps({"x": lon, "y": lat, "spatialReference": {"wkid": 4326}})


def query(params: dict, key: str, refresh: bool, method: str = "GET", drop: tuple = ()) -> dict:
    base = {
        "geometryType": "esriGeometryPoint", "inSR": 4326,
        "spatialRel": "esriSpatialRelIntersects", "f": "json",
    }
    q = {k: v for k, v in (base | params).items() if k not in drop}
    if method == "POST":  # the server only applies `distance` to POSTed queries
        raw = _http.fetch(SOURCE, URL, method="POST", data=q, key=key, ext="json", refresh=refresh)
    else:
        raw = _http.fetch(SOURCE, URL, params=q, key=key, ext="json", refresh=refresh)
    return json.loads(raw)


def rings_to_polygon(rings: list[list[list[float]]]) -> Polygon | MultiPolygon:
    """Esri rings: clockwise = exterior, counter-clockwise = hole. Build via symmetric XOR."""
    polys = []
    for ring in rings:
        if len(ring) >= 4:
            p = Polygon(ring)
            if not p.is_valid:
                p = p.buffer(0)
            polys.append(p)
    if not polys:
        return Polygon()
    # even-odd fill: robust for holes without orientation bookkeeping
    out = polys[0]
    for p in polys[1:]:
        out = out.symmetric_difference(p)
    return out


def parse_features(features: list[dict]) -> list[tuple[dict, Polygon | MultiPolygon]]:
    out = []
    for f in features:
        g = f.get("geometry")
        if g and "rings" in g:
            poly = rings_to_polygon(g["rings"])
            if not poly.is_empty:
                out.append((f["attributes"], poly))
    return out


def shares_in_buffer(
    features: list[dict], cx: float, cy: float, r: float = BUFFER_M, by_level1: bool = False
) -> dict:
    """features: [{attributes, geometry(rings in metric CRS)}] -> {lu_des_en: share of buffer}
    (or {urban/agri/forest/water/misc: share} with by_level1)."""
    return shares_from_items(parse_features(features), cx, cy, r, by_level1)


def shares_from_items(items, cx: float, cy: float, r: float = BUFFER_M, by_level1: bool = False) -> dict:
    buf = Point(cx, cy).buffer(r)
    by: dict[str, list] = {}
    for a, poly in items:
        inter = poly.intersection(buf)
        if not inter.is_empty:
            k = L1.get((a["lu_code"] or "?")[0], "misc") if by_level1 else a["lu_des_en"] or a["lu_code"]
            by.setdefault(k, []).append(inter)
    areas = {k: unary_union(v).area for k, v in by.items()}
    tot = sum(areas.values())
    return {k: a / tot for k, a in sorted(areas.items(), key=lambda kv: -kv[1])} if tot else {}


def fetch_layer(refresh: bool) -> list[dict]:
    """The whole Bangkok land-use layer (~2.3k polygons, 2 pages), geometry in EPSG:32647.

    The server did not honour `distance` on paged queries (every buffer query returned the whole
    layer), so the layer is downloaded once and the 200 m buffers are cut locally.
    """
    feats: list[dict] = []
    offset = 0
    while True:
        d = query(
            {
                "where": "1=1", "outFields": "lu_code,lu_des_en,lu_des_th", "returnGeometry": "true",
                "outSR": 32647, "maxAllowableOffset": 1, "resultOffset": offset,
                "resultRecordCount": PAGE, "orderByFields": "objectid",
            },
            key=f"layer_{offset}", refresh=refresh,
            drop=("geometry", "geometryType", "inSR", "spatialRel"),
        )
        feats += d.get("features", [])
        if d.get("exceededTransferLimit"):
            offset += PAGE
        else:
            return feats


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--refresh", action="store_true")
    a = ap.parse_args(argv)
    cams = pd.read_csv(config.CAMERA_CSV, dtype={"camera_id": str})
    items = parse_features(fetch_layer(a.refresh))
    tree = STRtree([g for _, g in items])
    print(f"layer polygons: {len(items)}")
    rows = []
    for r in cams.itertuples():
        cid = str(r.camera_id)
        pt = query(
            {"geometry": _geom(r.longitude, r.latitude),
             "outFields": "lu_code,lu_des_en,lu_des_th,amphoe_t,tam_nam_t", "returnGeometry": "false"},
            key=f"pt_{cid}", refresh=a.refresh,
        )
        at = pt["features"][0]["attributes"] if pt.get("features") else {}
        cx, cy = _to_m.transform(r.longitude, r.latitude)
        near = [items[i] for i in tree.query(Point(cx, cy).buffer(BUFFER_M))]
        sh = shares_from_items(near, cx, cy)
        sh1 = shares_from_items(near, cx, cy, by_level1=True)
        row = {
            "camera_id": cid,
            "lu_code_point": at.get("lu_code"), "lu_point_en": at.get("lu_des_en"),
            "lu_point_th": at.get("lu_des_th"), "district_th": at.get("amphoe_t"),
            "subdistrict_th": at.get("tam_nam_t"),
            "lu_dominant_200m": next(iter(sh), None),
            "lu_dominant_share_200m": next(iter(sh.values()), None),
            "lu_shares_200m": json.dumps({k: round(v, 4) for k, v in sh.items()}, ensure_ascii=False),
        }
        row |= {f"lu_share_{g}_200m": round(sh1.get(g, 0.0), 4) for g in L1.values()}
        rows.append(row)
        print(cid, row["lu_point_en"], row["lu_dominant_200m"], flush=True)
    df = pd.DataFrame(rows).sort_values("camera_id", key=lambda c: c.astype(int)).reset_index(drop=True)
    _http.SILVER.mkdir(parents=True, exist_ok=True)
    df.to_parquet(_http.SILVER / "ldd_landuse.parquet", index=False)
    print(df.lu_point_en.value_counts().to_string())


if __name__ == "__main__":
    main()

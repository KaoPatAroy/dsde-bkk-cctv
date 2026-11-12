"""BMA CCTV registry (data.go.th / data.bangkok.go.th dataset bma-cctv).

Output: data/silver/bma_cctv_registry.parquet with cleaned coordinates (valid flag + reason).
Run: python -m pipeline.sources.bma_cctv_registry [--refresh]
"""

from __future__ import annotations

import argparse
import io
import json
import re

import pandas as pd

from pipeline.sources import _http
from pipeline.sources._geo import BBOX_BKK

SOURCE = "bma_cctv_registry"
PKG_URL = "https://data.go.th/api/3/action/package_show"
DATASET = "bma-cctv"
BBOX = BBOX_BKK


def parse_coord(v) -> float | None:
    """Tolerant float parse: strips junk characters, fixes '13.7.45' style double dots."""
    if pd.isna(v):
        return None
    s = re.sub(r"[^0-9.\-]", "", str(v))
    if s.count(".") > 1:
        head, _, tail = s.partition(".")
        s = head + "." + tail.replace(".", "")
    try:
        return float(s)
    except ValueError:
        return None


def clean_coords(lat, lon) -> tuple[float | None, float | None, str]:
    la, lo = parse_coord(lat), parse_coord(lon)
    la0, la1, lo0, lo1 = BBOX
    if la is None or lo is None:
        return None, None, "missing"
    reason = "ok"
    if not (la0 <= la <= la1 and lo0 <= lo <= lo1):
        if la0 <= lo <= la1 and lo0 <= la <= lo1:
            la, lo, reason = lo, la, "swapped"
        else:
            return None, None, "out_of_bbox"
    return la, lo, reason


def clean(df: pd.DataFrame) -> pd.DataFrame:
    df = df.rename(columns=lambda c: str(c).strip())
    df = df.rename(
        columns={"ID": "registry_id", "District": "district", "location": "location",
                 "Code DVR": "code_dvr", "ID Camera": "id_camera", "project": "project",
                 "lat": "lat_raw", "long": "lon_raw"}
    )
    res = [clean_coords(a, b) for a, b in zip(df.lat_raw, df.lon_raw, strict=True)]
    df["lat"], df["lon"], df["coord_status"] = zip(*res, strict=True)
    df["lat_raw"] = df.lat_raw.astype(str)
    df["lon_raw"] = df.lon_raw.astype(str)
    df["district_norm"] = df.district.str.replace(r"^เขต\s*", "", regex=True).str.strip()
    for c in ("district", "location", "project"):
        df[c] = df[c].astype(str).str.strip()
    return df


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--refresh", action="store_true")
    a = ap.parse_args(argv)
    pkg = json.loads(
        _http.fetch(SOURCE, PKG_URL, params={"id": DATASET}, key="package_show", ext="json", refresh=a.refresh)
    )["result"]
    res = next(r for r in pkg["resources"] if r["format"].upper() == "CSV")
    raw = _http.fetch(SOURCE, res["url"], key=DATASET, ext="csv", refresh=a.refresh)
    df = clean(pd.read_csv(io.BytesIO(raw), encoding="utf-8-sig"))
    _http.SILVER.mkdir(parents=True, exist_ok=True)
    df.to_parquet(_http.SILVER / "bma_cctv_registry.parquet", index=False)
    print(f"{len(df)} rows; coord_status: {df.coord_status.value_counts().to_dict()}")
    print(df.district.value_counts().head(10).to_string())


if __name__ == "__main__":
    main()

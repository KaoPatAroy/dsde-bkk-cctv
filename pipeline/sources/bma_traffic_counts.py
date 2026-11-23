"""BMA intersection traffic counts 2026 (data.bangkok.go.th dataset traffic_volume2569). NOT the study week.

BMA Traffic and Transport Dept counts vehicles at about 22-26 intersections on weekdays (one count day per
intersection and month), in three bands (07-09, 09-17, 17-19), by car, van, bus, minibus, truck and
three-wheeler. There is NO motorcycle class. Released monthly; Jan-Jul 2026 on 23 Nov 2026 (no August).

Outputs: data/silver/bma_traffic_counts.parquet (one row per intersection and count day) and
data/silver/bma_traffic_points.parquet (one row per intersection: days counted, date range, class shares
over all counted bands). Matching to our cameras is in enrich.py.
Run: python -m pipeline.sources.bma_traffic_counts [--refresh]
"""

from __future__ import annotations

import argparse
import json

import pandas as pd

from pipeline.sources import _http

SOURCE = "bma_traffic_volume"
API = "https://data.bangkok.go.th/api/3/action"
DATASET = "traffic_volume2569"
CLASSES = {"Car": "car", "Van": "van", "Bus": "bus", "Minibus": "minibus", "Truck": "truck", "3Cycle": "three_wheeler"}
BANDS = ("7-9", "9-17", "17-19")


def to_count(value) -> float:
    """BMA cells: ints, or strings with padding and thousands commas; '-' means zero."""
    if value is None:
        return float("nan")
    text = str(value).strip().replace(",", "")
    if text in ("-", ""):
        return 0.0
    try:
        return float(text)
    except ValueError:
        return float("nan")


def clean(records: list[dict], month: str) -> pd.DataFrame:
    rows = []
    for r in records:
        row = {"month": month, "date": str(r.get("Date", ""))[:10], "crossroads": str(r.get("Crossroads", "")).strip(),
               "road": str(r.get("Road", "")).strip(), "lat": to_count(r.get("Lat.")), "lon": to_count(r.get("Lon."))}
        for raw, name in CLASSES.items():
            row[name] = sum(to_count(r.get(f"{raw}_{band}", "-")) for band in BANDS)  # a band not in the file = 0
        row["total"] = sum(row[name] for name in CLASSES.values())
        rows.append(row)
    return pd.DataFrame(rows)


def point_summary(df: pd.DataFrame) -> pd.DataFrame:
    """One row per counted intersection (its approach roads summed): rows share the intersection's coordinates."""
    d = df[df.lat.between(13.4, 14.1) & df.lon.between(100.2, 101.0)].copy()
    d["point"] = d.lat.round(4).astype(str) + "," + d.lon.round(4).astype(str)
    d["crossroads"] = d.crossroads.str.replace(r"\s*\(.*\)\s*$", "", regex=True)
    g = d.groupby("point", as_index=False).agg(
        crossroads=("crossroads", lambda s: s.mode().iat[0]), roads=("road", lambda s: " · ".join(sorted(set(s)))),
        lat=("lat", "median"), lon=("lon", "median"), n_days=("date", "nunique"),
        first_date=("date", "min"), last_date=("date", "max"),
        **{name: (name, "sum") for name in CLASSES.values()}, total=("total", "sum"))
    for name in CLASSES.values():
        g[f"share_{name}"] = (g[name] / g.total).round(4)
    return g


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--refresh", action="store_true")
    a = ap.parse_args(argv)
    pkg = json.loads(_http.fetch(SOURCE, f"{API}/package_show", params={"id": DATASET}, key="package_show",
                                 ext="json", refresh=a.refresh))["result"]
    parts = []
    for res in pkg["resources"]:
        if not res.get("datastore_active"):
            continue
        data = json.loads(_http.fetch(SOURCE, f"{API}/datastore_search", params={"resource_id": res["id"], "limit": 5000},
                                      key=f"datastore_{res['id']}", ext="json", refresh=a.refresh))["result"]
        parts.append(clean(data["records"], res.get("name", "")))
    df = pd.concat(parts, ignore_index=True)
    _http.SILVER.mkdir(parents=True, exist_ok=True)
    df.to_parquet(_http.SILVER / "bma_traffic_counts.parquet", index=False)
    pts = point_summary(df)
    pts.to_parquet(_http.SILVER / "bma_traffic_points.parquet", index=False)
    print(f"{len(df)} count rows ({df.date.min()}..{df.date.max()}), {len(pts)} intersections with coordinates")


if __name__ == "__main__":
    main()

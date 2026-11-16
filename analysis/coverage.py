"""A14: camera COVERAGE of crash-record locations (not risk).

For each MOT TRAMS crash record (Bangkok, 2025-26) find the distance to the nearest CCTV camera
(BMA registry plus our 100 study cameras, de-duplicated within 10 m) and report the share of records
within 100 / 250 / 500 m. Records are counted, never rated: there is no exposure denominator, so
nothing here is a crash rate or a crash risk. Cameras are from the registry (possibly incomplete)
and our study set (Aug 2026), crash records are 2025-26.

District of a record: point-in-polygon against the Bangkok khet boundaries from OpenStreetMap
(pipeline/sources/bma_districts.py -> silver/bma_districts.parquet); the polygon name is the
canonical district. Fallback if that file is missing: a record within 1 km of a camera gets that
camera's district (registry / LDD label), any other record is "unassigned".

Usage: python -m analysis.coverage [--data-root DIR] [--out DIR] [--fig PATH] [--cameras CSV]
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

import numpy as np
import pandas as pd
import polars as pl
import shapely
from scipy.spatial import cKDTree
from shapely import wkt as shapely_wkt
from shapely.strtree import STRtree

from analysis import common as C
from pipeline import config
from pipeline.sources._geo import BBOX_BKK, to_metric

THRESHOLDS = (100, 250, 500)
DEDUP_M = 10.0
COVER_M = 500  # "covered" = a camera within this distance
FALLBACK_M = 1000  # fallback district labelling only within this distance of a camera
UNASSIGNED = "unassigned"
DISTRICT_FIXES = {"จตจักร": "จตุจักร", "ลาดกะบัง": "ลาดกระบัง", "สาธร": "สาทร"}  # registry spellings


def norm_district(s) -> str | None:
    if s is None or (isinstance(s, float) and np.isnan(s)):
        return None
    s = str(s).replace("เขต", "", 1).strip() if str(s).strip().startswith("เขต") else str(s).strip()
    return DISTRICT_FIXES.get(s, s) or None


def valid_coord_mask(lat, lon) -> np.ndarray:
    """True where lat/lon are finite, not (0,0) and inside the Bangkok bounding box."""
    lat = np.asarray(lat, dtype=float)
    lon = np.asarray(lon, dtype=float)
    ok = np.isfinite(lat) & np.isfinite(lon) & ~((lat == 0) & (lon == 0))
    la0, la1, lo0, lo1 = BBOX_BKK
    return ok & (lat >= la0) & (lat <= la1) & (lon >= lo0) & (lon <= lo1)


def project(lat, lon) -> np.ndarray:
    x, y = to_metric.transform(np.asarray(lon, float), np.asarray(lat, float))
    return np.column_stack([x, y])


def dedup_points(xy: np.ndarray, tol: float = DEDUP_M,
                 protect: np.ndarray | None = None) -> np.ndarray:
    """Boolean keep-mask. Rows are in priority order: a row is dropped when an EARLIER kept row
    lies within ``tol`` metres (so earlier rows win). ``protect`` rows are never dropped."""
    n = len(xy)
    keep = np.ones(n, dtype=bool)
    if n == 0:
        return keep
    tree = cKDTree(xy)
    for i in range(n):
        if not keep[i]:
            continue
        for j in tree.query_ball_point(xy[i], tol):
            if j > i and not (protect is not None and protect[j]):
                keep[j] = False
    return keep


def nearest(rec_xy: np.ndarray, cam_xy: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """(distance in metres, index of nearest camera) for every record."""
    if len(cam_xy) == 0:
        raise ValueError("no cameras: cannot compute nearest-camera distances")
    d, i = cKDTree(cam_xy).query(rec_xy)
    return d, i


def share_within(dist: np.ndarray, thresholds=THRESHOLDS, mask: np.ndarray | None = None) -> dict:
    """{threshold: {n, n_within, share}} using ``<=`` (a record exactly on the buffer edge counts)."""
    d = np.asarray(dist) if mask is None else np.asarray(dist)[mask]
    out = {}
    for t in thresholds:
        k = int((d <= t).sum())
        out[int(t)] = {"n": len(d), "n_within": k,
                       "share": C.r(k / len(d)) if len(d) else None}
    return out


def build_cameras(registry: pd.DataFrame, study: pd.DataFrame, study_district: dict | None = None):
    """Union of study + registry cameras with valid coordinates, de-duplicated within 10 m
    (study cameras win). Returns (cameras DataFrame, QA dict)."""
    st = pd.DataFrame({"camera_id": study.camera_id.astype(str), "lat": study.latitude,
                       "lon": study.longitude, "source": "study"})
    st["district"] = st.camera_id.map(study_district or {})
    rg = pd.DataFrame({"camera_id": registry.registry_id.astype(str), "lat": registry.lat,
                       "lon": registry.lon, "source": "registry",
                       "district": registry.district_norm.map(norm_district)})
    allc = pd.concat([st, rg], ignore_index=True)
    qa = {"n_study_in": len(st), "n_registry_in": len(rg)}
    ok = valid_coord_mask(allc.lat, allc.lon)
    qa["n_invalid_coords_cameras"] = int((~ok).sum())
    allc = allc[ok].reset_index(drop=True)
    xy = project(allc.lat.values, allc.lon.values)
    # study rows come first and are all kept (they are the 100 study cameras); registry rows are
    # dropped when within 10 m of a study camera or of an earlier registry row
    keep = dedup_points(xy, DEDUP_M, protect=(allc.source == "study").values)
    qa["n_dropped_duplicates"] = int((~keep).sum())
    qa["n_study_pairs_within_dedup_tol"] = len(cKDTree(xy[(allc.source == "study").values]).query_pairs(DEDUP_M))
    allc = allc[keep].reset_index(drop=True)
    allc["x"], allc["y"] = xy[keep, 0], xy[keep, 1]
    qa["n_cameras_union"] = len(allc)
    qa["n_study_kept"] = int((allc.source == "study").sum())
    return allc, qa


def study_districts(data_root: Path) -> dict:
    p = Path(data_root) / "silver" / "ldd_landuse.parquet"
    if not p.exists():
        print(f"WARNING: {p} missing: study-camera district labels unavailable", file=sys.stderr)
        return {}
    d = pd.read_parquet(p, columns=["camera_id", "district_th"])
    return {str(c): norm_district(v) for c, v in zip(d.camera_id, d.district_th)}


def load_districts(data_root: Path) -> pd.DataFrame | None:
    """Khet polygons (name_th, geometry) or None if the silver file is missing."""
    p = Path(data_root) / "silver" / "bma_districts.parquet"
    if not p.exists():
        print(f"WARNING: {p} missing: using nearest-camera fallback for districts", file=sys.stderr)
        return None
    d = pd.read_parquet(p)
    return pd.DataFrame({"name_th": d.name_th.map(norm_district),
                         "geometry": d.wkt.map(shapely_wkt.loads)})


def polygon_labels(lat, lon, districts: pd.DataFrame) -> np.ndarray:
    """District name for each point (point-in-polygon, WGS84); UNASSIGNED if in no polygon."""
    pts = shapely.points(np.asarray(lon, float), np.asarray(lat, float))
    geoms = districts.geometry.tolist()
    ip, ig = STRtree(geoms).query(pts, predicate="within")
    out = np.full(len(pts), UNASSIGNED, dtype=object)
    names = districts.name_th.values
    out[ip[::-1]] = names[ig[::-1]]  # first polygon wins if borders overlap
    return out


def assign_districts(lat, lon, districts: pd.DataFrame | None, dist_m, cam_district,
                     fallback_m: float = FALLBACK_M) -> tuple[np.ndarray, str]:
    """(labels, method). With polygons: point-in-polygon. Without: the nearest camera's district
    if the record is within ``fallback_m`` of a camera, else UNASSIGNED."""
    if districts is not None:
        return polygon_labels(lat, lon, districts), "point_in_polygon"
    lab = np.where(np.asarray(dist_m) <= fallback_m, np.asarray(cam_district, dtype=object), UNASSIGNED)
    lab = np.where(pd.isna(lab), UNASSIGNED, lab)
    return lab, f"nearest_camera_within_{int(fallback_m)}m_else_unassigned"


def label_overlap_qa(cams: pd.DataFrame, polygon_names: np.ndarray, poly_label: np.ndarray) -> dict:
    """How the registry/LDD district spellings compare with the polygon names."""
    own = cams.district
    known = set(polygon_names)
    bad = sorted({str(x) for x in own.dropna() if x not in known})
    mism = (own.notna() & (own != poly_label)).sum()
    return {"n_cameras_label_not_a_polygon_name": int(own.notna().sum() - own.isin(known).sum()),
            "labels_not_polygon_names": bad,
            "n_cameras_label_differs_from_polygon": int(mism),
            "n_cameras_outside_all_polygons": int((poly_label == UNASSIGNED).sum())}


def run(data_root: Path, cameras_csv: Path) -> dict:
    """Compute everything; returns dict with records, cameras, summary, district table."""
    rec = pd.read_parquet(Path(data_root) / "silver" / "mot_trams.parquet")
    reg = pd.read_parquet(Path(data_root) / "silver" / "bma_cctv_registry.parquet")
    reg = reg[reg.coord_status == "ok"]
    study = pd.read_csv(cameras_csv, dtype={"camera_id": str})
    cams, cqa = build_cameras(reg, study, study_districts(data_root))
    districts = load_districts(data_root)
    if districts is not None:
        poly_cam = polygon_labels(cams.lat.values, cams.lon.values, districts)
        cqa.update(label_overlap_qa(cams, districts.name_th.values, poly_cam))
        cams["district"] = poly_cam

    ok = valid_coord_mask(rec.lat, rec.lon)
    rqa = {"n_records_in": len(rec), "n_invalid_coords_records": int((~ok).sum()),
           "n_records_duplicate_coords": int(rec.duplicated(["lat", "lon"]).sum())}
    rec = rec[ok].reset_index(drop=True)
    rxy = project(rec.lat.values, rec.lon.values)
    moto = rec.moto_involved.astype(bool).values

    d_all, idx = nearest(rxy, cams[["x", "y"]].values)
    study_cams = cams[cams.source == "study"]
    d_study, _ = nearest(rxy, study_cams[["x", "y"]].values)
    rec["dist_any_m"], rec["dist_study_m"] = d_all, d_study
    rec["district"], district_method = assign_districts(
        rec.lat.values, rec.lon.values, districts, d_all, cams.district.values[idx])
    rec["moto"] = moto
    rec["covered_500"] = d_all <= COVER_M

    summary = {
        "claim": "Coverage of crash-record locations by CCTV cameras; counts of records, "
                 "not exposure-adjusted, not a crash rate or risk.",
        "district_assignment": district_method,
        "district_source": "OpenStreetMap khet boundaries (pipeline/sources/bma_districts.py)"
                           if districts is not None else "none (fallback)",
        "n_records": len(rec), "n_records_moto": int(moto.sum()),
        "n_cameras_union": cqa["n_cameras_union"], "n_cameras_study": cqa["n_study_kept"],
        "dedup_tolerance_m": DEDUP_M,
        "union": {"all": share_within(d_all), "moto": share_within(d_all, mask=moto),
                  "non_moto": share_within(d_all, mask=~moto)},
        "study_only": {"all": share_within(d_study), "moto": share_within(d_study, mask=moto),
                       "non_moto": share_within(d_study, mask=~moto)},
        "distance_m": {"median_all": C.r(np.median(d_all), 1), "median_moto": C.r(np.median(d_all[moto]), 1),
                       "p90_all": C.r(np.percentile(d_all, 90), 1),
                       "max_all": C.r(d_all.max(), 1)},
        "moto_excluding_top_moto_district": moto_without_top_district(rec, d_all),
        "by_source_year_union_500": {
            str(y): share_within(d_all, (500,), mask=(rec.source_year == y).values)[500]
            for y in sorted(rec.source_year.unique())},
        "qa": {**cqa, **rqa},
    }
    return {"records": rec, "cameras": cams, "summary": summary,
            "district": district_table(rec, cams)}


def moto_without_top_district(rec: pd.DataFrame, d_all: np.ndarray) -> dict:
    """Motorcycle-involved shares recomputed without the district holding most of them."""
    m = rec[rec.moto & (rec.district != UNASSIGNED)]
    top = m.district.value_counts().index[0]
    in_top = (rec.moto & (rec.district == top)).values
    return {"district": top, "n_moto_in_district": int(in_top.sum()),
            "share_of_moto_records": C.r(in_top.sum() / rec.moto.sum()),
            "moto_excluding": share_within(d_all, mask=(rec.moto.values & ~in_top))}


def district_table(rec: pd.DataFrame, cams: pd.DataFrame) -> pd.DataFrame:
    g = rec.assign(unc=~rec.covered_500, unc_moto=(~rec.covered_500) & rec.moto,
                   unc250=rec.dist_any_m > 250,
                   unc_far=(~rec.covered_500) & (rec.dist_any_m > 2000))
    t = g.groupby("district", dropna=False).agg(
        n_records=("moto", "size"), n_moto=("moto", "sum"),
        n_uncovered_500=("unc", "sum"), n_moto_uncovered_500=("unc_moto", "sum"),
        n_uncovered_250=("unc250", "sum"), n_uncovered_gt2km=("unc_far", "sum"),
        median_dist_m=("dist_any_m", "median"), max_dist_m=("dist_any_m", "max")).reset_index()
    ncam = cams.groupby("district").size().rename("n_cameras")
    t = t.merge(ncam, left_on="district", right_index=True, how="left")
    t["n_cameras"] = t.n_cameras.fillna(0).astype(int)
    t["share_uncovered_500"] = t.n_uncovered_500 / t.n_records
    for c in ("median_dist_m", "max_dist_m", "share_uncovered_500"):
        t[c] = t[c].round(3 if c.startswith("share") else 1)
    return t.sort_values("district").reset_index(drop=True)


def make_map(rec: pd.DataFrame, cams: pd.DataFrame, path: Path) -> None:
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    fig, ax = plt.subplots(figsize=(9, 8))
    cov, unc = rec[rec.covered_500], rec[~rec.covered_500]
    ax.scatter(cov.lon, cov.lat, s=9, c="#4C78A8", alpha=0.45, lw=0,
               label=f"Crash record, camera within {COVER_M} m (n={len(cov):,})")
    ax.scatter(unc.lon, unc.lat, s=12, c="#E4572E", alpha=0.7, lw=0,
               label=f"Crash record, no camera within {COVER_M} m (n={len(unc):,})")
    reg = cams[cams.source == "registry"]
    stu = cams[cams.source == "study"]
    ax.scatter(reg.lon, reg.lat, s=22, marker="^", c="#222", label=f"BMA registry camera (n={len(reg)})")
    ax.scatter(stu.lon, stu.lat, s=34, marker="D", c="#F2B701", edgecolors="#222", linewidths=0.6,
               label=f"Study camera (n={len(stu)})")
    ax.set_aspect(1 / np.cos(np.radians(13.76)))
    ax.set_xlabel("Longitude")
    ax.set_ylabel("Latitude")
    ax.set_title("Camera coverage of crash-record locations, Bangkok (counts of records; not risk)")
    ax.legend(loc="upper left", fontsize=8, framealpha=0.95)
    ax.grid(alpha=0.2)
    fig.text(0.99, 0.005, "Crash records 2025-26 (MOT TRAMS); cameras: BMA registry + study set",
             ha="right", va="bottom", fontsize=7, color="#666")
    path.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(path, dpi=130, bbox_inches="tight")
    plt.close(fig)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--data-root", type=Path, default=config.DATA,
                    help="folder holding silver/ (mot_trams, bma_cctv_registry, bma_districts)")
    ap.add_argument("--out", type=Path, default=config.GOLD, help="folder for the gold outputs")
    ap.add_argument("--cameras", type=Path, default=config.CAMERA_CSV)
    ap.add_argument("--fig", type=Path, default=config.ROOT / "docs" / "findings" / "figures" / "coverage_map.png")
    a = ap.parse_args()
    res = run(a.data_root, a.cameras)
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    pl.from_pandas(res["district"]).write_parquet(out / "camera_coverage.parquet")
    # per-record + camera points for the dashboard map layer (small: ~4.8k + ~280 rows)
    r = res["records"]
    pl.DataFrame({"lat": r.lat.round(5), "lon": r.lon.round(5), "moto_involved": r.moto.astype(bool),
                  "dist_m": r.dist_any_m.round(0), "covered_500": r.covered_500.astype(bool),
                  "district": r.district.astype(str), "source_year": r.source_year.astype(int)}
                 ).write_parquet(out / "camera_coverage_records.parquet")
    cm = res["cameras"]
    pl.DataFrame({"lat": cm.lat.round(5), "lon": cm.lon.round(5), "source": cm.source.astype(str)}
                 ).write_parquet(out / "camera_coverage_cameras.parquet")
    C.write_json(out / "camera_coverage_summary.json", res["summary"])
    make_map(res["records"], res["cameras"], a.fig)
    s = res["summary"]
    print(f"records={s['n_records']} moto={s['n_records_moto']} cameras={s['n_cameras_union']}")
    for k in ("union", "study_only"):
        for grp in ("all", "moto"):
            print(k, grp, {t: v["share"] for t, v in s[k][grp].items()})
    print(res["district"].sort_values("n_uncovered_500", ascending=False).head(12).to_string())
    print(s["qa"])


if __name__ == "__main__":
    main()

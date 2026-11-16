"""A14: camera COVERAGE of crash-record locations (not risk).

For each MOT TRAMS crash record (Bangkok, 2025-26) find the distance to the nearest CCTV camera
(BMA registry U our 100 study cameras, de-duplicated within 10 m) and report the share of records
within 100 / 250 / 500 m. Records are counted, never rated: there is no exposure denominator, so
nothing here is a crash rate or a crash risk. Cameras are from the registry (possibly incomplete)
and our study set (Aug 2026), crash records are 2025-26.

District of a record: no district polygons are available offline, so a record gets the district of
its NEAREST camera (documented fallback). For records far from any camera this label is
approximate (the blind-spot counts per district are therefore indicative only).

Usage: python -m analysis.coverage [--data-root DIR] [--out DIR] [--fig PATH] [--cameras CSV]
"""

from __future__ import annotations

import argparse
from pathlib import Path

import numpy as np
import pandas as pd
import polars as pl
from scipy.spatial import cKDTree

from analysis import common as C
from pipeline import config
from pipeline.sources._geo import BBOX_BKK, to_metric

THRESHOLDS = (100, 250, 500)
DEDUP_M = 10.0
BLIND_M = 500
DISTRICT_FIXES = {"จตจักร": "จตุจักร"}  # typo in the BMA registry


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
    qa["n_invalid_coords"] = int((~ok).sum())
    allc = allc[ok].reset_index(drop=True)
    xy = project(allc.lat.values, allc.lon.values)
    # study rows come first and are all kept (they are the 100 study cameras); registry rows are
    # dropped when within 10 m of a study camera or of an earlier registry row
    keep = dedup_points(xy, DEDUP_M, protect=(allc.source == "study").values)
    qa["n_dropped_duplicates"] = int((~keep).sum())
    qa["n_registry_dropped_as_dup_of_cameras"] = qa["n_dropped_duplicates"]
    qa["n_study_pairs_within_dedup_tol"] = len(cKDTree(xy[(allc.source == "study").values]).query_pairs(DEDUP_M))
    allc = allc[keep].reset_index(drop=True)
    allc["x"], allc["y"] = xy[keep, 0], xy[keep, 1]
    qa["n_cameras_union"] = len(allc)
    qa["n_study_kept"] = int((allc.source == "study").sum())
    return allc, qa


def study_districts(data_root: Path) -> dict:
    p = Path(data_root) / "silver" / "ldd_landuse.parquet"
    if not p.exists():
        return {}
    d = pd.read_parquet(p, columns=["camera_id", "district_th"])
    return {str(c): norm_district(v) for c, v in zip(d.camera_id, d.district_th)}


def run(data_root: Path, cameras_csv: Path) -> dict:
    """Compute everything; returns dict with records, cameras, summary, district table."""
    rec = pd.read_parquet(Path(data_root) / "silver" / "mot_trams.parquet")
    reg = pd.read_parquet(Path(data_root) / "silver" / "bma_cctv_registry.parquet")
    reg = reg[reg.coord_status == "ok"]
    study = pd.read_csv(cameras_csv, dtype={"camera_id": str})
    cams, cqa = build_cameras(reg, study, study_districts(data_root))

    ok = valid_coord_mask(rec.lat, rec.lon)
    rqa = {"n_records_in": len(rec), "n_invalid_coords": int((~ok).sum()),
           "n_records_duplicate_coords": int(rec.duplicated(["lat", "lon"]).sum())}
    rec = rec[ok].reset_index(drop=True)
    rxy = project(rec.lat.values, rec.lon.values)
    moto = rec.moto_involved.fillna(False).astype(bool).values

    d_all, idx = nearest(rxy, cams[["x", "y"]].values)
    study_cams = cams[cams.source == "study"]
    d_study, _ = nearest(rxy, study_cams[["x", "y"]].values)
    rec["dist_any_m"], rec["dist_study_m"] = d_all, d_study
    rec["district"] = cams.district.values[idx]
    rec["moto"] = moto
    rec["covered_500"] = d_all <= BLIND_M

    summary = {
        "claim": "Coverage of crash-record locations by CCTV cameras; counts of records, "
                 "not exposure-adjusted, not a crash rate or risk.",
        "district_assignment": "district of the nearest camera (no district polygons offline)",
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
        "by_source_year_union_500": {
            str(y): share_within(d_all, (500,), mask=(rec.source_year == y).values)[500]
            for y in sorted(rec.source_year.unique())},
        "qa": {**cqa, **rqa},
    }
    return {"records": rec, "cameras": cams, "summary": summary,
            "district": district_table(rec, cams)}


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
    return t.sort_values(["n_uncovered_500", "n_records"], ascending=False).reset_index(drop=True)


def make_map(rec: pd.DataFrame, cams: pd.DataFrame, path: Path) -> None:
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    fig, ax = plt.subplots(figsize=(9, 8))
    cov, unc = rec[rec.covered_500], rec[~rec.covered_500]
    ax.scatter(cov.lon, cov.lat, s=9, c="#4C78A8", alpha=0.45, lw=0,
               label=f"Crash record, camera within {BLIND_M} m (n={len(cov):,})")
    ax.scatter(unc.lon, unc.lat, s=12, c="#E4572E", alpha=0.7, lw=0,
               label=f"Crash record, NO camera within {BLIND_M} m (n={len(unc):,})")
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
    C.add_common_args(ap)
    ap.add_argument("--cameras", type=Path, default=config.CAMERA_CSV)
    ap.add_argument("--fig", type=Path, default=Path("docs/findings/figures/coverage_map.png"))
    a = ap.parse_args()
    res = run(a.data_root, a.cameras)
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    pl.from_pandas(res["district"]).write_parquet(out / "camera_coverage.parquet")
    C.write_json(out / "camera_coverage_summary.json", res["summary"])
    make_map(res["records"], res["cameras"], a.fig)
    s = res["summary"]
    print(f"records={s['n_records']} moto={s['n_records_moto']} cameras={s['n_cameras_union']}")
    for k in ("union", "study_only"):
        for grp in ("all", "moto"):
            print(k, grp, {t: v["share"] for t, v in s[k][grp].items()})
    print(res["district"].head(12).to_string())
    print(s["qa"])


if __name__ == "__main__":
    main()

"""Spatial join: one row per camera with road / land-use / amenity / rain-gauge / crash / OTP context.

Inputs (data/silver/, built by pipeline.sources.*): osm_camera, ldd_landuse, bma_rain_*, mot_trams,
otp_traffic_cameras. Outputs (committed, small): data/gold/camera_context.parquet and
data/gold/camera_hourly_rain.parquet. All distances in metres (EPSG:32647).

Run: python -m pipeline.enrich
"""

from __future__ import annotations

import json

import numpy as np
import pandas as pd
from pyproj import Transformer

from pipeline import config

SILVER = config.DATA / "silver"
GOLD = config.DATA / "gold"
CRASH_R = 500
OTP_MATCH_M = 150
RAIN_THRESHOLD_MM = 0.5
MIN_GAUGE_COVERAGE = 0.5  # share of study-hour 5-min readings a gauge needs to be eligible
_to_m = Transformer.from_crs(4326, 32647, always_xy=True)


def haversine_m(lat1, lon1, lat2, lon2) -> np.ndarray:
    """Great-circle distance in metres (vectorised)."""
    p1, p2 = np.radians(lat1), np.radians(lat2)
    dphi = p2 - p1
    dl = np.radians(np.asarray(lon2) - np.asarray(lon1))
    a = np.sin(dphi / 2) ** 2 + np.cos(p1) * np.cos(p2) * np.sin(dl / 2) ** 2
    return 2 * 6371008.8 * np.arcsin(np.sqrt(a))


def nearest(xy: np.ndarray, targets: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """For each row of xy (n,2) return (index of nearest target, distance) in metric CRS."""
    d = np.hypot(xy[:, None, 0] - targets[None, :, 0], xy[:, None, 1] - targets[None, :, 1])
    i = d.argmin(axis=1)
    return i, d[np.arange(len(xy)), i]


def count_within(xy: np.ndarray, targets: np.ndarray, r: float) -> np.ndarray:
    d = np.hypot(xy[:, None, 0] - targets[None, :, 0], xy[:, None, 1] - targets[None, :, 1])
    return (d <= r).sum(axis=1)


def study_days() -> list[str]:
    return [d.date().isoformat() for d in pd.date_range(config.DATE_START, config.DATE_END)]


def eligible_stations(stations: pd.DataFrame, hourly: pd.DataFrame) -> pd.DataFrame:
    """Stations with coordinates and enough valid hourly readings in the study window/hours."""
    h = hourly.copy()
    h["date"] = h.hour_start.dt.date.astype(str)
    h["hour"] = h.hour_start.dt.hour
    h = h[h.date.isin(study_days()) & h.hour.between(config.HOUR_START, config.HOUR_END)]
    cov = h.groupby("station_id").rain_mm.apply(lambda s: s.notna().mean()).rename("coverage")
    st = stations.merge(cov, left_on="id", right_index=True, how="left")
    st["coverage"] = st.coverage.fillna(0.0)
    return st[st.lat.notna() & (st.coverage >= MIN_GAUGE_COVERAGE)].reset_index(drop=True)


def build() -> tuple[pd.DataFrame, pd.DataFrame]:
    cams = pd.read_csv(config.CAMERA_CSV, dtype={"camera_id": str})
    ctx = cams[["camera_id", "latitude", "longitude"]].rename(columns={"latitude": "lat", "longitude": "lon"})
    cx, cy = _to_m.transform(ctx.lon.values, ctx.lat.values)
    xy = np.column_stack([cx, cy])

    # OSM
    osm = pd.read_parquet(SILVER / "osm_camera.parquet")
    ctx = ctx.merge(
        osm[["camera_id", "road_name", "road_class", "lanes", "oneway", "road_match_confidence",
             "road_dist_m", "bus_stops_300m", "schools_300m", "hospitals_300m", "markets_300m",
             "dist_rail_station_m"]],
        on="camera_id", how="left",
    )

    # LDD
    ldd = pd.read_parquet(SILVER / "ldd_landuse.parquet")
    keep = ["camera_id", "lu_point_en", "lu_dominant_200m", "lu_dominant_share_200m", "lu_shares_200m"] + [
        c for c in ldd.columns if c.startswith("lu_share_")
    ] + ["district_th"]
    ldd = ldd[keep].rename(columns={"lu_point_en": "land_use_point", "lu_dominant_200m": "land_use_dominant_200m"})

    def dominant_nonroad(js: str) -> str | None:
        sh = {k: v for k, v in json.loads(js).items() if k != "Road"}
        return max(sh, key=sh.get) if sh else None

    ldd["land_use_dominant_nonroad_200m"] = ldd.lu_shares_200m.map(dominant_nonroad)
    ctx = ctx.merge(ldd.rename(columns={"lu_shares_200m": "land_use_shares_200m"}), on="camera_id", how="left")

    # Rain gauges
    stations = pd.read_parquet(SILVER / "bma_rain_stations.parquet")
    hourly = pd.read_parquet(SILVER / "bma_rain_hourly.parquet")
    st = eligible_stations(stations, hourly)
    sx, sy = _to_m.transform(st.lon.values, st.lat.values)
    gi, gd = nearest(xy, np.column_stack([sx, sy]))
    ctx["nearest_rain_station_id"] = st.id.values[gi]
    ctx["nearest_rain_station_name"] = (st.district.values[gi] + " : " + st.name.values[gi])
    ctx["nearest_rain_station_name_en"] = st.name_en.values[gi]
    ctx["rain_station_dist_m"] = gd.round(0)

    # MOT crashes
    mot = pd.read_parquet(SILVER / "mot_trams.parquet")
    mx, my = _to_m.transform(mot.lon.values, mot.lat.values)
    d = np.hypot(xy[:, None, 0] - mx[None, :], xy[:, None, 1] - my[None, :])
    ctx["crashes_500m"] = (d <= CRASH_R).sum(axis=1)
    ctx["moto_crashes_500m"] = ((d <= CRASH_R) & mot.moto_involved.values[None, :]).sum(axis=1)
    ctx["fatal_500m"] = ((d <= CRASH_R) * mot.n_fatal.values[None, :]).sum(axis=1)

    # OTP 2022
    otp = pd.read_parquet(SILVER / "otp_traffic_cameras.parquet")
    ox, oy = _to_m.transform(otp.lon.values, otp.lat.values)
    oi, od = nearest(xy, np.column_stack([ox, oy]))
    ctx["otp_nearest_id"] = otp.otp_id.values[oi]
    ctx["otp_dist_m"] = od.round(0)
    m = od <= OTP_MATCH_M
    ctx["otp_match_id"] = pd.array(np.where(m, otp.otp_id.values[oi], -1), dtype="Int64").astype("Int64")
    ctx.loc[~m, "otp_match_id"] = pd.NA
    ctx["otp_mean_volume_day"] = np.where(m, otp.mean_volume_day.values[oi], np.nan)
    ctx["otp_mean_vc_day"] = np.where(m, otp.mean_vc_day.values[oi], np.nan)

    # Camera x date x hour rain from nearest eligible gauge
    h = hourly.copy()
    h["date"] = h.hour_start.dt.date.astype(str)
    h["hour"] = h.hour_start.dt.hour
    gauge = ctx[["camera_id", "nearest_rain_station_id", "rain_station_dist_m"]]
    grid = pd.MultiIndex.from_product(
        [gauge.camera_id, study_days(), range(config.HOUR_START, config.HOUR_END + 1)],
        names=["camera_id", "date", "hour"],
    ).to_frame(index=False)
    grid = grid.merge(gauge, on="camera_id")
    rain = grid.merge(
        h[["station_id", "date", "hour", "rain_mm"]],
        left_on=["nearest_rain_station_id", "date", "hour"], right_on=["station_id", "date", "hour"],
        how="left",
    )
    rain["is_rain"] = (rain.rain_mm >= RAIN_THRESHOLD_MM).where(rain.rain_mm.notna())
    rain = rain.rename(columns={"nearest_rain_station_id": "gauge_id", "rain_station_dist_m": "gauge_dist_m"})
    rain = rain[["camera_id", "date", "hour", "rain_mm", "is_rain", "gauge_id", "gauge_dist_m"]]

    return ctx, rain


def main() -> None:
    GOLD.mkdir(parents=True, exist_ok=True)
    ctx, rain = build()
    ctx.to_parquet(GOLD / "camera_context.parquet", index=False)
    rain.to_parquet(GOLD / "camera_hourly_rain.parquet", index=False)
    print(f"camera_context: {ctx.shape}; camera_hourly_rain: {rain.shape}")
    print("road_match_confidence:", ctx.road_match_confidence.value_counts().to_dict())
    print("land_use_point:", ctx.land_use_point.value_counts().to_dict())
    print("land_use_dominant_nonroad_200m:", ctx.land_use_dominant_nonroad_200m.value_counts().to_dict())
    print(f"crashes_500m: median {ctx.crashes_500m.median()}, max {ctx.crashes_500m.max()}, zero {(ctx.crashes_500m == 0).sum()}")
    print(f"otp matches <=150 m: {ctx.otp_match_id.notna().sum()}")
    print(f"gauge distance m: median {ctx.rain_station_dist_m.median():.0f}, max {ctx.rain_station_dist_m.max():.0f}")
    print(f"hours with rain data {rain.rain_mm.notna().mean():.1%}; wet hours {rain.is_rain.mean():.1%}")
    print(f"unique nearest gauges used: {ctx.nearest_rain_station_id.nunique()}")
    report_rain_variability(rain)


def report_rain_variability(rain: pd.DataFrame, day: str = "2026-08-29") -> None:
    """For each hour of `day`: how many cameras' nearest gauge is wet vs dry."""
    r = rain[rain.date == day].groupby("hour").agg(
        wet=("is_rain", lambda s: int((s == True).sum())),
        dry=("is_rain", lambda s: int((s == False).sum())),
    )
    r["wet_share"] = (r.wet / (r.wet + r.dry)).round(2)
    print(f"cameras with wet vs dry nearest gauge by hour, {day}:")
    print(r.T.to_string())


if __name__ == "__main__":
    main()

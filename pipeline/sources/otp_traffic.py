"""OTP CCTV traffic analysis, 5-11 Sep 2022 (data.go.th dataset otp_66_05). NOT the study week.

Outputs: data/silver/otp_traffic.parquet (hourly rows), data/silver/otp_traffic_cameras.parquet
(per OTP camera, daytime summary 06-21h on working days). Matching to our cameras is in enrich.py.
Run: python -m pipeline.sources.otp_traffic [--refresh]
"""

from __future__ import annotations

import argparse
import io
import json

import pandas as pd

from pipeline.sources import _http

SOURCE = "otp_traffic"
PKG_URL = "https://data.go.th/api/3/action/package_show"
DATASET = "otp_66_05"


def to_num(s: pd.Series) -> pd.Series:
    return pd.to_numeric(s.astype(str).str.replace(",", "", regex=False), errors="coerce")


def clean(df: pd.DataFrame) -> pd.DataFrame:
    df = df.rename(columns={"v/c": "vc", "id": "otp_id", "name": "otp_name"})
    df = df.drop(columns=[c for c in df.columns if c == "no"])
    for c in ("speed", "density", "volume", "capacity", "vc", "latitude", "longitude"):
        df[c] = to_num(df[c])
    df["date"] = pd.to_datetime(df["date"]).dt.date
    df["hour_start"] = df["time_start"].astype(str).str.extract(r"^(\d{1,2}):")[0].astype(int)
    return df


def camera_summary(df: pd.DataFrame) -> pd.DataFrame:
    d = df[(df.hour_start >= 6) & (df.hour_start < 21) & (df.date_type == "working")]
    g = d.groupby("otp_id").agg(
        otp_name=("otp_name", "first"), lat=("latitude", "first"), lon=("longitude", "first"),
        organization=("organization", "first"), n_hours=("volume", "count"),
        mean_volume_day=("volume", "mean"), mean_vc_day=("vc", "mean"),
        mean_speed_day=("speed", "mean"),
    )
    return g.reset_index()


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--refresh", action="store_true")
    a = ap.parse_args(argv)
    pkg = json.loads(
        _http.fetch(SOURCE, PKG_URL, params={"id": DATASET}, key="package_show", ext="json", refresh=a.refresh)
    )["result"]
    res = next(r for r in pkg["resources"] if r["format"].upper() == "CSV" and "dictionary" not in r["url"].lower())
    raw = _http.fetch(SOURCE, res["url"], key=DATASET, ext="csv", refresh=a.refresh, timeout=300)
    df = clean(pd.read_csv(io.BytesIO(raw), encoding="utf-8-sig"))
    _http.SILVER.mkdir(parents=True, exist_ok=True)
    df.to_parquet(_http.SILVER / "otp_traffic.parquet", index=False)
    cams = camera_summary(df)
    cams.to_parquet(_http.SILVER / "otp_traffic_cameras.parquet", index=False)
    print(f"{len(df)} hourly rows, {df.otp_id.nunique()} cameras, {df.date.min()}..{df.date.max()}")
    print(f"date_type: {df.date_type.value_counts().to_dict()}; cameras with daytime summary: {len(cams)}")


if __name__ == "__main__":
    main()

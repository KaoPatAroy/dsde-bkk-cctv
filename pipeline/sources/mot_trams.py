"""MOT TRAMS road crashes (Ministry of Transport open data, CKAN), 2025 and 2026.

Context layer only (no rates). Output: data/silver/mot_trams.parquet (Bangkok, valid coords).
Run: python -m pipeline.sources.mot_trams [--refresh]
"""

from __future__ import annotations

import argparse
import io

import pandas as pd

from pipeline.sources import _http
from pipeline.sources._geo import BBOX_BKK

SOURCE = "mot_trams"
# Direct CSV download links of the "roadaccident" dataset (robots.txt disallows /api/ on this host, so the
# CKAN API is not called; links taken from the dataset page, checked 16 Nov 2026).
DATASET_URL = "https://datagov.mot.go.th/dataset/roadaccident"
_RES = "https://datagov.mot.go.th/dataset/7e077ffd-dc4f-4dc6-a71c-0813726f3c12/resource"
RESOURCES = {
    2025: f"{_RES}/e1db5e93-2b70-4ee4-b6d7-7ead76d14a09/download/accident2025.csv",
    2026: f"{_RES}/4625b7aa-99a4-4dfb-9a0f-6402814d0f2c/download/accident2026.csv",
}
YEARS = tuple(RESOURCES)
BBOX = BBOX_BKK

COLS = {  # Thai header -> tidy name
    "วันที่เกิดเหตุ": "date_raw",
    "เวลา": "time_raw",
    "จังหวัด": "province",
    "ลักษณะการเกิดอุบัติเหตุ": "crash_type",
    "สภาพอากาศ": "weather",
    "LATITUDE": "lat",
    "LONGITUDE": "lon",
    "รถจักรยานยนต์": "n_motorcycle",
    "รถสามล้อเครื่อง": "n_tuktuk",
    "รถยนต์นั่งส่วนบุคคล/รถยนต์นั่งสาธารณะ": "n_car",
    "รถตู้": "n_van",
    "รถปิคอัพโดยสาร": "n_pickup_pax",
    "รถโดยสารมากกว่า4ล้อ": "n_bus",
    "รถปิคอัพบรรทุก4ล้อ": "n_pickup_truck",
    "รถบรรทุก6ล้อ": "n_truck6",
    "รถบรรทุกมากกว่า6ล้อไม่เกิน10ล้อ": "n_truck10",
    "รถบรรทุกมากกว่า10ล้อ(รถพ่วง)": "n_truck_trailer",
    "คนเดินเท้า": "n_pedestrian",
    "จำนวนผู้เสียชีวิต": "n_fatal",
    "จำนวนผู้บาดเจ็บสาหัส": "n_serious",
    "จำนวนผู้บาดเจ็บเล็กน้อย": "n_minor",
    "รวมจำนวนผู้บาดเจ็บ": "n_injured",
}


ALIASES = {  # 2025 header -> 2026 header
    "ลักษณะการเกิดเหตุ": "ลักษณะการเกิดอุบัติเหตุ",
    "รถยนต์นั่งส่วนบุคคล": "รถยนต์นั่งส่วนบุคคล/รถยนต์นั่งสาธารณะ",
    "รถบรรทุกไม่เกิน10ล้อ": "รถบรรทุกมากกว่า6ล้อไม่เกิน10ล้อ",
    "รถบรรทุกมากกว่า10ล้อ": "รถบรรทุกมากกว่า10ล้อ(รถพ่วง)",
    "ผู้เสียชีวิต": "จำนวนผู้เสียชีวิต",
    "ผู้บาดเจ็บสาหัส": "จำนวนผู้บาดเจ็บสาหัส",
    "ผู้บาดเจ็บเล็กน้อย": "จำนวนผู้บาดเจ็บเล็กน้อย",
}


def parse_dates(date_raw: pd.Series, time_raw: pd.Series) -> pd.Series:
    """Date + time -> datetime. Date is '1/1/2026' (d/m/Y, Buddhist years tolerated, 2026 file)
    or an Excel serial such as 45658 = 2025-01-01 (2025 file, origin 1899-12-30)."""
    raw = date_raw.astype(str).str.strip()
    dmy = raw.str.extract(r"^(\d{1,2})/(\d{1,2})/(\d{4})$").astype(float)
    y = dmy[2].where(dmy[2] < 2400, dmy[2] - 543)
    d_text = pd.to_datetime({"year": y, "month": dmy[1], "day": dmy[0]}, errors="coerce")
    serial = pd.to_numeric(raw.where(~raw.str.contains("/")), errors="coerce")
    d_serial = pd.Timestamp("1899-12-30") + pd.to_timedelta(serial.floordiv(1), unit="D")
    day = d_text.fillna(d_serial)
    t = time_raw.astype(str).str.extract(r"(\d{1,2}):(\d{2})").astype(float)
    return day + pd.to_timedelta(t[0].fillna(0), unit="h") + pd.to_timedelta(t[1].fillna(0), unit="m")


def clean(df: pd.DataFrame) -> pd.DataFrame:
    df = df.rename(columns=lambda c: str(c).strip())
    df = df.rename(columns=ALIASES)
    if "รวมจำนวนผู้บาดเจ็บ" not in df.columns:  # 2025: serious + minor
        df["รวมจำนวนผู้บาดเจ็บ"] = (
            pd.to_numeric(df["จำนวนผู้บาดเจ็บสาหัส"], errors="coerce").fillna(0)
            + pd.to_numeric(df["จำนวนผู้บาดเจ็บเล็กน้อย"], errors="coerce").fillna(0)
        )
    df = df[[c for c in COLS if c in df.columns]].rename(columns=COLS)
    df["ts"] = parse_dates(df["date_raw"], df["time_raw"])
    for c in ("lat", "lon"):
        df[c] = pd.to_numeric(df[c], errors="coerce")
    num = [c for c in df.columns if c.startswith("n_")]
    df[num] = df[num].apply(pd.to_numeric, errors="coerce").fillna(0).astype(int)
    la0, la1, lo0, lo1 = BBOX
    ok = df.province.astype(str).str.contains("กรุงเทพ") & df.lat.between(la0, la1) & df.lon.between(lo0, lo1)
    df = df[ok].copy()
    df["moto_involved"] = df.n_motorcycle > 0
    return df.drop(columns=["date_raw", "time_raw"]).reset_index(drop=True)


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--refresh", action="store_true")
    a = ap.parse_args(argv)
    frames = []
    for yr, url in RESOURCES.items():
        raw = _http.fetch(SOURCE, url, key=f"accident{yr}", ext="csv", refresh=a.refresh, timeout=300)
        df = pd.read_csv(io.BytesIO(raw), encoding="utf-8-sig", low_memory=False)
        n_all = len(df)
        df = clean(df)
        df["source_year"] = yr
        print(f"{yr}: {n_all} rows -> {len(df)} Bangkok with valid coords")
        frames.append(df)
    out = pd.concat(frames, ignore_index=True)
    _http.SILVER.mkdir(parents=True, exist_ok=True)
    out.to_parquet(_http.SILVER / "mot_trams.parquet", index=False)
    print(out.groupby([out.ts.dt.year, out.ts.dt.month]).size().rename("crashes").to_string())
    print(f"total {len(out)}; date range {out.ts.min()} .. {out.ts.max()}; moto involved {out.moto_involved.sum()}")


if __name__ == "__main__":
    main()

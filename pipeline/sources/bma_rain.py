"""BMA Drainage Dept rain gauges: https://weather.bangkok.go.th/rain/RainHistory

Plain HTML form, POST per station per day -> HTML table of 5-min rows (dates in Buddhist era).
Outputs data/silver/bma_rain_{5min,hourly,stations}.parquet.

Run: python -m pipeline.sources.bma_rain [--refresh] [--start 2026-08-25 --end 2026-08-31]
"""

from __future__ import annotations

import argparse
import json
import re
from datetime import date, datetime, timedelta

import pandas as pd
from bs4 import BeautifulSoup

from pipeline import config
from pipeline.sources import _http

SOURCE = "bma_rain"
BASE = "https://weather.bangkok.go.th/rain"
FORM_URL = f"{BASE}/RainHistory"
DETAIL_URL = f"{BASE}/StationDetail"
RAIN_COLS = ["rain_5m", "rain_15m", "rain_30m", "rain_1h", "rain_3h", "rain_6h", "rain_12h", "rain_24h"]


def parse_be_datetime(s: str) -> datetime:
    """'29/08/2569 14:05' (Buddhist year) -> datetime(2026, 8, 29, 14, 5)."""
    m = re.match(r"\s*(\d{1,2})/(\d{1,2})/(\d{4})\s+(\d{1,2}):(\d{2})", s)
    if not m:
        raise ValueError(f"bad BMA datetime: {s!r}")
    d, mo, y, h, mi = map(int, m.groups())
    if y > 2400:
        y -= 543
    return datetime(y, mo, d, h, mi)


def _num(s: str) -> float | None:
    s = s.strip().replace(",", "")
    try:
        return float(s)
    except ValueError:
        return None


def parse_station_options(html: str) -> list[dict]:
    """Options of <select name="rain_station"> -> [{station_id, district, name}] (excl. 0 = all)."""
    soup = BeautifulSoup(html, "lxml")
    sel = soup.find("select", attrs={"name": "rain_station"})
    out = []
    for o in sel.find_all("option"):
        v = o.get("value", "0")
        if v == "0":
            continue
        txt = o.get_text(strip=True)
        district, _, name = txt.partition(":")
        out.append({"station_id": int(v), "district": district.strip(), "name": name.strip()})
    return out


def parse_rain_table(html: str) -> list[dict]:
    """Parse the result table (#example) into dict rows with Gregorian timestamps."""
    soup = BeautifulSoup(html, "lxml")
    body = soup.find("tbody", id="rainhistorybody")
    rows = []
    if body is None:
        return rows
    for tr in body.find_all("tr"):
        tds = tr.find_all("td")
        if len(tds) < 12:
            continue
        txt = [t.get_text(strip=True) for t in tds]
        btn = tr.find("button", onclick=True)
        m = re.search(r"OpenDetailPage\((\d+)\)", btn["onclick"]) if btn else None
        row = {
            "station_id": int(m.group(1)) if m else None,
            "code": txt[0],
            "district": txt[1],
            "name": txt[2],
            "ts": parse_be_datetime(txt[3]),
        }
        for c, v in zip(RAIN_COLS, txt[4:12], strict=True):
            row[c] = _num(v)
        rows.append(row)
    return rows


def parse_datawater(html: str) -> list[dict]:
    """StationDetail page embeds `var datawater = [ {...station incl. latitude/longitude...}, ...]`."""
    i = html.index("var datawater")
    j = html.index("[", i)
    arr, _ = json.JSONDecoder().raw_decode(html[j:])
    return arr


def parse_mylatlng(html: str) -> tuple[float, float] | None:
    m = re.search(r"myLatLng\s*=\s*\{\s*lat:\s*([\d.]+)\s*,\s*lng:\s*([\d.]+)", html)
    return (float(m.group(1)), float(m.group(2))) if m else None


def fetch_stations(refresh: bool = False) -> pd.DataFrame:
    page = _http.fetch(SOURCE, FORM_URL, key="form_get", refresh=refresh).decode("utf-8")
    opts = pd.DataFrame(parse_station_options(page))
    detail = _http.fetch(
        SOURCE, DETAIL_URL, params={"id": int(opts.station_id.iloc[0])},
        key="station_detail", refresh=refresh,
    ).decode("utf-8")
    ds = pd.DataFrame(
        [
            {
                "station_id": d["rain_id"],
                "code": d["rain_code"],
                "name_en": d.get("rain_name_en"),
                "district_en": d.get("district_name_en"),
                "lat": d["latitude"],
                "lon": d["longitude"],
            }
            for d in parse_datawater(detail)
        ]
    )
    st = opts.merge(ds, on="station_id", how="left")
    # a few stations are missing from the embedded list: use their own page (Leaflet myLatLng)
    for i in st.index[st.lat.isna()]:
        sid = int(st.at[i, "station_id"])
        page = _http.fetch(
            SOURCE, DETAIL_URL, params={"id": sid}, key=f"station_detail_{sid}", refresh=refresh
        ).decode("utf-8")
        ll = parse_mylatlng(page)
        if ll:
            st.at[i, "lat"], st.at[i, "lon"] = ll
    return st


def fetch_station_day(station_id: int, day: date, refresh: bool = False) -> list[dict]:
    d = day.strftime("%d/%m/%Y")
    form = {
        "rain_station": str(station_id),
        "datePick_start": d,
        "StationTime_start": "00:00",
        "rain_field_selected": "0",
        "datePick_end": d,
        "StationTime_end": "23:59",
    }
    html = _http.fetch(
        SOURCE, FORM_URL, method="POST", data=form,
        key=f"s{station_id}_{day.isoformat()}", refresh=refresh,
    ).decode("utf-8")
    return parse_rain_table(html)


def hourly_from_5min(df5: pd.DataFrame) -> pd.DataFrame:
    """Hourly rain per station. Timestamps are interval ends (the 1 h column at t covers
    (t-60min, t]). Hour starting H = sum of 5-min values stamped H:05..H+1:00; also keeps the
    1 h column read at H+1:00 for cross-checking (`rain_mm_1h_col`)."""
    d = df5.copy()
    d["hour_start"] = (d.ts - pd.Timedelta(minutes=5)).dt.floor("h")
    g = d.groupby(["station_id", "hour_start"])
    h = g.agg(rain_mm=("rain_5m", lambda s: s.sum(min_count=1)), n_5min=("rain_5m", "count"))
    h = h.reset_index()
    end_vals = d[d.ts.dt.minute == 0][["station_id", "ts", "rain_1h"]].copy()
    end_vals["hour_start"] = end_vals.ts - pd.Timedelta(hours=1)
    h = h.merge(
        end_vals[["station_id", "hour_start", "rain_1h"]].rename(columns={"rain_1h": "rain_mm_1h_col"}),
        on=["station_id", "hour_start"], how="left",
    )
    return h


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--refresh", action="store_true")
    ap.add_argument("--start", default=config.DATE_START)
    ap.add_argument("--end", default=config.DATE_END)
    ap.add_argument("--rotate", type=int, default=0, help="start at station N (parallel workers)")
    ap.add_argument("--limit", type=int, default=0, help="only first N stations (debug)")
    a = ap.parse_args(argv)

    _http.SILVER.mkdir(parents=True, exist_ok=True)
    st = fetch_stations(a.refresh)
    print(f"stations: {len(st)} (with coords: {st.lat.notna().sum()})")
    st.rename(columns={"station_id": "id"}).to_parquet(_http.SILVER / "bma_rain_stations.parquet", index=False)

    d0, d1 = date.fromisoformat(a.start), date.fromisoformat(a.end)
    days = [d0 + timedelta(days=i) for i in range((d1 - d0).days + 1)]
    sids = st.station_id.tolist()
    sids = (sids[a.rotate :] + sids[: a.rotate])[: a.limit or None]
    rows: list[dict] = []
    for n, sid in enumerate(sids, 1):
        for day in days:
            r = fetch_station_day(sid, day, a.refresh)
            for x in r:
                x["station_id"] = sid
            rows += r
        if n % 10 == 0:
            print(f"  {n}/{len(sids)} stations, {len(rows)} rows", flush=True)
    df5 = pd.DataFrame(rows)
    df5 = df5.drop_duplicates(["station_id", "ts"]).sort_values(["station_id", "ts"])
    df5.to_parquet(_http.SILVER / "bma_rain_5min.parquet", index=False)
    hourly = hourly_from_5min(df5)
    hourly.to_parquet(_http.SILVER / "bma_rain_hourly.parquet", index=False)
    print(f"5-min rows: {len(df5)}; hourly rows: {len(hourly)}")


if __name__ == "__main__":
    main()

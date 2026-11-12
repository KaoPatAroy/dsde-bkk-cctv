"""Tests for pure parsing / geometry helpers of the scrapers and the spatial join."""

from __future__ import annotations

from datetime import datetime
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

from pipeline import enrich
from pipeline.sources import bma_cctv_registry, bma_rain, ldd_landuse, mot_trams, osm, otp_traffic

FIX = Path(__file__).parent / "fixtures"


def test_parse_be_datetime():
    assert bma_rain.parse_be_datetime("29/08/2569 14:05") == datetime(2026, 8, 29, 14, 5)
    assert bma_rain.parse_be_datetime("1/9/2026 00:00") == datetime(2026, 9, 1, 0, 0)
    with pytest.raises(ValueError):
        bma_rain.parse_be_datetime("garbage")


def test_parse_rain_table_fixture():
    rows = bma_rain.parse_rain_table((FIX / "rain_table_snippet.html").read_text(encoding="utf-8"))
    assert len(rows) == 2
    r0, r1 = rows
    assert r0["station_id"] == 95 and r0["code"] == "RF.KTY.05"
    assert r0["ts"] == datetime(2026, 8, 29, 14, 0)
    assert r0["rain_5m"] == 0.5 and r0["rain_1h"] == 7.5
    assert r1["rain_15m"] is None  # "-" is missing, not zero


def test_parse_station_options_fixture():
    html = (FIX / "rain_table_snippet.html").read_text(encoding="utf-8")
    opts = bma_rain.parse_station_options(html)
    assert [o["station_id"] for o in opts] == [95, 82]
    assert opts[0]["district"] == "คลองเตย"


def test_parse_mylatlng_and_datawater():
    ll = bma_rain.parse_mylatlng("var myLatLng = { lat: 13.80501 , lng: 100.52844 };")
    assert ll == (13.80501, 100.52844)
    html = 'var datawater = [{"rain_id":1,"latitude":13.7,"longitude":100.5}];\n x'
    assert bma_rain.parse_datawater(html)[0]["rain_id"] == 1


def test_hourly_from_5min_sums_interval_ends():
    ts = pd.date_range("2026-08-29 14:05", "2026-08-29 15:00", freq="5min")
    df = pd.DataFrame({"station_id": 1, "ts": ts, "rain_5m": 0.5, "rain_1h": np.nan})
    df.loc[df.ts == "2026-08-29 15:00", "rain_1h"] = 6.0
    h = bma_rain.hourly_from_5min(df)
    row = h[h.hour_start == "2026-08-29 14:00"].iloc[0]
    assert row.rain_mm == pytest.approx(6.0) and row.n_5min == 12 and row.rain_mm_1h_col == 6.0


def test_haversine_and_nearest():
    d = enrich.haversine_m(13.7563, 100.5018, 13.7563, 100.5118)
    assert d == pytest.approx(1080, rel=0.01)
    xy = np.array([[0.0, 0.0], [100.0, 0.0]])
    i, dist = enrich.nearest(xy, np.array([[90.0, 0.0], [0.0, 30.0]]))
    assert list(i) == [1, 0] and list(dist) == [30.0, 10.0]
    targets = np.array([[0.0, 5.0], [100.0, 5.0], [500.0, 0.0]])
    assert list(enrich.count_within(xy, targets, 10)) == [1, 1]


def test_road_name_matching_and_choice():
    cands = [
        {"id": 1, "tags": {"highway": "primary", "name:en": "Lat Phrao Road"}, "dist": 3.0},
        {"id": 2, "tags": {"highway": "secondary", "name:en": "Soi Lat Phrao 7"}, "dist": 1.0},
    ]
    r = osm.choose_road(cands, "Footbridge near Big C on Lat Phrao Road", "")
    assert r["id"] == 1 and r["confidence"] == "name_match"
    r = osm.choose_road(cands, "unrelated place", "")
    assert r["confidence"] in {"nearest", "ambiguous"}
    assert osm.choose_road([], "x", "") is None


def test_ldd_shares_in_buffer():
    sq = {"rings": [[[-100, -100], [-100, 100], [100, 100], [100, -100], [-100, -100]]]}
    far = {"rings": [[[1000, 1000], [1000, 1100], [1100, 1100], [1100, 1000], [1000, 1000]]]}
    feats = [
        {"attributes": {"lu_code": "U101", "lu_des_en": "City"}, "geometry": sq},
        {"attributes": {"lu_code": "A101", "lu_des_en": "Paddy"}, "geometry": far},
    ]
    sh = ldd_landuse.shares_in_buffer(feats, 0, 0)
    assert list(sh) == ["City"] and sh["City"] == pytest.approx(1.0)


def test_mot_parse_dates():
    ts = mot_trams.parse_dates(pd.Series(["1/1/2026", "31/12/2568"]), pd.Series(["0:01", "23:59"]))
    assert ts[0] == pd.Timestamp("2026-01-01 00:01") and ts[1] == pd.Timestamp("2025-12-31 23:59")


def test_otp_to_num_and_registry_coords():
    assert list(otp_traffic.to_num(pd.Series(["2,700", "0.18"]))) == [2700.0, 0.18]
    assert bma_cctv_registry.clean_coords("13.75", "100.50") == (13.75, 100.5, "ok")
    assert bma_cctv_registry.clean_coords("100.50", "13.75") == (13.75, 100.5, "swapped")
    assert bma_cctv_registry.clean_coords("0", "0")[2] == "out_of_bbox"
    assert bma_cctv_registry.parse_coord("13.7.123") == pytest.approx(13.7123)


def test_name_normalisation_variants():
    assert osm.norm_name("Rama IV Road") == osm.norm_name("Rama 4 Road") == "rama4"
    assert osm.norm_name("Narathiwas Rd") == osm.norm_name("Naradhiwas Road")
    assert osm.name_matches({"name:en": "Rama IV Road"}, "Near the police box on Rama 4 Road (Inbound)", "")
    assert osm.name_matches({"name:en": "Naradhiwas Rajanagarindra Road"}, "x on Narathiwas Road", "")
    assert not osm.name_matches({"name:en": "Rama VI Road"}, "x on Rama 4 Road", "")


def test_mot_excel_serial_dates():
    ts = mot_trams.parse_dates(pd.Series(["45658", "1/1/2026"]), pd.Series(["0:01", "13:30"]))
    assert ts[0] == pd.Timestamp("2025-01-01 00:01") and ts[1] == pd.Timestamp("2026-01-01 13:30")


def test_throttle_is_per_host_and_thread_safe(monkeypatch):
    import itertools
    import threading
    import time

    from pipeline.sources import _http

    monkeypatch.setattr(_http, "MIN_INTERVAL_S", 0.2)
    _http._host_last.clear()
    stamps: list[float] = []

    def hit():
        _http._throttle("https://data.go.th/api")
        stamps.append(time.monotonic())

    ts = [threading.Thread(target=hit) for _ in range(3)]
    t0 = time.monotonic()
    for t in ts:
        t.start()
    for t in ts:
        t.join()
    stamps.sort()
    assert all(b - a >= 0.18 for a, b in itertools.pairwise(stamps))
    # a different host is not delayed by that host's history
    t1 = time.monotonic()
    _http._throttle("https://overpass-api.de/x")
    assert time.monotonic() - t1 < 0.1
    assert t1 - t0 >= 0.35

# Web data sources — plain-language overview

The course requires extra web data (PDF p.7: at least 3 simple scraping/API sources, graded separately from Data Engineering). We collect **8**. All are simple HTTP requests (no browser automation). Every raw response is cached with its fetch time, and we send at most 1 request per second per site (one every 10 s to the crash-data site, which asks for that).

Developer detail (endpoints, licences, caveats): [`pipeline/sources/README.md`](../pipeline/sources/README.md). Coverage numbers and fetch notes: [`docs/reports/A4_sources.md`](reports/A4_sources.md).

## What we collect

| # | Source | How we get it | What data we get | Size | Used for |
|---|---|---|---|---|---|
| 1 | **BMA rain gauges** (weather.bangkok.go.th, Drainage & Sewerage Dept) | Submit the site's history search form, one station-day per request (903 requests); station coordinates from each station page | Rain every 5 min per gauge, 25–31 Aug 2026; 129 gauges with location | 21,801 gauge-hours | Rain at each camera per hour → rain vs dry comparison (RQ4). **Used for (result):** R1 usable photos in rain vs dry hours and R2 AI motorcycle miss in rain vs dry ([A9](reports/A9_context_validity.md), issue #64), plus the dashboard rain layer |
| 2 | **OpenStreetMap** (Overpass API) | Overpass query around each camera | Road name, road class (primary/secondary…), lanes, one-way; bus stops, schools, hospitals, markets within 300 m; distance to BTS/MRT | 100 cameras | Road class vs vehicle mix (RQ3). **Used for (result):** R2 AI motorcycle miss on primary vs secondary roads ([A9](reports/A9_context_validity.md)) and the road-class grouping on the first UI's Compare page (dashboard v2 shows roads only against the people check) |
| 3 | **Land use** (Land Development Dept, ArcGIS) | ArcGIS REST API: download the Bangkok land-use layer once, cut a 200 m circle around each camera | Land-use type at the camera + mix within 200 m (commercial, residential, institutional…) | 100 cameras | Land use vs vehicle mix (RQ3). **Used for (result):** a stated **limit**: 83% of our cameras sit in commercial areas, so the camera set does not represent residential Bangkok; kept as context on the camera card, not used as a comparison group |
| 4 | **Road crashes** (Ministry of Transport TRAMS open data) | Direct downloads of the yearly CSV files 2025 + 2026 (the site's API is not called: its robots.txt disallows it) | Crash location, time, weather, vehicles involved by type, injuries, deaths | 4,752 Bangkok crashes | Crashes within 500 m of each camera → road-safety context for the Atlas list "Crash records far from any camera" (never a crash rate). **Used for (result):** coverage analysis (A14, where crashes are vs where cameras are) and representativeness; not used in R1-R3 |
| 5 | **OTP CCTV traffic 2022** (data.go.th) | Open-data API → CSV | Hourly speed, density, volume, capacity from the government's own CCTV study, 5–11 Sep 2022 | 15,774 rows, 162 cameras | Benchmark: 20 of our cameras have an OTP camera within 150 m. **Used for (result):** (1) **Atlas list "No traffic count nearby" (RQ5):** a site with no OTP sensor (or BMA count) within 150 m is listed as a place that needs a traffic study, because neither dataset measures it; (2) a weak benchmark (Spearman 0.33, n = 20, 2022 vs 2026) kept only as an honest null |
| 6 | **BMA CCTV registry** (data.go.th) | Open-data API → CSV | List of BMA cameras with district and coordinates | 238 cameras | Are our 100 cameras representative? (ours are in 20 districts; the list covers 44, 18 of them in common). **Used for (result):** representativeness and coverage (A14), not R1-R3 |
| 7 | **Bangkok district boundaries** (OpenStreetMap, Overpass API) | One Overpass query for the district (khet) outlines inside Bangkok | Polygon outline and name (Thai and English) of each of the 50 districts | 50 districts | Which district a crash record falls in (camera-coverage analysis, issue #51); not an official BMA file. **Used for (result):** coverage (A14) and representativeness, with the crash and registry sources |
| 8 | **BMA traffic counts 2026** (data.bangkok.go.th, BMA open data) | Open-data API (CKAN datastore), 7 monthly tables | Vehicles counted per class (car, van, bus, minibus, truck, three-wheeler) at intersections, in the 07-09, 09-17 and 17-19 bands | 145 intersections, Jan-Jul 2026 | Is there an official count near a camera? 11 of our cameras have one within 150 m. **Used for (result):** the Atlas list "No traffic count nearby" ([A11](reports/A11_evidence_gap_atlas.md): a camera with at least 90% usable photos and no OTP or BMA count within 150 m qualifies; 66 do, top 20 listed) and context on the camera page. Not the study week and no motorcycle class, so never compared with our shares |

## Where the data goes in the pipeline

```
web site
  │  pipeline/sources/<name>.py        scraper code, one file per source
  ▼
data/raw/web/<source>/                 RAW: exact responses + fetch time (not in git)
  ▼
data/silver/<source>.parquet           SILVER: cleaned tables (not in git)
  │   bma_rain_5min, bma_rain_hourly, bma_rain_stations,
  │   osm_camera, ldd_landuse, mot_trams, otp_traffic, bma_cctv_registry,
  │   bma_districts, bma_traffic_counts, bma_traffic_points
  │
  │  pipeline/enrich.py                joins everything onto the 100 cameras
  ▼
data/gold/camera_context.parquet       GOLD (in git): 1 row per camera — road, land use,
data/gold/camera_hourly_rain.parquet   nearest rain gauge, crashes 500 m, OTP match;
                                       rain per camera-hour
  ▼
pipeline/aggregate.py → analysis/ → pipeline/export.py
  ▼
dashboard/public/data/cameras.json     what the dashboard shows (road_class, land_use,
                                       nearest_rain_station, crashes_500m, …)
```

## How to re-run

The Prefect flow runs all 8 scrapers in parallel, reading the cache first:

```bash
python -m uv run python -m pipeline.flows --cams all --skip-detect
```

Add `--refresh-web` to fetch live data again. One scraper on its own: `python -m uv run python -m pipeline.sources.bma_rain` (same for `osm`, `ldd_landuse`, `mot_trams`, `otp_traffic`, `bma_cctv_registry`, `bma_districts`, `bma_traffic_counts`).

## Limits to say out loud

- Rain is from the **nearest gauge** (median 848 m from a camera), not measured at the camera.
- OSM and land use describe the area **today**, not exactly August 2026.
- Crashes are context only — no crash rates or risk scores.
- OTP data is from **2022**, so it is a structural benchmark, not ground truth for 2026.
- BMA traffic counts are from **Jan-Jul 2026** (August not yet released) and have **no motorcycle class**: context only.

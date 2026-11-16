# Scrapers (`pipeline/sources/`)

All modules: shared `_http.py` (one `requests.Session`, User-Agent `dsde-bkk-cctv student research (Chulalongkorn)`,
<= 1 request/second per host **per process** (10 s for hosts that ask for it; not enforced across processes: run one fetching process per host), retries with exponential backoff). Every raw response is cached in
`data/raw/web/<source>/` (gitignored) with a `*.meta.json` sidecar (URL, method, status, `fetched_at`, bytes);
re-runs read the cache unless `--refresh`. Tidy outputs go to `data/silver/<source>.parquet` (gitignored).
Run any module with `python -m uv run python -m pipeline.sources.<module>`; the join is
`python -m pipeline.enrich` (writes the committed `data/gold/camera_context.parquet` and
`camera_hourly_rain.parquet`). Numbers per source are in `docs/reports/A4_sources.md`.

## Compliance check (robots.txt, 16 Nov 2026)

| Host | robots.txt | What we request | Delay used |
|---|---|---|---|
| `data.go.th` (BMA camera list, OTP 2022) | `Allow: /` for all agents | CKAN `package_show` + file downloads | 1 s |
| `datagov.mot.go.th` (MOT crash records) | `Disallow: /api/`, `Crawl-Delay: 10` | **direct CSV downloads only** under `/dataset/.../download/` (allowed); the CKAN API is **not** called | **10 s** (`HOST_MIN_INTERVAL_S`) |
| `weather.bangkok.go.th` (BMA rain) | none (404) | rain-history form and station pages | 1 s |
| `mapportal.ldd.go.th` (LDD land use) | none (404) | ArcGIS REST queries | 1 s |
| `overpass-api.de` (OSM roads, district boundaries) | not served; follows the Overpass usage policy (few, cached queries) | 2 cached queries | 1 s |

Each request sends a generic User-Agent, every raw response is cached so re-runs make no requests, and the
source URL is cited in each module and in `docs/DATA_SOURCES.md`. Data are public, non-personal open data.

All sources were fetched on **2026-11-12** (Asia/Bangkok). Licence notes are what the portals state; none of the
data contains personal information.

| module | URL / endpoint | method | licence / terms note | fields used | coverage | caveats |
|---|---|---|---|---|---|---|
| `bma_rain` | `https://weather.bangkok.go.th/rain/RainHistory` (form), `.../rain/StationDetail?id=<id>` (coordinates) | GET station list + coordinates; POST form (`rain_station`, `datePick_start/end` dd/mm/YYYY Gregorian, `StationTime_start/end`, `rain_field_selected=0`), one request per station per day | BMA Drainage and Sewerage Dept public website; no licence statement found. Cited as source; cached (see the request-rate note in `docs/reports/A4_sources.md`) | station code/district/name, timestamp (Buddhist year 2569 = 2026, converted), rain 5 min / 15 min / 30 min / 1 h / 3 h / 6 h / 12 h / 24 h, station lat/lon | 129 stations, 25-31 Aug 2026, 5-min resolution | A multi-day range returns an empty table, so the scraper requests day by day. 4 stations are missing from the embedded station JSON; their coordinates come from the per-station page (Leaflet `myLatLng`). Gauge sensors can be offline (gaps kept as missing, never as zero). Timestamps are interval ends. |
| `osm` | `https://overpass-api.de/api/interpreter` | POST Overpass QL, 20 cameras per query | OpenStreetMap data (c) OSM contributors, ODbL | `highway`, `name`, `name:en`, `lanes`, `oneway`, `ref`; bus stops, schools, hospitals, markets within 300 m; nearest `railway=station` | whole Bangkok study area, state of OSM on fetch date | OSM changes over time (not a 2026-08 snapshot). Road match uses the road named in `location_en`/`location_detail_en` where possible (`name_match`), else the nearest major road (`nearest`), flagged `ambiguous` when a different road of similar class lies within 15 m. The camera point can differ from the road in frame (see PROPOSAL A5). `railway=station` includes BTS/MRT/ARL/SRT stations. |
| `ldd_landuse` | `https://mapportal.ldd.go.th/arcgis/rest/services/Hosted/BKK_gdb/FeatureServer/0/query` | GET ArcGIS query: point intersect per camera (JSON point geometry); whole layer once for buffers (`where=1=1`, `outSR=32647`, `maxAllowableOffset=1`, paged on `exceededTransferLimit`, 2 pages) | Land Development Department, public map portal; no licence statement found | `lu_code`, `lu_des_en`, `lu_des_th`, district/subdistrict | Bangkok land-use polygons (survey year not stated in the layer) | Roads are a land-use class, so many camera points are "Road"; use `land_use_dominant_nonroad_200m` for the surrounding class. Shares are computed from clipped, 1 m-simplified polygons. The server did not apply `distance` on paged queries (each buffer query returned the whole 2,326-polygon layer), so the layer is downloaded once and the 200 m buffers are cut locally with an STRtree; results are identical to the per-camera queries tried first. |
| `mot_trams` | CKAN `https://datagov.mot.go.th/api/3/action/package_show?id=roadaccident`, CSV resources `accident2025.csv`, `accident2026.csv` | GET | Open Data Common (as stated on the portal) | date/time, lat/lon, motorcycle and other vehicle-type counts, fatalities, injuries, crash type, weather | Crashes on MOT-network roads, Bangkok with valid coordinates, 2025-01-01 .. 2026-10-31 | Context layer only: no rates, no exposure; only a handful fall in the study week. The 2025 and 2026 files use different Thai headers (mapped in `ALIASES`) and the 2025 file stores dates as Excel serials (origin 1899-12-30). Not all crashes are recorded (MOT road network). |
| `otp_traffic` | `https://data.go.th/api/3/action/package_show?id=otp_66_05` -> CSV on `otp.gdcatalog.go.th` | GET | Open Data Common | `id`, `name`, lat/lon, `date`, `date_type`, `time_start/end`, speed, density, volume (PCU/h), capacity, v/c | 162 OTP CCTV sites, 5-11 Sep 2022 (hourly) | **2022, not the study week**: structural benchmark only. Daytime summary = working days, hours starting 06-20. |
| `bma_cctv_registry` | `https://data.go.th/api/3/action/package_show?id=bma-cctv` -> CSV on `data.bangkok.go.th` | GET | "License not specified" on the portal | district, location, DVR code, camera id, project, lat/long | 238 rows | Coordinates cleaned (`coord_status`: ok / swapped / out_of_bbox / missing). District spelling varies (`เขต` prefix), normalised in `district_norm`. Registry of cameras, not the live feed list. |
| `bma_districts` | `https://overpass-api.de/api/interpreter` | POST Overpass QL (one request): administrative relations inside the Bangkok province area (OSM relation 92277) whose name starts with `เขต` | OpenStreetMap data (c) OSM contributors, ODbL | `name`, `name:en`, relation id, outer-way geometry assembled into polygons | 50 Bangkok districts (khet), state of OSM on fetch date | Not an official BMA boundary file; borders may differ slightly. Used for point-in-polygon district labels in `analysis/coverage.py` (issue #51); output `data/silver/bma_districts.parquet` (`name_th` without `เขต`, `name_en`, `wkt`). Not yet wired into `pipeline/flows.py`. |
| `open_meteo` (optional) | `https://archive-api.open-meteo.com/v1/archive` | - | - | - | **not implemented** | Fallback only; BMA gauges cover the week. |

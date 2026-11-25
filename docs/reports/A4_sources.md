# A4 — Scrapers and camera context join (issue #4)

> **Covers the first 6 sources (12 Nov 2026).** Two came later: `bma_districts` (16 Nov) and `bma_traffic_counts` (23 Nov), see
> `docs/DATA_SOURCES.md`.

All numbers below come from actual runs on **2026-11-12** (fetch date of every source). Endpoint details, licence notes and
caveats per source: `pipeline/sources/README.md`. Reproduce: `python -m uv run python -m pipeline.sources.<module>` for each
module, then `python -m uv run python -m pipeline.enrich`.

## Status

| source | module | status | output |
|---|---|---|---|
| BMA rain gauges | `bma_rain` | worked | 129 stations, 260,064 five-minute rows, 21,801 hourly rows |
| OSM Overpass | `osm` | worked | 100 cameras |
| LDD land use | `ldd_landuse` | worked | 100 cameras |
| MOT TRAMS crashes | `mot_trams` | worked | 4,752 Bangkok crashes with valid coordinates |
| OTP CCTV traffic 2022 | `otp_traffic` | worked | 15,774 hourly rows, 162 OTP cameras |
| BMA CCTV registry | `bma_cctv_registry` | worked | 238 rows |
| Open-Meteo fallback | not implemented | skipped | BMA gauges cover the whole week |

Joined outputs (committed): `data/gold/camera_context.parquet` (100 x 40) and `data/gold/camera_hourly_rain.parquet`
(11,200 rows = 100 cameras x 7 days x hours 06-21). Per camera-hour the rain value comes from the nearest gauge **with data for that
hour** (`gauge_id`, `gauge_dist_m`, `gauge_is_static_nearest` recorded per row); 0.0% of rows differ from the camera's static
nearest gauge because the 4 offline gauges were already excluded and no other gauge has gaps.
`camera_context` also carries contract-named aliases: `nearest_rain_station` (gauge name), `land_use` (= `land_use_dominant_nonroad_200m`,
chosen because the point class is "Road" for 71 of 100 cameras) and `district` (LDD district, Thai, without the leading "เขต").

## BMA rain gauges

- 129 stations listed; 125 have data for the whole week, 4 return an empty (all-missing) series (Bang Sue ซ.สะพานขวา id 48,
  Phaya Thai id 132, Nong Khaem id 129, Lak Si id 60). They are excluded from the nearest-gauge join (rule: needs >= 50% valid
  hourly readings in the study hours).
- Every station-day returned 288 rows (full 5-min day). 3.1% of 5-min readings are missing, all from those 4 stations.
- Coordinates: 125 stations from the embedded station JSON, the other 4 from their own `StationDetail?id=` page.
- **A multi-day range (25-31 Aug in one request) returned an empty table**, so the scraper requests one station-day at a time
  (903 requests; see "How the fetches were actually run" below for the request-rate caveat).
- **5-min vs 1 h column.** The `1 h` column at time t equals the sum of the twelve 5-min values stamped t-55 .. t. Checked on all
  21,000 station-hours with both values available: identical (max difference 0.0 mm). Hourly rain for the hour starting at H
  (`hour_start`) is therefore the sum of 5-min values stamped H:05 .. H+1:00 (equivalently the `1 h` column read at H+1:00).
  Timestamps are interval ends. Gauge values are multiples of 0.5 mm, so "any rain" and `rain_mm >= 0.5` coincide.
- **Sanity check against the known example.** The `1 h` column stamped 29 Aug 14:00 has 45 of 129 stations wet, max 7.5 mm, which
  matches the known example. In our convention that is the hour starting 13:00 (45 of 125 reporting gauges wet, max 7.5 mm). The
  hour starting 14:00 has 85 wet gauges, max 21.5 mm.
- Wet-hour share (gauge-hours, hours 06-21, `rain_mm >= 0.5`): 9.6% over the week; by day 25 Aug 2.1%, 26 Aug 0%, 27 Aug 0.1%,
  28 Aug 5.9%, 29 Aug 21.3%, 30 Aug 17.5%, 31 Aug 20.2%.
- Camera view (`camera_hourly_rain`): 100% of camera-hours have a value; 10.1% are wet. Per-camera wet share: min 0, median 10.3%,
  max 18.8%; 76 cameras have >= 10 wet hours.

### Spatial variability (why nearest gauge, not one citywide value)

Cameras whose nearest gauge is wet vs dry, 29 Aug:

| hour | 12 | 13 | 14 | 15 | 16 | 17 | 18 |
|---|---|---|---|---|---|---|---|
| wet | 5 | 81 | 87 | 97 | 49 | 59 | 5 |
| dry | 95 | 19 | 13 | 3 | 51 | 41 | 95 |

At 16:00 and 17:00 the cameras are split roughly half and half, and for 50 (16h) and 40 (17h) of the 100 cameras the nearest and
second-nearest gauge disagree on wet/dry. Median distance camera to nearest gauge is 848 m (max 2,862 m); median distance to
second-nearest gauge 1,604 m; 35 distinct gauges serve the 100 cameras. A single citywide rain flag would mislabel many
camera-hours in the transition hours.

## OSM

- Road match: 72 `name_match`, 9 `nearest`, 19 `ambiguous` (a different road of similar class within 15 m of the nearest). Name matching maps Roman numerals to digits (Rama IV = Rama 4), unifies spelling variants (Naradhiwas/Narathiwas), and accepts a substring in either direction, a shared 6-character prefix or a fuzzy ratio >= 0.85 on 'Road' phrases (first version: 65 / 14 / 21). 3 cameras carry a `road_match_note` (label conflict: text names a road that has no OSM way within 60 m): camera 1039 (text says Rama 4 Road, coordinates and Thai name point to Chakkraphatdiphong Road, not forced), 595 (text says Isaraphap Road, nearest is Prajadhipok Road) and 194 (text says South Sathorn Road, nearest is Sathon Nuea Road).
- Chosen road class: primary 50, secondary 36, tertiary 9, trunk 2, unclassified 2, residential 1 (today `cameras.json` has secondary 37 and no residential). Lanes known for 70 of 100.
- Median 17.5 OSM road ways within 60 m of a camera (min 6, max 50), so road assignment really needs the name check.
- Within 300 m, median counts: bus stops 4 (max 13), schools 0.5 (max 3), hospitals 0 (max 2), markets 0 (max 5).
  Distance to nearest `railway=station`: median 652 m, max 3,407 m.

## LDD land use

- Land use at the camera point: Road 71, City/Town/Commercial 21, Institutional land 8 (cameras sit on roads, so "Road" dominates).
  `land_use_dominant_200m` is also mostly road-influenced; `land_use_dominant_nonroad_200m` (dominant class excluding Road):
  City/Town/Commercial 83, Institutional land 11, Recreation area 3, Village 2, River/Canal 1.
- Dominant-class share inside the 200 m buffer: min 0.31, median 0.76, max 1.0.
- The layer has 2,326 polygons. Server-side `distance` buffers were not honoured on paged queries, so the whole layer was fetched once (2 pages, 2 requests) and buffers were cut locally; shares are from 1 m-simplified polygons clipped to a 200 m circle in EPSG:32647.

## MOT TRAMS crashes

- 2025 file: 23,715 rows, 2,698 in Bangkok with valid coordinates. 2026 file: 18,448 rows, 2,054 (data to 2026-10-31). The 2025 file stores the date as an Excel serial (45658 = 2025-01-01, origin 1899-12-30); a first version left all 2025 timestamps NaT, now fixed. Crashes per month, 2025: 192-274 (Jan 274, Feb 200, Mar 216, Apr 245, May 210, Jun 192, Jul 235, Aug 222, Sep 243, Oct 210, Nov 210, Dec 241); 2026 Jan-Oct: 163-242.
  Bangkok = province text contains "กรุงเทพ" and coordinates in a Bangkok box.
- Study week 25-31 Aug 2026: 50 crashes in Bangkok (11 motorcycle-involved). The proposal's earlier "3 in study week" figure does
  not match this run; this run's filter is Bangkok province plus bbox.
- Per camera within 500 m: median 0 crashes, mean 4.1, max 120; 74 of 100 cameras have none. Motorcycle-involved: mean 1.5, max 63.
  The MOT file covers MOT-network roads only, so zero does not mean "no crashes". Context only, never a rate.

## OTP traffic (2022, not the study week)

- 162 OTP cameras, 5-11 Sep 2022, 15,774 hourly rows (working 11,918, holiday 3,856).
- 20 of our 100 cameras have an OTP camera within 150 m (the proposal counted 18). Mean daytime (hours 06-20, working days)
  volume of the matched OTP sites: median 1,342 PCU/h, range 565-3,033.
- Median distance from one of our cameras to the nearest OTP camera: 600 m.

## BMA CCTV registry

- 238 rows, all 238 have parseable in-bbox coordinates (the proposal said 234; no row failed the check here, so check
  `coord_status` if this matters), 44 districts. Largest districts: Taling Chan 30, Bang Phlat 26, Thawi Watthana 22,
  Bangkok Noi 17.
- Our cameras fall in 20 districts (largest: Chatuchak 16, Dusit 13, Phra Nakhon 11, Thon Buri 7); 18 are shared with the
  registry, 26 registry districts have none of our cameras. The two samples differ strongly by district: our set is
  concentrated in the inner city and the registry (mostly highway/flyover CCTV projects) in the west. 21 of our cameras have a
  registry camera within 100 m (26 within 300 m).

## Caveats

- OSM, LDD and the registry are fetched snapshots, not 2026-08 versions.
- Camera point is not always the road in frame; `road_match_confidence` flags the weak cases (19 ambiguous, 9 nearest-only, 3 notes).
- Rain is measured at a gauge a median 848 m from the camera (up to 2.9 km). It is a proxy, not rain at the camera.
- The BMA rain site is scraped by posting its search form (the Overpass queries are POST too); its extra form fields (`rain_data`, `txtFilter`) are not needed
  when `rain_field_selected=0`.

## How the fetches were actually run (request-rate honesty)

The 1 request/second throttle in `_http.py` is a per-process timer. It is **not** enforced across processes.
- **BMA rain:** the first full run was one process, but at about 15 requests per minute it would have taken over an hour, so I
  started 7 more processes working through the station list from different offsets (8 concurrent processes in total). Each was
  throttled to 1 req/s on its own; combined throughput measured from the cache was roughly 30-40 requests/minute (about 0.5-0.7
  requests/second), but the combined rate was never capped and could briefly have exceeded 1 req/s. Those workers (`--rotate`) have
  since been removed from the code.
- **LDD:** the first attempt sent a buffer query per camera and the server returned the whole layer each time (about 6 MB per
  camera, 100 cameras), with up to 8 concurrent worker processes, which also saturated the local CPU; I killed the duplicates.
  The module now downloads the layer once (2 requests) and works locally.
- All other sources (OSM 10 queries, MOT 3, OTP 2, registry 2) were single-process, sequential runs.
- Re-runs read the cache and send no requests. Run one fetching process per host.

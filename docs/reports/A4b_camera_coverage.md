# A4b: camera coverage of crash-record locations (issue #51)

**This is a coverage analysis, not a risk analysis.** It counts crash records and asks how far each one is from a CCTV camera. It says nothing about crash rate, crash risk or danger: there is no traffic-exposure denominator, so a place with many records may simply carry a lot of traffic or be a place where records are collected more often.

Reproduce: `python -m uv run python -m analysis.coverage --data-root <data dir>` (writes `data/gold/camera_coverage.parquet`, `data/gold/camera_coverage_summary.json`, `docs/findings/figures/coverage_map.png`). Logic is unit-tested in `tests/test_coverage.py`.

## Inputs and method

- Crash records: MOT TRAMS, Bangkok, 4,752 records with coordinates (2,698 from 2025, 2,054 from 2026; 1,028 are motorcycle-involved).
- Cameras: our 100 study cameras (`cctv_info.csv`) plus the BMA CCTV registry (238 rows, all with usable coordinates), de-duplicated: a registry camera within 10 m of a study camera or of an earlier registry camera is dropped (60 dropped). Result: **278 cameras** (100 study + 178 registry).
- Distance: straight line in metres in EPSG:32647 from each record to its nearest camera. "Within X m" includes records exactly X m away.
- District: no district polygons exist in the repo, so a record gets the district **of its nearest camera** (registry `district_norm`; study cameras use the LDD district). See the district caveat below.

## Headline numbers

Share of crash records with a camera within the stated distance:

| camera set | records | 100 m | 250 m | 500 m |
|---|---|---|---|---|
| Registry + study (278), all records | 4,752 | 4.6% | 13.3% | 26.0% |
| Registry + study, motorcycle-involved | 1,028 | 9.1% | 22.3% | 40.6% |
| Registry + study, other records | 3,724 | 3.3% | 10.8% | 22.0% |
| Our 100 study cameras only, all records | 4,752 | 0.8% | 3.5% | 7.8% |
| Our 100 study cameras only, motorcycle-involved | 1,028 | 1.8% | 7.4% | 14.6% |

- 3,515 of 4,752 records (74%) have no camera within 500 m; 611 of the 1,028 motorcycle-involved records (59%) have none.
- Median distance to the nearest camera: 1,107 m (all records), 643 m (motorcycle-involved); 90th percentile 3,453 m; maximum 8,853 m.
- The result is the same for 2025 and 2026 records (25.2% and 27.1% within 500 m), so the year mix does not drive it.
- Motorcycle-involved records sit closer to cameras than other records, because they are more concentrated in the inner city where cameras are.

## Districts with the most records without a camera within 500 m

Counts of records (not rates), by district of the nearest camera, sorted by uncovered records. "Moto" = motorcycle-involved.

| district (Thai) | records | moto | no camera within 500 m | of which moto | cameras in district | median distance to nearest camera (m) |
|---|---|---|---|---|---|---|
| ทวีวัฒนา (Thawi Watthana) | 953 | 385 | 584 | 230 | 10 | 636 |
| ประเวศ (Prawet) | 495 | 4 | 466 | 4 | 1 | 1,622 |
| ลาดกะบัง (Lat Krabang) | 582 | 5 | 416 | 4 | 8 | 1,000 |
| บางเขน (Bang Khen) | 296 | 8 | 290 | 7 | 4 | 4,559 |
| มีนบุรี (Min Buri) | 274 | 13 | 270 | 12 | 4 | 1,686 |
| บางคอแหลม (Bang Kho Laem) | 296 | 105 | 237 | 85 | 5 | 1,202 |
| สะพานสูง (Saphan Sung) | 183 | 5 | 183 | 5 | 1 | 2,453 |
| บางบอน (Bang Bon) | 180 | 62 | 176 | 60 | 3 | 2,976 |
| ตลิ่งชัน (Taling Chan) | 349 | 184 | 163 | 72 | 12 | 461 |
| สวนหลวง (Suan Luang) | 130 | 6 | 129 | 6 | 7 | 1,137 |
| บางแค (Bang Khae) | 133 | 33 | 97 | 20 | 4 | 960 |
| หลักสี่ (Lak Si) | 147 | 87 | 67 | 37 | 5 | 353 |

By motorcycle-involved records without a camera within 500 m, the order is Thawi Watthana 230, Bang Kho Laem 85, Taling Chan 72, Bang Bon 60, Lak Si 37, then Yan Nawa 22, Bang Khae 20 and Chom Thong 20. The full table (38 district labels, all columns including 250 m counts) is `data/gold/camera_coverage.parquet`.

## Reading the map

`docs/findings/figures/coverage_map.png` shows each record coloured by covered (camera within 500 m) or not, with registry cameras and study cameras as points. The records form long lines along a few major roads and expressway corridors, while cameras cluster in the inner city. Most records outside the inner core therefore have no camera nearby. This also explains why district counts are large in outer districts: those corridors pass through them.

## Data-quality checks

- Crash records: 0 records with missing, (0, 0) or out-of-Bangkok-box coordinates (box 13.45-14.05 N, 100.30-101.00 E). 363 records share exactly the same coordinates as an earlier record (same point, several records); they are kept because each is a separate record, and they do not change the distance distribution at metre level. The coordinates look snapped to road positions along the corridors, so treat them as approximate.
- Cameras: 0 registry or study rows with invalid coordinates. 60 registry rows were within 10 m of a study camera or another registry row (duplicates or co-located cameras) and were dropped. 4 pairs of study cameras are within 10 m of each other; all 100 are kept because they are separate study units.
- Registry typos: district `จตจักร` was corrected to `จตุจักร` and the `เขต` prefix removed (one registry row had it) so that labels match.

## Caveats

1. **Not exposure-adjusted, not risk.** Counts of records only. Nothing here says one district is more or less dangerous than another.
2. **The registry may be incomplete.** It is the BMA open-data list (238 rows); BMA operates more cameras than this and other agencies run cameras that are not in it. True coverage could be higher than reported.
3. **Crash coordinates are approximate.** A 100 m or 250 m threshold is finer than the likely coordinate accuracy, so the 500 m figures are the more reliable ones.
4. **Time mismatch.** Crash records are 2025-26 (MOT TRAMS); our 100 cameras are Aug 2026 and the registry has no install dates.
5. **District labels are approximate.** The district is that of the nearest camera, not the true administrative district. Where a record is far from any camera (the blind spots we care about) the nearest camera may be in the neighbouring district, so counts shift between neighbours. Examples: Bang Khen has a median 4.6 km to its nearest camera, so its label is least reliable; Prawet, Saphan Sung and Bang Bon each have few cameras and absorb records from neighbouring districts. A district with no camera at all cannot appear as a label. Read the table as indicative; a proper district assignment needs boundary polygons (not yet fetched). The column `n_uncovered_gt2km` in the parquet counts records whose nearest camera is more than 2 km away, as a flag for the least reliable labels.
6. **What MOT TRAMS covers is unclear.** The records trace major roads; whether the source covers all Bangkok roads or mainly highways under national agencies is not established, so the 26% is coverage of these records, not of Bangkok's crashes generally.

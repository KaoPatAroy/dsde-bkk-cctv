# A4b: camera coverage of crash-record locations (issue #51)

**This is a coverage analysis, not a risk analysis.** It counts crash records and asks how far each one is from a CCTV camera. It says nothing about crash rate, crash risk or danger: there is no traffic-exposure denominator, so a place with many records may simply carry a lot of traffic, or be a place where records are collected more often.

Reproduce (after `python -m uv run python -m pipeline.sources.bma_districts`):
`python -m uv run python -m analysis.coverage --data-root <data dir> --out data/gold --fig docs/findings/figures/coverage_map.png`
(the last two are the defaults). It writes `data/gold/camera_coverage.parquet`, `data/gold/camera_coverage_summary.json` and the map. Logic is unit-tested in `tests/test_coverage.py`.

## Inputs and method

- Crash records: MOT TRAMS, Bangkok, 4,752 records with coordinates (2,698 from 2025, 2,054 from 2026; 1,028 are motorcycle-involved).
- Cameras: our 100 study cameras (`cctv_info.csv`) plus the BMA CCTV registry (238 rows, all with usable coordinates), de-duplicated: a registry camera within 10 m of a study camera or of an earlier registry camera is dropped (60 dropped). Result: **278 cameras** (100 study + 178 registry).
- Distance: straight line in metres in EPSG:32647 from each record to its nearest camera. "Within X m" includes records exactly X m away.
- District: point-in-polygon against the 50 Bangkok district (khet) boundaries from OpenStreetMap (`pipeline/sources/bma_districts.py`, fetched 2026-11-16). The polygon name is the canonical district name. One record (6.5 km from the nearest camera) falls in no polygon and is labelled "unassigned". If the polygon file is missing the script falls back to labelling records within 1 km of a camera with that camera's district and everything else "unassigned".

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
- Median distance to the nearest camera: 1,107 m (all records), 643 m (motorcycle-involved); 90th percentile 3,453 m; maximum 8,853 m. 1,303 records (27%) are more than 2 km from any camera.
- The 500 m share is similar for 2025 and 2026 records (25.2% and 27.1%).
- Motorcycle-involved records are closer to cameras than other records; this report does not establish why.
- **Concentration.** Motorcycle-involved records are concentrated: 357 of 1,028 (35%) are in Thawi Watthana, 288 in Taling Chan and 133 in Bang Khun Thian. Excluding Thawi Watthana, the motorcycle-involved shares within 100 / 250 / 500 m are 10.0% / 23.0% / 41.7% (671 records), so the 40.6% is not driven by that one district. Thawi Watthana also holds 912 of all 4,752 records (19%).

## Records with no camera within 500 m, by district

**Reliability note, read before the table.** Counts of records, not risk, and not a ranking of districts: a district with many records may simply have more recorded crashes or more traffic. The district is the true khet polygon containing the record, but crash coordinates are approximate and records near a border may be on the wrong side. Districts with 0 or 1 camera (Don Mueang, Khlong Sam Wa, Sai Mai, Thung Khru, Vadhana have none in the camera list used) show up as "no camera" mainly because the camera list is thin there. Listed alphabetically by English name. "moto" = motorcycle-involved.

| district | records | moto | no camera within 500 m | of which moto | cameras in district | median distance to nearest camera (m) |
|---|---|---|---|---|---|---|
| Bang Bon (บางบอน) | 23 | 16 | 20 | 14 | 2 | 1,635 |
| Bang Kapi (บางกะปิ) | 10 | 0 | 0 | 0 | 7 | 166 |
| Bang Khae (บางแค) | 154 | 37 | 117 | 24 | 5 | 1,171 |
| Bang Khen (บางเขน) | 87 | 4 | 81 | 3 | 4 | 3,311 |
| Bang Kho Laem (บางคอแหลม) | 8 | 0 | 8 | 0 | 3 | 1,018 |
| Bang Khun Thian (บางขุนเทียน) | 417 | 133 | 381 | 126 | 1 | 1,760 |
| Bang Na (บางนา) | 36 | 7 | 20 | 4 | 3 | 558 |
| Bang Phlat (บางพลัด) | 28 | 4 | 14 | 0 | 9 | 780 |
| Bang Rak (บางรัก) | 10 | 0 | 2 | 0 | 5 | 283 |
| Bang Sue (บางซื่อ) | 14 | 0 | 12 | 0 | 4 | 1,028 |
| Bangkok Noi (บางกอกน้อย) | 11 | 8 | 0 | 0 | 13 | 56 |
| Bueng Kum (บึงกุ่ม) | 8 | 3 | 7 | 3 | 1 | 859 |
| Chatuchak (จตุจักร) | 67 | 7 | 32 | 2 | 24 | 477 |
| Chom Thong (จอมทอง) | 83 | 49 | 40 | 24 | 3 | 490 |
| Din Daeng (ดินแดง) | 4 | 0 | 0 | 0 | 11 | 375 |
| Don Mueang (ดอนเมือง) | 31 | 4 | 30 | 4 | 0 | 2,222 |
| Huai Khwang (ห้วยขวาง) | 25 | 0 | 10 | 0 | 10 | 445 |
| Khan Na Yao (คันนายาว) | 333 | 13 | 329 | 12 | 1 | 1,970 |
| Khlong Sam Wa (คลองสามวา) | 98 | 2 | 98 | 2 | 0 | 6,990 |
| Khlong Toei (คลองเตย) | 31 | 0 | 31 | 0 | 4 | 1,226 |
| Lak Si (หลักสี่) | 16 | 3 | 8 | 1 | 4 | 466 |
| Lat Krabang (ลาดกระบัง) | 672 | 5 | 507 | 4 | 6 | 1,189 |
| Lat Phrao (ลาดพร้าว) | 21 | 2 | 20 | 1 | 2 | 1,495 |
| Min Buri (มีนบุรี) | 18 | 3 | 17 | 3 | 5 | 1,021 |
| Nong Chok (หนองจอก) | 27 | 5 | 24 | 3 | 2 | 2,844 |
| Pathum Wan (ปทุมวัน) | 74 | 0 | 65 | 0 | 11 | 1,018 |
| Phasi Charoen (ภาษีเจริญ) | 5 | 3 | 0 | 0 | 2 | 367 |
| Phaya Thai (พญาไท) | 52 | 1 | 6 | 0 | 12 | 250 |
| Phra Khanong (พระโขนง) | 2 | 0 | 2 | 0 | 1 | 840 |
| Prawet (ประเวศ) | 351 | 6 | 321 | 5 | 2 | 1,423 |
| Rat Burana (ราษฎร์บูรณะ) | 21 | 4 | 17 | 3 | 1 | 1,259 |
| Ratchathewi (ราชเทวี) | 44 | 0 | 4 | 0 | 14 | 295 |
| Sai Mai (สายไหม) | 84 | 1 | 84 | 1 | 0 | 4,934 |
| Saphan Sung (สะพานสูง) | 253 | 5 | 253 | 5 | 1 | 2,652 |
| Sathon (สาทร) | 8 | 0 | 8 | 0 | 6 | 697 |
| Suan Luang (สวนหลวง) | 101 | 6 | 98 | 6 | 8 | 916 |
| Taling Chan (ตลิ่งชัน) | 488 | 288 | 192 | 111 | 13 | 406 |
| Thawi Watthana (ทวีวัฒนา) | 912 | 357 | 582 | 220 | 9 | 695 |
| Thon Buri (ธนบุรี) | 4 | 3 | 0 | 0 | 8 | 128 |
| Thung Khru (ทุ่งครุ) | 10 | 8 | 10 | 8 | 0 | 5,686 |
| Vadhana (วัฒนา) | 8 | 0 | 8 | 0 | 0 | 1,508 |
| Wang Thonglang (วังทองหลาง) | 14 | 0 | 12 | 0 | 3 | 710 |
| Yan Nawa (ยานนาวา) | 88 | 41 | 44 | 22 | 8 | 474 |
| unassigned (unassigned) | 1 | 0 | 1 | 0 | 1 | 6,523 |

For orientation only, the districts with the largest counts of records with no camera within 500 m are Thawi Watthana (582), Lat Krabang (507), Bang Khun Thian (381), Khan Na Yao (329), Prawet (321), Saphan Sung (253) and Taling Chan (192). For motorcycle-involved records: Thawi Watthana 220, Bang Khun Thian 126, Taling Chan 111, then Bang Khae and Chom Thong 24 each. The same table with 250 m counts and a flag for records more than 2 km from a camera (`n_uncovered_gt2km`) is `data/gold/camera_coverage.parquet`.

## Reading the map

`docs/findings/figures/coverage_map.png` shows each record coloured by whether a camera is within 500 m, with registry cameras and study cameras as points. The records form long lines that appear to follow a few major roads; the cameras cluster in the inner city. We have not checked how the records relate to the road network (for example by matching them to OSM road classes), so we do not say why the lines look this way.

## Data-quality checks

- Crash records: 0 records with missing, (0, 0) or out-of-Bangkok-box coordinates (box 13.45-14.05 N, 100.30-101.00 E). 363 records share exactly the same coordinates as an earlier record; they are kept because each is a separate record. The coordinates look snapped to positions along the corridors, so treat them as approximate.
- Cameras: 0 registry or study rows with invalid coordinates. 60 registry rows were within 10 m of a study camera or another registry row (duplicates or co-located cameras) and were dropped. 4 pairs of study cameras are within 10 m of each other; all 100 are kept because they are separate study units. One camera lies outside every district polygon.
- District spellings: the registry and our land-use data spell some districts differently from OSM (`ลาดกะบัง` vs `ลาดกระบัง`, `สาธร` vs `สาทร`, a leading `เขต`, and `จตจักร`); these are normalised and, after that, every camera label is a polygon name. 35 of the 278 cameras have a registry/land-use district label that differs from the polygon they actually sit in (the registry district may be the managing office rather than the location, or the coordinate is approximate). We use the polygon name.

## Caveats

1. **Not exposure-adjusted, not risk.** Counts of records only. Nothing here says one district is more or less dangerous than another.
2. **The registry may be incomplete.** It is the BMA open-data list (238 rows); BMA operates more cameras than this and other agencies run cameras that are not in it. True coverage could be higher than reported.
3. **Crash coordinates are approximate.** A 100 m or 250 m threshold is finer than the likely coordinate accuracy, so the 500 m figures are the more reliable ones.
4. **Time mismatch.** Crash records are 2025-26 (MOT TRAMS); our 100 cameras are Aug 2026 and the registry has no install dates.
5. **District boundaries are OpenStreetMap, as of the fetch date,** not an official BMA file; borders may differ slightly from official ones.
6. **What MOT TRAMS covers is unclear.** The records appear to lie along a limited set of roads; whether the source covers all Bangkok roads or only part of the network is not established, so 26% describes coverage of these records, not of Bangkok's crashes in general.

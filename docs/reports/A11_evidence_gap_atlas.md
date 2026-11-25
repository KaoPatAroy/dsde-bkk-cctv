# A11 Evidence-Gap Atlas: three work queues (issue #75, added in contract 0.6.0)

Status: exploratory. Data: `dashboard/public/data/atlas.json`, built by `pipeline/atlas.py` from gold files only.
Rules were fixed before building, in the issue comment "Item rules fixed before building" (16 Nov 2026):
https://github.com/KaoPatAroy/dsde-bkk-cctv/issues/75. They were not tuned after seeing the lists.
There is no composite score: every item lists its reasons (`code`, `text`, `source` report id, `value`).

## Rules

| Queue | User | Item enters if | Sort |
|---|---|---|---|
| 1 Check this camera | BMA camera operations | any of: `frozen` (A3b, longest frozen run >= 1 daytime hour); `clock_setting` (A3b, clock_status ok and abs offset > 120 s, file-name time is the reference); `night_visibility` (A3c, 10 lowest scores, screening score with weak validation); `camera_specific_loss` (A3d, 20% threshold, camera-specific lost slots >= 2% of the camera's slots) | reasons desc, camera id |
| 2 Count here by hand | OTP / BMA traffic planners | usable share >= 90% (RQ0) and no traffic count within 150 m: no OTP 2022 sensor and (since contract 0.9.0) no BMA 2026 intersection count (null or > 150); reason `primary_road` if OSM primary/trunk (A9) | primary_road first, usable share desc, camera id; cap 20 |
| 3 Data gap / field audit | road-safety NGOs, researchers | the 10 districts with most MOT 2025-26 crash records more than 500 m from any of the 278 cameras (value = count; also district total); summary stat = share of records near study cameras outside 06:00-20:59 (A4c) | uncovered count desc, district |

Queue 2 uses non-detector facts only; `survey_rank` (old survey list) is carried as NOT_VALIDATED context and never changes membership, order or reasons.
Crash records are counts, never risk.

## Counts per queue

- Queue 1: 35 cameras
- Queue 2: 20 cameras (66 qualified before the cap; 76 before the BMA 2026 counts were added)
- Queue 3: 10 districts; 22.8% of crash records near study cameras (CI 17.9%-36.0%, 23 cameras) fall outside the planned 06:00-20:59 snapshot schedule.

## Queue 1 items

| Camera | Reasons (value) |
|---|---|
| 150 | frozen (13.83); clock_setting (328.5); camera_specific_loss (0.1712) |
| 206 | frozen (14.17); camera_specific_loss (0.1518) |
| 395 | frozen (8.17); camera_specific_loss (0.1145) |
| 938 | frozen (7.5); camera_specific_loss (0.1638) |
| 939 | frozen (7.33); camera_specific_loss (0.1622) |
| 118 | clock_setting (-485.0) |
| 120 | clock_setting (-143.0) |
| 123 | clock_setting (133.0) |
| 124 | night_visibility (0.1154) |
| 125 | clock_setting (187.0) |
| 126 | night_visibility (0.0929) |
| 135 | clock_setting (297.0) |
| 136 | clock_setting (331.0) |
| 137 | clock_setting (331.5) |
| 139 | clock_setting (330.5) |
| 169 | clock_setting (331.5) |
| 228 | clock_setting (332.0) |
| 230 | clock_setting (330.5) |
| 332 | night_visibility (0.1141) |
| 363 | clock_setting (254.0) |
| 370 | night_visibility (0.0599) |
| 371 | night_visibility (0.0661) |
| 413 | night_visibility (0.1076) |
| 500 | camera_specific_loss (0.0223) |
| 542 | night_visibility (0.1177) |
| 546 | clock_setting (3603.0) |
| 556 | clock_setting (280.0) |
| 576 | night_visibility (0.0844) |
| 604 | clock_setting (324.0) |
| 1060 | night_visibility (0.1028) |
| 1063 | clock_setting (330.5) |
| 1071 | night_visibility (0.1055) |
| 1076 | clock_setting (329.5) |
| 1368 | clock_setting (3604.5) |
| 1408 | clock_setting (-166.0) |

## Queue 2 items

| Camera | Road class | Usable share | survey_rank (NOT_VALIDATED) |
|---|---|---|---|
| 250 | primary | 97.3% |  |
| 137 | primary | 97.3% |  |
| 212 | primary | 97.3% |  |
| 75 | primary | 97.1% |  |
| 211 | primary | 97.1% |  |
| 1589 | primary | 97.1% | 11 |
| 170 | primary | 97.1% |  |
| 256 | primary | 97.1% | 1 |
| 1070 | primary | 97.1% |  |
| 177 | primary | 97.0% |  |
| 179 | primary | 97.0% |  |
| 239 | primary | 97.0% |  |
| 118 | primary | 97.0% | 1 |
| 176 | primary | 97.0% |  |
| 120 | primary | 97.0% | 5 |
| 178 | primary | 97.0% |  |
| 225 | primary | 97.0% |  |
| 119 | primary | 97.0% |  |
| 169 | primary | 97.0% |  |
| 1815 | primary | 96.8% |  |

Cameras 123 and 125 left the list when the BMA 2026 counts were added (contract 0.9.0): each has a count within 150 m.

## Queue 3 items

| District | Records > 500 m from any camera | Records in district |
|---|---|---|
| ทวีวัฒนา | 582 | 912 |
| ลาดกระบัง | 507 | 672 |
| บางขุนเทียน | 381 | 417 |
| คันนายาว | 329 | 333 |
| ประเวศ | 321 | 351 |
| สะพานสูง | 253 | 253 |
| ตลิ่งชัน | 192 | 488 |
| บางแค | 117 | 154 |
| คลองสามวา | 98 | 98 |
| สวนหลวง | 98 | 101 |

## Caveats

- Exploratory: 7 days, 100 cameras, one August 2026 week.
- The AI motorcycle counts are not validated; no item in any queue depends on them.
- Crash records are counts, not risk; coverage uses the 278-camera set (our 100 + BMA list).
- Night visibility is a screening score with weak validation, not a measurement.
- Survey ranks (queue 2) come from an unvalidated AI-based list and are context only.

## Resolved ambiguities

- Queue 2 reasons: the rule names only `primary_road`; every item also carries `usable_share` and `no_otp_sensor` so no item has an empty reason list (they restate the entry conditions).
- Queue 3 excludes the record group labelled `unassigned` (no OSM district), since it is not a district.
- `camera_specific_loss` reads `failure_triage.json` `top_cameras_specific` (15 cameras, sorted by lost slots); the 15th is at 0.95% of slots, below the 2% line, so the list is complete for this rule.
- Night visibility uses the 10 lowest `night_visibility_score` in `night_visibility.parquet` (ties by camera id); usable share is `camera_summary.ai_ready_pct`.

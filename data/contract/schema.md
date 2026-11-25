# Data contract — pipeline ↔ dashboard

This is the **only** interface between the pipeline (Person A) and the dashboard (Person B).

- Pipeline writes real files to `dashboard/public/data/` (step `pipeline.export`).
- The real files are there now (`meta.is_mock = false`). For building without them there are mocks in `data/contract/mock/` (same names, same shape, fake numbers, real camera IDs and coordinates). Regenerate them with `python -m pipeline.make_mocks`.
- Change this file only by PR. Both people review. Bump `CONTRACT_VERSION` in `pipeline/contract.py` (the one constant; `meta.json` and the mocks follow it) and add a changelog line below.

All files are UTF-8 JSON. Times are Asia/Bangkok local time, ISO 8601 without offset (`2026-08-29T14:00:00`). Shares are fractions 0–1. Missing values are `null`, never `0`. A missing image is not zero traffic.

## `meta.json`
| field | type | note |
|---|---|---|
| contract_version | string | e.g. `"0.1.0"` |
| generated_at | string | ISO timestamp |
| is_mock | bool | `true` for mocks — dashboard must show a "MOCK DATA" badge |
| date_start / date_end | string | `"2026-08-25"` / `"2026-08-31"` |
| classes | string[] | `["car","motorcycle","bus","truck","person"]` |

## `cameras.json` — one row per camera (100)
| field | type | note |
|---|---|---|
| camera_id | string | e.g. `"915"` |
| name_th / name_en | string | from `cctv_info.csv` |
| detail_th / detail_en | string | direction text |
| lat / lon | number | WGS84 |
| road_class | string \| null | OSM `highway` value, e.g. `primary` |
| land_use | string \| null | LDD `lu_des_en` |
| district | string \| null | |
| n_frames_total | int | files on disk |
| n_frames_ok | int | frames passing trust gate |
| ai_ready_pct | number | `n_frames_ok / n_frames_expected` (0–1) |
| main_fail_reason | string \| null | most common gate failure |
| street_type | string \| null | cluster label, e.g. `"motorcycle-heavy"` |
| share_car / share_motorcycle / share_bus / share_truck | number \| null | week share among visible detected vehicles |
| person_mean | number \| null | mean persons per ok frame |
| nearest_rain_station | string \| null | BMA gauge name |
| rain_station_dist_m | number \| null | |
| crashes_500m | int \| null | MOT TRAMS 2025–26 crashes within 500 m |
| thumb | string \| null | relative path, e.g. `thumbs/915.jpg` |

## `camera_hourly_mix.json` — one row per camera × date × hour (06–21)
| field | type | note |
|---|---|---|
| camera_id | string | |
| date | string | `"2026-08-29"` |
| hour | int | 6–21 |
| n_frames_expected | int | usually 6 (10-min slots) |
| n_frames_ok | int | |
| mean_car / mean_motorcycle / mean_bus / mean_truck / mean_person | number \| null | mean count per ok frame |
| share_car / share_motorcycle / share_bus / share_truck | number \| null | among visible vehicles; null if no vehicles or no ok frames |
| rain_mm | number \| null | nearest BMA gauge, mm in that hour |
| is_rain | bool \| null | `rain_mm >= 0.5` |

## `frame_quality.json` — one row per camera × 10-min slot
| field | type | note |
|---|---|---|
| camera_id | string | |
| ts | string | capture time of the photo (file-name time); for `missing` rows the expected slot time. Not snapped to a 10-minute grid |
| status | string | `ok` \| `missing` \| `blank` \| `frozen` \| `dark` \| `blur` \| `glare` \| `corrupt` |

## `model_eval.json`
Two states. Show the verdict, not just the metrics: a class is usable in claims **only if `selected` is `true`** for that class.

**Pending** (before human labels are evaluated; written by `pipeline.export`): `n_frames_labelled` and `threshold_f1` are `null`, `by_class` and `by_lighting` are `[]`, and `meta.sections_pending` contains `"model_eval"`. Show a "pending" state.

**Evaluated** (written by `analysis.eval_detector`, issue #6). The block below only shows the shape; its values are invented. The real file today has `selected: false` and `valid_classes: []` (no detector passed):
```json
{ "n_frames_labelled": 600, "threshold_f1": 0.6,
  "decision": "selected config meets the pre-registered rule for: car, motorcycle (TEST day frames); no detector meets it for bus, truck",
  "selected": true, "valid_classes": ["car", "motorcycle"], "synthetic": false,
  "config": "rtdetr-l-640", "conf_threshold": 0.3,
  "by_class": [{ "class": "motorcycle", "precision": 0.96, "recall": 0.63, "f1": 0.76, "support": 57,
                 "count_mae_pct_day": 26.5, "share_bias_pp_day": -0.8, "passed": true, "selected": true }],
  "by_lighting": [{ "lighting": "day", "class": "motorcycle", "precision": 0.98, "recall": 0.58, "f1": 0.73,
                    "count_mae_pct": 26.5, "share_bias_pp": -0.8 }],
  "inter_annotator": { "n_overlap": 20, "count_agreement": 0.71 } }
```

| field | type | note |
|---|---|---|
| n_frames_labelled | int \| null | frames with a reference label (human or accepted AI) |
| threshold_f1 | number \| null | secondary target: motorcycle F1 ≥ this on day frames |
| decision | string | plain-language verdict; show it as a banner |
| selected | bool | `false` = no detector meets the pre-registered rule for any vehicle class |
| valid_classes | string[] | vehicle classes that pass; only these may be presented as reliable |
| synthetic | bool | `true` = test/demo labels, not real: show a "TEST DATA" banner and treat as not evaluated |
| config / conf_threshold | string / number | chosen detector and confidence threshold |
| by_class[] | | one row per class: car, motorcycle, bus, truck, person, bicycle |
| · precision / recall / f1 | number \| null | fractions 0–1 from blind human **box** frames (TEST half, small n); `null` = no data, never show as 0 |
| · support | int \| null | human boxes of this class |
| · count_mae_pct_day | number \| null | count MAE as **percent** of the mean reference count (day frames, TEST half); rule: ≤ 30 |
| · share_bias_pp_day | number \| null | detector share minus reference share, **percentage points** (day, TEST half); rule: abs ≤ 5 |
| · passed / selected | bool \| null | pre-registered rule passed / class usable in claims; `null` for person and bicycle (not vehicle-mix classes) |
| by_lighting[] | | one row per `lighting` (`day` \| `dusk` \| `night` \| `dawn`) × class, same metric fields (`count_mae_pct`, `share_bias_pp`, no pass flags) |
| inter_annotator | object | `n_overlap` (shared human frames), `count_agreement` (0–1); either may be `null` |

Other fields (`reference_source`, `ai_accepted_classes`, `decision_detail`, `selection_basis`, `motorcycle_f1_day_blind`, `note`) are informational and may be ignored by the dashboard.

## `street_types.json`
| field | type | note |
|---|---|---|
| street_type | string | cluster label |
| n_cameras | int | |
| description | string | one line, plain words |
| share_car / share_motorcycle / share_bus / share_truck | number | cluster centroid |

## `rain_effect.json`
| field | type | note |
|---|---|---|
| scope | string | `"all"` or a street_type |
| n_cameras | int | |
| moto_share_dry / moto_share_rain | number | |
| diff_pp | number | percentage points, rain − dry |
| ci_low_pp / ci_high_pp | number | 95% CI |

## `survey_priority.json`
| field | type | note |
|---|---|---|
| rank | int | 1 = first to count |
| camera_id | string | |
| score | number | 0–1 |
| reasons | string[] | plain-language reasons |
| confidence | string | `low` \| `medium` \| `high` |

## `findings.json` (added in contract 0.3.0) — headline numbers for the Story page
One object. Every section comes from an existing pipeline output; a section without data is `null` (or `[]`) and is listed in `pending`.
```json
{ "rq0": { "usable_pct": 95.9, "n_slots": 62813, "n_usable": 60208, "worst_camera": "150", "worst_usable_pct": 79.7 },
  "rq1_by_band": [{ "band": "day", "n_frames": 55, "human_moto_share_pct": 32.0, "ai_moto_share_pct": 12.0,
                    "human_moto_per_frame": 3.67, "ai_moto_per_frame": 1.02 }],
  "rq1_verdict": { "detectors_tested": 6, "detectors_passing": 0, "decision": "no detector meets ...", "ai_labeller_accepted": false },
  "fix_attempts": [{ "id": "calibration:yolo26m-640", "label": "yolo26m-640 + calibration (exploratory)", "exploratory": true,
                     "moto_share_bias_pp": -1.2, "moto_mae_pct": 76.0, "passes_moto": false, "valid_classes": ["car"] }],
  "camera_health": [{ "camera_id": "150", "score": 0.4, "reasons": ["..."] }],
  "coverage": { "...": "camera coverage of crash-record locations (issue #51; shape documented when it lands)" },
  "pending": ["camera_health", "coverage"] }
```
| field | type | note |
|---|---|---|
| rq0 | object \| null | trust layer (RQ0, final) |
| rq1_by_band[] | | `band` = `day` \| `dusk` \| `night` \| `dawn` \| `all`; `n_cameras`, `human_ci95` / `ai_ci95` (% share) and `diff_ci95` (pp) = camera-level bootstrap 95% intervals [low, high] (added in 0.4.1, null if not computed); shares are % of visible vehicles (car+motorcycle+bus+truck); human = 100 blind human frames, AI = the dashboard detector |
| rq1_verdict | object \| null | pre-registered verdict; `detectors_passing` counts detectors passing any class on TEST day frames |
| fix_attempts[] | | EXPLORATORY fixes (not pre-registered); `moto_share_bias_pp` (pp) and `moto_mae_pct` (%) on TEST day frames, null = no data |
| camera_health[] \| null | | per camera: `score` 0–1 (1 = healthy), `reasons` (plain text) |
| coverage | object \| null | crash-record coverage by cameras (counts of records, never risk) |
| where_ai_misses[] \| null | | A15 (exploratory, issue #64), day frames: `group_type` `road_class` \| `rain`, `group`, `n_cameras`, `ai_over_human_moto_count` + `ratio_ci95`, `diff_pp` + `diff_ci95` (pp). A lead, not a finding (added in 0.5.1) |
| rain_usable \| null | | A15 R1: usable-photo share, rain minus dry hours, same camera and hour: `n_cameras`, `median_pp`, `mean_pp`, `mean_ci95` (association only; added in 0.5.1) |
| human_agreement \| null | | two-person check on the shared photos (FINAL, added in 0.10.0; source `labeling/eval_set/ai_validation.json` → `human_human_shared`): `status` `final`, `source`, `n_labellers` (2), `n_frames` (20), `classes.motorcycle` and `classes.car` = `icc2_1` (0–1, 1 = same counts), `weighted_kappa`, `mean_a` / `mean_b` (count per photo, labeller A and B), `mae` (count per photo); `moto_share_pct_a` / `moto_share_pct_b` = each labeller's motorcycle share of visible vehicles on these photos (pooled means; 44 vs 39) |
| error_taxonomy \| null | | A16 (EXPLORATORY, added in 0.10.0; source `data/gold/analysis/error_taxonomy.json` `results.overall`): of the motorcycles people boxed, `missed_entirely` (no AI box at all), `found`, `found_as_other_class`, each `{n_hit, rate_pct, ci95}` (camera-level bootstrap 95% interval, %); `n_boxes` (76), `n_cameras` (16), `n_box_frames` (20), `caveat`; `status` is `exploratory`, never a validated rate |
| clock_check \| null | | A13 (FINAL, added in 0.10.0; source `data/gold/camera_health.parquet`): `status` `final`, `source`, `n_cameras` (100), `n_readable` (clock_status `ok`: a printed time was read consistently), `n_off` (of those, printed time more than `threshold_s` seconds from the file-name time), `n_not_readable` (= `n_cameras` − `n_readable`: no usable clock reading, i.e. no overlay, unreadable, inconsistent or not run), `threshold_s` (120). The file-name time is the reference; a different printed time means the camera clock setting should be checked |
| pending | string[] | sections without data yet |

## `camera_frames.json` + `frames/{camera_id}/{HH}.jpg` (added in contract 0.4.0) — hourly photo strip
One row per camera × hour (06–21) on ONE day (`date`, currently 2026-08-28): the usable frame closest to HH:30,
with the active detector's boxes drawn on it. Use it to step through a camera's day (e.g. day vs night) and to
**see** what the AI detects. An hour without a usable frame has `path = null` (missing, never zero traffic).
| field | type | note |
|---|---|---|
| camera_id | string | |
| date / hour | string / int | `"2026-08-28"`, 6–21 |
| path | string \| null | relative path, e.g. `frames/915/20.jpg` |
| ts | string \| null | capture time of that frame (file-name time) |
| ai_vehicles / ai_motorcycles | int \| null | boxes drawn (car+motorcycle+bus+truck / motorcycle) at the active count threshold — detector output, not validated |

## `camera_frames_week.json` (added in contract 0.7.0) — hourly photos for every study day
Same row shape as `camera_frames.json`, one row per camera × date (2026-08-25 … 2026-08-31) × hour (06–21).
Rows for 2026-08-28 are the `camera_frames.json` rows (same images, `frames/{camera_id}/{HH}.jpg`); other days'
images are `frames/{camera_id}/{date}/{HH}.jpg`. `path = null` = no usable frame that hour (missing, never zero
traffic). `camera_frames.json` is unchanged, so a page that reads it still sees one day. Absent file = one day only.
Known gap (25 Nov 2026): the committed photos were picked before the fix in #106, so 6,675 of the 10,577 photos here
(28 Aug included) are usable frames but not the one closest to HH:30. `ts` is always the photo's own time.

## `snaps/{camera_id}/{date}.json` + `.mp4` (added in contract 0.8.0) — every snapshot, one video per camera-day
Written by `python -m pipeline.snapshots` (needs ffmpeg and `cctv_images/`). Large (~1 GB for 700 videos), so **not
committed** for now (`.gitignore`); absent files = no slot photos, show the hourly photos instead.
The `.mp4` (H.264) holds every decodable photo of that camera-day in time order at 1 frame per second, full size
(frame `n` = seconds `[n, n+1)`; seek to `n + 0.5`). The `.json` index:
| field | type | note |
|---|---|---|
| camera_id / date | string | `"938"` / `"2026-08-27"` |
| video | string | relative path of the `.mp4` |
| fps / width / height | int | 1 / video size (the camera-day's most common photo size, rounded up to even) |
| box_scale | int | 1000: box coordinates are 0..1000 of the photo's width / height |
| classes | string[] | `["car","motorcycle","bus","truck","person"]` = box class codes 0..4 |
| slots[] | object[] | one per planned slot (same `ts` / `status` as `frame_quality.json`), time order |
| slots[].frame | int \| null | frame number in the video; `null` = no photo (missing or undecodable) — never zero traffic |
| slots[].boxes | int[][] \| null | `[class_code, x1, y1, x2, y2]` at the active count threshold, usable (`ok`) photos only — detector output, not validated |
| slots[].ai_vehicles / ai_motorcycles | int \| null | box counts (car+motorcycle+bus+truck / motorcycle); `null` unless `ok` with a photo |

## `traffic_counts.json` (added in contract 0.9.0) — traffic counts near each camera (context, not the study week)
One row per camera: `camera_id`; `otp` = nearest OTP CCTV traffic sensor (`name`, `dist_m`, `period`
`"2022-09-05..2022-09-11"`); `bma` = nearest BMA intersection count 2026 (`crossroads`, `roads`, `dist_m`, `n_days`,
`first_date`, `last_date`, `shares` = fraction of counted vehicles per class `car`, `van`, `bus`, `minibus`, `truck`,
`three_wheeler`, summed over the 07-09, 09-17 and 17-19 bands). Neither source is 25-31 Aug 2026; BMA counts have
**no motorcycle class**. Use within 150 m only; show as context, never as this week's traffic. Absent file = layer not built.

## `coverage_points.json` (added in contract 0.5.0) — crash-record coverage map layer
One object: `cover_m` (500), `claim` (show it with the layer), `records[]` (one per MOT crash record 2025-26:
`lat`, `lon`, `moto_involved` bool, `dist_m` = metres to the nearest camera, `covered_500` bool, `district`
(OSM khet name or `"unassigned"`), `source_year` int) and `cameras[]` (`lat`, `lon`, `source` = `"study"` | `"registry"`;
278 cameras = our 100 + BMA list, deduplicated within 10 m). Counts of records only: never call a place dangerous
or rank risk. Absent file = coverage not computed.

## `atlas.json` (added in contract 0.6.0) — Evidence-Gap Atlas work queues (A20, issue #75)
One object: `contract_version`, `generated_at`, `status` (`"exploratory"`), `queues[]`, `caveats[]` (strings, show them).
Each queue: `id` (`check_camera` \| `count_by_hand` \| `data_gap`), `title`, `user` (who the list is for), `summary` (plain text),
`items[]`, and for `data_gap` `stats.outside_schedule_share` (`value`, `ci95`, `n_cameras`, `n_records`, `source`, `text`; A17; always present, with null numbers and text "Not available: A17 output missing." when the source file is absent).
Each item: `kind` (`camera` \| `district`), `id` (camera id or district name), `name`, `lat`/`lon` (cameras; may be null),
`reasons[]` (at least one; each `code`, `text` = plain language to show, `source` = report id e.g. `A3b`, `value` = number or string)
and optionally `survey_rank` (int) + `survey_rank_label` (`"NOT_VALIDATED"`; context only, never a reason, queue 2 only).
No composite score; items are sorted by the rules in `docs/reports/A11_evidence_gap_atlas.md`. Crash records are counts, never risk.
Absent file = atlas not computed.

## `thumbs/{camera_id}.jpg`
One representative frame per camera (later: with detection boxes drawn).

## Changelog (recent)
- 0.10.0: `findings.json` adds `human_agreement`, `error_taxonomy` and `clock_check` (additive; null and listed in `pending` when the source is missing).
- 0.9.0: `traffic_counts.json` added (OTP 2022 + BMA 2026 counts near each camera); count-by-hand needs neither within 150 m.
- 0.8.0: `snaps/{camera_id}/{date}.json` + `.mp4` added (every snapshot; optional, not committed).
- 0.7.0: `camera_frames_week.json` added (hourly photos for all 7 days; `camera_frames.json` unchanged).
- 0.6.0: `atlas.json` added (A20).
- 0.5.1: `findings.json` adds `where_ai_misses` and `rain_usable` (A15).
- 0.5.0: `coverage_points.json` added.

## Wording rules for the UI
- Say "share of **visible** vehicles", never "traffic volume" or "vehicles per hour".
- Rain chart caption: "association in this week, not a causal effect".
- Survey list title: "Suggested sites for manual counts (for verification)".

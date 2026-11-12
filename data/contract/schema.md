# Data contract — pipeline ↔ dashboard

This is the **only** interface between the pipeline (Person A) and the dashboard (Person B).

- Pipeline writes real files to `dashboard/public/data/` (step `pipeline.export`).
- Until then, the dashboard uses mocks in `data/contract/mock/` (same names, same shape, fake numbers, real camera IDs and coordinates). Regenerate them with `python -m pipeline.make_mocks`.
- Change this file only by PR. Both people review. Bump `CONTRACT_VERSION` in `pipeline/make_mocks.py` and `meta.json`.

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
| ts | string | slot start |
| status | string | `ok` \| `missing` \| `blank` \| `frozen` \| `dark` \| `blur` \| `glare` \| `corrupt` |

## `model_eval.json`
```json
{ "n_frames_labelled": 600, "threshold_f1": 0.6,
  "by_class": [{ "class": "motorcycle", "precision": 0.8, "recall": 0.6, "f1": 0.69, "support": 1234 }],
  "by_lighting": [{ "lighting": "day", "class": "motorcycle", "precision": 0.8, "recall": 0.7, "f1": 0.75 }],
  "inter_annotator": { "n_overlap": 100, "count_agreement": 0.9 } }
```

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

## `thumbs/{camera_id}.jpg`
One representative frame per camera (later: with detection boxes drawn).

## Wording rules for the UI
- Say "share of **visible** vehicles", never "traffic volume" or "vehicles per hour".
- Rain chart caption: "association in this week, not a causal effect".
- Survey list title: "Suggested sites for manual counts (for verification)".

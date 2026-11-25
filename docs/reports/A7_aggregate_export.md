# A7: gold aggregation + contract JSON export (PROVISIONAL)

> **Status 25 Nov 2026:** describes the first export (contract 0.1.0, 12 Nov). Today: contract 0.10.0 (`data/contract/schema.md`),
> `model_eval.json` is real (100 labelled frames, no detector passed) and `sections_pending` is empty.

**Everything here is provisional.** Counts come from yolo26m @ 640, conf >= 0.25, which has not been scored
against human labels (issue #6). Motorcycles are likely under-counted (see A6 report). Nothing below is the
RQ4 rain analysis. Issue #7 stays open until the final export after the label evaluation.

Run: `python -m pipeline.aggregate --data-root <data>` then `python -m pipeline.export --data-root <data>`
(`--data-root` = where `bronze/` and `silver/` live; default `config.DATA`). Validate with
`python -m pipeline.validate_contract` (checks `data/contract/mock/` and `dashboard/public/data/`).

## Gold tables (committed)

| file | rows | size |
|---|---|---|
| `data/gold/camera_hourly_mix.parquet` | 11,200 (100 cameras x 7 days x 16 hours) | 205 KB |
| `data/gold/camera_summary.parquet` | 100 | 25 KB |

Semantics (also in the `pipeline/aggregate.py` docstring):
- `n_frames_expected` = 10-min grid slots per camera-hour; sums to 62,813. `n_frames_ok` = frames passing the
  gate and processed by the detector; sums to 60,208 and equals `camera_quality.n_frames_ok` for all 100 cameras.
- Means = sum / n_frames_ok. Shares = ratio of sums over ok frames among car+motorcycle+bus+truck.
  Null (never 0) when there are no ok frames or no visible vehicles. 623 camera-hours have no ok frame
  (346 of them have no slot at all, mostly hour 21, which has one slot per day).
- `camera_summary.share_*` = ratio of sums over the week (headline); `share_*_hourlymean` = mean of non-null
  hourly shares (alt, weights each camera-hour equally). Medians over cameras of the motorcycle share:
  0.080 (pooled) vs 0.080 (hourly mean). `*_day` = hours 07-17 (the daytime window pre-registered in #6),
  `*_night` = other hours. `person_mean` includes motorcycle riders (person is mostly riders; A6).
- The hourly parquet also keeps `sum_<class>` helper columns so shares can be re-pooled exactly; they are
  dropped from the JSON.
- Rain comes from `gold/camera_hourly_rain.parquet` (nearest gauge with data that hour; `rain_mm >= 0.5`).

## Export (`dashboard/public/data/`, total 9.7 MB)

| file | size |
|---|---|
| meta.json | <1 KB |
| cameras.json (100) | 76 KB |
| camera_hourly_mix.json (11,200) | 3.1 MB |
| frame_quality.json (62,813 slots) | 3.7 MB |
| model_eval.json (placeholder: nulls, empty lists, `note`) | <1 KB |
| street_types / rain_effect / survey_priority.json | `[]` each |
| thumbs/*.jpg (100) | ~2.8 MB |

- `meta.json`: `is_mock=false`, `contract_version="0.1.0"`, plus additive `provisional=true`, `provisional_reason`,
  `count_conf_threshold=0.25`, `sections_pending=["street_types","rain_effect","survey_priority","model_eval"]`.
- Floats rounded to 3 decimals, compact separators, schema key names unchanged.
- `cameras.json`: names from `cctv_info.csv` (where an English field is empty it falls back to the Thai text,
  since the contract types it as string); `road_class/land_use/district/nearest_rain_station/rain_station_dist_m/
  crashes_500m` from `gold/camera_context`; `street_type` is null until A8 clustering.
- Thumbs: one ok frame per camera at 10-14h whose vehicle count is closest to that camera's median, boxes at
  conf >= 0.25 (car blue, motorcycle orange, bus green, truck red, person grey), original 352x288, JPEG q80.

## Validation

`pipeline/validate_contract.py` checks required fields, exact key sets (extra keys only allowed in `meta` and
`model_eval`), types (int vs number vs bool, nullable), share range/sum, hour 6-21, status enum, 100 unique
cameras, thumbs exist, and "missing is not zero" (no means/shares when `n_frames_ok == 0`).
- `data/contract/mock/`: OK (mocks needed no change).
- `dashboard/public/data/`: OK. (First run caught null `name_en`/`detail_en` for 3 cameras; fixed by the fallback.)
- `data/contract/schema.md` untouched.

## Headline numbers (provisional; not the RQ4 analysis)

- Pooled visible-vehicle shares over 436,446 detected vehicles in 60,208 frames: car 73.9%, motorcycle 10.9%,
  bus 3.8%, truck 11.5% (truck inflated by SUV/pickup relabelling, A6).
- `ai_ready_pct` per camera: median 0.967, mean 0.959, min 0.797 (1 camera < 0.8, none < 0.5). Main fail reason:
  missing 93 cameras, frozen 5, blank 2.
- Camera median motorcycle share: day 9.1%, night 5.5%.
- Raw rain vs dry motorcycle share (daytime 07-17h) is 6.8% in rain vs 12.1% dry, but this pooled contrast is
  **confounded and should not be read as a rain effect**. All rainy camera-hours fall on 4 dates (25, 29, 30,
  31 Aug) and mostly at 13-17h, while the dry pool includes the 07-09h peaks and four rain-free weekdays
  (about 12% motorcycle). Same-date, same-hour-band comparison (13-17h, motorcycle share of visible vehicles,
  camera-hours in brackets):

| date | rain | dry |
|---|---|---|
| 25 Aug | 5.8% (17) | 11.5% (475) |
| 29 Aug | 6.2% (370) | 8.0% (125) |
| 30 Aug | 5.5% (263) | 9.3% (237) |
| 31 Aug | 10.1% (130) | 10.8% (369) |

  The gap shrinks or changes size once date and hour are held fixed (25 Aug has only 17 rainy camera-hours).
  Other confounds: nearby cameras share one gauge, so rainy camera-hours are strongly clustered; and the
  detector itself may behave differently in rain (haze, wet glare), so a lower detected share need not mean
  fewer motorcycles. RQ4 (A8) will stratify by hour band and date and use within-camera differences, with the
  camera as the unit. These figures are descriptive only.

## Unresolved
- Final conf threshold, model-eval numbers and A8 outputs (street types, rain effect, survey priority) are
  pending; the export marks them in `meta.sections_pending`.

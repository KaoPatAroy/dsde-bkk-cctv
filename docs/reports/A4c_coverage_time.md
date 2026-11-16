# A4c: crash-record time vs camera time (issue #72)

**Status: EXPLORATORY.** The plan was fixed on 16 Nov 2026 (issue #72) before running and was not changed after seeing results. Every result is reported, including the unfavourable ones.

**Coverage in time only, not risk.** This counts crash records by hour of day and compares them with the hours in which our cameras give usable snapshots. It says nothing about crash rate, risk or danger (no traffic-exposure denominator). Record times are from **2025-26** (MOT TRAMS); the camera profile is **one August-2026 week** (25-31 Aug). Records are never matched to individual images.

Reproduce: `python -m uv run python -m analysis.coverage_time --out data/gold/analysis` (needs `data/silver/mot_trams.parquet` and `data/bronze/frame_quality.parquet`). Outputs: `data/gold/analysis/coverage_time.json`, `docs/findings/figures/coverage_time.png`. Logic is tested in `tests/test_coverage_time.py`.

## Method (as planned)

- Records: MOT TRAMS records with valid coordinates within **500 m of a study camera** (EPSG:32647), each assigned to its nearest study camera. 372 records (150 motorcycle-involved) near **23 of the 100 study cameras** (6 cameras have motorcycle-involved records). No record lacks a timestamp. Because assignment is to the nearest study camera, a record near two cameras is counted once.
- Hour of day of a record is local Asia/Bangkok time. **Inside the schedule = 06:00-20:59; outside = 21:00-05:59.** Note: `frame_quality` also has a small number of 21:xx slots (354 slots in total, all at hour 21); the fixed plan counts records at 21:00-21:59 as outside, and we kept that (16 of the 372 records fall in hour 21).
- Camera usable share by hour = share of expected slots with `status == ok` (a missing slot counts as not usable). Per camera, "usable share in record hours" is the mean usable share over the hours of its inside-schedule records.
- Bootstrap: cameras (clusters) with at least one record are resampled with replacement, 4,000 draws, seed 20261116; 95% percentile interval for the pooled share. Cameras, not records, are the unit.

## Results

| quantity | n records | n cameras | value | 95% camera-bootstrap CI |
|---|---|---|---|---|
| Records outside the snapshot schedule, all (pooled) | 372 (85 outside) | 23 | 22.8% | 17.9% to 36.0% |
| Records outside the schedule, motorcycle-involved (pooled) | 150 (30 outside) | 6 | 20.0% | 14.0% to 25.7% |
| Usable share in the hours of inside-schedule records (record-weighted) | 287 | 21 | 96.3% | 93.4% to 97.1% |

- Per camera (unweighted): the outside-schedule share has mean 32.7% and median 22.9% over the 23 cameras (motorcycle-involved: mean 18.0%, median 16.2% over 6 cameras). Two cameras have all their nearby records outside the schedule (so they enter the outside share but not the usable-share row). The pooled and per-camera figures differ because cameras with few records pull the unweighted mean.
- Usable share in record hours: camera median 97.6%, lowest camera 74.3%; mean usable share over 06:00-20:59 for these cameras 95.2%.
- Hour profile (see figure): records are spread across the day with no empty hour; the camera usable-share profile is about 97-99% from 09:00 to 20:59, lower at 06:00-08:59 (87%, 77%, 85%; this includes the shared 27 Aug 06-08h outage). Records are not concentrated in the poorest-coverage hours (06-08h have 11, 19 and 20 records).
- Wide intervals: only 23 cameras contribute, and the all-records interval is clearly asymmetric (upper bound 36%) because a few cameras carry most records.

## Reading

- Roughly one nearby crash record in five (about 18-36% for the camera set) has a time of day (21:00-05:59) when we take no snapshots at all. Hours inside the schedule are well covered by usable frames at the record hours (about 96%), so the larger gap is the schedule, not image quality.
- This is a limit on what our week of snapshots can say about records near these cameras; it is not a finding about when crashes are more or less likely.

## Limits

- 2025-26 record times against a single August-2026 week; no claim the hourly profile of records carries over to that week.
- Records near 23 cameras only; motorcycle-involved records near 6 cameras only (150 records, one or two cameras may dominate).
- Crash coordinates and times are approximate; the record is a count of reported records, not exposure-adjusted.
- Assignment to the nearest study camera, within 500 m, does not mean the camera saw the crash.

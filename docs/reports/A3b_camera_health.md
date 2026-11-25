# A3b: camera health report (issue #50)

Question: which of the 100 cameras should an operator fix first, and why? Images only, no human labels.
Data: 61,319 snapshots, 25-31 Aug 2026 (Asia/Bangkok). Raw images were only read. Outputs:
`data/gold/camera_health.parquet` (one row per camera; `score` 0-1 with 1 = healthy, `health_score` 0-100,
`reasons` = list of strings, empty when healthy), `data/gold/camera_health_pairs.parquet` (camera pairs that
are close or look alike), figures `docs/findings/figures/camera_health_*.png`, validation table
`docs/reports/data/A3b_view_shift_sensitivity.csv`. Code: `pipeline/camera_health.py`; tests in
`tests/test_camera_health.py`.

Related: lost photos split into network-wide events vs single-camera failures (A19) are in [A3d](A3d_failure_triage.md).

How to run (OCR needs the optional dependency group; without it use `--skip-ocr`):

```
python -m uv sync --group ocr
python -m uv run --group ocr python -m pipeline.camera_health --out data/gold/camera_health.parquet
```

| Flag | Meaning |
|---|---|
| `--data-root` | data folder holding `bronze/frame_quality.parquet` (default `data/`) |
| `--out` | output parquet (the pairs table is written next to it as `*_pairs.parquet`) |
| `--cache` | folder for intermediate results (frame scores, reference views, OCR samples) |
| `--workers` | worker processes, at most 4 (they run at below-normal priority) |
| `--skip-ocr` | skip the clock check (no OCR library needed) |
| `--reuse-cache` | reuse cached results; refused (cache rebuilt) if the stored parameters, data root or slot count differ |
| `--retry-unread` | second, contrast-enhanced OCR pass for cameras without a readable clock |

## Headline

| Check | Result |
|---|---|
| View shift (camera turned / moved / zoomed) | **0 detected.** Recall on real shifts is untested (synthetic warps only): in those, pans of about 8 % of the width or more and zoom of about x1.2 were caught in nearly every camera (section 2). The day-1 reference cannot see a camera that had already moved on 25 Aug |
| Frozen streaks | 20 cameras have frozen frames (553 frozen slots). **5 cameras are badly frozen.** Times are observed time = slots x 10 min: 206 (longest run 85 slots = 14.2 h, 15.2 % of slots frozen), 150 (83 slots = 13.8 h, 19.7 %), 395 (49 slots = 8.2 h, 11.4 %), 938 (45 slots = 7.5 h, 15.6 %), 939 (44 slots = 7.3 h, 15.1 %). The other 15 have runs of at most 5 slots (50 min). First-to-last-frame spans are longer (up to 23.2 h) because nothing is captured 21-06 h |
| Duplicate views | **0 duplicate pairs.** 118/120 (51 m apart, view correlation 0.40) and 603/604 (25 m apart, 0.00) share place names but show different directions of one junction |
| Camera clock | 56 cameras readable (|offset| in seconds, overlay time minus file-name time; the median is +2 s). 31 within 10 s, 5 between 10 s and 2 min, 18 between 2 and 10 min, 2 beyond 10 min (546 at +3603 s and 1368 at +3604.5 s: one hour ahead). 20 cameras are more than 2 min off. 30 cameras show no overlay, 11 have an overlay that OCR could not read, 3 were read inconsistently (no offset reported) |

## Fix first: frozen cameras

| # | Camera | Score | Why |
|---|---|---|---|
| 1 | 150 (footbridge near Samsen school) | 65 | frozen 19.7 % of slots (124), longest run 83 slots = 13.8 h observed; clock +328.5 s |
| 2 | 938 (Ramkhamhaeng-Rama 9) | 73 | frozen 15.6 % (98), longest run 45 slots = 7.5 h observed |
| 3 | 939 (Mahatthai junction) | 73 | frozen 15.1 % (95), longest run 44 slots = 7.3 h observed |
| 4 | 206 (footbridge near Soi Narathiwat) | 74 | frozen 15.2 % (95), longest run 85 slots = 14.2 h observed |
| 5 | 395 (Sao Ching Cha junction) | 74 | frozen 11.4 % (72), longest run 49 slots = 8.2 h observed |

These five hold 88 % of all frozen slots (484 of 553). Their picture stays the same for hours, so any
vehicle count from them is stale. Observed time counts captured slots only; the parquet also has
`longest_frozen_wall_hours` (first to last frozen frame: 150 = 22.8 h, 206 = 23.2 h, 938 = 16.4 h,
939 = 16.3 h, 395 = 8.2 h), which includes the unsampled night.

## Clock only (lower priority)

Scores 87-89, tied with about 15 more cameras; a clock offset matters only when records are joined by time.

| Camera | Score | Why |
|---|---|---|
| 1076 | 87 | clock +329.5 s (also 3 frozen slots) |
| 556 (Wachira junction) | 88 | clock +280 s (also 3 frozen slots) |
| 1063, 139, 230, 136, 137, 169, 228, 604, 150 | 89 or lower | a group at +324 to +332 s (about 5.5 min ahead); 135 is +297 s |
| 118, 120, 1408 | 89 | behind: 118 is -485 s (about 8 min slow), 120 -143 s, 1408 -166 s |
| 123, 125, 363 | 89 | +133, +187, +254 s |
| 546, 1368 | 89 | one hour ahead (+3603 s, +3604.5 s) |

Not scored, seen by eye on the first OCR frames: cam 212 prints "31 Jan 1970" and cam 1039 prints
"2026-01-01" (e.g. `cctv_images/212/212_..._20260825_095612.jpg`, `cctv_images/1039/1039_..._20260825_100008.jpg`);
OCR could not read their time, so they are not in the tables. They are likely clock faults to check.
Cam 395's overlay year reads 2023 or 2028 while day and month match the file date: a misread of 2026 in
a small font, so it is an unscored observation (`clock_year_obs`), not a clock fault.

## 1. Method

**View shift.** Every camera gets a reference view: the pixel-wise median of its 08-16 h frames on 25 Aug
(up to 48 frames, evenly chosen). The median removes moving traffic, so the reference is an almost empty
road. Each usable daytime frame (07-17 h; blank, corrupt and frozen frames excluded; 43,969 frames) is
shrunk to 176x144 gray and turned into a blurred edge map (Gaussian, Sobel, Gaussian), ignoring the bottom
20 % where the text overlay sits. The similarity is the correlation of edge maps in a 4x4 grid of blocks,
taking the 70th percentile over blocks that have structure in the reference: vehicles spoil some blocks,
not the fixed background, while a turned camera would spoil all of them. A frame is "different" below 0.5.
An event is 12 or more consecutive daytime frames (about 2 h) that are different, with no two neighbours
more than 30 min apart (a run cannot span dropped bins, outages, nights or days), counted only in
30-minute bins where the whole network is normal (network median similarity at least 0.88).
Frames in dip bins are skipped. Low similarity coincides with rainy and dusk hours on many cameras at
once; the cause was not tested.
Note on the figures: the reference tile in `camera_health_examples.png` is the 08-16 h median of day 1
(checked: its mean gray matches those frames). The overlay text in it is the median of changing digits,
so it can look like a time (e.g. 19:36:08); it is outside the compared area and does not matter.

**Frozen.** From `data/bronze/frame_quality.parquet` (status `frozen` = identical to the previous good
frame). Longest run of consecutive frozen slots, reported as observed time (slots x 10 min) and as
first-to-last wall-clock span; total frozen share.

**Duplicates.** Reference views of all cameras compared pairwise (edge correlation of the whole map and a
64-bit DCT perceptual hash). Duplicate = correlation at least 0.80 and hash distance at most 14. Pairs
closer than 100 m, or with correlation of at least 0.5, are listed in the pairs table with their distance.

**Clock.** About 2 frames per day per camera (near 10 h and 15 h), at most 14 frames. The bottom quarter of
the picture is enlarged 3x and read with RapidOCR (CPU, models shipped in the `rapidocr-onnxruntime`
wheel). The first `HH:MM:SS` found (colon separated; dates such as "10.08.26" are not accepted as times) is
compared with the file-name time (the file-name time is taken as the reference; a difference means the camera's clock setting is wrong, so a normal camera reads 0-3 s
ahead). The offset is the median over frames; at least 3 readable frames are needed and they must agree
within 30 s (median absolute deviation), otherwise the status is `inconsistent` and no offset is given.
Cameras whose first 6 frames show no text-like content are `no_overlay`; a second contrast-enhanced pass
recovered no further camera, so the remaining misses are small or faint text. The overlay year is scored
only if most frames agree and it is more than 5 years from 2026.

**Health score** (100 minus penalties, floor 0; every penalty adds one reason string):

| Item | Penalty |
|---|---|
| view shift persists to the end of the week | 30; a shift that returned: 15; plus 10 if more than 20 % of daytime frames differ |
| frozen | min(25, 250 x share of slots frozen), one term (the reason also gives the longest run in observed hours) |
| duplicate view | 10 |
| clock offset beyond +-120 s | 10; clock year far from 2026 (majority of frames): 15 |
| missing / blank / corrupt slots | min(20, 40 x share of slots) |

`score` = `health_score` / 100 and `reasons` is a list of strings, as `pipeline.findings.camera_health`
expects (a test runs that function on this output).

## 2. Validation of the view-shift threshold

* Looking: a first version used a plain edge correlation and flagged 69 cameras. Montages of the flagged
  runs (cams 239, 11, 118, 112, 371) showed an unchanged view during afternoon rain, dusk shadows and
  queues that hide the road. The network-wide median similarity falls below 0.88 in the late afternoon of
  most days (left panel of `camera_health_overview.png`). So the final check uses the block score, the
  network baseline and a 2-hour contiguous run.
* Median of every 3-hour window against the reference (2,682 windows): median similarity 0.97; the lowest
  are rainy afternoons (29 and 30 Aug, cam 239 at 0.38) and dawn. No window looks like a different view.
* Controlled test (`python -m analysis.camera_health_validation --cache <cache dir> --out <csv>`): 40 random cameras, 8 daytime frames
  each; frames are warped on purpose and scored against the camera's own reference. Cameras are the unit:
  the table gives the share of a camera's frames below 0.5, then its median over the 40 cameras and range.

| Change applied | median camera | range over cameras | mean |
|---|---|---|---|
| none | 0 % | 0-25 % | 1.6 % |
| pan 1 % / 2 % of width | 0 % / 0 % | 0-25 % / 0-62.5 % | 1.9 % / 6.9 % |
| pan 4 % | 87.5 % | 0-100 % | 66.6 % |
| pan 8 % | 100 % | 0-100 % | 96.3 % |
| zoom x1.05 / x1.10 / x1.20 | 0 % / 50 % / 100 % | 0-75 % / 0-100 % / 50-100 % | 9.7 % / 50.6 % / 96.9 % |
| tilt 1 % / 3 % of height | 0 % / 0 % | 0-25 % / 0-100 % | 1.6 % / 10.9 % |
| rotation 1 / 3 degrees | 0 % / 0 % | 0-25 % / 0-62.5 % | 1.6 % / 6.3 % |

  So a pan of about 8 % (28 px of 352) or a zoom of x1.2 is caught on almost every camera, 4 % on most, and
  small nudges (under about 2 %) are not. At least one camera is not caught even at a pan of 8 %, so the
  detector is weaker on some views. The 12-frame event rule needs almost every frame below 0.5, which
  only the larger moves give. These are synthetic warps; no real shift existed in the week to test on.

Example pictures: `camera_health_examples.png` shows cam 239 (rain and a queue) and cam 11 (a queue):
same view as the reference but similarity near 0.04, next to a synthetic 4 % pan that scores 0.39. That is a
limit of the score: dense traffic can score lower than a small real move, which is why shifts need the
12-frame run and the network baseline. **Example images (no real shift detected):** the closest false
alarms are `cctv_images/239/239_..._20260829_153607.jpg` and `cctv_images/11/11_..._20260828_125509.jpg`.

## 3. Frozen streaks

Cams 150 and 206 return the same picture for 83-85 consecutive slots (about 14 h of captured time, spread
over about 23 h of wall clock across the unsampled night); 938 and 939 for about 7.5 h; 395 for 8.2 h.
Whether the cause is the camera, the encoder or the downloader is unknown.

## 4. Duplicates

None at the 0.80 correlation level. The highest correlations between different cameras are 0.62 (120 vs 124,
1.8 km apart) and 0.60 (124 vs 913), neither shows the same scene on inspection. The 21 listed pairs within
100 m are cameras on one junction facing different ways (e.g. 411/412 at 1.6 m, 1063/233 at 4.7 m).
118/120 and 603/604 belong to that group: **same place, different views, not duplicates.**

## 5. Clock check

56 of 100 cameras gave a stable reading (median absolute deviation under 30 s; typically 2-4 s).
Offsets (overlay minus file time): 31 cameras within 10 s, 5 with |offset| 10 s to 2 min, 18 with |offset|
2 to 10 min, 2 at about one hour. Ten cameras sit in a tight group at +324 to +332 s (604, 150, 1076, 1063,
139, 230, 136, 137, 169, 228), which suggests a shared clock source about 5.5 minutes ahead; 135 (+297 s) and
556 (+280 s) are near it. 118 is 8 minutes behind. 30 cameras show no overlay, 11 show an overlay OCR could
not read (206, 224, 1039, 1071, 141, 186, 211, 212, 215, 219, 250), and 3 (158, 233, 569) were read
inconsistently. The project takes the file-name time as the reference time (it is what the rest of the project
uses), so a difference is read as the camera's clock setting; these cameras are candidates for an operator to
check.

## 6. Limits and doubts

* View shift: the reference is day 1 (25 Aug), so a camera already moved on that day is invisible. A turn
  lasting under 2 hours, a shift under about 4 % of the picture, one that occurs only at night, or one
  during a network-wide dip would not be flagged. The score is also weak on dense-traffic cameras (cams 11,
  112, 123 have a median similarity near 0.55). A zero result means "none detected", not "none happened".
* Frozen: relies on the A3 gate (identical frames).
* Duplicates: the reference is a median of day 1; two cameras with different lenses on one scene might
  correlate below 0.8. The 0.50-0.62 pairs were checked by eye.
* Clock: OCR reads 56 of 100 cameras. A wrong digit shifts one sample and the median absorbs it. The
  cameras that cannot be read may also have clock faults (212 and 1039 show wrong dates).
* Score weights are judgement, not fitted; read the reasons, not only the number.

## 7. Cost

View-shift pass 46-90 s on 4 CPU processes (about 60k frames decoded and reduced); OCR about 40 minutes on
4 processes in the first pass and 10 minutes in the second, so OCR dominates the run time. CPU only.
Intermediate results are reused with `--reuse-cache`.

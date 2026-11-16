# A3b: camera health report (issue #50)

Question: which of the 100 cameras should an operator fix first, and why? Images only, no human labels.
Data: 61,319 snapshots, 25-31 Aug 2026 (Asia/Bangkok). Raw images were only read. Outputs:
`data/gold/camera_health.parquet` (one row per camera), `data/gold/camera_health_pairs.parquet`
(camera pairs that are close or look alike), figures in `docs/findings/figures/camera_health_*.png`,
validation table `docs/reports/data/A3b_view_shift_sensitivity.csv`.
Code: `pipeline/camera_health.py` (`python -m pipeline.camera_health --out data/gold/camera_health.parquet`),
tests in `tests/test_camera_health.py`.

## Headline

| Check | Result |
|---|---|
| View shift (camera turned / moved / zoomed) | **0 cameras** with a sustained shift in this week. Only turns of about 8 % of the picture width or more (or zoom of about x1.2) would be caught reliably (section 2) |
| Frozen streaks | 20 cameras have frozen frames (553 frozen slots in total). **5 cameras are badly frozen**: 150 (longest run 83 slots = 22.8 h, 19.7 % of slots), 206 (85 slots = 23.2 h), 938 (45 slots = 16.4 h), 939 (44 slots = 16.3 h), 395 (49 slots = 8.2 h). The other 15 cameras have runs of at most 5 slots (50 min) |
| Duplicate views | **0 duplicate pairs.** 118/120 (51 m apart) and 603/604 (25 m apart) share place names but show different directions of the same junction (view correlation 0.40 and 0.00) |
| Camera clock | 56 cameras readable. 31 are within 10 s of the file-name time (the normal 0-3 s is capture delay), 5 are 10-120 s off, **20 are more than 2 min off** (18 between 2 and 8 min, mostly a group at about +330 s, with 118 at -485 s; 2 cameras (546, 1368) are +1 h). 30 cameras show no overlay, 11 have an overlay OCR could not read, 3 give inconsistent readings |

## Fix first (top 10 by health score, lowest first)

| # | Camera | Score | Why |
|---|---|---|---|
| 1 | 395 (Sao Ching Cha junction) | 49 | frozen 11.4 % of slots, longest frozen run 49 slots (8.2 h); clock reads year 2023 (OCR vote, see doubts) |
| 2 | 150 (footbridge near Samsen school) | 55 | frozen 19.7 % of slots, longest run 83 slots (22.8 h); clock +328 s |
| 3 | 938 (Ramkhamhaeng-Rama 9) | 63 | frozen 15.6 %, longest run 45 slots (16.4 h) |
| 4 | 939 (Mahatthai junction) | 63 | frozen 15.1 %, longest run 44 slots (16.3 h) |
| 5 | 206 (footbridge near Soi Narathiwat) | 64 | frozen 15.2 %, longest run 85 slots (23.2 h) |
| 6 | 1076 | 87 | clock +330 s |
| 7 | 556 (Wachira junction) | 88 | clock +280 s |
| 8 | 1063 | 89 | clock +330 s |
| 9 | 118 (Ratchada-Sutthisan) | 89 | clock -485 s (clock is 8 minutes slow) |
| 10 | 120 (Ratchada-Sutthisan) | 89 | clock -143 s |

Ranks 6-10 are tied with about 15 more cameras on a clock-only penalty; they are not urgent. The
five frozen cameras are the real repair list: their picture stays the same for many hours, so any
vehicle count from them is stale. Two further cameras carry a clock problem that matters for joining
by time: 546 and 1368 read exactly one hour ahead (+3603 s), 118 reads 8 minutes behind.
Not scored, seen by eye on the first OCR frames: cam 212 prints "31 Jan 1970" and cam 1039 prints
"2026-01-01" (e.g. `cctv_images/212/212_..._20260825_095612.jpg`, `cctv_images/1039/1039_..._20260825_100008.jpg`);
OCR could not read their time, so they are not in the table above. Treat them as likely clock faults to check.

## 1. Method in one paragraph per check

**View shift.** Every camera gets a reference view: the pixel-wise median of its 8-16 h frames on 25 Aug
(up to 48 frames). The median removes moving traffic, so the reference is an almost empty road. Each
usable daytime frame (07-17 h; blank, corrupt and frozen frames excluded; 44k frames) is shrunk to 176x144
gray and turned into a blurred edge map (Gaussian, Sobel, Gaussian), ignoring the bottom 20 % where the
text overlay sits (static text would hide a turn). The similarity is the correlation of edge maps in a
4x4 grid of blocks, taking the 70th percentile over blocks that have structure in the reference. Vehicles
spoil some blocks but not the fixed background, a turned camera spoils all of them. A frame is "different"
below 0.5. An event is 12 or more consecutive daytime frames (about 2 h) that are different, counted
only in 30-minute bins where the whole network is normal (network median similarity at least 0.88).
Frames in weather or dusk dips are skipped, because rain and low light lower the similarity of many
cameras at once while a turned camera is a one-camera event.

**Frozen.** From `data/bronze/frame_quality.parquet` (status `frozen` = identical to the previous good frame).
Longest run of consecutive frozen slots, converted to hours from the last good frame; total frozen share.

**Duplicates.** Reference views of all cameras compared pairwise (edge correlation of the whole map and a
64-bit DCT perceptual hash). Duplicate = correlation at least 0.80 and hash distance at most 14.
Pairs closer than 100 m, or with correlation of at least 0.5, are listed in the pairs table with
their distance, whether or not they are duplicates.

**Clock.** About 2 frames per day per camera (near 10 h and 15 h), at most 14 frames. The bottom quarter of
the picture is enlarged 3x and read with RapidOCR (CPU, ONNX models shipped in the `rapidocr-onnxruntime` wheel).
The first `HH:MM:SS` found is compared with the file-name time (the file name is the download time,
so a normal camera reads 0-3 s ahead). The camera's offset is the median over frames; at least 3 readable
frames are needed and the frames must agree within 30 s (median absolute deviation), otherwise the status is
`inconsistent` and no offset is reported. Cameras where the first 6 frames show no text-like content are
`no_overlay`; a second contrast-enhanced pass (`--retry-unread`) was run on all cameras without a result and
recovered none, so the remaining misses are small or faint text. A year is reported only if 3 frames agree.

**Health score** (100 minus penalties, floor 0; every penalty adds a reason string):

| Item | Penalty |
|---|---|
| view shift persists to the end of the week | 30; a shift that returned: 15; plus 10 if more than 20 % of daytime frames differ |
| frozen share | min(25, 250 x share of slots frozen); plus 10 if the longest frozen run is 6 slots (1 h) or more |
| duplicate view | 10 |
| clock offset beyond +-120 s | 10; clock year other than 2026: 15 |
| missing / blank / corrupt slots | min(20, 40 x share of slots) |

## 2. Validation of the view-shift threshold

I looked at frames, then measured how large a move the check would see.

* Looking: the first version used a plain edge correlation and flagged 69 cameras. Montages of the
  flagged runs (cams 239, 11, 118, 112, 371) showed an unchanged view: afternoon rain with a wet lens,
  dusk shadows, and queues that hide the road. Network-wide, the median similarity drops below 0.88 in the
  late afternoon of most days (left panel of `camera_health_overview.png`). That is why the final check uses
  the block score, the network baseline and a 2-hour run length.
* Median of every 3-hour window against the reference (2,682 windows): median similarity 0.97; the lowest values are rainy
  afternoons (29 and 30 Aug, cam 239 at 0.38) and dawn (06-09 h). No camera has a window that looks like a different view.
* Controlled test (`python -m analysis.camera_health_validation`; 40 random cameras x 8 frames; frames are
  warped on purpose and scored against the camera's own reference):

| Change applied | share of frames below 0.5 |
|---|---|
| none | 1.6 % |
| pan 1 % / 2 % / 4 % / 8 % of width | 1.9 % / 6.9 % / 66.6 % / 96.3 % |
| tilt 1 % / 3 % of height | 1.6 % / 10.9 % |
| zoom x1.05 / x1.10 / x1.20 | 9.7 % / 50.6 % / 96.9 % |
| rotation 1 / 3 degrees | 1.6 % / 6.3 % |

So the check reliably sees a pan of about 8 % (28 px of 352) or more, a zoom of x1.2 or more, and
misses small nudges (under about 4 %). The event rule (12 consecutive frames) needs almost every frame below
0.5, which only happens for the larger moves. Example pictures: `docs/findings/figures/camera_health_examples.png`
(cam 239 in rain with a queue and cam 11 in a queue, both the same view but similarity near 0.04, next to a
synthetic 4 % pan that still scores 0.39).

**Example images (no real shift was detected):** the closest false alarms are
`cctv_images/239/239_..._20260829_153607.jpg` (rain + queue) and `cctv_images/11/11_..._20260828_125509.jpg`
(queue). They show the same view as the reference.

## 3. Frozen streaks

Frozen frames also include night hours; a run of 83 slots is a camera that returned the same picture for
about 23 hours (cam 150 and cam 206, which also start frozen on 25 Aug). Cams 938 and 939 are the same
type (16 h). Cam 395 froze for 8 h. These five hold 88 % of all frozen slots (484 of 553).

## 4. Duplicates

None at the 0.80 correlation level. The highest correlations between different cameras are 0.62 (120 vs 124,
1.8 km apart) and 0.60 (124 vs 913), neither of which shows the same scene when looked at. The 21 listed pairs within
100 m are two cameras on one junction facing different ways (e.g. 411/412 at 1.6 m, 1063/233 at 4.7 m).
118/120 and 603/604 are in that group: **same place, different views, not duplicates.**

## 5. Clock check

56 of 100 cameras gave a stable reading (median absolute deviation under 30 s; typical 2-4 s).
Offsets (overlay minus file time): 31 cameras within +-10 s (median +2 s), 5 between 10 s and 2 min,
18 between 2 min and 8 min, 2 at about +1 h (546, 1368). Of the 20 beyond 2 min, 11 sit in a tight group at
+328 to +332 s (136, 137, 139, 150, 228, 230, 169, 1063, 1076, 604 and 135 at +297 s), which suggests a shared
clock source that is about 5.5 minutes ahead; 118 is 8 minutes behind. 30 cameras show no overlay, 11 show an
overlay that OCR could not read (206, 224, 1039, 1071, 141, 186, 211, 212, 215, 219, 250), and
3 (158, 233, 569) were read but inconsistently, so no offset is given. The picture text tells nothing about
whether the overlay clock or the file-name clock is right; the file-name clock is the downloader's and is
what the rest of this project uses.

## 6. Limits and doubts

* View shift: a camera that turned for under 2 hours, a shift under about 4 % of the picture, a shift
  that only occurs at night, or one during a network-wide weather dip would not be flagged. The similarity score is
  also weak on cameras with dense traffic (cam 11, 112, 123 sit at a median 0.55), so a zero result is
  "no large sustained shift", not proof that no camera moved. With one week of data there is no real shift to test
  against, only the controlled warps.
* Frozen: relies on the A3 gate (identical frames); the actual cause (camera, encoder or downloader) is unknown.
* Duplicates: the reference is a median of day 1; two cameras with different lenses on one scene might correlate
  below 0.8. The 0.50 to 0.62 pairs were checked by eye.
* Clock: OCR reads 56 of 100 cameras. A wrong digit shifts one sample, the median absorbs it. The
  year reading for cam 395 (2023) rests on a few frames (spread 29 s) and should be checked by eye before it is acted on.
  The camera that does not read may have a clock fault too (cam 212 and 1039 show wrong dates).
* Health score weights are judgement, not fitted; read the reasons, not only the number.

## 7. Cost

View-shift pass 46-90 s on 4 CPU processes (about 60k frames decoded and reduced to a 176x144 map); OCR
about 40 minutes on 4 processes in the first pass and 10 minutes in the second (OCR dominates the run time); the
whole pipeline runs on CPU only. Intermediate results can be reused with `--reuse-cache`.

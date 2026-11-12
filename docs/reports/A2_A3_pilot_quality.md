# A2 + A3: ingest inventory, slot grid, trust gate

All numbers below come from running `python -m pipeline.ingest` and `python -m pipeline.quality`
on the full set (all 100 cameras, 61,319 files). Outputs (gitignored): `data/bronze/inventory.parquet`,
`slots.parquet`, `frame_metrics.parquet`, `frame_quality.parquet`, `camera_quality.parquet`.
Raw images were only read, never modified.

## 1. Inventory (A2)

| | files | JPEG trailer (HTML after EOI) | decode failures |
|---|---|---|---|
| real JPEG | 60,815 | 60,813 | 0 |
| PNG with `.jpg` name | 504 | 0 | 0 |
| **total** | **61,319** | 60,813 | **0** |

- Row count = 61,319 and every file has a decoded status (`decode_ok` true for all; trimming after the last
  `FF D9` plus in-memory decode is enough, no file needs repair). 2 JPEGs (cam 595, 26 Aug 15:30/15:40) have no trailer.
- **All 504 PNGs are blank white 400x266 placeholders** (gray std 0.0), not just "some". They occur in every
  camera (max 10 per camera) and come in network-wide bursts around 07:25-08:40 each day (e.g. 111 on 26 Aug
  07:40-07:45), so they are a feed/gateway event, not a camera fault.
- Frame sizes: 352x288 JPEG 60,174; 348x261 JPEG 608 (camera 395 only, legitimate); 400x266 PNG 504;
  246x205 JPEG 33 (cameras 1804 and 432: SMPTE colour-bar "no signal" test pattern, see section 4).
- Filename parsing uses the last two underscore tokens; no unparsable names.

## 2. Slot rule and gaps (A2)

Observed capture pattern: the network is swept every 5 minutes in ~80 s batches (~180 batches/day, ~50 cameras
each), and each camera is captured every ~10 min (540-660 s) with a fixed phase. There are therefore no
network-wide 10-minute "rounds" to cluster (clustering at the 5-min batch level would flag every camera half of
the time). The rule used instead, per camera (documented in `pipeline/ingest.py`):

- gap g seconds between consecutive files of one camera on one day hides `max(0, floor((g+300)/600) - 1)` slots
  (a capture up to 14 min after the previous one is not a gap; 15 min = 1 missing slot, 25 min = 2, ...);
- leading/trailing slots are measured against the camera's median first/last capture time over the 7 days.
- missing slots get an interpolated timestamp; `slots.parquet` has one row per expected slot (63,357 = 61,319 files + 2,038 missing).

| date | expected | missing | missing % |
|---|---|---|---|
| 2026-08-25 | 9053 | 116 | 1.3 |
| 2026-08-26 | 9063 | 110 | 1.2 |
| **2026-08-27** | 8955 | **1517** | **16.9** |
| 2026-08-28 | 9056 | 41 | 0.5 |
| 2026-08-29 | 9109 | 145 | 1.6 |
| 2026-08-30 | 9062 | 60 | 0.7 |
| 2026-08-31 | 9059 | 49 | 0.5 |

| hour | expected | missing | % | | hour | expected | missing | % |
|---|---|---|---|---|---|---|---|---|
| 6 | 4072 | 586 | 14.4 | | 14 | 4206 | 19 | 0.5 |
| 7 | 4241 | 642 | 15.1 | | 15 | 4209 | 27 | 0.6 |
| 8 | 4205 | 502 | 11.9 | | 16 | 4207 | 31 | 0.7 |
| 9 | 4206 | 21 | 0.5 | | 17 | 4216 | 32 | 0.8 |
| 10 | 4205 | 23 | 0.5 | | 18 | 4203 | 30 | 0.7 |
| 11 | 4212 | 35 | 0.8 | | 19 | 4208 | 23 | 0.5 |
| 12 | 4206 | 31 | 0.7 | | 20 | 4205 | 13 | 0.3 |
| 13 | 4202 | 23 | 0.5 | | 21 | 354 | 0 | 0.0 |

**27 Aug outage confirmed**: on 27 Aug, 96.4% / 85.5% / 81.0% of expected slots are missing in hours 06 / 07 / 08
and 0.5% from 09h on. Files per 30 min on that morning: 9, 9, 76, 11, 9 (06:00-08:30) vs 105 at 08:30 and ~299 from
09:00 (normal ~300); the few files present before 08:30 are almost all blank PNG placeholders (74 of 76 at
07:00-07:30). Excluding this window only 564 of 61,664 slots (0.9%) are missing.

Per camera: missing share 0.8%-5.0% (median 3.2%); excluding 27 Aug the worst camera is 36 with 17 missing slots.
Worst cameras overall: 36 (5.0%), 1076 (4.7%), 1195 (4.4%), 1078 (4.3%), 595 (4.1%). The ~3% floor on every camera is the shared outage.

## 3. Quality metrics and thresholds (A3)

Per frame (decoded from memory): gray std, mean/p01/p50/p99 brightness, Laplacian variance, % pixels >= 250
(whole frame and lower 60%), run of constant bottom rows, % "decoder green-fill" pixels (0,~135,0), % pure
saturated-primary pixels, dHash/pHash hamming distance and full-resolution mean absolute difference vs the
previous frame of the same camera. `quality.py --gate-only` re-applies thresholds without re-reading images.

| status | rule (first match wins) | threshold and evidence |
|---|---|---|
| corrupt | decode failed | 0 files |
| blank | gray std < 6, or pure-primary share > 0.30 | std: the 504 white PNGs are exactly 0.0 and every other frame >= 17.8, so 6 is safe. Pure-primary: colour-bar test pattern = 0.478 (33 frames), highest real frame 0.074 (red bus) |
| corrupt | green-fill share > 0.02, or constant bottom rows > 30% | truncated JPEG decodes with (0,135,0) fill: 17 frames (cams 500 x13, 630 x2, 32, 913), 2.3%-91%; real frames 0%. Even 2% shows a smeared region |
| frozen | mean abs diff to prev < 0.35 and dHash dist <= 2 | 599 frames at exactly 0.0, next lowest in the week is 2.4 (nothing in 0.35-2.2). 550 are labelled frozen (the rest are blank placeholders/colour bars caught first) |
| dark | gray mean < 35 **and** p99 < 90 | night is not unusable: the darkest frames (cam 1028 at 19-20h, mean 29-35) still show headlights and vehicles. Lowest p99 in the week is 117, so 0 frames qualify |
| glare | saturated share (>=250) of the lower 60% > 40% | max in the week is 23% and is a white bus filling the view, not glare. 0 frames. A whole-frame mean > 200 rule was tried and dropped (cam 170 bright haze, vehicles clear) |
| blur | Laplacian variance < 25 | p1 = 97; only ~25 frames < 45, nearly all night lens fog on cam 370 and rain haze on 126/529. < 25: no vehicle discernible; 25-45: hazy but a vehicle is visible (kept) |

### Status distribution (63,357 expected slots)

| status | slots | % |
|---|---|---|
| ok | 60,213 | 95.04 |
| missing | 2,038 | 3.22 |
| frozen | 550 | 0.87 |
| blank | 537 (504 white PNG + 33 colour bars) | 0.85 |
| corrupt | 17 | 0.03 |
| blur | 2 | 0.00 |
| dark / glare | 0 / 0 | 0 |

Excluding the 27 Aug 06-08h window the network-wide ok rate is 97.5%. Frozen runs: 59 runs; longest are cam 206
(85 frames, 29 Aug 10:46 to 30 Aug 09:46), cam 150 (82 frames, 27 Aug 07:46 to 28 Aug 06:11), cams 938/939
(51/50 frames, 25 Aug 14:00 to 26 Aug 07:30), cam 395 (48 frames, 28 Aug 08:10-16:00).

### Per camera (`camera_quality.parquet`; ai_ready_pct = ok / expected slots)

Range 0.792-0.967, mean 0.950, median 0.959. The 0.96-0.97 plateau is capped by the shared 27 Aug outage.

Bottom 10:

| camera | expected | ok | ai_ready | main fail | missing | frozen | blank | corrupt | blur |
|---|---|---|---|---|---|---|---|---|---|
| 150 | 636 | 504 | 0.792 | frozen | 5 | 123 | 4 | 0 | 0 |
| 938 | 634 | 508 | 0.801 | frozen | 22 | 97 | 7 | 0 | 0 |
| 939 | 633 | 509 | 0.804 | frozen | 20 | 94 | 10 | 0 | 0 |
| 206 | 635 | 511 | 0.805 | frozen | 25 | 95 | 4 | 0 | 0 |
| 395 | 633 | 537 | 0.848 | frozen | 19 | 71 | 6 | 0 | 0 |
| 36 | 639 | 598 | 0.936 | missing | 32 | 4 | 5 | 0 | 0 |
| 500 | 631 | 593 | 0.940 | missing | 18 | 0 | 7 | 13 | 0 |
| 595 | 637 | 599 | 0.940 | missing | 26 | 6 | 6 | 0 | 0 |
| 1076 | 634 | 597 | 0.942 | missing | 30 | 3 | 4 | 0 | 0 |
| 1195 | 637 | 600 | 0.942 | missing | 28 | 5 | 4 | 0 | 0 |

Top 10 (best first): 599 (0.967), 250, 1589, 118, 18, 211, 177, 68, 1028, 112 (0.964-0.967; 608-613 ok frames each).
`main_fail_reason` is `frozen` for 5 cameras (150, 938, 939, 206, 395), `blank` for 2 (1804, 432: colour-bar
placeholders, 16-17 frames each plus white PNGs) and `missing` for the other 93 (there the largest non-ok
category is the shared 27 Aug outage, so `missing` is uninformative for them; the per-status counts are in
`camera_quality.parquet`).

## 4. Frames visually checked

About 75 views (~65 distinct frames) in montages built from the raw files; metrics in the label were read from
`frame_metrics.parquet`. Verdict = what the final gate does and whether I agree.

| frame (camera, day-hour:min) | metric | verdict |
|---|---|---|
| 1028 28-19:05, 25-19:45, 27-19:55, 25-20:15 | mean 29-34, p99 194-254 | ok: dark street but lit vehicles/headlights, traffic light visible. Kept ok |
| 1028 28-20:45 | mean 104, wet road, headlights | ok |
| 126 25-19:30 | mean 69, p99 120, hazy | ok (faint vehicles visible), lowest-contrast night case |
| 1103 27-20:50, 630 28-19:15, 332 29-19:35, 32 26-20:00 | night, p99 247-254 | ok |
| 32 26-10:55 | mean 76, std 22, full green frame | corrupt (was NOT caught by dark/blank rules; led to green-fill metric) |
| 370 30-19:45 (L19), 30-20:45 (L24) | lap 19, 24 | blur: no vehicle discernible, agree |
| 370 30-20:05 (L31), 30-20:55 (L41), 30-19:15 (L44), 29-20:45 (L30), 25-06:55 (L46) | lap 30-46 | ok, borderline: heavy fog/flare but a car/motorcycle visible; kept to avoid false rejects |
| 126 29-15:50 (L27), 529 30-16:05 (L29) | rain/haze | ok, borderline (cars faint but visible); would be rejected at a 30 cut |
| 126 25-17:10, 1071 26-15:30, 126 29-15:10 | lap 62-214 | ok |
| 546 28-13:40 (sat 26%), 27-11:05, 28-11:40, 28-13:50; 1368 28-13:40; 141 28-06:46, 30-07:46; 206 26-17:46; 1028 25-17:55 | whole-frame sat 10-26% | ok: bright sky/low sun, vehicles clear. Why glare uses the lower 60% only |
| 500 25-20:55 (road sat 23%), 233 31-17:05, 68 31-19:11, 603 25-11:15, 363 26-11:15, 913 25-17:00 | road sat 6-23% | ok: white bus/van close-ups, wet reflections, not glare |
| 170 26-17:46 | mean 201 | ok (clear vehicles): trial whole-frame-brightness glare rule falsely flagged it, rule dropped |
| 1804 27-07:05/07:35, 432 27-07:00/08:00 | pure-primary 0.48 | blank: SMPTE colour bars, no scene. Agree |
| 150 26-20:41, 938 25-14:50, 206 29-11:36, 939 25-14:55, 595 28-13:30 | mad 0.0 | frozen: pixel-identical to previous frame; scene is real but stale. Agree |
| 395 26-12:10 | mad 0.0 | frozen; the burned-in clock reads about 11:01 vs file time 12:10, independent confirmation |
| 1060 27-19:01 | mad 3.3 | ok (control just above the frozen cut) |
| 500 27-17:45, 28-06:15 | green 0.71, 0.43 | corrupt: half the frame green fill. Agree |
| 500 26-19:15 (0.06), 25-19:15 (0.06), 31-17:55 (0.08), 31-20:35 (0.13), 28-11:15 (0.22); 630 25-08:50 (0.02); 913 27-10:25 (0.37) | green 0.02-0.37 | corrupt: smeared/garbled regions with green strips. Agree, including the 2% case |
| 500 25-06:00 | no green, macroblocking | ok (known miss: heavy blocking without green fill not detected) |
| 228 29-20:31 (pure 0.07), 1188 28-19:35 (pure 0.02) | | ok: saturated red bus / yellow lights, correct |
| 395 25-06:10 | 348x261 | ok: smaller native resolution, genuine scene |
| 363 25-12:15, 251 29-12:21, 1060 29-06:31, 1071 27-20:47 | random ok | ok |

## 5. Pilot cameras

`config.PILOT_CAMERAS` (reason in code comments): 915 (far roundabout, clean), 500 (dense motorcycle
intersection, decode glitches), 126 (far straight road, haze), 370 (close view, night fog), 150 (frozen runs,
79% ai_ready), 1028 (night glare intersection), 1815 (very far elevated view), 1188 (west edge overpass,
sodium light), 603 (near, motorcycle-heavy central), 75 (near straight dense queue). Pilot ai_ready: 915 0.962,
500 0.940, 126 0.957, 370 0.960, 150 0.792, 1028 0.965, 1815 0.959, 1188 0.960, 603 0.953, 75 0.962.

## 6. Open issues

1. The gate is much milder than expected: 0 dark and 0 glare frames. The data seem to be auto-exposed/lit; real
   weakness is frozen cameras (5 cameras, 480 frames), the placeholders and the shared outage. Dark/glare/blur
   rules stay as safety nets but are untested on positives apart from the 2 blur frames.
2. Heavy macroblocking/smear without green fill (camera 500) is not detected; only green-fill cases are flagged.
   A blockiness metric could be added after seeing detector output on camera 500.
3. Hand check covered ~65 distinct frames, not the 200 mentioned in issue #3; 30 flagged-frame checks are done.
   A second reviewer should confirm the borderline blur frames (lap 25-30) and the 2% green cut.
4. Frozen detection compares with the previous file of the camera, including across nights (cam 206 stays frozen
   overnight); the first identical frame of a run is kept ok because it is a genuine frame.
5. Burned-in overlay clocks do not always match filenames (cam 150 shows about 1h earlier, cam 395 about 1h
   earlier while frozen); filename time is used throughout. Not investigated further.
6. Slot rule is per camera (no shared 10-min grid exists). The 15-minute gap tolerance is a judgement call
   from the interval histogram (most intervals 540-660 s, a few hundred 720-900 s); a few late captures of
   14-15 min could be mis-counted either way.
7. `ruff check pipeline tests` reports 12 pre-existing warnings in `pipeline/make_mocks.py` (not touched here).

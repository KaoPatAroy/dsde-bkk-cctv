# RQ0: Which CCTV frames can a computer trust?

**Status: FINAL.** The trust layer looks only at image quality. It does not use the vehicle detector, so later label results cannot change it.

**Question (PROPOSAL A4):** What share of frames per camera and hour is fit for automated vehicle analysis, and why do frames fail?

**Numbers recomputed on 12 Nov 2026** from `data/bronze/frame_quality.parquet` (62,813 slots, 100 cameras, 25-31 Aug 2026). They match `docs/reports/A2_A3_pilot_quality.md`. Raw images were only read, never changed.

![RQ0 figure](figures/rq0_trust.png)

*Left: usable-frame share for each of the 100 cameras. Right: usable share by hour of day (all 7 days pooled).*

## Follow-up: camera health (FINAL, `docs/reports/A3b_camera_health.md`)

- **Fix first: 5 cameras froze for long stretches** and hold 88% of all frozen photos: 150 and 206 (longest about
  14 h of observed daytime), 395 (8 h), 938 and 939 (7 h).
- **Camera clock settings:** of 56 cameras whose printed time could be read, 20 show a time more than 2 minutes away from the file-name time; 10 run about
  5½ minutes fast and 2 are a full hour off (likely a wrong time zone). We take the time in the file name as the reference time; a different time printed on the photo means the camera's own clock setting is wrong. These 20 are candidates for an operator to check.
- **No camera was detected turning or moving, and no two cameras show the same view** (118/120 and 603/604 look
  at the same junction from different angles). The move check only catches large moves.

**Rain and usable photos (A15, exploratory, plan fixed in issue #64):** within the same camera and hour of day,
the usable share in rain hours vs dry hours differs by a median of 0.0 pp (mean +0.4 pp, 95% CI −0.4 to +1.3;
97 cameras). No clear link between rain and unusable photos (association only; nearest gauge ~850 m away).
Report: `docs/reports/A9_context_validity.md`.

## Headline

- **95.9% of expected 10-minute slots are usable** (60,208 of 62,813).
- Per camera the range is **79.7% to 97.3%** (median 96.7%). 94 of 100 cameras are at 95% or higher. 5 cameras are below 90%, and for all 5 the main loss is frozen images.
- The lost slots are not spread evenly. **One network-wide outage on the morning of 27 Aug explains most missing slots.** Outside that window, 98.3% of slots are usable.
- The fail reasons are few and clear: missing slots, frozen images, blank placeholders, no-signal colour bars, broken files.

## What happened to the 62,813 slots

| Status | Slots | Share | Plain meaning |
|---|---|---|---|
| ok (usable) | 60,208 | 95.85% | Sent to the detector |
| missing | 1,494 | 2.38% | No file for an expected 10-min slot |
| frozen | 553 | 0.88% | Pixel-identical to the previous photo (stale image) |
| blank | 537 | 0.85% | 504 white placeholder PNGs + 33 colour-bar "no signal" frames |
| corrupt | 19 | 0.03% | 17 half-decoded frames with green fill + 2 JPEGs cut off |
| blur | 2 | 0.00% | Fog or haze, no vehicle visible |
| dark | 0 | 0 | Rule never fired |
| glare | 0 | 0 | Rule never fired |

**Dark/glare never triggered: night frames remained usable for detection.** The darkest usable frames (mean brightness 29, one camera at night) still show headlights and vehicles. 99.1% of slots in hours 19 to 21 are usable. This is a finding about this dataset (the cameras seem to auto-expose), not a general statement about CCTV. "Usable" means "worth sending to the detector". It does not mean the detector counts correctly at night. That is RQ1.

## Failure types, one by one

**1. The 27 Aug morning outage (missing slots).**
- 1,454 of 8,892 slots on 27 Aug are missing (16.4% of that day).
- In hours 06, 07 and 08 on that day, 96.2%, 85.5% and 81.0% of slots are missing. From 09:00 on, about 0%.
- The 06:00-08:59 window holds 1,453 of the 1,494 missing slots (97.3%). Outside it, only 41 of 61,141 slots (0.07%) are missing.
- All 100 cameras are affected together, so this is a shared feed event, not 100 broken cameras.
- Do not read a missing slot as zero traffic. It is unknown.

**2. Blank placeholders (all 504 PNG-as-.jpg files).**
- 504 files have a `.jpg` name but are really PNG. **All 504 are blank white** images (400x266 pixels, every pixel the same).
- They occur only in hours 07 (408) and 08 (96), in every one of the 100 cameras (at most 10 per camera). 71 of them fall inside the 27 Aug outage window.
- Pattern: network-wide bursts in the early morning, so a gateway problem, not a camera fault.

**3. Colour-bar "no signal" frames.** 33 frames from two cameras (432: 17, 1804: 16) show the standard coloured test bars instead of a street.

**4. Frozen runs.**
- 553 frames in 60 runs, on only 20 cameras.
- 11 runs of 10 frames or more hold 451 of the 553 frames. So a few long freezes matter most.
- Longest runs: camera 206 (85 frames, 29 Aug 10:46 to 30 Aug 09:46), camera 150 (83 frames, 27 Aug 07:36 to 28 Aug 06:11), camera 395 (49 frames, 28 Aug 08:00 to 16:00), cameras 938 and 939 (45 and 44 frames, 25 Aug 14:00 to 26 Aug 06:15).
- The first frame of a freeze is kept (it was a real photo). Only the repeats are removed.

**5. Corrupt files.** 19 frames. 17 show a green smear from a half-decoded video frame (camera 500: 13, camera 630: 2, cameras 32 and 913: 1 each). 2 JPEGs of camera 595 are cut off.

**6. Everything else.** 2 blur frames. 0 dark. 0 glare.

## Per-camera trust distribution

| Measure | Value |
|---|---|
| Cameras | 100 |
| Mean / median usable share | 95.9% / 96.7% |
| Lowest / highest | 79.7% / 97.3% |
| 10th to 90th percentile | 95.9% to 97.1% |
| At 96% or higher | 86 cameras |
| Below 95% | 6 cameras |
| Below 90% | 5 cameras |
| Below 80% | 1 camera |
| Median if the 27 Aug outage window is ignored | 99.2% (lowest 82.1%) |

The plateau near 97% exists because every camera lost the same outage slots.

### Worst 5 cameras

| Rank | Camera | Name (from the camera list) | Usable share | Slots usable / expected | Main reason |
|---|---|---|---|---|---|
| 1 | 150 | Footbridge near Samsenwittayalai School, Rama 6 Rd | 79.7% | 503 / 631 | Frozen (124 frames) |
| 2 | 938 | "connect BMAcctv" (no street name in source) | 80.6% | 507 / 629 | Frozen (98) |
| 3 | 939 | "connect BMAcctv" (no street name in source) | 80.8% | 508 / 629 | Frozen (95) |
| 4 | 206 | Footbridge near Soi Narathiwas 20, Narathiwas Rd | 81.6% | 511 / 626 | Frozen (95) |
| 5 | 395 | Sao Chingcha Intersection | 85.2% | 536 / 629 | Frozen (72) |

Cameras 938 and 939 freeze at the same time (25 Aug 14:00 to 26 Aug 06:15), which hints at a shared upstream cause.

### Best and worst hours

| | Hour (Bangkok time) | Usable share |
|---|---|---|
| Worst | 07:00-07:59 | 76.7% |
| Next | 08:00-08:59 / 06:00-06:59 | 85.1% / 87.1% |
| Best | 09:00 and 16:00 | 99.3% each |
| All other hours 09-21 | | 98.2% to 99.3% |

Even if the 27 Aug window is removed, hour 07 stays the worst (89.8%) because the blank PNG bursts fall in hours 07-08. By day, 27 Aug is 81.3% and the other six days are 97.3% to 98.9%.

## Trust cards (example for two cameras)

A trust card is one small summary per camera: how much to trust it, why not, and when.

**Good example: camera 250** (Footbridge near Soi Phetchaburi 38, Phetchaburi Rd; view from Prompan Intersection toward Asok-Phetchaburi Intersection)

| | |
|---|---|
| AI-ready share | **97.3%** (612 of 629 slots), the best of 100 cameras |
| Lost slots | 15 missing (all in the 27 Aug outage), 2 blank placeholders |
| Frozen runs | none |
| Best hours | 09, 11, 12 (100% usable) |
| Worst hours | 07 (79.5%), 08 (88.1%), 06 (89.7%), all from the 27 Aug outage |
| Advice | The photos are fine to use; that says nothing about the AI's counts (RQ1). Ignore early-morning 27 Aug. |

**Worst example: camera 150** (Footbridge near Samsenwittayalai School, Rama 6 Rd; view from Ari Samphan Intersection toward Pradiphat Intersection)

| | |
|---|---|
| AI-ready share | **79.7%** (503 of 631 slots), the lowest of 100 cameras |
| Lost slots | 124 frozen, 4 blank placeholders, 0 missing (the camera kept sending files, but many were stale) |
| Frozen runs | 3 runs: 83 frames (27 Aug 07:36 to 28 Aug 06:11, so no usable frame on 27 Aug at all), 25 frames (31 Aug 17:01 to 21:01), 16 frames (26 Aug 19:51 to 27 Aug 07:16) |
| Best hours | 09, 11, 13 (85.7% usable) |
| Worst hours | 20 (57.1%), 21 (60.0%), 19 (69.0%) |
| Advice | Do not use for automated analysis on 27 Aug. Treat evening results with care. Candidate for a maintenance check. |

## Frame it as a practical benefit (PROPOSAL A10 row 5)

| Question | Answer |
|---|---|
| Insight in one line | "95.9% of slots are usable in this pilot, but the worst camera is only 79.7% usable, and the worst losses are frozen images that still look like normal photos." |
| Who could use it | BMA CCTV operations, the OTP TCAD team, vendors, and researchers who use BMA images (PROPOSAL A10.1 row 5). |
| Concrete next action | (1) Publish a trust card per camera. (2) Operators check the 5 worst cameras (150, 938, 939, 206, 395). (3) Propose a simple acceptance rule, for example "include a camera in automated analytics only if at least 90% of its slots are usable". The rule is a suggestion, not a standard. |
| Evidence needed before anyone acts | Operators confirm the freezes and blanks are real camera or feed faults and not artifacts of how the snapshots were collected. Repeat on another week. Check whether the 27 Aug outage and the 07-08h blank bursts are known gateway events. |

Supporting hint for the operator check: for camera 395 the clock burned into the image reads about one hour earlier than the file time while the image is frozen. That supports a real stale feed (`docs/reports/A2_A3_pilot_quality.md`, section 4).

## What this finding does and does not say

**Directly shown by the data (PROPOSAL A10.4):** which frames are usable and why, per camera and per hour, for these 100 cameras in this week.

**Only suggested:** that the failure pattern repeats in other weeks, or that cameras outside this set behave the same. That the 07-08h blank bursts come from the collection gateway (the pattern points that way, we cannot see the gateway).

**Not claimed:** anything about traffic flow, vehicles per hour, speed or crash risk. This is image quality only.

## Known weaknesses of the gate

- Thresholds were checked on about 65 distinct frames looked at by eye, not the 200 originally planned. A second reviewer should confirm the borderline blur frames and the green-fill rule.
- Heavy block-pattern damage without green fill (seen on camera 500) is not detected. That camera may have some unflagged bad frames.
- Burned-in clocks in a few cameras do not match file names. File name time is used everywhere.
- The slot rule is per camera, because no shared 10-minute grid exists. A single lost frame during a 5-minute phase shift cannot be told apart from a normal shift.

## Reproduce

```
python -m uv run python -m pipeline.ingest
python -m uv run python -m pipeline.quality
```

Then read `data/bronze/frame_quality.parquet` (one row per slot, column `status`) and `data/bronze/camera_quality.parquet` (one row per camera). Counts above were recomputed directly from those two files.

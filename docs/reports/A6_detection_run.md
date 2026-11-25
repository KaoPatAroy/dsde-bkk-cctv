# A6 (part 1): YOLO detection run and per-frame counts

> **Status 25 Nov 2026:** written before the labels. The scoring is done: `docs/reports/A6_eval_detector.md` (no detector passed).

**Accuracy is NOT measured here.** There were no human labels yet when this was written (issue #5). Everything below is counts,
confidences, speed and eyeballed overlays. Higher counts are not "better". Scoring each config against labels
is the evaluation half of issue #6 and was still open.

Inputs: `data/bronze/frame_quality.parquet` regenerated from the 61,319 files; the detector only sees frames with
status `ok` (60,208 frames, 100 cameras). Outputs (gitignored): `data/silver/detections.parquet`,
`data/silver/frame_counts.parquet`, `data/silver/detections_cmp/<model>_<imgsz>_pilot.parquet`.
COCO classes kept: person, bicycle, car, motorcycle, bus, truck. Detections stored at conf floor 0.10.
Frames are decoded with `pipeline.ingest.decode_bytes`; raw images were only read.

## 1. Config comparison (10 PILOT_CAMERAS, 5,951 ok frames)

Counts are detections with conf >= 0.25. Speed = model inference only (img/s, RTX 4060 Ti, fp16, batch 32;
decode runs in a thread pool and is excluded; single runs, +-15 % noise from other jobs on the machine).
Moto share = motorcycle / (car + motorcycle + bus + truck).

| config | car | motorcycle | bus | truck | person | bicycle | moto share | img/s |
|---|---|---|---|---|---|---|---|---|
| yolo11s 640 | 21,949 | 3,838 | 1,013 | 5,446 | 7,911 | 184 | 0.119 | 79.6 |
| yolo11s 960 | 21,521 | 2,744 | 1,014 | 8,547 | 7,157 | 160 | 0.081 | 64.0 |
| yolo11s 1280 | 14,629 | 1,525 | 924 | 11,540 | 4,598 | 101 | 0.053 | 36.8 |
| yolo11m 640 | 23,151 | 5,090 | 1,233 | 5,455 | 8,696 | 332 | 0.146 | 80.2 |
| yolo11m 960 | 23,122 | 4,310 | 1,626 | 8,355 | 7,406 | 191 | 0.115 | 48.1 |
| yolo11m 1280 | 16,389 | 2,479 | 2,017 | 11,944 | 3,932 | 107 | 0.076 | 31.1 |
| yolo26s 640 | 24,140 | 5,398 | 831 | 3,838 | 9,040 | 127 | 0.158 | 94.3 |
| yolo26s 960 | 24,595 | 4,343 | 890 | 5,557 | 8,313 | 124 | 0.123 | 64.1 |
| **yolo26m 640** | 25,857 | 5,214 | 1,079 | 5,349 | 10,862 | 222 | 0.139 | 76.5 |
| yolo26m 960 | 26,200 | 4,883 | 1,325 | 6,128 | 10,108 | 152 | 0.127 | 47.2 |

Mean conf of kept detections is 0.46-0.60 for every class and config (motorcycle 0.46-0.49), so confidence does
not separate the configs.

Not a full grid: yolo26 was never run at 1280 (8 s/m configs at 640 and 960, 2 yolo11 models at three sizes = 10 runs).
The "larger is worse for motorcycles" pattern is established for yolo11 (s: 3,838 -> 2,744 -> 1,525; m: 5,090 -> 4,310
-> 2,479 for 640/960/1280). For yolo26 only 960 was tested: motorcycles fall 6 % for m (5,214 -> 4,883) and 20 % for s
(5,398 -> 4,343). Upscaling beyond 640 moves detections from motorcycle/car to truck, and at 1280 whole objects disappear
(yolo11 person and car counts fall by roughly a third). The truck count explodes with image size, which is almost
certainly car -> truck relabelling of SUVs/pickups at larger apparent size, not more trucks.

## 2. Visual inspection (12 pilot frames, 2 config pairs, boxes at conf >= 0.25)

Overlays are in `data/cache/overlays/` (gitignored): `s640_vs_s1280/` compares yolo11s 640 vs 1280,
the top level compares yolo26s 640 vs yolo26m 640. Frames were picked by camera and daylight/night, not by result.

| frame | verdict |
|---|---|
| cam 603 30 Aug 16:35 (rain, motorcycles) | yolo11s 640 finds 5 motorcycles (a few partly hidden ones missed). 1280 finds 2, merging a clear one into a big box. 640 wins. |
| cam 603 29 Aug 19:50 (night) | yolo11s 640 finds 2 motorcycles. 1280 finds none (cars only), though motorcycles are visible. |
| cam 500 28 Aug 13:35 (daylight) | 640 finds the clear motorcycle; the SUV is labelled `truck`. 1280 misses that motorcycle and labels 4 cars as trucks. |
| cam 500 26 Aug 20:55 (night, dense motorcycle queue) | yolo26s finds 2 persons, yolo26m finds nothing; the dense stationary queue of motorcycles is missed by both. |
| cam 1815 27 Aug 10:10 (far view) | 640 finds ~4 vehicles of ~15 visible, 1280 finds none. Small far vehicles are the weak spot. |
| cam 1815 25 Aug 19:35 (night, far) | both configs find almost nothing (1 person, 0 vehicles) in a busy road. |
| cam 370 25 Aug 19:15 (night fog) | yolo26m finds 1 car, yolo26s none; large car on the right edge missed by both. |
| cam 1188 30 Aug 20:15 (night, sodium light) | yolo26m finds the 2 cars on the left; yolo26s finds none; lorries on the far carriageway missed by both. |
| cam 1028 26 Aug 19:20 (night glare) | a red vehicle fills the foreground and headlights wash out the road; yolo11s 640 puts a full-frame `car` box (conf 0.40), yolo26s/26m and yolo11s 1280 find nothing. |
| cam 126 25 Aug 13:10 (rain haze) | both find the cars; yolo26m labels one SUV `truck`. A motorcyclist at the bottom edge is not detected by either. |
| cam 915 29 Aug 13:25 (wide) | both find ~4 cars; yolo26m also finds a truck and a bus, and misses the dozen motorcycles in the lower left (too small/blurred). |
| cam 75 31 Aug 11:55 (queueing, near) | both good on cars and motorcycles; riders are detected as `person` as well, as expected, so `person` is mostly riders, not pedestrians. |

## 3. Chosen default: yolo26m at imgsz 640

Why: 640 beats 960/1280 on every frame where it matters (motorcycles, night) and is also the fastest;
upscaling a 352x288 frame past 640 does not help this model. Among 640 models the s and m variants find similar
objects by day, but yolo26m recovered night vehicles (cam 1188, cam 370) that yolo26s missed, and it costs only
about 20 % throughput. yolo26 and yolo11 are close in counts; yolo26 found slightly more motorcycles at the same
size, the visual evidence does not separate them strongly. Provisional: this is a judgement from ~12 overlays and
counts, to be replaced by the label-based score. All 10 pilot configs are kept as separate parquets for that.

## 4. Full run (yolo26m, 640, all 60,208 ok frames, 100 cameras)

- 824,664 stored detections at conf >= 0.10 (car 456,402, person 173,287, motorcycle 86,980, truck 77,516,
  bus 24,293, bicycle 6,186).
- Time: 621 s wall (10.3 min), 112 img/s inference-only, ~97 img/s end-to-end including decode. Resumable in
  1,024-frame chunks.
- Per-frame counts (`pipeline/frame_counts.py`, constant `COUNT_CONF = 0.25`, provisional until tuned on labels):

| class | detections at conf >= 0.25 | mean conf |
|---|---|---|
| car | 322,384 | 0.60 |
| person | 88,984 | 0.46 |
| truck | 50,040 | 0.49 |
| motorcycle | 47,372 | 0.44 |
| bus | 16,650 | 0.58 |
| bicycle | 1,791 | 0.38 |

Vehicles (car + motorcycle + bus + truck) = 436,446. 3,487 of 60,208 frames (5.8 %) have zero detected vehicles.

### Motorcycle share among detected vehicles (pre-registered day = 07:00-17:59, hours 7-17 inclusive; night = hours 19-21)

| slice | frames | vehicles | motorcycles | pooled share | median of per-camera shares |
|---|---|---|---|---|---|
| all ok frames | 60,208 | 436,446 | 47,372 | 0.109 | n/a |
| day 07:00-17:59 (hours 7-17) | 43,969 | 353,041 | 40,924 | 0.116 | 0.091 |
| night 19:00-21:xx (hours 19-21) | 8,654 | 36,682 | 1,915 | 0.052 | 0.018 |

Window notes: hour 21 holds only 351 ok frames (the 21:0x slot), so "night" is effectively 19-20h (8,303 frames) plus that
slot. 536 of the ok frames are 348x261 (camera 395 only); the rest are 352x288. No frame failed to decode (0 excluded);
the run now records decode failures and `frame_counts` excludes them instead of counting zeros.

The drop at night is real in the output but cannot be interpreted yet: the overlays show that night motorcycles
(small, dark, headlight-only) are the class the detector misses most, so this is partly a detection artefact.
Camera is the unit of analysis, so the per-camera median is the number to quote, not the pooled share.
The motorcycle share is far below what a Bangkok observer expects, which is consistent with under-detection of
motorcycles (dense stationary queues, small far motorcycles). It is "share of detected vehicles", not a traffic mix.

### Vehicles per frame, per camera (conf >= 0.25, median over ok frames)

| top 5 | median | bottom 5 | median |
|---|---|---|---|
| cam 112 | 17 | cam 170 | 1 |
| cam 277 | 16 | cam 206 | 1 |
| cam 11 | 16 | cam 127 | 2 |
| cam 124 | 14 | cam 1063 | 2 |
| cam 68 | 14 | cam 1362 | 2 |

No camera has a median of 0. Low-count cameras were not individually inspected (cam 170 is the bright-haze camera
mentioned in the A3 report), so low counts may be far/empty views or misses.

## 5. Observed failure modes (from section 2)

1. Small / far vehicles (cam 1815, 915, 126): most are missed at any size tested.
2. Night: dense or dark motorcycle clusters and unlit vehicles are missed (cam 500, 1815, 603 at 1280).
3. Car vs truck confusion: SUVs/pickups often `truck` (cam 500, 126), growing with image size; treat the truck
   class as unreliable until labels exist.
4. Glare / foreground occluder produces a spurious full-frame `car` box (cam 1028 with yolo26s at conf 0.40).
5. `person` includes motorcycle riders; do not read it as pedestrians.
6. Dense stationary motorcycle queues are not resolved (cam 500, 915).

## Reproduce

```
python -m uv run --frozen python -m pipeline.ingest && python -m uv run --frozen python -m pipeline.quality          # bronze
python -m uv run --frozen python -m pipeline.detect --pilot --model yolo26m --imgsz 640     # one pilot config
python -m uv run --frozen python -m pipeline.detect                                          # chosen default, all ok frames
python -m uv run --frozen python -m pipeline.frame_counts
```

Weights download to `data/cache/models/` (gitignored). Not done and left for the eval step: label-based
precision/recall per class and lighting, conf threshold choice, tiling for small motorcycles.

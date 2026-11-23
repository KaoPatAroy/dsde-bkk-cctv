# A12 (exploratory): is resolution the motorcycle bottleneck?

> **Updated 24 Nov 2026:** the second labeller's 20 shared frames are now in, so on those frames the human
> reference is the mean of both people (the rule fixed in advance). All numbers below were re-run; no verdict changed.

Issue #49. Question: the pre-registered check (`docs/findings/RQ1_detector_validity.md`) found that no detector measures motorcycles. Is the cause the low image resolution (352x288) or the detector itself?

**Status: exploratory.** These five configs were added after the human labels had been seen, so this is not pre-registered in the strict sense. The config list, the evaluation and the pass rule were written into issue #49 before any of these configs was run on the labels, and nothing was added or changed afterwards. All five configs are reported, passes and failures alike.

## Answer in one paragraph

**No config passes for motorcycles, under either reading.** Upscaling (naive x2 with a bigger model, or learned 4x super-resolution) gave no improvement: calibrated motorcycle share bias is -9 to -11 pp, no better than the -2 to -6 pp of the 640 px configs, and the detector finds fewer motorcycles at conf >= 0.10 after naive upscaling (yolo26m 825 at 640 px against 570 at x2/1280; yolo26x 1091 against 949). With only 24 test frames, "no improvement" is all this supports. The open-vocabulary detectors did not fix it either. OWLv2 came closest: after calibration its motorcycle share bias on TEST day frames is -1.3 pp (inside the 5 pp limit) but its count error is 35 % (limit 30 %), so it still fails. By the interpretation fixed in advance, "none passes" means neither upscaling nor open-vocabulary detectors fix the problem, which strengthens the RQ1 finding. **The null is partly floor-limited.** In the calibrated reading the fitted motorcycle threshold sits at the 0.10 floor for 8 of the 11 configs (all except rtdetr-l-640 at 0.30, rtdetr-x-640 at 0.25 and owlv2-base at 0.20). The floor (conf 0.10) was fixed by the plan, so a motorcycle that these detectors score below 0.10 cannot be recovered here; "nothing passes" means nothing passes at or above that floor. The calibrated car class passes for yolo26m-640, rtdetr-x-640 (as in the A6c table) and owlv2-base.

## What was run

All runs use the 600 eval frames only, conf floor 0.10, boxes mapped back to original frame pixels, same schema as the earlier candidates (`data/silver/eval_candidates/<id>.parquet`). Code: `pipeline/detect_resolution.py` (`python -m uv run python -m pipeline.detect_resolution --config <id>`).

| id | What | Weights (official source) |
|---|---|---|
| yolo26m-up2-1280 | Lanczos x2 upscale, yolo26m at imgsz 1280 | yolo26m (same file as the baseline) |
| yolo26x-up2-1280 | same with yolo26x | yolo26x |
| yolo26m-sr4 | Real-ESRGAN x4plus super-resolution (fp16, loaded with `spandrel`), then yolo26m at 1280 | RealESRGAN_x4plus.pth from the xinntao/Real-ESRGAN release v0.1.0 |
| yoloworld-l | YOLO-World v2 large, prompts car, motorcycle, bus, truck, person, bicycle | yolov8l-worldv2.pt (ultralytics assets) |
| owlv2-base | OWLv2, same prompts, fp16 | google/owlv2-base-patch16-ensemble (Hugging Face) |

Implementation notes: OWLv2 pads the frame to a square, so boxes are scaled with a square target size and then equal original pixels (checked on a few frames). OWLv2 returns many overlapping boxes, so class-wise NMS at IoU 0.5 (the same value the tiling merge already uses) is applied before saving; YOLO-World already applies its own NMS. Boxes from OWLv2 are clipped to the frame (it regresses a few pixels outside). The Real-ESRGAN weights file is pickle-based, so it is downloaded with a 60 s timeout to a temporary file, checked against a pinned SHA256 (4fa0d389...82f1, the hash of the file as downloaded from the official v0.1.0 release) and only then renamed into place. `spandrel`, `transformers` and ultralytics' CLIP (needed by YOLO-World) are in the optional dependency group `openvocab`: run `python -m uv sync --group openvocab` before running these configs. CI and the tests do not need it (optional imports happen inside the loaders; tests use fake models).

## Evaluation (identical to issue #6, no new knobs)

Reference: the 100 human frames (Kao; mean of both labellers on the 20 shared frames), 50/50 TUNE/TEST split from `split_manifest`. Two readings:

1. **Uncalibrated** (`analysis.eval_detector`): one confidence threshold chosen on TUNE day frames with the existing objective; verdict on the 24 TEST day frames.
2. **Calibrated** (`analysis.calibrate_detector`): variant (`plain` or `truck_as_car`), per-class threshold and per-class scale fitted on TUNE day frames only; verdict on the 24 TEST day frames.

Pass rule (unchanged): a vehicle class passes if, on TEST day frames, |share bias| <= 5 pp and count MAE <= 30 %. "Bias pp" is detector share minus human share of that class (negative = the detector under-counts it).

### The five new configs

Uncalibrated reading (TEST day frames):

| config | threshold (tuned) | motorcycle: bias pp / MAE % | car: bias pp / MAE % | classes that pass |
|---|---|---|---|---|
| yolo26m-up2-1280 | 0.90 | n/a / 100 | n/a / 100 | none |
| yolo26x-up2-1280 | 0.85 | -36.4 / 100 | 37.8 / 88 | none |
| yolo26m-sr4 | 0.70 | -31.9 / 97 | 31.8 / 65 | none |
| yoloworld-l | 0.90 | n/a / 100 | n/a / 100 | none |
| owlv2-base | 0.85 | n/a / 100 | n/a / 100 | none |

Calibrated reading (TEST day frames):

| config | variant | motorcycle: bias pp / MAE % | car: bias pp / MAE % | classes that pass |
|---|---|---|---|---|
| yolo26m-up2-1280 | truck_as_car | -8.7 / 91 | 10.1 / 31 | none |
| yolo26x-up2-1280 | plain | -10.6 / 71 | 10.4 / 30 | none |
| yolo26m-sr4 | plain | -11.4 / 77 | 8.8 / 32 | none |
| yoloworld-l | truck_as_car | -7.3 / 68 | 4.5 / 35 | none |
| owlv2-base | plain | -1.3 / 35 | 0.1 / 22 | car |

**The uncalibrated "n/a" rows (yolo26m-up2-1280, yoloworld-l, owlv2-base) are an artifact of the fixed threshold grid (0.10 to 0.90), not a model result.** The tuner picked 0.85 to 0.90 for them, where almost nothing survives (OWLv2's highest score on the 600 frames is 0.867 and its median motorcycle score is 0.23; YOLO-World's motorcycle median is 0.28), because OWLv2 and YOLO-World scores are not calibrated like YOLO's. These rows say nothing about how good those models are; the calibrated reading, which fits a threshold per class, is the informative one for them. The fixed procedure was applied unchanged and not corrected after the fact.

### The six earlier configs, for comparison

Uncalibrated:

| config | threshold (tuned) | motorcycle: bias pp / MAE % | car: bias pp / MAE % | classes that pass |
|---|---|---|---|---|
| yolo26m-640 | 0.80 | -36.4 / 100 | 24.7 / 89 | none |
| yolo26m-tile2x2 | 0.80 | -36.4 / 100 | 16.4 / 87 | none |
| yolo26x-640 | 0.60 | -27.5 / 91 | 16.2 / 54 | none |
| rtdetr-l-640 | 0.55 | -17.0 / 65 | 10.4 / 32 | none |
| rtdetr-x-640 | 0.55 | -23.2 / 79 | 12.8 / 36 | none |
| yolo26m-visdrone-640 | 0.70 | -32.6 / 96 | 27.5 / 50 | none |

Calibrated (matches the A6c table):

| config | variant | motorcycle: bias pp / MAE % | car: bias pp / MAE % | classes that pass |
|---|---|---|---|---|
| yolo26m-640 | truck_as_car | -2.1 / 75 | 0.8 / 30 | car |
| yolo26m-tile2x2 | plain | -6.2 / 50 | 4.0 / 33 | none |
| yolo26x-640 | truck_as_car | -5.0 / 64 | 4.1 / 31 | none |
| rtdetr-l-640 | plain | -5.5 / 48 | 4.3 / 35 | none |
| rtdetr-x-640 | truck_as_car | -3.9 / 53 | 2.7 / 23 | car |
| yolo26m-visdrone-640 | truck_as_car | -1.6 / 47 | 0.5 / 31 | none |

### Secondary, report only

| config | night motorcycle bias pp / MAE %, uncalibrated | night, calibrated |
|---|---|---|
| yolo26m-up2-1280 | n/a / 100 | -16.2 / 79 |
| yolo26x-up2-1280 | -26.5 / 100 | -21.9 / 88 |
| yolo26m-sr4 | -26.5 / 100 | -13.6 / 57 |
| yoloworld-l | n/a / 100 | -14.4 / 61 |
| owlv2-base | n/a / 100 | -9.3 / 41 |
| yolo26m-640 | -26.5 / 100 | -4.3 / 60 |
| yolo26m-tile2x2 | -26.5 / 100 | -13.8 / 75 |
| yolo26x-640 | -26.5 / 100 | -7.0 / 62 |
| rtdetr-l-640 | -20.1 / 87 | -9.3 / 69 |
| rtdetr-x-640 | -23.6 / 93 | -9.2 / 65 |
| yolo26m-visdrone-640 | -26.5 / 100 | -1.6 / 75 |

Night results use 8 TEST frames. The motorcycle box-recall column was dropped: it was measured at the uncalibrated threshold (0.55 to 0.90), which makes it zero or near zero by construction; the numbers remain in `model_eval_full.json` (`box`) for anyone who wants them.

### Timings (600 frames, RTX 4060 Ti 8 GB, batch 32)

The five new configs come from this run; the six earlier ones are copied from `timing.json` of their own earlier runs and are only roughly comparable.

| config | images/s | inference s (600 frames) | detections (conf>=0.10) | motorcycles at conf>=0.25 |
|---|---|---|---|---|
| yolo26m-up2-1280 | 12.8 | 46.7 | 6880 | 247 |
| yolo26x-up2-1280 | 1.5 | 412.7 | 10786 | 514 |
| yolo26m-sr4 | 1.5 | 395.0 | 8393 | 465 |
| yoloworld-l | 55.0 | 10.9 | 5836 | 469 |
| owlv2-base | 8.6 | 70.1 | 33217 | 2062 |

Earlier configs:

| config | images/s | inference s (600 frames) | detections (conf>=0.10) | motorcycles at conf>=0.25 |
|---|---|---|---|---|
| yolo26m-640 | 47.2 | 12.7 | 8070 | 476 |
| yolo26m-tile2x2 | 16.9 | 35.4 | 10491 | 537 |
| yolo26x-640 | 44.1 | 13.6 | 9088 | 694 |
| rtdetr-l-640 | 53.8 | 11.2 | 63557 | 2427 |
| rtdetr-x-640 | 42.3 | 14.2 | 67553 | 2226 |
| yolo26m-visdrone-640 | 37.5 | 16.0 | 17696 | 1143 |

yolo26x at 1280 and the Real-ESRGAN path both run near 1.5 images/s, mostly because the 8 GB of video memory is nearly full at batch 32; a full 60k-frame run would take around 11 hours for either. A full run was not started because no config passes.

## Interpretation (fixed in advance)

- If an upscaling config passes and the plain one does not: "resolution is the bottleneck". **Not the case: no upscaling config passes.**
- If none passes: "neither upscaling nor open-vocabulary detectors fix it", which strengthens the RQ1 finding. **This is the outcome.**

## Caveats

- Exploratory: the configs were chosen after the labels were seen; this is a hypothesis check, not a pre-registered test.
- Only 24 TEST day frames, mostly one labeller; a single frame changes the MAE noticeably. OWLv2 at 35 % MAE is a near miss that this sample size cannot separate from a pass or from a clear fail.
- The same TEST frames have now been used to compare 11 configs; a lone pass would have needed confirmation on new labels.
- The tune objective and threshold grid were built for yolo26m-style scores and were not changed (fixed rule), which disadvantages models with lower score ranges in the uncalibrated reading.
- Resolution here means test-time upscaling of 352x288 frames; it adds no information, and the result says nothing about genuinely higher-resolution cameras.
- Counts are shares of visible detected vehicles in usable frames, not traffic flow.

## Files and exact commands

All A12 outputs go to `data/gold/eval_a12/`, never to the official `data/gold/eval/` (whose `model_eval.json` and `calibration.json` are the official A6/A6c results). Both CLIs still default to the official folder, so always pass the flags below for A12.

```
python -m uv sync --group openvocab
python -m uv run python -m pipeline.detect_resolution --config <id>   # each of the 5 ids
CF="yolo26m-640 yolo26m-tile2x2 yolo26x-640 rtdetr-l-640 rtdetr-x-640 yolo26m-visdrone-640 yolo26m-up2-1280 yolo26x-up2-1280 yolo26m-sr4 yoloworld-l owlv2-base"
python -m uv run python -m analysis.eval_detector --configs $CF --out data/gold/eval_a12/uncalibrated --report data/gold/eval_a12/uncalibrated_report.md
python -m uv run python -m analysis.calibrate_detector --configs $CF --out data/gold/eval_a12/calibration.json --report data/gold/eval_a12/calibration_report.md
```

- `data/gold/eval_a12/uncalibrated/model_eval_full.json` and `data/gold/eval_a12/uncalibrated_report.md`: eval_detector over the 11 configs. eval_detector also writes a contract-shaped `model_eval.json` for the best config; here the best of the 11 is still rtdetr-x-640, so that file was byte-identical (apart from line endings) to the official one and was deleted from this folder as it adds nothing.
- `data/gold/eval_a12/calibration.json` and `data/gold/eval_a12/calibration_report.md`: calibrate_detector over the 11 configs.

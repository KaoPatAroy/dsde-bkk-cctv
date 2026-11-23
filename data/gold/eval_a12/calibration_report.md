# A6c: count calibration (EXPLORATORY, post-hoc)

Not pre-registered. Fitted on TUNE day frames (variant, per-class confidence threshold, per-class scale = tune human total / tune detector total); verdict on TEST day frames with the pre-registered rule (|share bias| <= 5 pp AND count MAE <= 30 %). The pre-registered verdict (no detector meets the rule) stands; this only asks whether a simple tune-fitted correction transfers to unseen frames.

Reference frames: 100 (human only).

| config | variant | tune/test day frames | moto bias pp / MAE % (test) | car bias pp / MAE % (test) | pass on test | thr car/moto/bus/truck |
|---|---|---|---|---|---|---|
| yolo26m-640 | truck_as_car | 31/24 | -2.1 / 75 | 0.8 / 30 | car | 0.25 0.10 0.35 0.10 |
| yolo26m-tile2x2 | plain | 31/24 | -6.2 / 50 | 4.0 / 33 | none | 0.10 0.10 0.45 0.90 |
| yolo26x-640 | truck_as_car | 31/24 | -5.0 / 64 | 4.1 / 31 | none | 0.20 0.10 0.25 0.10 |
| rtdetr-l-640 | plain | 31/24 | -5.5 / 48 | 4.3 / 35 | none | 0.45 0.30 0.55 0.90 |
| rtdetr-x-640 | truck_as_car | 31/24 | -3.9 / 53 | 2.7 / 23 | car | 0.45 0.25 0.45 0.10 |
| yolo26m-visdrone-640 | truck_as_car | 31/24 | -1.6 / 47 | 0.5 / 31 | none | 0.40 0.10 0.20 0.10 |
| yolo26m-up2-1280 | truck_as_car | 31/24 | -8.7 / 91 | 10.1 / 31 | none | 0.10 0.10 0.80 0.10 |
| yolo26x-up2-1280 | plain | 31/24 | -10.6 / 71 | 10.4 / 30 | none | 0.15 0.10 0.30 0.85 |
| yolo26m-sr4 | plain | 31/24 | -11.4 / 77 | 8.8 / 32 | none | 0.15 0.10 0.10 0.90 |
| yoloworld-l | truck_as_car | 31/24 | -7.3 / 68 | 4.5 / 35 | none | 0.10 0.10 0.40 0.10 |
| owlv2-base | plain | 31/24 | -1.3 / 35 | 0.1 / 22 | car | 0.30 0.20 0.45 0.65 |

Small sample: about 25-30 test day frames; a pass here is a hypothesis to confirm on new labels, not a validated measurement.

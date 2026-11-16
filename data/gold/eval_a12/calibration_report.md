# A6c: count calibration (EXPLORATORY, post-hoc)

Not pre-registered. Fitted on TUNE day frames (variant, per-class confidence threshold, per-class scale = tune human total / tune detector total); verdict on TEST day frames with the pre-registered rule (|share bias| <= 5 pp AND count MAE <= 30 %). The pre-registered verdict (no detector meets the rule) stands; this only asks whether a simple tune-fitted correction transfers to unseen frames.

Reference frames: 100 (human only).

| config | variant | tune/test day frames | moto bias pp / MAE % (test) | car bias pp / MAE % (test) | pass on test | thr car/moto/bus/truck |
|---|---|---|---|---|---|---|
| yolo26m-640 | truck_as_car | 31/24 | -1.2 / 76 | 0.4 / 29 | car | 0.25 0.10 0.40 0.10 |
| yolo26m-tile2x2 | plain | 31/24 | -5.6 / 51 | 3.4 / 33 | none | 0.10 0.10 0.55 0.90 |
| yolo26x-640 | truck_as_car | 31/24 | -4.3 / 65 | 3.6 / 31 | none | 0.20 0.10 0.25 0.10 |
| rtdetr-l-640 | plain | 31/24 | -4.9 / 49 | 3.8 / 37 | none | 0.50 0.30 0.55 0.90 |
| rtdetr-x-640 | truck_as_car | 31/24 | -3.4 / 53 | 1.9 / 26 | car | 0.45 0.25 0.50 0.10 |
| yolo26m-visdrone-640 | truck_as_car | 31/24 | -1.2 / 50 | -0.6 / 30 | car | 0.40 0.10 0.25 0.10 |
| yolo26m-up2-1280 | truck_as_car | 31/24 | -8.1 / 92 | 9.5 / 35 | none | 0.10 0.10 0.80 0.10 |
| yolo26x-up2-1280 | plain | 31/24 | -10.0 / 71 | 9.9 / 33 | none | 0.15 0.10 0.30 0.85 |
| yolo26m-sr4 | plain | 31/24 | -10.8 / 80 | 8.5 / 34 | none | 0.15 0.10 0.10 0.90 |
| yoloworld-l | truck_as_car | 31/24 | -6.6 / 67 | 4.1 / 37 | none | 0.10 0.10 0.40 0.10 |
| owlv2-base | plain | 31/24 | -0.8 / 36 | -0.8 / 21 | car | 0.30 0.20 0.55 0.65 |

Small sample: about 25-30 test day frames; a pass here is a hypothesis to confirm on new labels, not a validated measurement.

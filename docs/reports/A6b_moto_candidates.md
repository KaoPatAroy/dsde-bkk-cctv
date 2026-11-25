# A6b: motorcycle recall candidates (not scored)

> **Status 25 Nov 2026:** written before the labels. These candidates are scored in `docs/reports/A6_eval_detector.md` (none passed).

**No accuracy is claimed.** Human labels arrive around 20 Nov (issue #5). Per the pre-registered rule in issue #6
(try improvements once, score all configs on the same labels, report all), this step only produces candidate
detections on the 600 eval-manifest frames (`labeling/eval_set/manifest.csv`, no decode failures). More detections is
not "better": counts can include false positives and duplicates, and score calibration differs between model families
(see RT-DETR below).

Motivation: a reviewer's visual impression on ~10 frames (not a measurement) was that the baseline misses many
motorcycles, almost all of them in dense queues (cam 500, cam 277). The overlays below are consistent with that impression.

Outputs (gitignored): `data/silver/eval_candidates/<config>.parquet` (same schema as `detections.parquet`, conf floor
0.10, `model` column = config name), `<config>_frames.parquet` (coverage), `timing.json`. Code:
`pipeline/detect_candidates.py` (`python -m uv run --frozen python -m pipeline.detect_candidates --config <name>`),
`pipeline/finetune_visdrone.py` (prepare + train). Counts are motorcycle detections at `REPORT_CONF = 0.25`.

## Configs

| config | how built | moto dets @0.25 | frames with >=1 moto | all-class dets @0.10 | img/s |
|---|---|---|---|---|---|
| `yolo26m-640` | baseline, re-run for comparable timing | 476 | 211 | 8,070 | 47.2 |
| `yolo26m-tile2x2` | full frame + 2x2 tiles (20 % overlap, tile 196x160 of a 352x288 frame), every crop at imgsz 640; shifted to frame coordinates, class-wise NMS IoU 0.5, then containment suppression (drop a box when a better same-class box covers >70 % of the smaller area); torchvision NMS, no new dependency | 537 | 227 | 10,491 | 16.9 |
| `yolo26x-640` | larger model, same pipeline as baseline | 694 | 269 | 9,088 | 44.1 |
| `rtdetr-l-640` | Ultralytics RT-DETR-L (COCO), imgsz 640 | 2,427 | 365 | 63,557 | 53.8 |
| `rtdetr-x-640` | Ultralytics RT-DETR-X (COCO), imgsz 640 | 2,226 | 377 | 67,553 | 42.3 |
| `yolo26m-visdrone-640` | yolo26m fine-tuned on VisDrone2019-DET, see below | 1,143 | 347 | 17,696 | 37.5 |

Speed is inference on 600 frames (RTX 4060 Ti, fp16, one frame at a time for tiling), single run, noisy; the tiling
number includes 5 passes per frame. Do not extrapolate the yolo26x/RT-DETR speeds to 60k frames without a bigger
timing run. The containment step reduced tiling output from 572 to 537 motorcycles and 12,237 to 10,491 total
detections versus plain NMS.

**RT-DETR caveat.** Its raw counts are 5x the baseline: RT-DETR has no NMS and its scores are calibrated differently, so
the same 0.25 threshold means something else; it also emits many low-score boxes (63k detections at 0.10). Compare
configs only after choosing a threshold per config on the held-out half of the labelled count set, as the pre-registration says.

## Eyeball notes (9 frames: top-6 by motorcycle count plus cam 277 and cam 500 frames close to the reviewer's examples)

Overlays (gitignored, `data/cache/overlays/cands/`, motorcycle boxes only, conf >= 0.25). Counts are
baseline / tile / yolo26x / rtdetr-l / rtdetr-x. The reviewer's exact frames (cam 500 13:15, cam 277 12:50) are not in the
manifest; cam 500 28 Aug 13:25 and cam 277 30 Aug 12:15 are the nearest.

| frame | counts | notes |
|---|---|---|
| cam 500 30 Aug 17:00 (dusk, dense queue) | 3 / 2 / 8 / 32 / 31 | Baseline and tiling find only the 2-3 isolated bikes. yolo26x adds several in the queue. RT-DETR boxes the whole queue, mostly plausible individual riders (can't verify duplicates without labels). |
| cam 277 30 Aug 12:15 (the "dense queue" case) | 2 / 2 / 3 / 22 / 22 | Baseline/tiling/x see only the 2-3 riders in the lane. The parked/queued cluster at the right edge (~15 bikes) is found only by RT-DETR (boxes sit on the cluster, tiny and partly overlapping). |
| cam 277 30 Aug 11:05 | 2 / 1 / 2 / 15 / 9 | Same pattern: only RT-DETR responds to the right-hand cluster. Not opened beyond the montage. |
| cam 500 28 Aug 13:25 (rain, sparse) | 1 / 1 / 1 / 5 / 4 | All find the one near rider; RT-DETR adds 3-4 tiny boxes at the far edge and top of the frame (small distant objects, correctness unclear). |
| cam 500 31 Aug 11:35 | 1 / 1 / 3 / 31 / 20 | Counts only. |
| cam 1195 27 Aug 18:35 (dusk) | 3 / 2 / 7 / 31 / 5 | Counts only. rtdetr-l and rtdetr-x disagree by 6x, a sign of threshold sensitivity. |
| cam 36 26 Aug 13:45 | 11 / 13 / 13 / 21 / 30 | Counts only. |
| cam 75 26 Aug 10:45 | 2 / 6 / 6 / 20 / 27 | Counts only. |
| cam 118 31 Aug 13:15 (rain) | 6 / 8 / 11 / 22 / 26 | Counts only. |

Only the three montages named in the notes were looked at. Take-aways without labels: the baseline's weakness in
dense queues is real; tiling does little for it here (it only enlarges pixels that are already there; it helped on small far riders
in the earlier A6b montages, not on occluded queue members); a bigger YOLO helps modestly; RT-DETR is the only family that responds to the
dense clusters, with unknown precision. Containment suppression can delete a genuinely occluded small bike next to a
bigger one, so tiling should be judged on the labels, not on these counts.

## Fine-tune on VisDrone2019-DET (f)

- **Data:** VisDrone2019-DET train (6,471 images) and val (548 images), fetched from the Ultralytics assets release because
  the official Google Drive links returned "Quota exceeded" (same archives). Elevated drone views, not fixed CCTV, so the
  domain gap is real. Stored in `data/cache/datasets/` (gitignored). **Licence:** the VisDrone repository states no formal
  licence; usage is academic research with citation of Zhu et al., TPAMI 2021. Fine for this course project, not for
  redistribution (nothing is committed).
- **Class mapping:** pedestrian/people -> person, bicycle -> bicycle, car/van -> car, motor -> motorcycle, bus -> bus,
  truck -> truck; tricycle, awning-tricycle, others and ignored regions dropped (the 80-class COCO head is kept, only these
  ids carry labels; 4,622 motorcycle boxes in val).
- **Domain bridging:** images shrunk to a 640 px long side (~0.32 scale), re-encoded as JPEG quality 60, boxes < 3 px
  dropped, random scale augmentation 0.7 (Ultralytics `scale`) so objects land in the tens-of-pixels range with
  compression artefacts. This is a judgement, not tuned.
- **Training:** yolo26m from COCO weights, imgsz 640, batch 8 (batch 16 needed 9.7 GB and ran at 3.8 s/it on the 8 GB card,
  so the first attempt was stopped), workers 4, seed 0, Ultralytics default optimiser and augmentation otherwise,
  32 epochs inside a 1.7 h cap (about 1 h 40 min wall), early-stopping/model selection on the dataset's own val split only.
  Our eval frames were never read during preparation or training. Final VisDrone val: mAP50 0.463, mAP50-95 0.270 over
  all mapped classes; motorcycle mAP50 0.403 (P 0.585, R 0.363). These are on drone imagery and say nothing about CCTV.
- **Weights:** `data/cache/models/yolo26m-visdrone.pt`, run dir `data/cache/runs/yolo26m_visdrone/` (gitignored).
- **On the 9 dense frames** (the cam 277 and cam 500 montages): at cam 277 12:15 it finds the parked/queued cluster
  (11 vs 2 for the baseline) with fewer boxes than RT-DETR (22); at cam 500 17:00 (dusk) it still finds only 2 where
  yolo26x finds 8 and RT-DETR 31, so it does not fix the densest queue. Other counts (baseline / ft): cam 36 11/19,
  cam 118 6/9, cam 75 2/1, cam 1195 3/7, cam 500 28 Aug 13:25 1/3. Precision of the extra boxes is unknown until labels.

## Datasets considered and why not used

- **HeteroTraffic** (Mendeley, CC BY 4.0, Bangladesh): the record describes DSLR and smartphone roadside photos, not fixed
  traffic cameras, so it is not the domain match that justified a multi-GB download; skipped.
- Roboflow Universe sets need an account/API key to export; the Da Nang CCTV set has no download link on its paper page;
  EdgeVision is sparse phone imagery (see the PR #22 first version of this report).
- VisDrone's own Google Drive links returned "Quota exceeded"; the same archives were fetched from the Ultralytics assets
  release (the mirror its `VisDrone.yaml` uses).

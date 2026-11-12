# A6b: motorcycle recall candidates (not scored)

**No accuracy is claimed.** Human labels arrive around 20 Nov (issue #5). Per the pre-registered rule in issue #6
(try improvements once, score all configs on the same labels, report all), this step only produces candidate
detections on the 600 eval-manifest frames (`labeling/eval_set/manifest.csv`, no decode failures). More detections is
not "better": the counts below can include false positives and duplicates.

Reviewer eyeball on the baseline: roughly 40 % motorcycle recall, close to 0 % in dense queues (cam 500 13:15,
cam 277 12:50). The overlays below agree with the second part of that.

Outputs (gitignored): `data/silver/eval_candidates/<config>.parquet` (same schema as `detections.parquet`, conf floor
0.10, `model` column = config name), `<config>_frames.parquet` (coverage), `timing.json`. Code:
`pipeline/detect_candidates.py`, run with `python -m uv run --frozen python -m pipeline.detect_candidates --config <name>`.

## Configs

| config | how built | motorcycle dets conf >= 0.25 (600 frames) | frames with >= 1 motorcycle | img/s (inference, 600 frames) |
|---|---|---|---|---|
| `yolo26m-640` | baseline, re-run for comparable timing | 476 | 211 | 47.2 |
| `yolo26m-tile2x2` | full frame + 2x2 tiles with 20 % overlap (tile 196x160 px of a 352x288 frame), every crop run at imgsz 640 (so ~3.3x upscale), shifted back to frame coordinates and merged with class-wise NMS at IoU 0.5 (torchvision `batched_nms`, no new dependency) | 572 | 227 | 19.6 |
| `yolo26x-640` | larger model (113 MB weights from the Ultralytics release), same pipeline as baseline | 694 | 269 | 44.1 |
| fine-tuned yolo26m | **not produced**, see below | n/a | n/a | n/a |

Speeds are per frame for a single un-batched-across-frames loop on an RTX 4060 Ti and include per-image postprocessing;
tiling costs 5 model passes per frame (about 2.4x slower). yolo26x runs at nearly the baseline speed here because
the 600-frame run is dominated by non-model overhead, so the figure is noisy and should not be extrapolated to 60k frames
without a larger timing run. Total detections (all classes, conf >= 0.10): 8,070 / 12,237 / 9,088.

## Eyeball notes (10 frames chosen for the highest motorcycle counts across configs, plus cam 277)

Side-by-side overlays (`data/cache/overlays/cands/`, motorcycle boxes only, conf >= 0.25). Counts are
baseline / tile / x.

| frame | counts | notes |
|---|---|---|
| cam 120 28 Aug 17:45 (dusk) | 6 / 14 / 10 | Tiles add many small far riders (correct on inspection) but also put two stacked boxes on one near motorcycle: tile-cut duplicates survive NMS at 0.5. x finds 4 more than baseline without duplicates. |
| cam 36 26 Aug 13:45 | 11 / 14 / 13 | Not inspected visually. |
| cam 118 31 Aug 13:15 (rain) | 6 / 9 / 11 | Not inspected visually. |
| cam 363 25 Aug 13:15 | 8 / 11 / 8 | Not inspected visually. |
| cam 256 31 Aug 11:36 | 9 / 10 / 10 | Not inspected visually. |
| cam 88 27 Aug 10:40 | 6 / 10 / 6 | Tiling adds 4 boxes (including one doubled box near the right-hand lane); x equals the baseline here. |
| cam 178 28 Aug 17:31 (dusk) | 7 / 9 / 8 | Not inspected visually. |
| cam 603 26 Aug 12:40 | 7 / 9 / 8 | Not inspected visually. |
| cam 277 26 Aug 10:40 | 0 / 0 / 0 | A clearly visible motorcycle mid-frame and a dense parked/queued group at the right edge are missed by all three configs. |
| cam 277 28 Aug 06:30 (dawn) | 1 / 1 / 3 | Not inspected visually. |

Only 3 of the 10 frames were opened (cam 120, cam 88, cam 277 26 Aug); the rest are counts only. The dense-queue failure
(cam 277, parked clusters) is not fixed by either tiling or a larger model. The exact frames the reviewer named (cam 500
13:15, cam 277 12:50) are not in the manifest, so cam 277 at 10:40 stands in. Tiling adds duplicate boxes and needs a tighter
merge (IoU 0.3, or drop boxes that touch an interior tile edge) if it is selected; WBF was not implemented.

## Fine-tuning on a public dataset (d): skipped

No dataset that is both suitable and quickly obtainable was found:

- Roboflow Universe sets (for example Thailand-vehicles 3, CC BY 4.0) need an account/API key to export; I cannot create
  accounts.
- The Da Nang CCTV traffic set (23,364 CCTV images, high motorbike density, Vietnam) is the best match in content but the
  paper page gives no download location or dataset licence (paper: CC BY 4.0).
- EdgeVision (Mendeley, CC BY 4.0): 2,392 smartphone images at ~1154x1411, ~3.5 boxes/image, classes
  rider/helmet/no-helmet only. Wrong view type and sparse.
- HeteroTraffic (Mendeley, CC BY 4.0, Bangladesh): 16-17k DSLR/phone images, YOLO labels, "Motorbike" class. Roadside photos,
  not elevated low-resolution CCTV, size unstated (likely several GB), so domain mismatch and an unvetted large download.
  I did not download it, since downloading an unvetted multi-GB archive was not something I could clear.

If the team wants (d), the Da Nang authors could be asked for the data; HeteroTraffic is the fallback and would need
approval for the download plus a down-scaling step to 352x288-like frames. Never train on the 600 eval frames.

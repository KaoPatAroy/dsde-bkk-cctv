# Pipeline (Prefect flow)

`pipeline/flows.py` runs the whole chain raw images + web sources -> bronze -> silver -> gold -> dashboard JSON as one Prefect flow, `bkk-cctv-pipeline`.

```mermaid
flowchart LR
  IMG[(cctv_images/<br/>61k snapshots)] --> ING[ingest]
  ING -->|bronze/inventory, slots| QUA[quality]
  QUA -->|bronze/frame_quality, camera_quality| DET[detect<br/>YOLO26m, GPU]
  DET -->|silver/detections| FC[frame_counts]
  WEB[(web sources)] --> S1[bma_cctv_registry]
  WEB --> S2[bma_rain]
  WEB --> S3[osm]
  WEB --> S4[ldd_landuse]
  WEB --> S5[mot_trams]
  WEB --> S6[otp_traffic]
  WEB --> S7[bma_districts]
  WEB --> S8[bma_traffic_counts]
  S1 & S2 & S3 & S4 & S5 & S6 & S7 & S8 -->|silver/*.parquet| ENR[enrich]
  ENR -->|gold/camera_context, camera_hourly_rain| AGG[aggregate]
  FC -->|silver/frame_counts| AGG
  AGG -->|gold/camera_hourly_mix, camera_summary| ANA[analysis<br/>optional, issue 8]
  ANA -->|gold/*| EXP[export]
  AGG --> EXP
  EXP -->|JSON + thumbs| VAL[validate_contract]
  VAL --> OUT[(dashboard/public/data)]
```

The eight scrapers start first and run in parallel with the image branch (they are I/O bound); `enrich` waits for all eight. Scrapers retry twice (10 s, then 60 s backoff) and read `data/raw/web/<source>/` before touching the network, so a rerun makes no HTTP requests unless `--refresh-web`.

## Run

```bash
python -m uv run python -m pipeline.flows --cams pilot            # 10 cameras, isolated in data/pilot/
python -m uv run python -m pipeline.flows --cams all              # full run (GPU detection is the long step)
python -m uv run python -m pipeline.flows --cams all --skip-detect   # reuse silver/detections.parquet
```

Options: `--refresh-web` (ignore scraper cache), `--skip-detect`, `--no-analysis`, `--no-thumbs`, `--force` (ignore step caches), `--export-dir DIR`. From Python: `bkk_cctv_pipeline(cams="pilot", skip_detect=False, run_analysis=True, ...)`.

No Prefect server is required: Prefect starts an ephemeral local API. `CCTV_IMAGES_DIR` must point to the images.

**Pilot mode** refuses `--refresh-web` (the pilot shares the full run's `raw/web` cache through the link; refresh with `--cams all`). It restricts ingest, quality, detect, frame_counts and aggregate to `config.PILOT_CAMERAS` (the cameras not listed are never read). So the 100-camera layers are not overwritten, the CLI sets `CCTV_DATA_DIR=data/pilot` and `CCTV_GOLD_DIR=data/pilot/gold` (a junction/symlink to the scraper cache and models of `data/` is created) and exports to `data/pilot/export/` instead of `dashboard/public/data`. `validate_contract` runs but is non-fatal in pilot mode, because the contract expects 100 cameras.

## Caching / skipping

Each step is wrapped by `_cached`. It is skipped when its outputs exist and the stamp written after its last successful run (`data/.flow_stamps/<step>.json`: size + mtime of every input file/dir and the step parameters such as `cams`, model, `imgsz`) still matches. The stamp also hashes the source of the step's modules and `pipeline/config.py` (constants), so code changes invalidate it, and is deleted before the step runs and written only on success. If there is no stamp yet, outputs newer than every input count as fresh. `--force` ignores this. Detection is also resumable per 1024-frame chunk (`silver/_parts`), so an interrupted run continues where it stopped. `--skip-detect` skips the step regardless and fails if `silver/detections.parquet` is missing. `validate_contract` always runs.

Limitations: ingest/quality inputs are the image directory mtimes, so adding files inside an existing camera folder may not change them (use `--force`); without a stamp (first adoption of existing outputs) code changes are not detected; analysis always reruns.

## Optional analysis step

The flow calls `analysis.run.main` (typology, context, rain, priority) with explicit args (`--data-root`, `--out data/gold/analysis`, `--no-figures`, so it never parses the flow's own CLI and does not write to `docs/`) between `aggregate` and `export`. It is skipped in pilot mode (10 cameras are too few) and is a no-op if the package is missing. Disable with `--no-analysis`.

## Outputs

| layer | path | produced by |
|---|---|---|
| bronze | `data/bronze/inventory, slots, frame_metrics, frame_quality, camera_quality .parquet` | ingest, quality |
| silver | `data/silver/detections, detections_frames, frame_counts .parquet`, scraper tables | detect, frame_counts, scrapers |
| gold (committed) | `data/gold/camera_context, camera_hourly_rain, camera_hourly_mix, camera_summary .parquet` | enrich, aggregate |
| contract JSON | `dashboard/public/data/*.json` (pilot: `data/pilot/export/`) | export |

## Runtimes (RTX 4060 Ti, 4 CPU workers)

Measured on the development machine (RTX 4060 Ti, ingest/quality limited to 4 workers):

| run | step timings | wall |
|---|---|---|
| `--cams pilot` (cold: 10 cameras, 5,951 usable frames, GPU detection) | ingest 17.5 s, quality 43.4 s, detect 224 s, frame_counts 0.7 s, scrapers (cached raw) 1-12 s each except bma_rain ~290 s (129 stations x 7 days parsed from cache), enrich 1.1 s, aggregate 0.1 s, export 0.2 s, validate 0.1 s | about 5 min (scrapers run in parallel with the image branch; bma_rain and the image branch are both ~4.5-5 min) |
| `--cams pilot` rerun, nothing changed | every cached step skipped; only export/validate | 28 s (mostly Prefect + imports) |
| `--cams all --skip-detect` (100 cameras, existing detections) | quality 269 s (full 61k-frame metrics), frame_counts 0.5 s, enrich 0.9 s, aggregate 0.2 s, export 1.3 s, validate 0.4 s; ingest and scrapers skipped (up to date) | 5 min 2 s; export validates OK |

A full cold run additionally pays ingest for all 61k files and GPU detection of all usable frames (see `docs/reports/A6_detection_run.md` for throughput); detection resumes per chunk if interrupted. The pilot validation reports problems by design (the contract expects 100 cameras), so it is non-fatal in pilot mode.

## Final end-to-end run (24 Nov 2026)

The record for the handoff: the whole pipeline was re-run from the raw images and the cached web responses, and
it reproduced every committed output.

**What was run** (main at `6ecc48c`; ultralytics 8.4.211, torch 2.14.1+cu126, Prefect 3.9.2, polars 2.1.0):

```bash
python -m uv run python -m pipeline.flows --cams all --force     # every step forced, no step cache
```

`--force` ignores the step caches, but detection still resumes from finished chunks in `data/silver/_parts/`. To
make detection cold too, the chunk folder was set aside (renamed, not deleted) and GPU detection was run again on
its own (`detect.run_default()`). Web data came from the raw cache (`--refresh-web` not used: nothing was fetched
again).

**Result: identical outputs.** Every bronze and silver table matched the pre-run copy row for row. All committed
gold tables and contract JSON matched in value; the only differences were timestamps (`generated_at`) and line
endings. `validate_contract` passed.

**After this run:** #106 (25 Nov) fixed how the hourly photo is picked (the usable frame closest to HH:30). The committed
photos are still the earlier ones, so a new export would change the hourly photos and `camera_frames*.json`; no other
output depends on that choice.

| Step | Time | Output (rows) |
|---|---|---|
| ingest | 69 s | inventory 61,319 files; slots 62,813 planned 10-minute slots |
| quality | 595 s | frame_metrics 61,319; frame_quality 62,813; camera_quality 100 |
| detect (cold GPU, RTX 4060 Ti) | 11 min 31 s (627 s inference, 96 images/s) | 824,664 detections on 60,208 usable frames, 0 decode failures; identical to the earlier run |
| frame_counts | 0.6 s | 60,208 frames |
| 8 scrapers (parallel, from cache) | 2-17 s each; bma_rain 550 s (903 station-days parsed) | rain 260,064 five-minute rows (21,801 gauge-hours, 129 gauges); OSM 100; land use 100; crashes 4,752; OTP 15,774 rows (162 cameras); BMA camera list 238; districts 50; BMA traffic counts 338 rows (145 intersections) |
| enrich | 1.6 s | camera_context 100; camera_hourly_rain 11,200 |
| aggregate | 0.3 s | camera_hourly_mix 11,200; camera_summary 100; counted ok frames = quality ok frames for all 100 cameras |
| analysis | 155 s | street types 3; rain effect 4 dates; count-next list 20 (of 100 scored); coverage 278 cameras, 4,752 records |
| export | 92 s | 14 contract JSON files, 100 thumbnails, 10,577 hourly photos (of 11,200 camera-hours; the rest have no usable frame) |
| validate_contract | 6 s | OK |
| **Flow total** | **16 min 45 s** (detection resumed from chunks) | Prefect flow state Completed; all 18 tasks Completed |

A fully cold run is therefore about 28 minutes on this machine: the 16 min 45 s flow plus about 11.5 min of GPU
detection. Two `ConnectionResetError` lines from asyncio on Windows appear when Prefect's temporary server shuts
down; they are harmless and did not affect any task.

## Viewing the run in the Prefect UI

```bash
python -m uv run prefect server start          # terminal 1, UI at http://127.0.0.1:4200
set PREFECT_API_URL=http://127.0.0.1:4200/api  # terminal 2 (PowerShell: $env:PREFECT_API_URL=...)
python -m uv run python -m pipeline.flows --cams pilot
```

Open http://127.0.0.1:4200/runs : the flow run shows the task graph (ingest, quality, detect, eight scrape-* tasks, enrich, ...) with durations, for the presentation screenshot. API check: `curl -X POST http://127.0.0.1:4200/api/flow_runs/filter -H "Content-Type: application/json" -d "{}"`.

## Detector scoring step (A6 part 2)

Not part of `pipeline/flows.py`. It runs after the human/AI labels exist and before the final detect / full rerun: `python -m analysis.eval_detector` scores every `silver/eval_candidates/<config>` against the labels (pre-registered rule, issue #6), writes `data/gold/eval/model_eval_full.json`, `model_eval.json` (contract) and `docs/reports/A6_eval_detector.md`, and names the winning config and its chosen confidence threshold. Dry run without labels: `python -m analysis.eval_detector --demo <scratch dir>` (SYNTHETIC output, never commit it).

## Switching to the evaluated detector

Counts, thumbnails and the analysis read the **active detector** in `data/silver/active/`: boxes clipped
to the frame, plus `selection.json` with the detector name and count threshold. Before any choice it is
the baseline `yolo26m-640` at conf 0.25, so all exports stay provisional.

Once the human labels are in:

```bash
python -m analysis.eval_detector                                   # picks winner + threshold
python -m pipeline.flows --cams all --skip-detect --detector auto  # switch, rerun downstream
```

- `--detector auto` reads `data/gold/eval/model_eval.json` and refuses synthetic results.
- Later runs keep the active detector. `python -m pipeline.detector --show` prints which one is active.
- A manual choice: `--detector rtdetr-l-640 --count-conf 0.3`.
- Every non-baseline detector reads `data/silver/candidates_full/<config>/`. Build one with
  `python -m pipeline.detect_candidates --config <config> --full` (resumable).

The export drops `provisional` only when all three hold:
- a real evaluation exists
- the active detector and threshold equal the evaluated winner
- motorcycle is a valid class

Otherwise `meta.provisional_reason` says why. `meta.detector` always names the active detector.

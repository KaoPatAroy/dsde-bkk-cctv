# Who Uses Bangkok's Streets? — Trust-Gated Vehicle Mix from CCTV

DSDE 2110403 final project (CEDT, 2026/1). Topic status: **candidate**, see [docs/PROPOSAL.md](docs/PROPOSAL.md).

From 61,319 BMA CCTV snapshots (100 cameras, 25–31 Aug 2026) we:
1. **Trust**: decide which frames are fit for AI (blank, frozen, dark, blur, glare, missing).
2. **Mix**: count visible cars / motorcycles / buses / trucks / people with YOLO, validated against our own labels.
3. **Context**: explain the mix with road class (OSM), land use (LDD), local rain (BMA gauges), crashes (MOT), 2022 traffic (OTP).
4. **Dashboard**: React site — map, camera detail, compare, trust, "count here next".

We report **share of visible vehicles**, not traffic flow, speed, crash risk or causal rain effects.

## Layout
```
pipeline/            Python pipeline (Person A)
  sources/           web scrapers (BMA rain, OSM, LDD, MOT, OTP, BMA CCTV registry)
  config.py          paths + constants
  make_mocks.py      mock dashboard data
analysis/            notebooks + stats
labeling/            labeling tool + human eval set
dashboard/           React dashboard (Person B)
data/contract/       schema.md + mock/ — the pipeline ↔ dashboard interface
data/gold/           final analysis tables (committed)
docs/                proposal, research context
```
Raw images (`cctv_images/`, 1.5 GB) are **not in git** — get them from the course Google Drive link and unzip into the repo root (or set `CCTV_IMAGES_DIR`).

**Paths.** Committed outputs (`data/gold`, `data/contract`) always follow the repo of the code you run (override gold only with `CCTV_GOLD_DIR`). Inputs (`data/raw`, `bronze`, `silver`, `cctv_images/`) come from `CCTV_DATA_DIR` / `CCTV_IMAGES_DIR` if set; in a git worktree without them they are auto-read from the main checkout. See `pipeline/config.py`.

## Setup and full run (pipeline)
`uv` may not be on PATH after `pip install`; always call it as `python -m uv`.
```bash
python -m pip install uv
python -m uv sync                                                  # deps incl. CUDA torch (Windows/Linux)
python -m uv run python -m pipeline.flows --cams pilot             # 10-camera smoke test (~5 min, isolated in data/pilot)
python -m uv run python -m pipeline.flows --cams all               # everything: ingest -> quality -> detect (GPU) -> 7 scrapers -> gold -> analysis -> dashboard JSON
python -m uv run python -m pipeline.flows --cams all --skip-detect # rerun without the GPU step (reuses silver detections)
python -m uv run pytest -q && python -m uv run ruff check .        # checks (also run by CI on every PR)
```
Inputs: `cctv_images/` (above) and `cctv_info.csv` (in the repo). Web data is scraped and cached on the first run.
Optional extras: `python -m uv sync --group ocr` (camera clock check, `pipeline.camera_health`) and
`--group openvocab` (A12 open-vocabulary detectors). Human labels are already committed (`labeling/labels/`).
Details, caching and runtimes: [docs/PIPELINE.md](docs/PIPELINE.md).

## Setup (dashboard)

[Dashboard on GitHub Pages](https://kaopataroy.github.io/dsde-bkk-cctv/) is available once Pages is enabled and the first deployment succeeds.

Pages, what each shows and the build order: [docs/DASHBOARD_PLAN.md](docs/DASHBOARD_PLAN.md).
Local builds and deployments both use the committed data in `dashboard/public/data/`. See the [dashboard README](dashboard/README.md) for local setup and deployment.

## Web data sources
Six scraped sources, what they contain and where they flow: [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md).

## Team workflow
See [CONTRIBUTING.md](CONTRIBUTING.md).

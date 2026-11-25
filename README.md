# Who Uses Bangkok's Streets? — Trust-Gated Vehicle Mix from CCTV

DSDE 2110403 final project (CEDT, 2026/1). Topic status: **candidate**, see [docs/PROPOSAL.md](docs/PROPOSAL.md).

From 61,319 BMA CCTV snapshots (100 cameras, 25–31 Aug 2026) we:
1. **Trust**: decide which frames are fit for AI (blank, frozen, dark, blur, glare, missing).
2. **Mix**: count visible cars / motorcycles / buses / trucks / people with YOLO, checked against our own labels (no detector passed, see [docs/findings](docs/findings/README.md)).
3. **Context**: explain the mix with road class (OSM), land use (LDD), local rain (BMA gauges), crashes (MOT), 2022 traffic (OTP).
4. **Dashboard**: React site, live at <https://cctv.shogunate.cc> (dashboard v2: Overview, Trust, Validation, Atlas, Pipeline).

We report **share of visible detected vehicles in usable frames**, not traffic flow, speed, crash risk or causal rain effects.

## Layout
```
pipeline/            Python pipeline (Person A)
  sources/           web scrapers (BMA rain, OSM, LDD, MOT, OTP, BMA CCTV registry, districts, BMA traffic counts)
  config.py          paths + constants
  make_mocks.py      mock dashboard data
analysis/            statistics and report figures
labeling/            labeling tool + human eval set
dashboard/           first React dashboard (UI team: Boomudm, Ponsesuto)
dashboard-v2/        final React dashboard, live (docs/DASHBOARD_V2.md)
data/contract/       schema.md + mock/ — the pipeline ↔ dashboard interface
data/gold/           final analysis tables (committed)
docs/                proposal, findings, reports, handoff, live-site guide
```
Raw images (`cctv_images/`, 1.5 GB) are **not in git** — get them from the course Google Drive link and unzip into the repo root (or set `CCTV_IMAGES_DIR`).

**Paths.** Committed outputs (`data/gold`, `data/contract`) always follow the repo of the code you run (override gold only with `CCTV_GOLD_DIR`). Inputs (`data/raw`, `bronze`, `silver`, `cctv_images/`) come from `CCTV_DATA_DIR` / `CCTV_IMAGES_DIR` if set; in a git worktree without them they are auto-read from the main checkout. See `pipeline/config.py`.

## Setup and full run (pipeline)
`uv` may not be on PATH after `pip install`; always call it as `python -m uv`.
```bash
python -m pip install uv
python -m uv sync                                                  # deps incl. CUDA torch (Windows/Linux)
python -m uv run python -m pipeline.flows --cams pilot             # 10-camera smoke test (~5 min, isolated in data/pilot)
python -m uv run python -m pipeline.flows --cams all               # everything: ingest -> quality -> detect (GPU) -> 8 scrapers -> gold -> analysis -> dashboard JSON
python -m uv run python -m pipeline.flows --cams all --skip-detect # rerun without the GPU step (reuses silver detections)
python -m uv run pytest -q && python -m uv run ruff check .        # checks (also run by CI on every PR)
```
Inputs: `cctv_images/` (above) and `cctv_info.csv` (in the repo). Web data is scraped and cached on the first run.
Optional extras: `python -m uv sync --group ocr` (camera clock check, `pipeline.camera_health`) and
`--group openvocab` (A12 open-vocabulary detectors). Human labels are already committed (`labeling/labels/`).
Details, caching and runtimes: [docs/PIPELINE.md](docs/PIPELINE.md).

## Setup (dashboard)

Both dashboards read the real data in `dashboard/public/data/` (committed; `meta.json` says `is_mock: false`).
`data/contract/mock/` is only for building without real data. **v2 is the final dashboard** (decided 25 Nov); the first version stays in the repo.

- v2: [docs/DASHBOARD_V2.md](docs/DASHBOARD_V2.md). Run: `cd dashboard-v2`, `npm ci`, `npm run dev`.
- First version: [dashboard/README.md](dashboard/README.md); its plan: [docs/DASHBOARD_PLAN.md](docs/DASHBOARD_PLAN.md).
- The live site, how to run it and take it down: [docs/LIVE_SITE.md](docs/LIVE_SITE.md).

## Read first
- Whole project in plain words: [English](docs/explained/PROJECT_EXPLAINED_EN.md), [Thai](docs/explained/PROJECT_EXPLAINED_TH.md).
- Five final insights: [docs/findings/INSIGHTS.md](docs/findings/INSIGHTS.md). Slides checklist: [docs/HANDOFF.md](docs/HANDOFF.md).
- Analysis: [analysis/README.md](analysis/README.md). Labels: [labeling/README.md](labeling/README.md). Camera notes check: [docs/CAMERA_NOTES_CHECK.md](docs/CAMERA_NOTES_CHECK.md).

## Web data sources
Eight scraped sources, what they contain and where they flow: [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md).

## Team workflow
See [CONTRIBUTING.md](CONTRIBUTING.md).

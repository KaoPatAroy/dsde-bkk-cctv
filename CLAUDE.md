# CLAUDE.md

DSDE 2110403 final project: trust-gated vehicle mix from 61,319 Bangkok CCTV snapshots (100 cameras, 2026-08-25..31, ~10-min, 06–21h, mostly 352×288). Topic and research questions: `docs/PROPOSAL.md` (status CANDIDATE until team approves — never mark it approved yourself). Background research + rejected topics: `docs/DSDE_FINAL_PROJECT_CONTEXT_AND_RESEARCH_2026-11-07.md`.

## Commands
- Install: `python -m uv sync` (uv installed via pip; `uv` may not be on PATH → use `python -m uv`).
- Run module: `python -m uv run python -m pipeline.<module>`
- Mocks: `python -m pipeline.make_mocks` (stdlib only).
- Tests: `python -m uv run pytest`; lint: `python -m uv run ruff check .`; claim wording: `python scripts/check_claims.py`
- Reviewing a diff: apply `CODING_STANDARDS.md`. Delegated worker in a worktree: read `docs/agents/WORKER.md`.
- UI checks: `.claude/launch.json` has `dashboard` and the labeling app (the labeling app autosaves real labels).

## Layout and ownership
- `pipeline/` (Person A): ingest → quality → detect → enrich → aggregate → export; `pipeline/sources/` = scrapers; `pipeline/flows.py` = Prefect flow. Paths in `pipeline/config.py`.
- `dashboard/` belongs to Person B = UI team, Boomudm + Ponsesuto (Vite + React + TS). Do not edit unless asked.
- `dashboard-v2/` (Person A) = the live dashboard; reads `dashboard/public/`. Before changing it: `docs/DASHBOARD_V2.md`. Before touching the live site: `docs/LIVE_SITE.md`.
- `data/contract/schema.md` = only interface between pipeline and dashboard. Change only with explicit approval; keep mocks in sync (`pipeline/make_mocks.py`, bump CONTRACT_VERSION).
- Medallion: `data/raw` (incl. `raw/web/<source>/` scraper cache) → `bronze` → `silver` → `gold`. Only `gold/` and `contract/` are committed.

## Hard rules
- Never modify, move or delete anything in `cctv_images/` or `cctv_images.zip`. Repairs write new files elsewhere.
- Data quirks: 504 files are PNG with `.jpg` name (all blank white); JPEGs have ~600 bytes of HTML after EOI; 27 Aug 06–08h shared outage. Missing image ≠ zero traffic.
- Claims: "share of visible detected vehicles in usable frames". Never traffic flow, vehicles/hour, speed, crash risk/rate, causal rain effect, citywide/long-term trends.
- Statistics: camera is the unit of analysis (avoid pseudo-replication across ~600 frames per camera).
- Scrapers: cache raw responses with fetch timestamp, ≤1 req/s, cite source URL. BMA rain site shows Buddhist-era years (2569 = 2026).
- Times are Asia/Bangkok local.
- Git: branch per issue, PR into `main`, `Closes #N`. Commit only when asked.

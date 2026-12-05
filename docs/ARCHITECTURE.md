# Architecture: how the project fits together

For the presentation team. Plain English. Numbers come from the reports in `docs/reports/` and `docs/findings/`. Numbers built on the vehicle detector are marked **not validated** (it failed the human-label check, RQ1).

Ready-made images (use these on slides): `docs/diagrams/architecture_full.png` (6208×1112) and `docs/diagrams/architecture_simple.png` (4640×568), rendered at 4× so they stay sharp when zoomed. The `.svg` copies zoom without limit in a browser, but their text may not show in PowerPoint or Google Slides, so use the PNG there. Source text for both: `docs/diagrams/*.mmd`. Re-render (Edge as the browser, ELK layout): `npx -y @mermaid-js/mermaid-cli@11.4.2 -p pptr.json -c cfg.json -i docs/diagrams/architecture_full.mmd -o docs/diagrams/architecture_full.png -w 1568 -s 4 -b white` (use `-o ….svg` and no `-s` for the SVG), with `cfg.json` = `{"layout":"elk"}` and `pptr.json` = `{"executablePath":"<path to msedge.exe>"}`.

## 1. One-line idea

We check which Bangkok CCTV frames a computer can trust, let AI count the vehicles in them, and then test that AI against 100 frames counted by a person. It fails for motorcycles (12% vs 32% of visible vehicles), so the dashboard shows what is checked and what the AI only says (PROPOSAL A11).

## 2. Simple version (for the video intro)

![simple architecture](diagrams/architecture_simple.png)

```mermaid
flowchart LR
  A["1. Collect<br/>CCTV images +<br/>8 web sources"] --> B["2. Trust check<br/>Which frames can<br/>AI use? (96% usable)"]
  B --> C["3. AI counts<br/>cars, motorcycles,<br/>buses, trucks"]
  C --> D["4. Check AI<br/>vs 100 human-counted<br/>frames: AI fails for<br/>motorcycles (12% vs 32%)"]
  D --> E["5. Show<br/>Dashboard: what is<br/>checked vs what the<br/>AI only says"]
```

## 3. Full version (for the architecture slide)

![full architecture](diagrams/architecture_full.png)

```mermaid
flowchart LR
  IMG[("CCTV images<br/>61,319 snapshots<br/>100 cameras")]
  WEB[("8 web sources<br/>BMA rain, OSM, land use,<br/>crashes, OTP 2022,<br/>BMA camera list,<br/>district boundaries,<br/>BMA traffic counts 2026")]

  subgraph BRONZE["BRONZE - checked raw data"]
    INV["Inventory + 10-min slots<br/>(what exists, what is missing)"]
    QG{"Quality gate<br/>ok / blank / frozen /<br/>corrupt / ..."}
  end

  subgraph SILVER["SILVER - cleaned tables"]
    DET["Detections, 6 detector<br/>configs on all usable frames"]
    ACT["Active detector<br/>(clipped boxes +<br/>count threshold)"]
    SCR["Scraped tables<br/>(rain, roads, land use ...)"]
  end

  subgraph GOLD["GOLD - answers"]
    MIX["Hourly vehicle mix<br/>per camera<br/>(detector output)"]
    CTX["Camera context<br/>(road, land use, rain)"]
    ANA["Analysis RQ2-RQ5<br/>(not validated: types,<br/>rain, count-next list)"]
    EVAL["Detector verdict<br/>0 of 6 pass the rule<br/>+ exploratory calibration"]
  end

  CJ["Contract JSON<br/>(fixed file format)"]
  DASH["React dashboard<br/>(v2, live: Overview, Trust,<br/>Validation, Atlas, Pipeline)"]

  subgraph LAB["LABEL + CHECK LOOP (rule fixed in advance)"]
    HUM["Human labels<br/>100 frames, blind"]
    AI["Codex AI labels<br/>600 frames<br/>(not accepted)"]
  end

  PF(["Prefect flow runs every step"])
  CI(["GitHub Actions CI:<br/>tests, lint, contract,<br/>dashboard build"])

  IMG --> INV --> QG
  QG -->|usable frames| DET
  DET --> ACT
  WEB --> SCR
  ACT --> MIX
  SCR --> CTX
  MIX --> ANA
  CTX --> ANA
  MIX --> CJ
  CTX --> CJ
  ANA --> CJ
  QG -->|trust scores| CJ
  EVAL -->|verdict| CJ
  CJ --> DASH
  HUM -->|checks| AI
  HUM --> EVAL
  DET --> EVAL
  EVAL -.->|would pick model + threshold<br/>if one passed| ACT
  PF -.-> BRONZE
  PF -.-> SILVER
  PF -.-> GOLD
  CI -.-> CJ
  style BRONZE fill:#fdf2fb,stroke:#e3b6d9
  style SILVER fill:#effbfb,stroke:#9fdcdc
  style GOLD fill:#fff6ec,stroke:#f0c99a
  style LAB fill:#f0fbfd,stroke:#a6dbe6
```

### Words you will hear

| Word | Meaning |
|---|---|
| Medallion (Bronze / Silver / Gold) | Three folders. Bronze = raw data, checked. Silver = cleaned. Gold = final tables ready to use. |
| Quality gate | A set of rules that gives every frame a label: `ok`, `blank`, `frozen`, `corrupt`, `blur`, `dark`, `glare` or `missing`. Only `ok` frames go to the detector. |
| Slot | One expected 10-minute photo of one camera. A slot with no file is `missing`. |
| Detector (YOLO, RT-DETR) | A pre-trained AI model that draws boxes around cars, motorcycles, buses, trucks and people. We tried 6. |
| Active detector | The one detector setting (model + confidence threshold) that counts, thumbnails and analysis read. Today the baseline yolo26m at 0.25, because no detector passed. |
| Pre-registered rule | The pass rule written down before any label existed: share within 5 percentage points of the human share and count error at most 30% on daytime frames. |
| Contract | A fixed list of JSON files and field names (`data/contract/schema.md`). The pipeline writes them. The dashboard reads them. Nothing else connects the two. |
| Prefect | A tool that runs all steps in the right order, retries failed web downloads, and skips steps that are already done. |
| Not validated | Computed from the detector, which failed the human-label check. Present as "what the AI says", never as a measured fact. |
| CI | Automatic checks GitHub runs on every pull request: tests, lint, data contract, dashboard build. |

## 4. Component table

DE = data engineering, Scraping = web data collection, DS = data science, BI = dashboard, Insights = findings for decisions. Course requirement mapping follows PROPOSAL A9.

| Component | Course requirement | Where in repo | Key numbers (source) |
|---|---|---|---|
| Ingest and inventory | DE | `pipeline/ingest.py` | 61,319 files, 100 cameras, 25-31 Aug 2026. 60,815 real JPEG + 504 PNG named `.jpg` (all blank white). 0 decode failures. 62,813 expected slots, 1,494 missing (`docs/reports/A2_A3_pilot_quality.md`) |
| Quality gate (trust layer) | DE, Insights | `pipeline/quality.py`, `docs/findings/RQ0_trust_layer.md` | 95.85% of slots usable. Per camera 79.7% to 97.3%. 0 dark, 0 glare frames. Final (`docs/findings/RQ0_trust_layer.md`) |
| Eight scrapers | Scraping | `pipeline/sources/` (list and licence notes in `pipeline/sources/README.md`) | BMA rain: 129 gauges, 260,064 five-minute rows. OSM: 100 cameras. Land use: 100 cameras. MOT crashes: 4,752 in Bangkok. OTP 2022: 162 cameras, 15,774 hourly rows. BMA camera list: 238 rows. District boundaries: 50 districts. BMA traffic counts 2026: 145 intersections, Jan-Jul 2026, 11 of our cameras within 150 m (`docs/reports/A4_sources.md`, `docs/DATA_SOURCES.md`) |
| Join: camera context | DE, Scraping | `pipeline/enrich.py` -> `data/gold/camera_context.parquet`, `camera_hourly_rain.parquet` | 100 cameras x 40 columns. 11,200 camera-hours with a rain value (1,127 of them rainy, 0.5 mm or more). Median 848 m from camera to nearest rain gauge (`docs/reports/A4_sources.md`) |
| Vehicle detection | DS | `pipeline/detect.py`, `pipeline/frame_counts.py` | YOLO26m at 640 px. 60,208 frames, 824,664 stored detections, 10.3 min on GPU (`docs/reports/A6_detection_run.md`). `pipeline/detector.py` picks the active detector (`--detector` in the flow) |
| Label and check loop | DS | `labeling/` (`README.md`, `ai_label.py`, `validate_ai.py`) | 100 frames labelled blind by a person (20 of them also by a second person); all 600 by Codex AI. Codex NOT accepted (ICC 0.77-0.79, needed 0.9) (`labeling/eval_set/ai_validation.json`) |
| Detector candidates | DS | `pipeline/detect_candidates.py`, `pipeline/finetune_visdrone.py` | 6 configs, each also run on all 60,208 frames. **0 of 6 pass the pre-registered rule.** Dashboard detector: motorcycles 11.7% vs 31.5% human (night 3.8% vs 31.0%). Exploratory calibration fixes the pooled share, not per-frame counts (`docs/findings/RQ1_detector_validity.md`, `docs/reports/A6c_calibration_exploratory.md`) |
| Gold aggregation | DE | `pipeline/aggregate.py` -> `data/gold/camera_hourly_mix.parquet`, `camera_summary.parquet` | 11,200 camera-hour rows, 100 camera rows. Detector output, not validated (`docs/reports/A7_aggregate_export.md`) |
| Analysis RQ2-RQ5 | DS, Insights | `analysis/` -> `data/gold/analysis/` | Not validated (detector output): 3 weak street types (silhouette about 0.3). Secondary roads have higher detected motorcycle share. Rain: about -2.2 pp, range -3.8 to -1.0 across 4 dates. Top 4 count-next sites stable (`docs/reports/A8_analysis_provisional.md`) |
| Contract JSON export | DE, BI | `pipeline/export.py`, `pipeline/validate_contract.py`, `data/contract/schema.md` | Contract 0.10.0: about 9.5 MB of JSON, 100 thumbnails, hourly photos with AI boxes for all 7 days (about 275 MB, 0.7.0), traffic counts near each camera (0.9.0); validator passes. Snapshot videos (0.8.0, `pipeline/snapshots.py`, about 1 GB) are optional and not committed (`docs/reports/A7_aggregate_export.md`) |
| Prefect flow | DE | `pipeline/flows.py`, `docs/PIPELINE.md` | Scrapers run in parallel with the image branch. Pilot cold run about 5 min. Rerun with nothing changed 28 s. Final full run (24 Nov 2026): about 28 min cold for all 100 cameras, and it reproduced every committed output; the hourly-photo picker was fixed after it, on 25 Nov (`docs/PIPELINE.md`, Final end-to-end run). CI (`.github/workflows/ci.yml`) checks every pull request (`docs/PIPELINE.md`) |
| React dashboard | BI | `dashboard/` (owned by the UI team); `dashboard-v2/` (the final dashboard, live at cctv.shogunate.cc since 25 Nov, `docs/DASHBOARD_V2.md`, `docs/LIVE_SITE.md`) | Both read only the contract JSON. v2 is the final one (decided 25 Nov); the first version stays in the repo |
| Insights and handoff | Insights | `docs/findings/`, `docs/HANDOFF.md`, PROPOSAL A10-A11 | RQ0 and RQ1 final (headline). RQ2-RQ4 detector output, not validated. RQ5 kept as the manual-count list |

## 5. How a frame travels (use for the demo narration)

1. A camera photo arrives. We note the camera and time from the file name and the real file type (some `.jpg` files are really PNG).
2. The quality gate asks: is it blank, frozen (identical to the last photo), corrupt, too blurry? If yes, the slot is marked and **not** sent on.
3. A usable frame goes to the detector, which counts vehicles it can see. (We checked this step against 100 human-counted frames: it finds about 1 in 4 of the motorcycles a person counts.)
4. Counts become hourly shares per camera (for example motorcycle share among visible vehicles).
5. Scraped tables add context: road type, land use, nearest rain gauge.
6. Analysis looks for street types, rain differences and sites to count next.
7. Everything is written as JSON files in a fixed format. The dashboard only reads those files.

A missing image is **not** zero traffic. It is missing.

## 6. Limits to mention on the architecture slide

- Scrapers fetched on 12 Nov 2026 (BMA traffic counts on 23 Nov), a snapshot, not the August 2026 state of OSM and land use. The traffic counts are Jan-Jul 2026, not the study week, and have no motorcycle class.
- Rain comes from the nearest gauge, median 848 m away (max 2.9 km). It is a proxy.
- The detector failed the human-label check (0 of 6 detectors pass; it finds about 1 in 4 motorcycles by count; share 12% vs 32%). All detection-based numbers are detector output, not validated (`docs/findings/RQ1_detector_validity.md`).
- The check uses 100 frames, 80 of them from one labeller; two people agree on the 20 shared frames (motorcycle ICC 0.89), a coarse estimate.

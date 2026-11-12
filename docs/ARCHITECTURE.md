# Architecture: how the project fits together

For the presentation team. Plain English. Numbers come from the reports in `docs/reports/` and `docs/findings/`. Provisional numbers are marked.

Ready-made images (use these on slides): `docs/diagrams/architecture_full.png` and `docs/diagrams/architecture_simple.png`. Source text for both: `docs/diagrams/*.mmd`.

## 1. One-line idea

We check which Bangkok CCTV frames a computer can trust, count the vehicles it can see in those frames, and explain the mix with road type, land use and rain. A dashboard shows the result.

## 2. Simple version (for the video intro)

![simple architecture](diagrams/architecture_simple.png)

```mermaid
flowchart LR
  A["1. Collect<br/>CCTV images +<br/>6 web sources"] --> B["2. Trust check<br/>Which frames can<br/>AI use?"]
  B --> C["3. Detect<br/>Count visible cars,<br/>motorcycles, buses, trucks"]
  C --> D["4. Explain<br/>Street types, rain,<br/>road and land use"]
  D --> E["5. Show<br/>Dashboard map,<br/>trust cards, insights"]
```

## 3. Full version (for the architecture slide)

![full architecture](diagrams/architecture_full.png)

```mermaid
flowchart LR
  IMG[("CCTV images<br/>61,319 snapshots<br/>100 cameras")]
  WEB[("6 web sources<br/>BMA rain, OSM, land use,<br/>crashes, OTP 2022,<br/>BMA camera list")]

  subgraph BRONZE["BRONZE - checked raw data"]
    INV["Inventory + 10-min slots<br/>(what exists, what is missing)"]
    QG{"Quality gate<br/>ok / blank / frozen /<br/>corrupt / ..."}
  end

  subgraph SILVER["SILVER - cleaned tables"]
    DET["Vehicle detections<br/>(YOLO, usable frames only)"]
    SCR["Scraped tables<br/>(rain, roads, land use ...)"]
  end

  subgraph GOLD["GOLD - answers"]
    MIX["Hourly vehicle mix<br/>per camera"]
    CTX["Camera context<br/>(road, land use, rain)"]
    ANA["Analysis RQ2-RQ5<br/>(types, rain, count-next list)"]
  end

  CJ["Contract JSON<br/>(fixed file format)"]
  DASH["React dashboard<br/>(map, trust, compare)"]

  subgraph LAB["LABEL + CHECK LOOP"]
    HUM["Human labels<br/>100 frames"]
    AI["Codex AI labels<br/>600 frames"]
    SEL["Pick detector +<br/>measure accuracy"]
  end

  PF(["Prefect flow runs every step"])

  IMG --> INV --> QG
  QG -->|usable frames| DET
  WEB --> SCR
  DET --> MIX
  SCR --> CTX
  MIX --> ANA
  CTX --> ANA
  MIX --> CJ
  CTX --> CJ
  ANA --> CJ
  QG -->|trust scores| CJ
  CJ --> DASH
  HUM -->|checks| AI
  HUM --> SEL
  AI --> SEL
  SEL -.->|choose model, threshold| DET
  PF -.-> BRONZE
  PF -.-> SILVER
  PF -.-> GOLD
```

### Words you will hear

| Word | Meaning |
|---|---|
| Medallion (Bronze / Silver / Gold) | Three folders. Bronze = raw data, checked. Silver = cleaned. Gold = final tables ready to use. |
| Quality gate | A set of rules that gives every frame a label: `ok`, `blank`, `frozen`, `corrupt`, `blur`, `dark`, `glare` or `missing`. Only `ok` frames go to the detector. |
| Slot | One expected 10-minute photo of one camera. A slot with no file is `missing`. |
| Detector (YOLO) | A pre-trained AI model that draws boxes around cars, motorcycles, buses, trucks and people. |
| Contract | A fixed list of JSON files and field names (`data/contract/schema.md`). The pipeline writes them. The dashboard reads them. Nothing else connects the two. |
| Prefect | A tool that runs all steps in the right order, retries failed web downloads, and skips steps that are already done. |
| Provisional | Computed, but not yet checked against human labels. Do not present as final. |

## 4. Component table

DE = data engineering, Scraping = web data collection, DS = data science, BI = dashboard, Insights = findings for decisions. Course requirement mapping follows PROPOSAL A9.

| Component | Course requirement | Where in repo | Key numbers (source) |
|---|---|---|---|
| Ingest and inventory | DE | `pipeline/ingest.py` | 61,319 files, 100 cameras, 25-31 Aug 2026. 60,815 real JPEG + 504 PNG named `.jpg` (all blank white). 0 decode failures. 62,813 expected slots, 1,494 missing (`docs/reports/A2_A3_pilot_quality.md`) |
| Quality gate (trust layer) | DE, Insights | `pipeline/quality.py`, `docs/findings/RQ0_trust_layer.md` | 95.85% of slots usable. Per camera 79.7% to 97.3%. 0 dark, 0 glare frames. Final (`docs/findings/RQ0_trust_layer.md`) |
| Six scrapers | Scraping | `pipeline/sources/` (list and licence notes in `pipeline/sources/README.md`) | BMA rain: 129 gauges, 260,064 five-minute rows. OSM: 100 cameras. Land use: 100 cameras. MOT crashes: 4,752 in Bangkok. OTP 2022: 162 cameras, 15,774 hourly rows. BMA camera list: 238 rows (`docs/reports/A4_sources.md`) |
| Join: camera context | DE, Scraping | `pipeline/enrich.py` -> `data/gold/camera_context.parquet`, `camera_hourly_rain.parquet` | 100 cameras x 40 columns. 11,200 camera-hours with rain. Median 848 m from camera to nearest rain gauge (`docs/reports/A4_sources.md`) |
| Vehicle detection | DS | `pipeline/detect.py`, `pipeline/frame_counts.py` | YOLO26m at 640 px. 60,208 frames, 824,664 stored detections, 10.3 min on GPU. Accuracy NOT yet measured (`docs/reports/A6_detection_run.md`) |
| Label and check loop | DS | `labeling/` (`README.md`, `ai_label.py`, `validate_ai.py`) | 600-frame eval set. 100 frames labelled by humans, all 600 by Codex AI. AI labels count only if they pass a rule set in advance. Results due about 20-21 Nov (`labeling/README.md`) |
| Detector candidates | DS | `pipeline/detect_candidates.py`, `pipeline/finetune_visdrone.py` | 6 configs tried on 600 frames for motorcycle recall. Not scored yet (`docs/reports/A6b_moto_candidates.md`) |
| Gold aggregation | DE | `pipeline/aggregate.py` -> `data/gold/camera_hourly_mix.parquet`, `camera_summary.parquet` | 11,200 camera-hour rows, 100 camera rows. Provisional (`docs/reports/A7_aggregate_export.md`) |
| Analysis RQ2-RQ5 | DS, Insights | `analysis/` -> `data/gold/analysis/` | Provisional: 3 weak street types (silhouette about 0.3). Secondary roads have higher detected motorcycle share. Rain: about -2.2 pp, range -3.8 to -1.0 across 4 dates. Top 4 count-next sites stable (`docs/reports/A8_analysis_provisional.md`) |
| Contract JSON export | DE, BI | `pipeline/export.py`, `pipeline/validate_contract.py`, `data/contract/schema.md` | 9.7 MB, 100 thumbnails, validator passes (`docs/reports/A7_aggregate_export.md`) |
| Prefect flow | DE | `pipeline/flows.py`, `docs/PIPELINE.md` | Scrapers run in parallel with the image branch. Pilot cold run about 5 min. Rerun with nothing changed 28 s (`docs/PIPELINE.md`) |
| React dashboard | BI | `dashboard/` (owned by the dashboard teammate) | Live link from the dashboard teammate. Reads only the contract JSON |
| Insights and handoff | Insights | `docs/findings/`, `docs/HANDOFF.md`, PROPOSAL A10 | RQ0 final. RQ1-RQ5 provisional until labels |

## 5. How a frame travels (use for the demo narration)

1. A camera photo arrives. We note the camera and time from the file name and the real file type (some `.jpg` files are really PNG).
2. The quality gate asks: is it blank, frozen (identical to the last photo), corrupt, too blurry? If yes, the slot is marked and **not** sent on.
3. A usable frame goes to the detector, which counts vehicles it can see.
4. Counts become hourly shares per camera (for example motorcycle share among visible vehicles).
5. Scraped tables add context: road type, land use, nearest rain gauge.
6. Analysis looks for street types, rain differences and sites to count next.
7. Everything is written as JSON files in a fixed format. The dashboard only reads those files.

A missing image is **not** zero traffic. It is missing.

## 6. Limits to mention on the architecture slide

- Six scrapers fetched on 12 Nov 2026 (a snapshot, not the August 2026 state of OSM and land use).
- Rain comes from the nearest gauge, median 848 m away (max 2.9 km). It is a proxy.
- Detector accuracy is not measured yet. All detection-based numbers are provisional until about 20-21 Nov.

# Bangkok CCTV Project — Explained Step by Step

> Plain-words explainer of the whole project, for the team. Thai version: [PROJECT_EXPLAINED_TH.md](PROJECT_EXPLAINED_TH.md).

Updated 25 Nov 2026

We asked one question: **can Bangkok's free CCTV snapshots be used to count who uses the streets (cars, motorcycles, buses, trucks)?** We took 61,319 photos from 100 cameras (25–31 Aug 2026), removed the photos a computer cannot use, ran AI vehicle detectors on the rest, and checked the AI against 100 photos counted by hand. Two people counted 20 of those photos separately and got almost the same answer.

**Main result:** 95.9% of the expected photos are usable, but no AI detector passed our accuracy test. The AI says motorcycles are about 12% of visible vehicles; people counting the same photos find about 32% (at night, 4% vs 31%). So the photos are good for checking camera health, but not for counting motorcycles without a human check. The dashboard shows this honestly: what was checked, and what the AI only says.

This document follows the course requirements (PDF p.6–9) and walks through the project step by step: what we did, why, and what came out.

## What the course asks for, and where we answer it

The course (2110403, project PDF p.6–7) requires 4 components plus web scraping, which is graded separately. Every requirement has a step below.

| Course requirement (PDF) | What we built | Step in this doc |
|---|---|---|
| Component 1: Data Engineering — cleaning and preparation (p.6) | Read all 61,319 files, repair broken ones, label every photo usable or not (quality gate), store data in Bronze → Silver → Gold folders | Step 1, Step 2 |
| Workflow management, run end to end (p.6) | A Prefect flow runs every step in order; GitHub CI checks every change | Step 6 |
| Web scraping: at least 3 simple sources (p.7), not counted as DE | 8 sources: rain gauges, OpenStreetMap roads, land use, road crashes, OTP 2022 traffic study, BMA camera list, district boundaries, BMA traffic counts 2026 | Step 3 |
| Component 2: Data Science — find patterns and insights (p.6) | AI vehicle detection on 60,208 photos, a test against human counts, statistics with confidence intervals | Step 4, Step 5 |
| Component 3: BI Dashboard (p.6) | Two React web dashboards: the UI team's first version, and a newer v2 with Overview, Trust, Validation, Atlas and Pipeline pages | Step 7 |
| Component 4: Insights (p.6) | Findings with a number, an uncertainty and a caveat (see each step's "Result") | Steps 2–5, plus "What we do not claim" |
| Extra points: data quality, extra components, deeper analysis (p.6–7) | Trust layer, human-label test fixed in advance, camera-health and coverage checks, 8 sources instead of 3 | Steps 2, 4, 5 |

Grading (p.8): implementation 10% (completeness + interestingness: effort, execution, technical quality) and submission package 5% (15-minute video on YouTube, slides PDF, source code, a Discord post, and a Google Drive link on myCourseVille, due 6 Dec 2026). If the YouTube or Drive link does not open, the score is 0.

## At a glance

*(Diagram: the photo path on top, scraped data and extra checks below, all joining in the contract files the dashboard reads. See `docs/ARCHITECTURE.md` for the full diagram.)*

Top row: the photo path, where the human check decides how far the AI can be trusted. Bottom row: scraped data and extra checks join the results in one fixed file format, which the dashboard reads.

## Step 1 — The data we were given

The course gave us 61,319 still photos from 100 Bangkok city (BMA) CCTV cameras, plus a camera list (`cctv_info.csv`) with names and locations.

| What | Value |
|---|---|
| Cameras | 100 |
| Days | 7 (25–31 Aug 2026) |
| How often | About 1 photo every 10 minutes, planned 06:00–20:59, plus a last slot at 21:00 |
| Photo size | Mostly 352 × 288 pixels (small) |
| Expected photo slots | 62,813 (one per camera per 10 minutes) |
| Slots with no file | 1,494 |

**Problems we found before doing anything else:**

1. 504 files are named `.jpg` but are really PNG images, and every one is plain white. They are placeholders, not photos.
2. Real JPEG files have about 600 bytes of web-page text stuck after the end of the image. Some image tools reject them.
3. On 27 Aug, 06:00–08:59, almost every camera lost most of its photos at once (a shared outage).
4. Some cameras show the same picture for hours (frozen), and some cameras print a time on the image that differs from the file-name time.

**Why this matters:** if we feed a blank or frozen photo to the AI, it counts zero or repeats old counts, and the result looks like "no traffic". A missing photo means *unknown*, not *zero vehicles*. So we must clean and check the photos first (Step 2).

**Rule we set:** the time in the file name is the correct time. The time printed on the image is the camera's clock setting, which can be wrong.

## Step 2 — Data engineering: clean the files and decide which photos are usable

**Course part:** Component 1, Data Engineering (cleaning and preparation).

**What we did, in order:**

1. **Inventory.** List every file: camera, time from the file name, the real file type (read from the first bytes, not the name), size, and whether it opens. Code: `pipeline/ingest.py`.
2. **Repair without touching the originals.** Cut off the extra web-page text after each JPEG, and read the PNG-named-.jpg files as PNG. Repaired data goes to new files; the original photo folder is never changed.
3. **Build the slot grid.** For each camera, list every expected 10-minute slot, so a missing photo shows up as a gap instead of disappearing.
4. **Quality gate.** Give every slot one label using simple image tests (code: `pipeline/quality.py`):
   - **blank**: almost all pixels the same colour
   - **frozen**: identical to the previous photo
   - **corrupt**: the file does not decode properly
   - **blur, dark, glare**: too blurry, too dark, or too many white pixels
   - **ok**: none of the above → the only photos sent to the AI
5. **Store in three layers ("medallion").** Bronze = checked raw data, Silver = cleaned tables, Gold = final answer tables. Only Gold and the dashboard files are saved in Git; the big folders stay local.

**Why:** bad photos poison AI counts. A frozen camera repeats the same cars for hours, and a blank photo looks like an empty road. Labelling first means every later number is computed only on photos a computer can trust.

**Result (final):**

| Label | Slots | Share |
|---|---|---|
| ok (usable) | 60,208 | 95.9% |
| missing | 1,494 | 2.4% |
| frozen | 553 | 0.9% |
| blank | 537 | 0.9% |
| corrupt | 19 | 0.03% |
| blur | 2 | 0.00% |
| dark / glare | 0 | 0 |

- Per camera, usable share ranges from 79.7% (camera 150) to 97.3% (camera 250).
- The 27 Aug morning outage explains 97.3% of all missing slots. Outside it, 98.3% of slots are usable.
- Night photos stayed usable (99.1% of slots at 19:00–21:00 are ok). Usable means "worth sending to the AI", not "the AI counts correctly" — that is tested in Step 4.

## Step 3 — Web scraping: 8 outside sources

**Course part:** required web-scraping task (PDF p.7: at least 3 simple sources; graded separately from Data Engineering).

**What we did:** wrote one small Python scraper per source (`pipeline/sources/`). All are plain web requests or open-data APIs, no browser automation. Every raw response is saved with the time it was fetched, we send at most 1 request per second to each site (slower where the site asks), and each source is cited.

**Why:** photos alone cannot tell us whether it rained, what kind of road a camera watches, or where crashes happen. Outside data lets us test *when and where the AI fails*, and whether our 100 cameras represent Bangkok.

| # | Source | What we got | What it was used for (result) |
|---|---|---|---|
| 1 | BMA rain gauges (weather.bangkok.go.th) | Rain every 5 minutes at 129 gauges, 25–31 Aug | Rain per camera-hour. Result: rain is not linked to unusable photos (median 0.0 pp, 97 cameras) |
| 2 | OpenStreetMap (Overpass API) | Road class, lanes, nearby bus stops and stations for each camera | Result: the AI finds only 12% of motorcycles on primary roads vs 42% on secondary roads (a lead to check, not a finding) |
| 3 | Land use (Land Development Dept, ArcGIS) | Land-use type around each camera | Result: a stated limit — 83% of our cameras are in commercial areas, so they do not represent residential Bangkok |
| 4 | Road crashes (MOT TRAMS open data) | 4,752 Bangkok crash records, 2025–2026 | Coverage: 26% of crash records have a camera within 500 m (278 cameras); our 100 alone 7.8%. Counts only, not risk |
| 5 | OTP CCTV traffic study 2022 (data.go.th) | Hourly traffic data from 162 government cameras, Sep 2022 | Used for the Atlas list "No traffic count nearby": a camera qualifies only if it has at least 90% usable photos and no OTP 2022 or BMA 2026 count within 150 m (66 cameras qualify) |
| 6 | BMA CCTV camera list (data.go.th) | 238 BMA cameras with district and location | Our 100 cameras are in 20 of Bangkok's 50 districts (the list covers 44 districts, and 18 of our 20 are among them); adds cameras for the coverage check |
| 7 | Bangkok district boundaries (OpenStreetMap) | Outlines of the 50 districts | Which district each crash record and camera falls in |
| 8 | BMA traffic counts 2026 (data.bangkok.go.th) | Vehicles counted at 145 intersections, Jan–Jul 2026 (no motorcycle class; the dataset does not say how they were counted) | Also used for the "No traffic count nearby" list (11 of our cameras have a count within 150 m). Not our week and no motorcycles, so never compared with our shares |

**Limits:** rain comes from the nearest gauge (median 848 m away), not from the camera itself. Road and land-use data describe the area today. OTP data is from 2022 and BMA counts are from Jan–Jul 2026, so both are context, not ground truth.

## Step 4 — AI detection, and checking it against people

**Course part:** Component 2, Data Science.

**What we did, in order:**

1. **Run an AI detector on every usable photo.** We used YOLO (a ready-trained model that draws boxes around cars, motorcycles, buses, trucks and people) on all 60,208 usable photos: 824,664 boxes in about 10 minutes on one GPU. We also ran 5 other detector setups on the same photos (6 in total).
2. **Write the pass rule before looking at any answer.** A detector passes only if, on daytime photos, its share of each vehicle type is within 5 percentage points of the human share and its count error is at most 30%. Fixing the rule first stops us from moving the goalposts later.
3. **Make the answer key.** A person counted every vehicle in 100 photos (55 day, 15 dusk, 20 night, 10 dawn), without seeing the AI's boxes. A second person counted 20 of the same photos on their own, and the two agreed closely (agreement score ICC 0.89, where 1 = the same counts). So the answer key is not one person's opinion.
4. **Compare and add uncertainty.** We compared AI and human counts on the same photos. Error bars come from a bootstrap: resample *cameras* (not photos) 4,000 times, because photos from one camera are not independent.
5. **Try to fix it.** We tried bigger images (upscaling), newer and "open-vocabulary" detectors, and a simple correction factor.
6. **Test an AI labeller.** We also asked an AI (Codex) to label 600 photos, and checked it against the human labels.

**Why:** an AI count is only useful if it matches what a person sees. Without this check, the dashboard would show numbers nobody can trust.

**Result (final, the headline):**

- **0 of 6 detectors pass the rule.**
- The AI says motorcycles are **11.7%** of visible vehicles; **people counted 31.5% (gap −19.8 pp, 95% interval −23.9 to −16.0** pp).
- By count, the AI finds about **1 in 4** motorcycles a person counts; at night about **1 in 20**.
- Most missed motorcycles get **no AI box at all** (of the 76 motorcycles people drew boxes around on 20 photos from 16 cameras, 84% got no AI box; range 69–94%; exploratory, small sample) — the AI does not see them, rather than calling them the wrong type.
- Upscaling and newer detectors do not fix motorcycles. A simple correction factor brings the overall motorcycle share within 5 pp for 4 of 6 detectors, but counts per photo stay 47–75% off, so it stays exploratory.
- The AI labeller (Codex) agreed with people at ICC 0.77–0.79, below the 0.9 we required, so its labels are not used.

*(Chart: motorcycle share, people vs AI, by time of day with 95% intervals. See the Validation page of the dashboard, "By time of day".)*

The gap is widest at night: people still count about a third motorcycles, while the AI finds almost none. Small groups (dusk, dawn) have wide intervals because they hold only 10–20 photos.

## Step 5 — Extra checks: what the photos *are* good for

**Course part:** Data Science + Insights, and the "deeper analysis" extra points (PDF p.6).

**Why:** Step 4 showed the AI cannot count motorcycles. So we asked a second question: what useful, checkable things can these photos and the scraped data still tell a city team? Each check below had its plan written in a GitHub issue before we ran it.

| Check | What we did | Result | Who could use it |
|---|---|---|---|
| Camera health | Find frozen runs and compare the time printed on the photo with the file-name time | 5 cameras hold 88% of frozen photos (150 and 206 froze up to about 14 hours). 20 of 56 readable cameras have a clock setting more than 2 minutes off | BMA camera operations: which cameras to fix first |
| Network vs single camera | Group lost photos by 10-minute window: many cameras at once = network; one camera = that camera | 75% of lost slots come from 6 network-wide events (27 Aug alone: 1,573 slots). The rest are mostly the 5 frozen cameras. Cause unknown | Who to call: the network team or a technician |
| Crash-record coverage (place) | Count crash records within 500 m of any camera | 26% of 4,752 records (278 cameras); our 100 alone 7.8% | Road-safety teams: where cameras do not reach. Counts, not risk |
| Crash-record coverage (time) | Check when nearby crash records happen vs the photo schedule | 22.8% of 372 nearby records fall outside the planned 06:00–20:59 schedule (95% interval 17.9–36.0%) | Shows the schedule misses night hours |
| Rain and usable photos | Same camera, same hour: rain hours vs dry hours | No clear link (median 0.0 pp, 97 cameras) | Rain hours did not reduce usable photos |
| Night road visibility | Score how much road is visible in night photos | Lowest: cameras 370, 371, 576, 126. A screening score, not yet checked by a person | Candidates for lighting or angle checks |
| Evidence-Gap Atlas | Combine the checks into three to-do lists, each item with its reasons | Check this camera: 35 cameras. No traffic count nearby: 20 of 66 cameras with good photos but no OTP 2022 or BMA 2026 traffic count within 150 m: places that need a traffic study. Data gap: 10 districts. No item is listed because of an AI count (one reason quotes the people-vs-AI check on primary roads) | Camera ops, traffic planners, road-safety groups |

**AI-only results (not validated):** the AI output also suggests 3 weak street types, a higher motorcycle share on secondary roads, and about −2 pp motorcycle share in rain hours. Because the AI failed Step 4, these are shown only as "what the AI says", never as facts.

## Step 6 — Workflow: run everything end to end

**Course part:** Component 1, workflow management (PDF p.6: "make the entire process run end-to-end").

**What we did:**

1. **One Prefect flow** (`pipeline/flows.py`) runs every step in the right order: inventory → quality gate → AI detection → counts → join with the scraped context → hourly tables → dashboard files → file-format check.
2. **Scrapers run at the same time** as the photo steps, retry twice if a website fails, and read their saved copy first, so a rerun sends no web requests.
3. **Skip finished work.** Each step remembers its inputs and code; if nothing changed, it is skipped. AI detection saves progress in chunks, so an interrupted run continues where it stopped.
4. **A fixed file format ("contract")** connects the pipeline and the dashboard: a list of JSON files and field names (`data/contract/schema.md`). The pipeline writes them, the dashboard reads them, nothing else connects the two. A checker runs at the end of every flow.
5. **Automatic checks on every change (GitHub Actions CI):** code lint, tests, the contract check, a check that blocks forbidden claim words (for example "crash risk" or "traffic flow"), and a dashboard build.

**Why:** a project that only runs on one person's laptop, in the right order, from memory, cannot be checked or repeated. One command rebuilds every number.

**Result:** one command rebuilds everything:

```
python -m uv run python -m pipeline.flows --cams all
```

- A 10-camera test run takes about 5 minutes from scratch; a rerun with nothing changed takes 28 seconds.
- A 100-camera run that reuses saved AI detections takes about 5 minutes. The final full run on 24 Nov 2026 rebuilt every output with the same values. From zero it takes about 28 minutes on one PC: 16 min 45 s to redo every step with the saved AI detections, plus about 11.5 min for the AI detection itself. One fix came after that run (25 Nov): a new run would pick different hourly photos; no other number changes.

## Step 7 — Dashboard: show the results

**Course part:** Component 3, BI Dashboard.

**What we did:** built web dashboards that read only the contract files from Step 6, so they show only real data. Every number that comes from the AI carries an "AI output — not validated" tag. There are two versions: the UI team's first version (`dashboard/`) and a newer v2 (`dashboard-v2/`) built beside it. v2 is the final one (decided 25 Nov); the first version stays in the repo. The pages of v2:

| Page (v2) | What it shows | Why it is there |
|---|---|---|
| Overview | The answer in one line, the key numbers, a day-by-hour map of usable photos, and what needs attention | The whole story on one screen |
| Trust | City → district → camera → day → each 10-minute photo, with the photo and its quality label (the live site has every photo; a copy without the day videos shows one photo per hour) | Anyone can look at the real photos and see which cameras to trust |
| Validation | People vs AI on the 100 hand-counted photos, the pass rule (0 of 6 pass), splits by time of day, road and vehicle type; one AI-only view (street types) on its own tab | The headline result from Step 4 |
| Atlas | Three to-do lists (check 35 cameras, 20 of the 66 cameras with good photos but no traffic count nearby, 10 districts with a data gap), each with its reasons and a map | One action page for camera teams, planners and road-safety groups |
| Pipeline | A clickable diagram of every step and data source | Shows how each number was made |

**Status (25 Nov 2026):** both versions are in the main code. v2 went through a check from five angles (how it looks, how easy it is to use, tests, claims, data), and every fix was checked again before it was merged. v2 is live since 25 Nov at <https://cctv.shogunate.cc>.

## What we do not claim, and why

Our data is a still photo every 10 minutes from 100 cameras over 7 days, and the AI failed the human check. That limits what we can honestly say.

| We do not say | Why | What we say instead |
|---|---|---|
| Traffic volume, vehicles per hour, or speed | A photo every 10 minutes cannot follow moving vehicles | "Share of visible detected vehicles in usable photos" |
| A road is dangerous, or a crash rate | Crash records are counts; we have no measure of how many people pass | "X crash records within 500 m" (counts, not risk) |
| Rain causes fewer motorcycles | The AI may also miss motorcycles in rain | "In this week, at the same camera, ... (association only)" |
| Citywide or long-term trends | 100 cameras, 7 days, not a random sample (83% in commercial areas) | "In these 100 cameras, 25–31 Aug 2026" |
| A missing photo means no traffic | No photo means we do not know | "Missing = unknown" |
| The AI's motorcycle share is the real share | The AI finds about 1 in 4 motorcycles | "What the AI says, not validated" |

A CI check (`scripts/check_claims.py`) blocks the forbidden phrases automatically in our reports, findings, the handoff checklist, the first dashboard's plan and two dashboard data files. Other texts, like this one, are checked by people.

## Glossary

| Term | Plain meaning |
|---|---|
| Slot | One expected 10-minute photo from one camera. A slot with no file is "missing" |
| Usable / ok | A photo that passed the quality gate and was sent to the AI |
| Quality gate | Simple image tests that label each photo ok, blank, frozen, corrupt, blur, dark or glare |
| Frozen | The same picture as the previous photo, pixel for pixel |
| Bronze / Silver / Gold | Three storage layers: checked raw data, cleaned tables, final answer tables |
| Detector (YOLO, RT-DETR) | A ready-trained AI model that draws boxes around vehicles in a photo |
| Pre-registered rule | The pass rule written down before any result was seen |
| Percentage point (pp) | The difference between two percentages: 32% vs 12% is a 20 pp gap |
| 95% interval | The range the true value likely falls in, given our sample. Wider = less certain |
| Bootstrap | Re-sampling the data many times to see how much a result could vary |
| Camera as the unit | Each camera counts once in statistics, so 600 photos from one camera do not look like 600 independent facts |
| Not validated | Comes from the AI, which failed the human check. Shown as "what the AI says" |
| Contract | The fixed list of JSON files and fields the pipeline writes and the dashboard reads |
| Prefect | A tool that runs all pipeline steps in order, retries failures and skips finished steps |
| CI | Automatic checks GitHub runs on every change |
| ICC (agreement score) | How closely two counters agree, from 0 (not at all) to 1 (the same counts). Two people scored 0.89 on motorcycles |
| Count ratio | Of the motorcycles people count, how many the AI finds. "1 in 4" means the AI finds about one of every four |
| Exploratory | A lead worth checking, from a small sample or the AI alone. Not a final finding |

**Where to look in the repo:** findings in `docs/findings/`, detailed reports in `docs/reports/`, architecture in `docs/ARCHITECTURE.md`, sources in `docs/DATA_SOURCES.md`, the slide checklist in `docs/HANDOFF.md`.

The final list of 5 insights for the slides, each with its number, range and caveat, is in `docs/findings/INSIGHTS.md`.

# Handoff: presentation team checklist

For the 4 teammates making the slides and the 15-minute video. You do not need to read code. Ask the pipeline owner if a number looks odd. Project issue: GitHub #10.

## 1. What you get and when

| Item | Where | When | Status |
|---|---|---|---|
| Architecture diagrams (full + 5-box) as PNG and editable text | `docs/ARCHITECTURE.md`, `docs/diagrams/` | Now | Ready |
| Component table (what we built, which course requirement, key numbers) | `docs/ARCHITECTURE.md` section 4 | Now | Ready |
| RQ0 trust-layer finding with figure and two trust cards | `docs/findings/RQ0_trust_layer.md`, `docs/findings/figures/rq0_trust.png` | Now | **Final** |
| Narrator summary paragraph | `docs/findings/README.md` | Now | Ready (update after final numbers) |
| Final numbers for RQ1 to RQ5 (detector accuracy, street types, rain, count-next list) | `docs/findings/` (new files) | About 22 Nov | Waiting for human labels (about 20-21 Nov) |
| Dashboard live link | From the dashboard teammate | To be announced | Not yet |
| Prefect screenshot (task graph) | Steps in `docs/PIPELINE.md` ("Viewing the run in the Prefect UI") | Ask pipeline owner | On request |
| Handoff complete (dashboard link, repo, diagrams, findings) | Issue #10 | By 1 Dec | Target |

Rule of thumb: **use RQ0 numbers freely. Use anything else only after the "FINAL" label appears.**

## 2. What the course PDF asks for (check the PDF too)

Source: `2110403_2026s1_Project_CEDT.pdf` (kept outside git; ask KaoPat). Grading p.8: implementation 10% (completeness + interestingness: effort, execution, technical quality) and submission package 5%.

**Submission package (PDF p.9–10):**

- [ ] **Video, 15 minutes**, uploaded to **YouTube as unlisted or public**. Presentation quality is a key grading factor.
- [ ] The video must include: (1) **the data used, including the additional web sources**; (2) **a breakdown of each required component, with a diagram showing how they connect**, and the analysis results; (3) **a demo of interesting results**.
- [ ] **Slides as PDF** + **source code** (the GitHub repo, exported).
- [ ] **Google Drive folder** with viewer access for anyone. Its link is submitted on **myCourseVille by Sun 6 Dec 2026** (late = score reduction). **If YouTube or Drive links don't open, the score is 0**, so test both in a logged-out browser.
- [ ] Post the video in Discord **#project-showroom** with a short project description.

**What the video should show:**

- [ ] **The data.** Show real data on screen: the raw images, a blank or frozen example, a table of usable frames, the scraped tables.
- [ ] **The component diagram.** Use `architecture_full.png` and explain it left to right.
- [ ] **A demo.** A live or recorded walk through the dashboard.
- [ ] **Scraping.** Say clearly that there are 6 web sources. The course needs at least 3 simple sources or 1 interactive source (PDF p.7), and scraping is graded **separately** from Data Engineering (p.6), so don't present scraping as the DE part. Name the sources: plain-language table + data-flow picture in `docs/DATA_SOURCES.md`.
- [ ] **Data engineering.** Bronze / Silver / Gold, the quality gate, the Prefect flow.
- [ ] **Data science.** Detector, how it was checked with labels, street types, rain comparison.
- [ ] **BI.** The dashboard.
- [ ] **Insights.** 3 to 5 findings, each with a number, an uncertainty and a caveat.

If the PDF wording differs from this list, follow the PDF.

## 3. Suggested 15-minute storyline

| Time | Part | What to show | Source in PROPOSAL / repo |
|---|---|---|---|
| 0:00-1:30 | **Problem.** Congestion maps exist. They do not tell who is on the street, or whether the camera image is usable. | Simple 5-box diagram | A2, A3 |
| 1:30-3:00 | **Data.** 61,319 snapshots, 100 cameras, 25-31 Aug 2026, one photo about every 10 min, 06-21h. Show 3 sample frames (good, frozen, blank). | Raw frames | README, `docs/reports/A2_A3_pilot_quality.md` |
| 3:00-5:00 | **Architecture.** Left to right: sources, Bronze, Silver, Gold, JSON, dashboard. Prefect runs it. | Full diagram | `docs/ARCHITECTURE.md` |
| 5:00-6:30 | **Scraping.** 6 web sources: what each adds, one line each. Polite scraping (1 request per second, cached, cited). | Source table | A5 layer 3, `pipeline/sources/README.md`, `docs/reports/A4_sources.md` |
| 6:30-9:00 | **Insight 1, RQ0 (final).** 95.9% usable, worst camera 79.7%, 27 Aug outage, frozen images, blank placeholders. Show a trust card. | RQ0 figure, trust cards | `docs/findings/RQ0_trust_layer.md`, A10.1 row 5 |
| 9:00-11:00 | **Detector and check.** What the detector counts. How we check it: 100 human-labelled frames, AI labels only if validated. Give accuracy only when final. | Overlay example, eval design | A5 layer 2, `labeling/README.md` |
| 11:00-13:00 | **Insights 2 to 4 (only final numbers).** Street types, rain within the same camera, count-next sites. Always say "association", "visible vehicles", "this week". | Dashboard demo | A4 RQ2-RQ5, A6, `docs/reports/A8_analysis_provisional.md` |
| 13:00-14:15 | **What we do not claim and what is next.** Evidence tiers. Who could use it (A10.1). | Table of three tiers | A7, A10.1, A10.4 |
| 14:15-15:00 | **Close.** Method that others can re-run on more data. Repo and dashboard link. | Title card | A10 intro |

If final numbers for RQ2-RQ5 are late, give the 11:00-13:00 block to the dashboard demo and say "preliminary" on every number.

## 4. What NOT to say

The project rules forbid these claims. If a slide says one of them, change it.

- Do **not** say "traffic volume", "vehicles per hour", "flow" or "congestion level". A still photo every 10 minutes cannot measure flow.
- Do **not** give any speed.
- Do **not** say a road is dangerous, risky, or give a crash rate. Crash data is only background map context.
- Do **not** say "rain causes fewer motorcycles". Say "in this week, motorcycle share among visible vehicles was lower in rain hours at the same camera (association only)". The detector might also miss motorcycles in rain.
- Do **not** say "citywide", "Bangkok-wide" or "long-term trend". It is 100 cameras, 7 days, and the cameras are not a random sample (inner and northern districts are over-represented).
- Do **not** say a missing image means zero traffic. It means unknown.
- Do **not** say motorcycle share is "the real share". It is the share of vehicles the detector **sees** in **usable** frames. Motorcycles are probably under-counted until the labels say otherwise.
- Do **not** read `person` as pedestrians. Many "person" detections are motorcycle riders.
- Do **not** say street types are proven. Provisional result: the mix looks more like a smooth range than separate groups.
- Do **not** say "nobody has built this" or "first in the world".
- Do **not** say the topic is approved. The proposal is still marked CANDIDATE until the team approves it.
- Do **not** call AI labels "ground truth". Human labels are the ground truth. AI labels are used only if they pass the check.
- Do **not** say "dark and glare images were removed". Zero frames were dark or glare. Night frames stayed usable.

Safe wording for any chart: **"share of visible detected vehicles in usable frames"**.

## 5. Quick facts you can use (all final)

| Fact | Number | Source |
|---|---|---|
| Snapshots / cameras / days | 61,319 / 100 / 7 (25-31 Aug 2026) | `docs/reports/A2_A3_pilot_quality.md` |
| Usable slots | 95.9% (60,208 of 62,813) | `docs/findings/RQ0_trust_layer.md` |
| Usable slots outside the 27 Aug morning outage | 98.3% | same |
| Worst / best camera | 79.7% (camera 150) / 97.3% (camera 250) | same |
| Blank white PNG files named .jpg | 504 | same |
| Web sources | 6 (rain 129 gauges, OSM, land use, crashes 4,752, OTP 2022 162 cameras, BMA camera list 238 rows) | `docs/reports/A4_sources.md` |
| Frames sent to detector | 60,208 | `docs/reports/A6_detection_run.md` |

## 6. Who to ask

- Numbers, pipeline, diagrams, Prefect: the pipeline owner (Person A).
- Dashboard link and screenshots: the dashboard owner (Person B).
- Topic approval and scope: the whole team (proposal edits go through a pull request).

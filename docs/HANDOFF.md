# Handoff: presentation team checklist

For the 4 teammates making the slides and the 15-minute video. You do not need to read code. Ask the pipeline owner if a number looks odd. Project issue: GitHub #10.

## 1. What you get and when

| Item | Where | When | Status |
|---|---|---|---|
| Architecture diagrams (full + 5-box) as PNG and editable text | `docs/ARCHITECTURE.md`, `docs/diagrams/` | Now | Ready |
| Component table (what we built, which course requirement, key numbers) | `docs/ARCHITECTURE.md` section 4 | Now | Ready |
| RQ0 trust-layer finding with figure and two trust cards | `docs/findings/RQ0_trust_layer.md`, `docs/findings/figures/rq0_trust.png` | Now | **Final** |
| Narrator summary paragraph | `docs/findings/README.md` | Now | Ready (final numbers) |
| **Final insight list** (5 insights, each with number, uncertainty, caveat and source file) | `docs/findings/INSIGHTS.md` | Now | **Final** (24 Nov) |
| RQ1 detector finding and the RQ2-RQ5 status | `docs/findings/RQ1_detector_validity.md`, `docs/findings/README.md` | Now | RQ1 **Final**; RQ2-RQ4 AI output only |
| Dashboard live link | <https://cctv.shogunate.cc> (dashboard v2; it runs from the pipeline owner's PC, see `docs/LIVE_SITE.md`) | Now | Live since 25 Nov. **v2 is the final UI** (decided 25 Nov): use it for the demo and the screenshots |
| Prefect screenshot (task graph) | Steps in `docs/PIPELINE.md` ("Viewing the run in the Prefect UI") | Ask pipeline owner | On request |
| Handoff complete (dashboard link, repo, diagrams, findings) | Issue #10 | By 1 Dec | Target |

Rule of thumb: **use FINAL numbers freely, say "a lead" for EXPLORATORY ones, and show AI OUTPUT only as "what the AI says".** The insight list marks each one.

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
- [ ] **Scraping.** Say clearly that there are 8 web sources. The course needs at least 3 simple sources or 1 interactive source (PDF p.7), and scraping is graded **separately** from Data Engineering (p.6), so don't present scraping as the DE part. Name the sources: plain-language table + data-flow picture in `docs/DATA_SOURCES.md`.
- [ ] **Data engineering.** Bronze / Silver / Gold, the quality gate, the Prefect flow.
- [ ] **Data science.** Detector, how it was checked with labels, street types, rain comparison.
- [ ] **BI.** The dashboard.
- [ ] **Insights.** 3 to 5 findings, each with a number, an uncertainty and a caveat: use `docs/findings/INSIGHTS.md`.

If the PDF wording differs from this list, follow the PDF.

## 3. Suggested 15-minute storyline

| Time | Part | What to show | Source in PROPOSAL / repo |
|---|---|---|---|
| 0:00-1:30 | **Problem.** It is tempting to let AI count traffic on Bangkok's free CCTV snapshots. Can we trust it? Two questions: is the image usable, and is the AI count right? | Simple 5-box diagram | A11 (revised framing), A2 |
| 1:30-3:00 | **Data.** 61,319 snapshots, 100 cameras, 25-31 Aug 2026, one photo about every 10 min, 06-21h. Show 3 sample frames (good, frozen, blank). | Raw frames | README, `docs/reports/A2_A3_pilot_quality.md` |
| 3:00-5:00 | **Architecture.** Left to right: sources, Bronze, Silver, Gold, JSON, dashboard. Prefect runs it. | Full diagram | `docs/ARCHITECTURE.md` |
| 5:00-6:30 | **Scraping.** 8 web sources: what each adds, one line each. Polite scraping (1 request per second, cached, cited). | Source table | A5 layer 3, `pipeline/sources/README.md`, `docs/reports/A4_sources.md` |
| 6:30-9:00 | **Insight 1, RQ0 (final).** 95.9% usable, worst camera 79.7%, 27 Aug outage, frozen images, blank placeholders. Show a trust card. | RQ0 figure, trust cards | `docs/findings/RQ0_trust_layer.md`, A10.1 row 5 |
| 9:00-11:00 | **Insights 2 and 3, RQ1 (final, the headline).** We checked 6 AI detectors against 100 frames counted by a person, with a pass rule fixed in advance. None passed. The dashboard detector shows motorcycles as 12% of vehicles; the person counted 32%. At night 4% vs 31%. An AI labeller (Codex) also failed. | RQ1 figure (`docs/findings/figures/rq1_moto_gap.png`) | `docs/findings/RQ1_detector_validity.md` |
| 11:00-13:00 | **Insights 4 and 5 + dashboard demo.** We tried to fix it: upscaling and newer AI detectors do not fix motorcycles; a simple correction brings the overall share close (exploratory lead, not proof). Then what it IS good for: 5 cameras to fix first (frozen up to ~14 h), 20 cameras whose printed time differs from the file-name time by > 2 min (camera clock settings to check), 26% of crash records within 500 m of a camera (278 cameras: our 100 + the city camera list; our 100 alone: 8%). Most lost photos come from network-wide events (call the network team), the rest from 5 cameras (camera-specific under this timing rule; cause unknown, a technician check is a reasonable next step); about 1 in 5 nearby crash records happen outside the planned 06:00-20:59 snapshot schedule (strict 22:00-05:59, no slots at all: 18.5%). Then the dashboard: street types are shown as "what the AI says" (not validated; the live version no longer has the AI's rain-vs-dry comparison, rain is shown as photo context and as rows in the people check); the Atlas list "No traffic count nearby" shows 20 of 66 cameras with good photos but no OTP 2022 or BMA 2026 traffic count within 150 m: places that need a traffic study (it is not a list of the best cameras). | Dashboard demo (the Validation page shows the verdict) | RQ1 file (Result 4), A11 |
| 13:00-14:15 | **What we do not claim and what is next.** Evidence tiers. Who could use it (A10.1). | Table of three tiers | A7, A10.1, A10.4 |
| 14:15-15:00 | **Close.** Free camera snapshots are good for checking camera health, but do not trust them to count motorcycles without human checks. Method and pipeline others can re-run. Repo and dashboard link. | Title card | A11 |

If final numbers for RQ2-RQ5 are late, give the 11:00-13:00 block to the dashboard demo and say "preliminary" on every number.

## 4. What NOT to say

The project rules forbid these claims. If a slide says one of them, change it.

- Do **not** say "traffic volume", "vehicles per hour", "flow" or "congestion level". A still photo every 10 minutes cannot measure flow.
- Do **not** give any speed.
- Do **not** say a road is dangerous, risky, or give a crash rate. Crash data is only background map context.
- Do **not** say "rain causes fewer motorcycles". This comes from the AI only, so either leave it out or say "the AI output shows about 2 points less motorcycle share in rain hours at the same camera this week (association only, not validated), but the AI's own error is about 20 points". The detector might also miss motorcycles in rain.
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
| Worst / best camera | 79.7% (camera 150) / 97.3% (camera 250; 137 and 212 round to the same) | same |
| Blank white PNG files named .jpg | 504 | same |
| Web sources | 8 (rain 129 gauges, OSM, land use, crashes 4,752, OTP 2022 162 cameras, BMA camera list 238 rows, Bangkok district boundaries, BMA traffic counts 2026 at 145 intersections); every source feeds a result or a stated limit: land use = limit (83% commercial cameras), OTP + BMA counts = Atlas list "No traffic count nearby" (66 cameras qualify: at least 90% usable photos and no OTP 2022 or BMA 2026 count within 150 m; top 20 listed) | `docs/reports/A4_sources.md`, `docs/DATA_SOURCES.md` |
| Dashboard data (contract 0.10.0) | camera list, hourly mix, quality per slot, findings, Atlas; hourly photos with AI boxes for all 7 days; traffic counts near each camera. Every-snapshot videos are optional (not in the repo) | `data/contract/schema.md` |
| End-to-end rerun (24 Nov 2026) | whole pipeline re-run from raw images: about 28 min from zero on one PC (RTX 4060 Ti); every output equal in value to the committed one. One fix came later (25 Nov, #106): a new run would pick different hourly photos, no other number changes | `docs/PIPELINE.md` |
| Frames sent to detector | 60,208 | `docs/reports/A6_detection_run.md` |
| Human-labelled check frames | 100 (55 day, 15 dusk, 20 night, 10 dawn) | `docs/findings/RQ1_detector_validity.md` |
| Detectors passing the pre-registered rule | 0 of 6 | same |
| Motorcycle share: human vs dashboard AI | 31.5% vs 11.7% (night 31.0% vs 3.8%) | same |
| Two people on the same 20 frames | motorcycles ICC 0.89, cars 0.83; shares 44% vs 39% (gap people vs AI is about 20 pp) | same |
| AI labeller (Codex) agreement with human | ICC 0.77-0.79 (needed 0.9): not used | same |
| After exploratory correction (24 test frames) | overall motorcycle share within 5 pp for 4 of 6 detectors; per-frame counts still fail | same (Result 4) |
| Rain vs usable photos (A15) | no clear link (median 0.0 pp, 97 cameras) | `docs/reports/A9_context_validity.md` |
| Where the AI misses most (A15, lead) | primary roads: finds 12% of motorcycles; secondary: 42% (25 and 22 cameras) | same |
| Upscaling / newer detectors (5 more setups) | none fixes motorcycles (closest: OWLv2, share -1.3 pp but count error 35%) | `docs/reports/A6d_resolution_and_open_vocab.md` |
| Cameras to fix first (frozen) | 5: 150, 206 (~14 h longest freeze), 395, 938, 939 | `docs/reports/A3b_camera_health.md` |
| Cameras whose printed time differs from the file-name time by > 2 min | 20 of 56 readable (10 ~5.5 min ahead, 2 a full hour ahead); file-name time taken as reference, so these are camera clock settings to check | same |
| Crash records with a camera within 500 m | 26% using 278 cameras (our 100 + 178 from the BMA camera list); our 100 alone 7.8%; motorcycle-involved 41% / 14.6%; counts of records, not risk | `docs/reports/A4b_camera_coverage.md` |
| Why the AI misses motorcycles (A16, exploratory) | on 20 box frames: 6 of 76 matched box-to-box (7.9%); 84% get no AI box at all; only 6 found as another class. This is stricter than the headline count ratio, which stays "about 1 in 4" | `docs/reports/A10_error_taxonomy.md` |
| Crash records outside the photo schedule (A17, exploratory) | 22.8% of 372 records near 23 study cameras happen outside the planned 06:00-20:59 snapshot schedule (CI 17.9-36.0%); strict 22:00-05:59 (no slots at all): 18.5% (CI 15.3-28.5%); counts, not risk | `docs/reports/A4c_coverage_time.md` |
| Night road visibility (A18, exploratory) | lowest cameras 370, 371, 576, 126; a screening score, not yet checked by a human | `docs/reports/A3c_night_visibility.md` |
| Network vs single-camera photo loss (A19, exploratory) | 75% of lost slots come from 6 network-wide events (27 Aug outage = 1,573 slots); rule: 20% or more of cameras lost at once = call the network team, else check the camera (camera-specific under this timing rule; cause unknown) | `docs/reports/A3d_failure_triage.md` |

## 5b. Outside facts for the intro slides (checked 24 Nov 2026)

These are not our results; cite the source on the slide. Checked by the pipeline owner against the pages below.

| Fact | Verdict | Say it like this | Source |
|---|---|---|---|
| WHO: 18,218 road deaths in Thailand in 2021, 83.8% motorcyclists | **Verified** (exact wording on the WHO page) | "WHO estimates 18,218 road traffic deaths in Thailand in 2021, about 50 a day; 83.8% were motorcyclists." This is national, not Bangkok. Thai official counts are lower (16,957 for 2021), so say "WHO estimates" | [WHO Thailand: Road safety](https://www.who.int/thailand/our-work/road-safety) |
| BMA: 62,000+ cameras | **Verified, but dated** | "In March 2022 the BMA reported 62,217 security cameras across all 50 districts." These are security cameras of all kinds, not only traffic cameras. Later reports say about 64,000-65,000. Our 100 are a small, non-random subset | [Nation Thailand, 3 Mar 2022](https://www.nationthailand.com/in-focus/40012998) |
| OTP survey: 31.9% of trips by motorcycle | **Plausible, not verified at the primary source** | If used: "An OTP travel survey of Bangkok and its vicinity (2022) puts motorcycles at about 32% of trips (as cited by a Thai civil-engineering conference paper)." The 31.9% (with cars 49.6%) appears in a conference paper we could not open; it adds up to the 81.5% private-vehicle share that a Chulalongkorn summary of the same OTP 2022 survey reports. The older OTP 2017 survey (8 provinces) gives 23.8%. Safer: drop it, or use the 2017 figure, which we read in the OTP report itself | [NCCE 28 paper](https://conference.thaince.org/index.php/ncce28/article/download/2351/1410/33337); [JTTRI 2024 (OTP 2022: private vehicles 81.5%)](https://www.jttri.or.jp/CUTI-1.pdf); [OTP 2017 TDS summary, p. 3-4](https://www.otp.go.th/uploads/tiny_uploads/ProjectOTP/2560/Projcet01/2.2-TDS_Exsum_EN_Final_20180515.pdf); dataset [otp_66_02](https://datagov.mot.go.th/dataset/otp_66_02) |

**Do not put 31.9% next to our 31.5%.** The OTP number is a share of **trips** people make; ours is a share of
**vehicles visible** in snapshots on 100 camera views. They measure different things, so the match is a
coincidence, not a validation. (We chose not to use this comparison on purpose.)

## 6. Who to ask

- Numbers, pipeline, diagrams, Prefect: the pipeline owner (Person A).
- Dashboard link and screenshots: the pipeline owner (v2). The first UI: the UI team (Person B).
- Topic approval and scope: the whole team (proposal edits go through a pull request).

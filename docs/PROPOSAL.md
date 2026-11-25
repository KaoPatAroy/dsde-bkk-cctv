# Project Proposal — Bangkok CCTV (DSDE 2110403, 2026/1)

> Source of truth for the research topic. Edit via PR. Implementation plan and tasks live in GitHub Issues.


> **Topic status: CANDIDATE — NOT APPROVED.** Scope gets finalized only after team approval + 15 Nov pilot go/no-go.
>
> **Revised framing proposed 16 Nov 2026 after the human-label check: see A11** (still CANDIDATE until the team approves).
>
> A1–A10 are the original plan. **A12 lists where the built project differs from it** (25 Nov 2026).

## A1. Working title
**"Who Uses Bangkok's Streets? — Trust-Gated Vehicle Mix from CCTV"**
(alt: "Bangkok Street Mix Atlas")

## A2. Problem in one paragraph
Bangkok already has congestion maps (Google, BMA Traffic, OTP TCAD), crash dashboards (BMA Accidents, MOPH RTIDC) and flood sensors. What none of these public tools show: **what kind of road users** each street carries — motorcycle-heavy side streets vs bus corridors vs car-dominant arterials — and how that mix **shifts with time and rain**. CCTV snapshots can show this, but only if we first know **which frames are trustworthy** for AI (blank, frozen, dark, glare frames poison counts). So project = (1) decide which frames are fit for AI, (2) measure visible vehicle mix on those frames with a validated detector, (3) explain mix with road type, land use and rain.

## A3. Why redesign vs old candidate (see docs/DSDE_FINAL_PROJECT_CONTEXT_AND_RESEARCH_2026-11-07.md §7)
| | Old: Vehicle Mix → survey priority | New: Trust-gated mix + typology + rain |
|---|---|---|
| Main output | Ranked "survey here next" list | Street typology map + rain effect + trust scores (survey list kept as 1 tab) |
| Image quality work | Fallback if detector fails (pivot mid-project) | **Layer 1, always ships** → no pivot risk |
| Demo hook | Dry table | Map coloured by street type; "rain → moto share −X pp" chart |
| Scraped data use | Rain only as quality covariate | Road class + land use explain typology; rain explains time shift |
| Caveats | Kept | Kept identical (share ≠ flow, no crash rate, 7 days only) |

## A4. Research questions
- **RQ0 (trust)** What fraction of frames per camera/hour is fit for automated vehicle analysis, and why do frames fail (blank, duplicate/frozen, dark, blur, glare)?
- **RQ1 (detector validity)** How accurate is YOLO for car / motorcycle / bus / truck / person at 352×288, by day vs night and near vs far cameras?
- **RQ2 (typology)** Do cameras group into distinct street types by visible mix (e.g., motorcycle-heavy, bus corridor, car-dominant, pedestrian-active)? Where are they on the map?
- **RQ3 (context)** Is street type associated with OSM road class and LDD land use (commercial / residential / institutional)?
- **RQ4 (rain)** Within the same camera, does motorcycle share among visible vehicles change in rain hours vs dry hours?
- **RQ5 (action)** Which sites deserve a manual traffic count next (high moto share + high uncertainty / low trust), labelled "for verification".

## A5. Method by layer
**Layer 1 — Trust (Data Engineering)**
- Inventory every file: camera, timestamp from filename, real format by magic bytes, size, decode ok.
- Repair: strip HTML trailer after JPEG EOI; read PNG-as-.jpg correctly; never overwrite raw.
- Per-frame metrics: blank/near-uniform (std of pixels), duplicate/frozen (perceptual hash vs previous frame), brightness (night), blur (Laplacian variance), glare (% saturated pixels).
- Gate rule → `ok` / `reason`. Thresholds tuned on ~200 hand-checked frames.
- Gap map: expected 10-min slots vs actual (27 Aug morning outage).

**Layer 2 — Mix (Data Science / CV)**
- YOLO11 (COCO pretrained) on GPU over all `ok` frames → boxes per class.
- Eval set: ~600 frames stratified by camera × day/night, labelled by both teammates (Label Studio or simple tool). Overlap 100 frames → inter-annotator agreement (Cohen's κ / count agreement).
- Report per-class precision / recall / F1, by lighting. **Go threshold set before results** (e.g., motorcycle F1 ≥ 0.6 daytime). Classes below threshold reported but excluded from claims.
- Optional upgrade if time: test upscale ×2 or SAHI tiling for small motorcycles.

**Layer 3 — Context (Scraping + DS)**
- **Scraping requirement (PDF p.7):** mandatory, graded separately from DE. Rule = ≥3 simple scrape/API sources OR 1 interactive (Playwright) source; more relevant sources may earn extra points. Plan: 3 core + 3 extra, all simple HTTP (verified 11 Nov) → no risky Playwright needed.
- **Core sources (fill the required 3):**
  1. **BMA Drainage Dept rain gauges** (`weather.bangkok.go.th/rain/RainHistory`, plain HTTP POST form → HTML table). **Verified**: 129 stations, 5-min resolution, history present for 29 Aug 2026 (dates shown in Buddhist year 2569); station lat/lon on `StationDetail?id=` pages. At 14:00 on 29 Aug, 45/129 stations were wet, ranging from 7.5 mm/h (Phra Nakhon) to 0 (Khlong Toei) → rain is very local, so a camera→nearest-gauge join beats a coarse grid. Polite scraping: ≤1 req/s, cache raw HTML, cite source.
  2. **OSM Overpass** — road class, lanes, bus stops (`public_transport`), BTS/MRT stations (`railway=station`), POIs (schools, markets, hospitals).
  3. **LDD ArcGIS land use** — `lu_des_en` polygon at camera point / 200 m buffer (paged queries).
- **Extra sources (more points, fill evidence gaps):**
  4. **MOT TRAMS crashes 2025–26** (CKAN API, Open Data Common): lat/lon + counts by vehicle type incl. motorcycle; 4,752 Bangkok crashes with coordinates (2025 + Jan–Oct 2026); 26 of our 100 cameras have ≥1 within 500 m; 50 fall in the study week. Used as a **spatial context layer** for road-safety audit candidates, not a same-week match and never a crash rate.
  5. **OTP CCTV traffic 2022** (`otp_66_05`, 162 cams, hourly volume/speed/density, 5–11 Sep 2022): 20 of our cameras have an OTP camera within 150 m → structural benchmark: do our street types line up with high- vs low-volume roads? Explicitly 2022, so not ground truth.
  6. **BMA CCTV registry** (238 rows, 44 districts): are our 100 cameras representative of BMA cameras (district, road class)?
  - Fallback/cross-check: Open-Meteo archive (Bangkok rain on 6/7 days, 66.8 mm week); WorldPop 2020 100 m population (optional).
  - Rejected for now: BMA accidents dashboard (SPA, no verified data endpoint), BMA road-flood sensors (no history for our week), TMD/ThaiWater (Aug 2026 history unverified).
- Camera → road match: nearest road in viewing direction, manually confirmed for ambiguous sites (camera point ≠ road in frame).
- Aggregate to camera × hour: share_car/moto/bus/truck, person count, n_ok_frames.
- RQ2: k-means / hierarchical clustering on camera mix profiles (composition vectors, CLR transform), choose k by silhouette + interpretability.
- RQ3: camera-level tests (Kruskal-Wallis / multinomial regression); **camera = unit** (no pseudo-replication from 600 frames each).
- RQ4: within-camera paired comparison rain vs dry hours, same time-of-day band; mixed-effects model `moto_share ~ rain + hour + (1|camera)`; cross-check rain flag with wet-road look on frames.

**Layer 4 — Output**
- Dashboard (React static site, live link): map, camera detail, compare, trust, survey-next.
- 3–5 insight statements, each with number + uncertainty + caveat.

## A6. Example insight statements (shape only, numbers TBD)
- "X% of frames are AI-unusable; 3 cameras below 50% trust — any CCTV analytics there is unreliable."
- "Cameras split into 4 street types; motorcycle-heavy type concentrated in old-town / residential land use."
- "In rain hours, visible motorcycle share drops ~N pp within the same camera (95% CI …)."
- "Top 10 sites for manual count: high moto share + low detector confidence."

## A7. What we will NOT claim
No vehicles/hour (stills ≠ flow), no speed, no crash risk/rate, no citywide or multi-season trend, no "nobody built this". Share = **among visible detected vehicles** in usable frames.

## A8. Risks → mitigation
- Motorcycle detection weak at 352×288 → Layer 1 + RQ1 still ship; report honestly; try upscale/tiling.
- Camera-road mismatch → manual confirm per camera (100 only).
- Rain is very local → nearest BMA rain gauge (129 stations) instead of coarse Open-Meteo grid; cross-check with wet-road look in frames; still "approximate" (gauge may be km away).
- Time (25 days) → contract-first so UI and pipeline run in parallel.

## A9. Fit to grading (PDF p.6–8)
DE = inventory/repair/quality gate/joins/Prefect DAG. DS = detector eval, clustering, mixed-effects. BI = React dashboard. Insights = A6. Scraping = 3 sources (separate from DE, as PDF p.7 says). Extra points = 3 extra sources (MOT crashes, OTP 2022 traffic, BMA CCTV registry), human eval set, trust layer.

## A10. Practical Benefits, Real-World Applications, and Future Opportunities

**Honest framing.** A 7-day, 100-camera student pilot will not be adopted by a city agency as-is. Its real-world value is: (a) a reproducible method that agencies or researchers can rerun on more data, (b) pilot evidence that points to specific sites and questions, and (c) an explicit list of what must be validated before anyone acts. Every "finding" below is the **expected shape** of a result — numbers come only from the analysis, never invented.

### A10.1 Application table

| Benefit / Application | Target users / stakeholders | Example research finding (shape) | How the finding can be used | Concrete next action | Evidence needed before real-world adoption |
|---|---|---|---|---|---|
| **1. Urban planning — does street design match its users?** | BMA City Planning & Urban Development Dept; district offices; urban-design researchers | "Motorcycle-dominant street type clusters at cameras on secondary/tertiary roads in residential/old-town land use; car-dominant type on primary arterials in commercial land use." | Flag mismatches between observed user mix and street design, e.g., a commercial street where motorcycles are the majority of visible vehicles but kerb space is all car parking and there are no motorcycle bays. | Overlay street-type map on BMA land-use plan; pick 3 mismatch sites for a site visit with photos of kerb use and parking. | Continuous classified counts; more than 7 days; more cameras (100 are not a random sample); street-design inventory (kerb, parking, lanes). |
| **2. Traffic survey prioritization — where to spend a limited manual-count budget** | BMA Traffic & Transportation Dept; OTP; traffic-count consultants | "At camera X, motorcycles are a large share of visible vehicles, but detector F1 for motorcycles there is low and only 55% of frames pass the trust gate." | Send manual counters to sites where CCTV analytics are least reliable *and* the vehicle mix is unusual; skip sites where automated estimates are already trustworthy. | Rank top 10 sites (score = mix uniqueness × uncertainty); check them against OTP 2022 volume where a nearby OTP camera exists; run a 1-day manual classified count at top 3 and compare with our estimates. | Manual ground-truth counts at the same sites; per-site survey cost; agency's own count schedule (avoid duplicating existing counts). |
| **3. Road safety — exposure context for crash statistics (not a risk score)** | BMA road-safety unit; ThaiRSC; road-safety researchers | "Street types with high visible motorcycle and pedestrian presence peak at 17–19h on weekdays." | Crash dashboards give the numerator (crashes by vehicle type). Our mix hints where motorcycle exposure is high, so a high crash count there may reflect many riders rather than an unusually dangerous design. Used to choose **audit candidates**, never to rank danger. | Overlay MOT TRAMS 2025–26 crash points (motorcycle-involved) on street types to list sites where many motorcycle-involved crashes coincide with high visible motorcycle presence → road-safety audit candidates. | Real exposure (flow counts / vehicle-km), crash records matched in location and time, on-site road-design audit. |
| **4. Weather — how visible vehicle mix shifts in rain** | BMA traffic operations centre; transport researchers; anyone building CCTV analytics | "Within the same cameras and time band, visible motorcycle share in rain hours is N pp lower than in dry hours (95% CI …)." | Two uses: (a) a hypothesis for planners — riders may stop, shelter or switch mode in rain (e.g., known behaviour of riders sheltering under flyovers/footbridges) → check whether shelter locations block lanes; (b) a warning to analytics builders — models validated only on dry frames overstate reliability. | Check whether the shift holds per street type; check detector accuracy on rain vs dry frames to rule out a detection artifact; repeat with Open-Meteo to show how much a coarse grid misclassifies rain hours. | Gauge-to-camera distance is up to a few km (we use nearest BMA gauge, 129 stations); continuous counts to separate "fewer riders" from "riders hidden/missed in rain"; more rain events. **Association only — not a causal effect of rainfall.** |
| **5. CCTV analytics reliability — "online" ≠ "usable for AI"** | BMA CCTV operations; OTP TCAD team (integrating CCTV streams, Mar 2026); vendors; researchers using BMA images | "X% of frames are unusable for AI; the worst cameras lose ~20% of slots, mostly to long frozen-feed runs, blank placeholders (all 504 PNG-as-.jpg files) and no-signal colour bars." (pilot: 95.9% of slots usable, camera range 79.7–97.3%) | Before adding a camera to automated analytics, check its trust card. Raise maintenance tickets for cameras that are online but produce useless images (frozen, shifted angle, dirty lens). Report detector accuracy with its usable-frame coverage. | Publish per-camera trust card (AI-ready %, main failure reason, best/worst hours); propose simple acceptance thresholds. | Confirm with operators that failures are real camera issues, not artifacts of the snapshot scraper; repeat on another week. |

### A10.2 Research question → practical chain

| RQ | Finding (shape) | Practical value | Decision supported | Next action |
|---|---|---|---|---|
| **RQ0 Trust** | Share of AI-usable frames per camera/hour + failure reasons | Tells anyone using these images which data to trust | Which cameras/hours to include in automated analytics; which to send for maintenance check | Trust cards; acceptance thresholds; operator check of worst 5 cameras |
| **RQ1 Detector validity** | P/R/F1 per class, day vs night, near vs far | Defines which vehicle classes can be reported at all | Which classes and conditions are allowed into conclusions | Exclude below-threshold classes; test upscale/tiling for motorcycles |
| **RQ2 Typology** | 3–5 street types by visible mix, mapped | Simple vocabulary for "what kind of street is this" from data, not assumption | Which streets to group together for planning review | Name types; pick representative + mismatch sites |
| **RQ3 Context** | Association of street type with road class and land use | Shows whether road hierarchy/land use predict user mix — and where they don't | Where official road class may misdescribe actual users | List mismatch sites for site visit (application 1) |
| **RQ4 Rain** | Within-camera difference in visible moto share, rain vs dry | Flags rain-sensitive sites and rain-sensitive analytics | Whether CCTV analytics must be weather-stratified; which sites to study for rain behaviour | Rain-gauge cross-check; detection-artifact check |
| **RQ5 Action** | Ranked "count here next" list with reasons + confidence | Turns analysis into a work order | Where to put the first manual counts | 1-day manual count at top 3 sites to validate |

### A10.3 What is new vs existing systems

| Existing | What it provides | What it does not provide | What this project adds |
|---|---|---|---|
| Google Maps traffic | Live/typical speed & congestion colour from phone GPS | Who is on the road (motorcycle vs car vs bus); no image-quality view | Visible vehicle **composition** per site and hour; no attempt to redo congestion |
| BMA Traffic / OTP TCAD | Live CCTV viewing; recurrent congestion analysis by hour/day/road type | Vehicle-type composition per camera; whether each camera's images are fit for AI | Per-camera AI-readiness + composition-based street types, linked to land use and rain |
| BMA accident dashboard / MOPH RTIDC | Crash counts by time, place, vehicle type (numerator) | Exposure — how many motorcycles are actually present where crashes happen | Pilot exposure **context** to choose audit sites (explicitly not a crash rate) |
| CCTV vehicle-detection research (e.g., Bangkok YOLO 2026; Bangkok road-environment CNN 2019) | Detector accuracy on selected cameras/videos | Data-quality gate before detection; city-context interpretation; weather-stratified validity | Trust gate → validated detection → context and decisions; detector is a component, not the contribution |

### A10.4 Evidence tiers

| Directly demonstrated by this dataset | Can only be suggested | Requires additional data / field validation |
|---|---|---|
| Which frames are usable and why (per camera, per hour) | That street types reflect stable, long-term usage patterns | Actual traffic flow (vehicles/hour), speed, vehicle-km |
| Detector accuracy on our human-labelled sample | That design mismatches exist at flagged sites | Crash risk or crash rates for any site |
| Visible vehicle composition in usable snapshots, per camera/hour | That rain changes rider behaviour (vs detection or occlusion effects) | Causal effect of rainfall on travel |
| Grouping of these 100 cameras into street types | That patterns generalize to other Bangkok streets | Citywide or multi-season conclusions |
| Statistical association of mix with road class / land use / rain hours within this week | Which sites most deserve manual counts | Whether interventions (bays, lanes, audits) would help |

**Non-claims (repeat):** CCTV snapshots here do not measure traffic flow, speed, crash risk, or causal effects of rainfall.

## A11. Revised framing after the human-label check (16 Nov 2026, CANDIDATE)

**Why:** the pre-registered accuracy check (RQ1, `docs/findings/RQ1_detector_validity.md`) failed for
every detector and every vehicle class. The current detector shows motorcycles as ~12% of visible vehicles
where a careful human count says ~32%, and ~4% vs ~31% at night. An AI labeller (Codex) also failed its
check. A8 planned for this case: "Layer 1 + RQ1 still ship; report honestly."

**Revised working title:** *"Can Bangkok's free CCTV snapshots count who uses the streets? A trust and
validation check."*

| RQ | Role in the revised story | Status |
|---|---|---|
| RQ0 Trust | Headline 1: which frames a computer can use at all | FINAL |
| RQ1 Detector validity | **Headline 2:** the tested off-the-shelf AI finds about 1 in 4 of the motorcycles a person counts (share 12% vs 32%, 100 frames); an AI labeller is not a substitute; a simple correction fixes the pooled share but not per-frame counts (exploratory) | FINAL (+ exploratory) |
| RQ2-RQ4 Typology, context, rain | Illustration of what one would wrongly conclude by trusting the detector (e.g. the rain effect is smaller than the detector error) | Detector output, not validated |
| RQ5 Count-next list | Where manual counts are needed first, since AI counts cannot replace them | Kept |

**Unchanged:** the data engineering (ingest, repair, quality gate, Prefect flow, CI), the scraped sources (now 8: district boundaries added 16 Nov, BMA traffic counts 23 Nov),
the dashboard (it now marks detector numbers "not validated") and every non-claim in A7.

**Next step if more time or data:** confirm the exploratory correction on a fresh labelled set, with a pass
rule written down before labelling.

## A12. Planned vs built (25 Nov 2026, CANDIDATE)

| Part | Planned (A1–A10) | Built |
|---|---|---|
| Quality-gate check | ~200 hand-checked frames | about 65 distinct frames (`docs/reports/A2_A3_pilot_quality.md`) |
| Detector | YOLO11 | 6 detectors compared; the dashboard uses yolo26m at 640 px, confidence 0.25 (none passed) |
| Human labels | ~600 frames, 100 by both labellers | 100 frames by one person, 20 of them also by a second; an AI labeller counted all 600 and was not accepted |
| Pass rule | example: motorcycle F1 ≥ 0.6 | share within ±5 pp and count error ≤ 30% on daytime frames (issue #6, fixed 12 Nov) |
| Street types | 3–5 distinct types | 3 groups that overlap a lot (silhouette about 0.3): a smooth range, AI output only |
| Rain result | motorcycle share in rain vs dry | AI output only; the effect (−2.2 pp) is far smaller than the AI's error (about −20 pp) |
| Road match | confirmed by hand where ambiguous | 28 of 100 matches are ambiguous or nearest-only; kept as a caveat |
| Web sources | 3 core + 3 extra | 8 scrapers (`docs/DATA_SOURCES.md`) |
| Dashboard | map, camera, compare, trust, survey-next | first UI has those; dashboard v2 (live) has Overview, Trust, Validation, Atlas, Pipeline |


# Findings index

Status key: **FINAL** = will not change. **EXPLORATORY** = not part of the pass rule fixed in advance (several had their plan written before running); a lead for future work. **DETECTOR OUTPUT (not validated)** ("AI OUTPUT" in `INSIGHTS.md`) = computed from the vehicle detector, which failed the accuracy check (RQ1). Show these only as "what the AI says", never as measured facts.

**Slides: start with [INSIGHTS.md](INSIGHTS.md)**, the final five insights with number, uncertainty, caveat and source.

| Finding | Question | Status | File |
|---|---|---|---|
| RQ0 Trust | Which frames can AI use, and why do others fail? | **FINAL** | [RQ0_trust_layer.md](RQ0_trust_layer.md) |
| RQ1 Detector validity | Can off-the-shelf AI count road users from these snapshots? | **FINAL** (+ exploratory calibration) | [RQ1_detector_validity.md](RQ1_detector_validity.md) |
| RQ2 Street types | Do cameras group into street types by visible mix? | DETECTOR OUTPUT (not validated) | `docs/reports/A8_analysis_provisional.md` (section RQ2) |
| RQ3 Context | Does street type relate to road class and land use? | DETECTOR OUTPUT (not validated) | same file (section RQ3) |
| RQ4 Rain | Does visible motorcycle share change in rain hours at the same camera? | DETECTOR OUTPUT (not validated): the effect (-2.2 pp) is smaller than the detector's own error (about -20 pp) | same file (section RQ4) |
| RQ5 Count-next list | Which sites deserve a manual count next? | Kept, more useful: AI counts cannot replace manual counts | same file (section RQ5) |
| RQ0b Camera health | Which cameras should an operator fix first (frozen, clock, moved, duplicate)? | **FINAL** (extends RQ0) | `docs/reports/A3b_camera_health.md` |
| RQ1b Can it be fixed? | Do upscaling or newer open-vocabulary detectors fix motorcycles? | EXPLORATORY (plan fixed in issue #49 before running): no | `docs/reports/A6d_resolution_and_open_vocab.md`, RQ1 file Result 5 |
| Context × validity (A15) | Does rain coincide with fewer usable photos? Where does the AI miss most? | EXPLORATORY (plan fixed in issue #64): rain not linked to usable photos; AI worse on primary than secondary roads (lead); no clear view-distance effect | `docs/reports/A9_context_validity.md` |
| Why the AI misses (A16) | Which human-boxed motorcycles does the AI miss? | EXPLORATORY (plan fixed in issue #71): on 20 box frames the AI box-matches 6 of 76 motorcycles (7.9%, CI 2.7-17.7); 84% get no AI box at all, only 6 are found as another class. Main failure = no detection, not a wrong label. Box level is stricter than the headline count ratio (about 1 in 4) | `docs/reports/A10_error_taxonomy.md` |
| Night road visibility (A18) | Which cameras pass the gate at night but show little road? | EXPLORATORY (plan fixed in issue #73): lowest cameras 370, 371, 576, 126; screening score only (eye-rank check by an AI reviewer, Spearman 0.45, needs a human re-check); no clear link to the night AI miss (n = 15) | `docs/reports/A3c_night_visibility.md` |
| Network vs single-camera loss (A19) | How much photo loss is network-wide? | EXPLORATORY (plan fixed in issue #74): 75% of 2,605 lost slots fall in 6 network-wide events (27 Aug outage alone 1,573); the rest is mostly the 5 frozen cameras. Ops rule: 20% or more of cameras lost in a 10-min bin = call the network team, else check the camera (camera-specific under this timing rule; cause unknown) | `docs/reports/A3d_failure_triage.md` |
| Coverage | How many crash records happen near a city camera? | **FINAL**: 26% within 500 m of 278 cameras (our 100 + BMA list); our 100 alone 7.8%. Counts of records, not risk | `docs/reports/A4b_camera_coverage.md` |
| Coverage in time (A17) | When do nearby crash records happen vs when cameras take photos? | EXPLORATORY (plan fixed in issue #72): 22.8% of 372 records near 23 study cameras (CI 17.9-36.0) fall outside the planned 06:00-20:59 snapshot schedule (strict 22:00-05:59, no slots at all: 69 of 372 = 18.5%, CI 15.3-28.5); inside the schedule about 96% of slots are usable. Record times 2025-26 vs one August-2026 week; counts, not risk | `docs/reports/A4c_coverage_time.md` |

**Story (revised 16 Nov, PROPOSAL A11):** the headline findings are RQ0 and RQ1. RQ2-RQ4 are shown as an illustration of what one would wrongly conclude by trusting the detector.

## Project summary (video narrator can read this aloud)

Bangkok has many street cameras, and it is tempting to let AI count the traffic they see. We tested whether that works. We collected 61,319 snapshots from 100 cameras over one week in August 2026. First we checked which photos a computer can trust at all: about 96 percent of the expected photos were usable, but some cameras froze or sent blank images, so a camera being online does not mean its pictures are usable. Then we let several AI models count cars, motorcycles, buses and trucks, and we checked them against 100 photos counted carefully by a person. The result is a warning: the AI showed motorcycles as about 12 percent of visible vehicles, while the person counted about 32 percent, and at night the AI saw only about one motorcycle in twenty. A newer AI that reads images, asked to count instead of a person, was not accurate enough either. A simple correction brought the overall motorcycle share close to the human count, which is a promising lead, but not yet proven. Our data pipeline joins all of this with eight public web data sources such as rain gauges, road maps and crash records, and a dashboard shows it on a map, clearly marking which numbers are checked and which are only what the AI says. In short: free city camera snapshots are useful for checking camera health, but they should not be trusted to count Bangkok's motorcycles without human checks.

(Numbers: `RQ0_trust_layer.md` and `RQ1_detector_validity.md`.)

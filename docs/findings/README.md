# Findings index

Status key: **FINAL** = will not change. **EXPLORATORY** = honest but not pre-registered, a lead for future work. **DETECTOR OUTPUT (not validated)** = computed from the vehicle detector, which failed the accuracy check (RQ1). Show these only as "what the AI says", never as measured facts.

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
| Coverage | How many crash records happen near a city camera? | **FINAL**: 26% within 500 m of 278 cameras (our 100 + BMA list); our 100 alone 7.8%. Counts of records, not risk | `docs/reports/A4b_camera_coverage.md` |

**Story (revised 16 Nov, PROPOSAL A11):** the headline findings are RQ0 and RQ1. RQ2-RQ4 are shown as an illustration of what one would wrongly conclude by trusting the detector.

## Project summary (video narrator can read this aloud)

Bangkok has many street cameras, and it is tempting to let AI count the traffic they see. We tested whether that works. We collected 61,319 snapshots from 100 cameras over one week in August 2026. First we checked which photos a computer can trust at all: about 96 percent of the expected photos were usable, but some cameras froze or sent blank images, so a camera being online does not mean its pictures are usable. Then we let several AI models count cars, motorcycles, buses and trucks, and we checked them against 100 photos counted carefully by a person. The result is a warning: the AI showed motorcycles as about 12 percent of visible vehicles, while the person counted about 32 percent, and at night the AI saw only about one motorcycle in twenty. A newer AI that reads images, asked to count instead of a person, was not accurate enough either. A simple correction brought the overall motorcycle share close to the human count, which is a promising lead, but not yet proven. Our data pipeline joins all of this with six public data sources such as rain gauges, road maps and crash records, and a dashboard shows it on a map, clearly marking which numbers are checked and which are only what the AI says. In short: free city camera snapshots are useful for checking camera health, but they should not be trusted to count Bangkok's motorcycles without human checks.

(Numbers: `RQ0_trust_layer.md` and `RQ1_detector_validity.md`.)

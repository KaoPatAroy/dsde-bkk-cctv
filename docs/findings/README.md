# Findings index

Status key: **FINAL** = will not change. **PROVISIONAL** = computed, but waiting for human labels (about 20-21 Nov) to check the detector. Do not show provisional numbers as final results.

| Finding | Question | Status | File |
|---|---|---|---|
| RQ0 Trust | Which frames can AI use, and why do others fail? | **FINAL** | [RQ0_trust_layer.md](RQ0_trust_layer.md) |
| RQ1 Detector validity | How accurate is the detector per vehicle class, day vs night? | PROVISIONAL (no accuracy yet; labels due about 20-21 Nov) | will be added after labels. Setup: `docs/reports/A6_detection_run.md`, `A6b_moto_candidates.md`, `labeling/README.md` |
| RQ2 Street types | Do cameras group into street types by visible mix? | PROVISIONAL | `docs/reports/A8_analysis_provisional.md` (section RQ2) |
| RQ3 Context | Does street type relate to road class and land use? | PROVISIONAL | same file (section RQ3) |
| RQ4 Rain | Does visible motorcycle share change in rain hours at the same camera? | PROVISIONAL | same file (section RQ4) |
| RQ5 Count-next list | Which sites deserve a manual count next? | PROVISIONAL | same file (section RQ5) |

Final numbers for RQ1 to RQ5 are expected about 22 Nov. They are re-run with one command (`python -m analysis.run`), so the numbers will change but the structure will not. If the motorcycle class fails the accuracy check, RQ2, RQ4 and RQ5 will drop or limit motorcycle claims (PROPOSAL A8). That is a valid, honest result.

## Project summary (video narrator can read this aloud)

Bangkok has many street cameras, but a camera that is online is not always useful for a computer. Some photos are blank, frozen on an old image, or missing. So our project first asks which photos can be trusted. We collected 61,319 snapshots from 100 cameras over one week in August 2026. About 96 percent of the expected photos were usable. The worst camera was usable only about 80 percent of the time, mostly because its picture froze. Next, we used an AI model to count the cars, motorcycles, buses and trucks it can see in the usable photos. We also collected six public data sources: rain gauges, road maps, land use, crash records, older traffic counts and a list of city cameras. A data pipeline joins all of this, and a dashboard shows it on a map. We are careful about what this can say. It shows the share of vehicles that are visible in usable photos. It does not show how many vehicles pass per hour, how fast they go, how risky a road is, or whether rain causes any change. It is a one-week pilot of 100 cameras, and it is a method other people can re-run on more data.

(Check the numbers against `RQ0_trust_layer.md` before recording. The rain and street-type results are not in this summary on purpose, because they are not final yet. Add one sentence about them after about 22 Nov.)

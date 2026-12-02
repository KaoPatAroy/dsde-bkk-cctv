# Final insight list (for the 1 Dec handoff)

**For the slides and the video.** Five insights, each with a number, its uncertainty and a caveat, as the course
asks (PDF: "insights"). Numbers are from the final run of 24 Nov 2026 (every output reproduced, see
`docs/PIPELINE.md`). Every number is traced to its data file in the last section. If a slide needs a number that
is not here, ask the pipeline owner.

Status key (same as `README.md` in this folder): **FINAL** = will not change. **EXPLORATORY** = not
part of the pass rule fixed in advance (several had their plan written before running); say "a lead".
**AI OUTPUT** ("DETECTOR OUTPUT" in `README.md`) = what the detector says; it failed the accuracy check, so never
show it as a measured fact.

How the uncertainty was computed: 95% intervals come from a bootstrap that resamples **cameras**, not photos
(the camera is the unit, so 600 photos from one camera don't count as 600 pieces of evidence).

## One-line story

Free Bangkok CCTV snapshots are good for checking the cameras themselves, but off-the-shelf AI misses about
three motorcycles in four, so on these 100 cameras it should not be trusted to count motorcycles without human checks.

## The five insights

### 1. "Online" is not the same as "usable": 95.9% of planned photos are usable, but losses are uneven (FINAL)

| | |
|---|---|
| **Number** | 60,208 of 62,813 planned 10-minute slots are usable (95.9%). Outside the 27 Aug morning outage: 98.3%. Worst camera 79.7% (camera 150), best 97.3% (camera 250). |
| **Uncertainty** | None from sampling: every slot of the week was checked. It is one week of 100 cameras. |
| **Caveat** | "Usable" means the photo can be read by a computer (not blank, frozen, corrupt or blurred). It does not mean the AI counts it correctly (insight 2). A missing photo means "unknown", never "no vehicles". |
| **So what** | Check each camera's trust card before using its photos for any AI analysis. Frozen photos are the hardest to spot: they look like normal pictures. |
| **Show** | `docs/findings/figures/rq0_trust.png`, a trust card from `RQ0_trust_layer.md`, dashboard Trust page |

### 2. The AI shows motorcycles as 12% of visible vehicles; people counted 32% (FINAL, the headline)

| | |
|---|---|
| **Number** | On 100 photos counted by people (98 cameras): human 31.5% motorcycles, AI 11.7%. Gap **−19.8 percentage points**. By count, the AI finds about **1 in 4** motorcycles (25%). |
| **Uncertainty** | Gap 95% CI −23.9 to −16.0 pp. Count ratio 95% CI 18% to 33%. |
| **Caveat** | 100 photos is a sample, not every photo. Pass rule fixed before any label existed (share within ±5 pp **and** count error ≤ 30%, on daytime test photos): **0 of 6 detectors pass**, for any vehicle class. Two people counted the same 20 photos and agreed well (motorcycles ICC 0.89; shares 44% vs 39%), so the gap is not one person's opinion. |
| **So what** | On the 100 checked photos, the AI's motorcycle share is about 20 pp too low (from −16 pp at dusk to −27 pp at night); other cameras, seasons and detectors were not tested. The safe wording for AI charts stays "share of visible detected vehicles in usable frames". |
| **Show** | `docs/findings/figures/rq1_moto_gap.png`, dashboard Validation page |

### 3. It fails worst at night; big roads are a lead (night: FINAL; road type: EXPLORATORY)

| | |
|---|---|
| **Number** | Night: human 31.0% vs AI 3.8%; the AI finds about **1 in 20** motorcycles (5%). Day: 31.6% vs 12.0%. Primary roads: AI finds 12% of motorcycles (25 cameras); secondary roads: 42% (22 cameras). |
| **Uncertainty** | Night count ratio 95% CI 0% to 12% (20 photos). Primary 5% to 20%; secondary 24% to 59%. The share gaps (−25 vs −15 pp) do overlap, so the road-type split is not settled. |
| **Caveat** | Night is only 20 photos. The road-type split was planned in advance (issue #64) but is not part of the pass rule: call it a lead. Road type goes together with view distance, density and camera placement, and about 22 to 25 cameras per group; the view-distance check itself showed no consistent trend. |
| **So what** | Night photos are where AI counts are least trustworthy; human counts matter most there. Primary-road cameras are worth checking next. |
| **Show** | Day/night bars from `rq1_by_band` in `findings.json`; RQ1 file Result 2 |

### 4. Easy fixes don't fix it (EXPLORATORY)

| | |
|---|---|
| **Number** | 5 more setups (2× upscaling, super-resolution, two open-vocabulary detectors): none passes. Closest, OWLv2: share −1.3 pp but count error 35%. A simple correction brings the overall motorcycle share within 5 pp for 4 of 6 detectors, but per-photo counts stay off by 47% to 75%. An AI labeller (Codex) agrees with people at ICC 0.77 to 0.79 (needed 0.9): not used. On 20 photos with drawn boxes, 84% of human-boxed motorcycles get **no AI box at all**. |
| **Uncertainty** | Correction tested on only 24 photos. "No AI box" 84%, 95% CI 69% to 94% (76 motorcycles, 16 cameras). |
| **Caveat** | The correction is a promising lead, not a validated measurement; the pre-registered verdict stands. The main failure is "not seen at all", not "seen but given the wrong label". |
| **So what** | A bigger model or upscaling the same 352×288 photo did not help. Human counts are the reliable route for now; real higher-resolution photos or video are an untested idea. |
| **Show** | RQ1 file Results 3 to 5; `docs/reports/A6d_resolution_and_open_vocab.md` |

### 5. What the snapshots ARE good for: a camera maintenance list (camera health and coverage: FINAL; triage and Atlas: EXPLORATORY)

| | |
|---|---|
| **Number** | 5 cameras froze (150 and 206 up to about 14 hours of daytime; 395, 938, 939). 75% of the 2,605 lost slots fall in 6 network-wide events (27 Aug outage alone: 1,573). 20 of 56 readable cameras print a time more than 2 minutes off the file-name time. 26% of 4,752 crash records lie within 500 m of one of 278 city cameras (our 100 alone: 7.8%). |
| **Uncertainty** | Camera health and coverage are counts over all data, no sampling. The network rule (20% or more of cameras lost in the same 10 minutes = network event) is a choice; at 10% it is 78%. |
| **Caveat** | The cause of a frozen camera or a network event is unknown from photos alone. Crash records are counts of records near a camera, not risk and not a crash rate. File-name time is taken as the reference for the clock check. |
| **So what** | An operator can act now: call the network team for the 6 events, send a technician to the 5 frozen cameras, check 20 clock settings. The dashboard Atlas (exploratory) lists 35 cameras to check, 20 of the 66 cameras with good photos but no traffic count nearby (at least 90% usable photos and no OTP 2022 or BMA 2026 count within 150 m: places that need a traffic study) and 10 districts with data gaps. None of these lists uses AI counts (one reason quotes the people-vs-AI check on primary roads); the camera list includes a night-visibility screening score that a human has not checked. |
| **Show** | `docs/reports/A3b_camera_health.md`, `A3d_failure_triage.md`, `A4b_camera_coverage.md`; dashboard Atlas page |

## Illustration only: what you would wrongly conclude by trusting the AI (AI OUTPUT)

Use this in the video as a warning, never as a result.

| What the AI says | Why it doesn't hold |
|---|---|
| Rain hours: share of visible detected motorcycles in usable frames −2.2 pp at the same camera (95% CI −2.9 to −1.5, 92 cameras) | The AI's own motorcycle error is about −20 pp, far bigger than −2.2 pp. With only 5 rainy check photos we can't judge whether the AI misses more in rain. Association only, never "rain causes". |
| Three street types: motorcycle-heavy 47, bus corridor 32, truck/van-heavy 21 cameras | Built on the AI's shares of visible detected vehicles in usable frames, which are about 20 pp too low for motorcycles; silhouette about 0.3 means a smooth range, not separate groups. |

## Numbers and where they come from

All paths are from the repo root. `findings.json` = `dashboard/public/data/findings.json`.

| Number | File and field |
|---|---|
| 95.9%, 60,208 / 62,813, worst 79.7% (camera 150) | `findings.json` `rq0` |
| 98.3% outside the outage, best 97.3% (camera 250) | `docs/findings/RQ0_trust_layer.md` |
| 31.5% vs 11.7%, −19.8 pp (−23.9 to −16.0), 25% (18–33%), 100 photos, 98 cameras | `data/gold/eval/rq1_bootstrap.json` band `all` |
| Night 31.0% vs 3.8%, 5% (0–12%); day 31.6% vs 12.0% | same file, bands `night`, `day` |
| 0 of 6 detectors; Codex not accepted | `findings.json` `rq1_verdict` |
| ICC 0.89; Codex ICC 0.77–0.79 | `labeling/eval_set/ai_validation.json` (`human_human_shared` for two people) |
| Two people's shares 44% vs 39% | `docs/findings/RQ1_detector_validity.md` (two-person check) |
| Primary 12% (5–20%, 25 cameras), secondary 42% (24–59%, 22 cameras), share gaps −25 vs −15 pp | `findings.json` `where_ai_misses` |
| OWLv2 −1.3 pp, 35%; calibration within 5 pp for 4 of 6, counts 47–75% off | `findings.json` `fix_attempts`; `data/gold/eval/calibration.json` |
| 84% no AI box (69–94%), 76 motorcycles, 16 cameras | `data/gold/analysis/error_taxonomy.json` `results.overall.missed_entirely` |
| 5 frozen cameras, 20 of 56 clocks | `data/gold/camera_health.parquet`; `docs/reports/A3b_camera_health.md` |
| 2,605 lost, 6 events, 75% (1,947), 27 Aug 1,573; 78% at the 10% rule | `data/gold/failure_triage.json` `thresholds.20`, `thresholds.10` |
| 26% (1,237 of 4,752), 278 cameras; our 100: 7.8% | `data/gold/camera_coverage_summary.json` `union.all.500`, `study_only.all.500` |
| Atlas 35 / 20 / 10 (status exploratory); 66 qualify | `dashboard/public/data/atlas.json`; `docs/reports/A11_evidence_gap_atlas.md` |
| Rain −2.2 pp (−2.9 to −1.5), 92 cameras | `data/gold/analysis/rain_effect.json` scope `all` |
| Street types 47 / 32 / 21, silhouette ~0.3 | `data/gold/analysis/street_types.json` |

What not to say on any slide: `docs/HANDOFF.md` section 4.

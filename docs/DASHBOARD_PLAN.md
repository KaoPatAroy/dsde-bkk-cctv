# Dashboard plan: pages, what each shows, the insight it carries

For the dashboard owner (Boomudm) and the presentation team. The project story is the **reality check**
(PROPOSAL A11): *"Can Bangkok's free CCTV snapshots count who uses the streets?"* The **story is told in the
slides**; the dashboard shows **real data only**. It reflects the new topic by putting the validation data
(AI vs human) and camera health next to the exploration pages, and by labelling every AI-derived number. All data comes from `dashboard/public/data/*.json`
(contract: `data/contract/schema.md`, currently 0.4.0).

## Page map

```
DASHBOARD  (Vite + React, reads dashboard/public/data/*.json)
│
├── 0. VALIDATION page  ★ NEW (real data, no narration)   [#52]  data: findings.json
│   ├── AI vs human, motorcycle share by time of day   findings.rq1_by_band (+ 95% CIs: human_ci95 / ai_ci95 / diff_ci95)
│   │      show : grouped bars day/dusk/night/dawn/all with error bars, n frames per band
│   │      reads: "AI 12% vs human 32% (100 frames); finds ~1 in 4 motorcycles; night ~1 in 20"
│   ├── Detector verdict table                          findings.rq1_verdict + model_eval.json
│   │      show : 6 detectors tested, 0 pass; per-class usable / not usable
│   └── Fix attempts table                              findings.fix_attempts
│          show : calibration / upscaling / newer AI → motorcycle share bias + count error, pass or not
│
├── 1. MAP (camera overview)                            [built — add banner #46]
│      show : 100 cameras on Bangkok map, colour = usable %, layers rain / crash records
│      insight: where the cameras are + which ones are healthy
│      add  : crash-record coverage layer (coverage_points.json): covered vs not within 500 m,
│             cameras as points, caption "counts of records, not risk"           [#67]
│      ⚠ vehicle numbers in popups = AI output
│
├── 2. CAMERA DETAIL                                    [built — hour slider #61]
│      show : hourly photo strip (28 Aug, 06–21h) with AI boxes · timeline · frame-quality strip · context
│      insight: one camera's health over the week + SEE what the AI detects, day vs night
│      data : camera_frames.json + frames/{camera_id}/{HH}.jpg (path null = no usable photo, never 0)
│
├── 3. COMPARE                                          [built — add banner #46]
│      show : week heatmap (share per hour) · click a day → donut A vs donut B
│             A / B = two camera groups, grouped by road class (default: A = primary 50 cams,
│             B = secondary 37), land use, or exploratory street type · "B minus A" difference row
│      insight: relative differences between camera groups AS THE AI SEES THEM
│      ⚠ absolute % not trustworthy (motorcycles undercounted); skip groups with < 9 cameras;
│        street type is built from the AI mix itself (circular)
│
├── 4. TRUST                                            [built — shows verdict; add camera health]
│      show : 100 cameras × 7 days usable-% heatmap · model evaluation verdict table
│      insight: "which camera-days are usable" + "0 of 6 detectors pass"
│      add  : camera health timeline (one strip per camera, 10-min slots, coloured by status,
│             from frame_quality.json) + "fix first" list (findings.camera_health)   [#67]
│             + crash-record coverage figure (findings.coverage: 26% within 500 m of 278 cameras;
│             our 100 alone 7.8%; counts of records, not risk)
│
└── 5. SURVEY NEXT                                      [built]
       show : ranked sites for manual counts · map highlight · CSV download · limitations panel
       insight: "AI can't replace counting people — here is where to count first"
```

## Insight strength (for the demo)

```
STRONG  ★ 0 Validation: AI vs human   ★ 4 Trust: usable photos + cameras to fix first
MEDIUM    0 fix attempts table         5 survey list              4 coverage
WEAK      3 Compare donuts / street types / rain   ← AI output: show only with the "not validated" label
```

## Build order (production first; hosting later)

1. **#52 Validation page** (data only; the story itself lives in the slides).
2. **#46 "Detector output — not validated" banners** on Map, Compare and Survey (when `model_eval.selected === false`).
3. **#61 Camera detail hour slider** with a day/night toggle.
4. **#67:** camera health timeline (Trust) + crash-record coverage layer (Map).
5. Deploy (#17): decided later.

## Wording rules (CLAUDE.md)

- **Shares:** "share of visible detected vehicles in usable frames". Never flow, vehicles per hour, speed, crash
  risk or rate, or a causal rain effect.
- **Crash data:** say "crash records near cameras", never "dangerous".
- **AI numbers:** label them "detector output — not validated".
- **Missing images:** a missing image is missing, not zero traffic.

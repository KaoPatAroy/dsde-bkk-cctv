# Dashboard plan: pages, what each shows, the insight it carries

For the dashboard owner (Boomudm) and the presentation team. The project story is the **reality check**
(PROPOSAL A11): *"Can Bangkok's free CCTV snapshots count who uses the streets?"* The dashboard should tell
that story first (Story page), then let people explore. All data comes from `dashboard/public/data/*.json`
(contract: `data/contract/schema.md`, currently 0.4.0).

## Page map

```
DASHBOARD  (Vite + React, reads dashboard/public/data/*.json)
│
├── 0. STORY page  ★ NEW, default route                [#52]  data: findings.json (all sections ready)
│   ├── 0.1 The temptation
│   │      show : 100 cameras · 61,319 photos · 1 week · 3 sample photos (good / frozen / blank)
│   │      insight: "Bangkok has free street-camera photos — can AI count traffic from them?"
│   ├── 0.2 Can a computer use the photo?            (RQ0)          findings.rq0
│   │      show : big number 96% usable + worst camera 80%
│   │      insight: "Online ≠ usable: some cameras freeze or send blank images"
│   ├── 0.3 Can the AI count?  ★ HEADLINE            (RQ1)          findings.rq1_by_band
│   │      show : bars human vs AI motorcycle share by time of day
│   │             day 32 vs 12 · dusk 24 vs 8 · night 32 vs 4 · dawn 41 vs 22
│   │      insight: "AI misses ~2 of 3 motorcycles; at night ~19 of 20"
│   ├── 0.4 Can we fix it?                           (A12 + calibration)  findings.fix_attempts
│   │      show : upscaling / newer AI / correction → none passes motorcycles
│   │      insight: "Not just low resolution — these AIs can't count Bangkok motorcycles"
│   └── 0.5 What it IS good for                      (A13 + A14 + survey)  findings.camera_health, coverage
│          show : 5 cameras to fix first · 20 camera clocks off · 26% crash records near a camera
│          insight: "Use free cameras for camera health and for planning counts, not for counting"
│
├── 1. MAP (camera overview)                            [built — add banner #46]
│      show : 100 cameras on Bangkok map, colour = usable %, layers rain / crash records
│      insight: where the cameras are + which ones are healthy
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
│      next : camera-health "fix first" list (findings.camera_health: score 0–1 + reasons)
│
└── 5. SURVEY NEXT                                      [built]
       show : ranked sites for manual counts · map highlight · CSV download · limitations panel
       insight: "AI can't replace counting people — here is where to count first"
```

## Insight strength (for the demo)

```
STRONG  ★ 0.3 AI vs human (RQ1)   ★ 0.2 usable photos (RQ0)   ★ 0.5 cameras to fix first (A13)
MEDIUM    0.4 can't fix it (A12)    5 survey list               A14 coverage
WEAK      3 Compare donuts / street types / rain   ← AI output: show only with the "not validated" label
```

## Build order (production first; hosting later)

1. **#52 Story page**: makes the dashboard match the topic.
2. **#46 "Detector output — not validated" banners** on Map, Compare and Survey (when `model_eval.selected === false`).
3. **#61 Camera detail hour slider** with a day/night toggle.
4. **Trust page:** camera-health "fix first" list.
5. Deploy (#17): decided later.

## Wording rules (CLAUDE.md)

- **Shares:** "share of visible detected vehicles in usable frames". Never flow, vehicles per hour, speed, crash
  risk or rate, or a causal rain effect.
- **Crash data:** say "crash records near cameras", never "dangerous".
- **AI numbers:** label them "detector output — not validated".
- **Missing images:** a missing image is missing, not zero traffic.

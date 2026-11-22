# Dashboard plan: pages, what each shows, the insight it carries

For the dashboard owners (Boomudm and Ponsesuto) and the presentation team. The project story is the **reality check**
(PROPOSAL A11): *"Can Bangkok's free CCTV snapshots count who uses the streets?"* The **story is told in the
slides**; the dashboard shows **real data only**. It reflects the new topic by putting the validation data
(AI vs human) and camera health next to the exploration pages, and by labelling every AI-derived number. All data comes from `dashboard/public/data/*.json`
(contract: `data/contract/schema.md`, currently 0.6.0).

## Page map with chart details

```
NAV (story order, built in #82):  Overview │ Trust │ Validation │ Atlas ★ │ Map │ Compare
      each item = short label + 3–6 word subtitle ("Are the photos usable?", "Can the AI count?",
      "What to check next", "Where the cameras are", "Exploratory · AI output"). Camera detail is reached
      from Map / Atlas / the camera-number search. Atlas is hidden when atlas.json is absent.
      Old links: "/survey" → "/atlas?queue=count_by_hand"; "/data-sources", "/storage" → "/".
GLOBAL (every page): one PageHeader = title · subtitle · status badges, then a one-line headline computed
                     from the JSON. One <DataStatusBadge> (photo quality check · people vs AI ·
                     AI output — not validated · crash-record counts · exploratory · mock data).
                     One banner on AI views: "AI output — not validated … See evidence" → /validation  [#46]
                     Plain terms: "usable photo" = passed the quality check; "AI output — not validated".
                     One set of usable-photo levels (types.ts): 95%+ · 85–95% · under 85% (check camera).

══════════════════════════════════════════════════════════════════════════════════════════════
00. OVERVIEW  (route "/")  — key numbers index, no narrative                       [#82]
══════════════════════════════════════════════════════════════════════════════════════════════
 Tiles (number + plain label + 95% range if any + "See evidence →"; missing → "Not available"):
   usable slots (findings.rq0) → Trust · AI vs people day motorcycle share + "about 1 in N" (rq1_by_band)
   → Validation · detectors passing + plain pass rule (rq1_verdict, model_eval decision_detail.rule)
   → Validation · crash-record coverage (findings.coverage) → Map crash layer · Atlas queue sizes → Atlas

══════════════════════════════════════════════════════════════════════════════════════════════
0. EVIDENCE-GAP ATLAS  (route "/atlas")  ★ NEW — the action page              [#82]
══════════════════════════════════════════════════════════════════════════════════════════════
 Data: atlas.json (contract 0.6.0) — 3 queues, each item = camera or district + its own reasons
       (code · plain-language text · source report · value). NO composite score: show reasons as chips.
 ┌ Tabs 0.1  three queues, one per user
 │   "Check this camera"  (BMA camera operations)  35 cameras
 │       chips: frozen · clock setting · low night road visibility (screening) · camera-specific loss
 │   "Count here by hand" (OTP / traffic planners) 20 cameras
 │       chips: usable share · no OTP 2022 sensor within 150 m · primary road (AI weakest)
 │       survey_rank shown small and grey with "NOT_VALIDATED" when present
 │   "Data gap / field audit" (road-safety NGOs)    10 districts
 │       chips: crash records > 500 m from any of 278 cameras / district total
 │       summary line (queue stats): "22.8% of crash records near study cameras fall outside the planned
 │       06:00–20:59 snapshot schedule (CI 17.9–36.0%, 23 cameras)"
 ├ Map 0.2  items of the active tab: camera dots (lat/lon) · districts highlighted via the
 │          coverage layer's district field; click → Camera page
 ├ List 0.3 rows sorted as in the file (most reasons first); each chip's tooltip = reason text + source id
 └ Panel 0.4 caveats[] from atlas.json, always visible
     ("exploratory · AI counts not validated, no item depends on them · counts, not risk")

══════════════════════════════════════════════════════════════════════════════════════════════
1. MAP  (route "/map"; was "/")                                             [built + #67 layer]
══════════════════════════════════════════════════════════════════════════════════════════════
 ┌ Chart 1.1  Bangkok camera map (MapLibre)
 │   marks   : 100 camera dots
 │   colour  : usable % (≥95 green · 85–95 amber · <85 red)        ← cameras.json ai_ready_pct
 │   tooltip : camera id, name, district, usable %, main fail reason
 │   click   : side card → link to Camera page
 │   filters : readiness level · search by id/name
 ├ Layer 1.2 Rain (toggle)            ← camera_hourly_mix.json is_rain → rainy hours per camera
 ├ Layer 1.3 Crash-record coverage (toggle)  ★ NEW            ← coverage_points.json   [#67]
 │   marks   : 4,752 small points; blue = camera within 500 m, red = none within 500 m
 │             cameras: ◆ study (100) · ▲ BMA list (178)
 │   tooltip : district, distance to nearest camera (m), motorcycle involved yes/no, year
 │   caption : "26% of crash records within 500 m of 278 cameras (our 100 alone 7.8%).
 │              Counts of records, not risk."
 └ Legend  : always visible; AI vehicle numbers in popups carry the "not validated" tag

══════════════════════════════════════════════════════════════════════════════════════════════
2. CAMERA DETAIL  (route "/camera/:id")                                  [built + #61 slider]
══════════════════════════════════════════════════════════════════════════════════════════════
 ┌ Chart 2.1  Hourly photo strip  ★                          ← camera_frames.json + frames/
 │   view    : one photo (352×288) with AI boxes, day = 28 Aug, 06:00–21:00
 │   control : hour slider + ▶ play + "Day 10:00 / Night 20:00" toggle
 │   under   : "AI sees N vehicles / M motorcycles at 10:30:12 — detector output, not validated"
 │   empty   : path = null → "No usable photo this hour" (never 0)
 ├ Chart 2.2  Frame-quality strip (week)                     ← frame_quality.json (this camera)
 │   type    : 1-row heat strip, x = time (10-min slots, 7 days), colour = status
 ├ Chart 2.3  Hourly profile (bar)                           ← camera_hourly_mix.json
 │   x = hour 06–21 · y = mean AI vehicles per usable frame · gap = no usable frames
 │   label   : "AI detections per usable photo — not a traffic count"
 └ Card 2.4  Context: road class · land use · district · nearest rain gauge (m) ·
             crash records within 500 m (context, not risk) · health score + reasons

══════════════════════════════════════════════════════════════════════════════════════════════
3. COMPARE  (route "/compare")                                              [built + banner]
══════════════════════════════════════════════════════════════════════════════════════════════
 ┌ Chart 3.1  Week heatmap
 │   x = hour 06–21 · y = day (25–31 Aug) · colour = AI share of chosen class (camera-weighted)
 │   control : class · hour range · all / weekday / weekend
 │   hover   : exact share + n cameras in that cell · click day → 3.2
 ├ Chart 3.2  Group A vs B donuts                            ← cameras.json + camera_hourly_mix.json
 │   group by: road class (default A = primary 50 · B = secondary 37) · street type
│             (no land-use grouping: 83% commercial, other groups 1–11 cameras — remove the button [#67])
 │   donut   : share car / motorcycle / bus / truck · centre = n cameras
 │   row     : "B minus A" in pp per class
 │   note    : grey out groups < 9 cameras; street type is built from the AI mix (circular)
 └ Chart 3.3  Rain vs dry panel                              ← rain_effect.json
     bars: AI motorcycle share dry vs rain per street type + CI · caption "association, AI output"

══════════════════════════════════════════════════════════════════════════════════════════════
4. VALIDATION  (route "/validation")  ★ NEW — the headline data            [#52]
══════════════════════════════════════════════════════════════════════════════════════════════
 ┌ Chart 4.1  AI vs human motorcycle share  ★★               ← findings.json rq1_by_band
 │   type    : grouped bars + error bars (95% CI)
 │   x = day / dusk / night / dawn / all · y = motorcycle share of visible vehicles (%)
 │   bars    : blue = human count · orange = AI (yolo26m)
 │   errors  : human_ci95 / ai_ci95 · label under each group: "n = 55 frames"
 │   headline: "AI 12% vs human 32% · finds ~1 in 4 motorcycles · night ~1 in 20"
 ├ Chart 4.2  Gap by time of day (dot + interval)            ← rq1_by_band diff_ci95
 │   x = gap in pp (0 line marked) · y = band · all intervals left of 0
 ├ Table 4.3  Detector verdict                               ← rq1_verdict + model_eval.json
 │   rows = car / motorcycle / bus / truck · cols = share bias, count error, usable ✓/✗
 │   header  : "6 detectors tested · 0 pass the rule fixed in advance"
 ├ Table 4.4  Fix attempts (exploratory)                     ← findings.json fix_attempts
 │   rows = 11 setups (calibration, upscale ×2/×4, YOLO-World, OWLv2 …)
 │   cols = motorcycle share bias (pp) · count error (%) · passes ✓/✗ · tag "exploratory"
 │   option: dot plot x = share bias, y = count error, pass box drawn (±5 pp, ≤30%)
 └ Chart 4.5  Where the AI misses most (lead)                ← findings.json where_ai_misses (0.5.1)
     bars: AI/human motorcycle ratio, primary vs secondary roads + CI
     caption: "lead, ~25 cameras each; road type goes with view distance & traffic"

══════════════════════════════════════════════════════════════════════════════════════════════
5. TRUST  (route "/trust")                                     [built + #67 timeline]
══════════════════════════════════════════════════════════════════════════════════════════════
 ┌ Card row 5.0  95.9% usable · 100 cameras · 96 ready ≥85% · most common gap = missing
 ├ Chart 5.1  Coverage heatmap (built)                       ← frame_quality.json
 │   x = day · y = camera (worst first) · colour = usable % of expected slots
 ├ Chart 5.2  Camera health timeline  ★ NEW                  ← frame_quality.json   [#67]
 │   x = time (10-min slots, 7 days, 06–21h) · y = camera (worst first)
 │   colour  : ok · frozen · missing · blank · other   (missing ≠ 0)
 │   stands out: 150, 206 frozen ~14 h · 938, 939, 395 long freezes
 ├ List 5.3  Camera health scores (action list = Atlas "Check this camera")                                       ← findings.json camera_health
 │   rows: camera · score 0–1 bar · reasons ("frozen 20% of slots, longest 13.8 h", "clock +328 s")
 │   split: "Fix first (frozen)" · "Clock settings to check"
 └ Panel 5.4  (moved) per-class metrics now live on Validation; Trust links there ("Next: can the AI count?")

══════════════════════════════════════════════════════════════════════════════════════════════
6. SURVEY NEXT  — REPLACED by Atlas "Count here by hand" (#82); "/survey" redirects there
══════════════════════════════════════════════════════════════════════════════════════════════
 ┌ List 6.1  Ranked sites for manual counts                  ← survey_priority.json
 │   rows: rank · camera · reasons · confidence (= rank stability, explained)
 ├ Map 6.2  Selected site highlighted
 ├ Button 6.3  Download CSV
 └ Panel 6.4  Limitations: visible share ≠ flow · crash records = context, not risk ·
              one week · rain = association · AI can't replace manual counts
```

## Insight strength (for the demo)

```
★★ 4.1 AI vs human bars      ★★ 0.x Atlas action queues       ★ 2.1 hourly photos day/night
★  5.2 health timeline
★  1.3 coverage layer          4.4 fix attempts                  5.3 fix-first list
·  3.x Compare (AI output — shown only with the banner)
```

## Build order (production first; hosting later)

1. **#52 Validation page** (data only; the story itself lives in the slides).
2. **#46 "Detector output — not validated" banners** on Map, Compare and Survey (when `model_eval.selected === false`).
3. **#61 Camera detail hour slider** with a day/night toggle.
4. **#67:** camera health timeline (Trust) + crash-record coverage layer (Map).
5. **#82 Atlas page** (atlas.json, contract 0.6.0): three action queues with reason chips.
6. Deploy (#17): decided later.

## Wording rules (CLAUDE.md)

- **Shares:** "share of visible detected vehicles in usable frames". Never flow, vehicles per hour, speed, crash
  risk or rate, or a causal rain effect.
- **Crash data:** say "crash records near cameras", never "dangerous".
- **AI numbers:** label them "detector output — not validated".
- **Missing images:** a missing image is missing, not zero traffic.

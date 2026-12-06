# Dashboard v2 — "Bangkok CCTV Check"

A second dashboard, built from scratch in `dashboard-v2/`, next to the current one in `dashboard/`
(owned by the UI team, untouched). It shows real data only; the narrative lives in the slides.

> **Status (25 Nov 2026): live at <https://cctv.shogunate.cc>** (`docs/LIVE_SITE.md`). Merged into `main` on 23 Nov 2026.
> **v2 is the final UI** for the 1 Dec handoff (decided 25 Nov). Small wording and design fixes are still possible.
> The first UI (`dashboard/`) stays in the repo and in its history.

## Purpose

Answer the revised topic (PROPOSAL A11) in story order, with computed one-line headlines:

1. **Trust**: are the photos usable? (share of planned 10-minute slots with a usable photo)
2. **Validation**: can the AI count? (people vs AI motorcycle counts; the pre-set rule verdict)
3. **Action**: what to check, where no OTP 2022 or BMA 2026 traffic count is within 150 m (places that need a traffic study), or audit next (Atlas, built from non-detector facts). The site shows the file's queue "Count here by hand" as **"No traffic count nearby"** (`QUEUE_TITLES` in `src/lib/wording.ts`)

Street types are AI output, shown one level below Validation
and badged "Exploratory · AI output, not validated".

## Run

```bash
cd dashboard-v2
npm.cmd ci                                        # Windows: npm.cmd (PowerShell blocks npm.ps1)
npm.cmd run dev -- --port 5181 --strictPort       # http://localhost:5181
npm.cmd run build                                 # tsc -b + vite build → dashboard-v2/dist
```

CI: job `dashboard_v2` in `.github/workflows/ci.yml` (runs when `dashboard-v2/**` or `dashboard/public/**` changes).

## Data

Read in place from `dashboard/public/` (`vite.config.ts`: `publicDir: '../dashboard/public'`), read-only,
contract 0.10.0 (`data/contract/schema.md`). No copy. Hourly photos come from `camera_frames_week.json`
(all 7 days, added in 0.7.0; falls back to the one-day `camera_frames.json`): the camera page has a day picker,
and every day page shows that day's photos. Contract 0.8.0 adds every snapshot (`snaps/{camera}/{date}.mp4` +
`.json`, ~1 GB, built by `python -m pipeline.snapshots`, not committed; the live site has them): the day page then
shows "Every snapshot" (click a 10-minute block, Prev / Next, arrow keys, play the day, AI boxes on/off); without
the files it falls back to the hourly photos.

| File | Used for |
|---|---|
| `meta.json` | data week, mock badge, analysis notes |
| `cameras.json` | camera list, districts, usable share per camera, road class, AI shares (only counted on the Pipeline page) |
| `frame_quality.json` | slot index: district pooled share, loss reasons, heat strip, slot strip |
| `findings.json` | rq0 headline, rq1 bands (people vs AI), verdict, camera health, coverage, where_ai_misses, rain_usable, human_agreement, error_taxonomy, clock_check |
| `model_eval.json` | pass rule, per-class and per-lighting metrics, `selected` (drives the not-validated tags) |
| `camera_frames_week.json` (fallback `camera_frames.json`, 28 Aug only) + `frames/` | hourly photos with AI boxes, all 7 days |
| `camera_hourly_mix.json` | rain at the nearest gauge per camera-hour only (the rain line beside the photo) |
| `traffic_counts.json` | nearest OTP 2022 sensor and BMA 2026 count on the camera page (context) |
| `atlas.json` | the three work queues and caveats (optional: absent → nav item hidden, "not computed") |
| `coverage_points.json` | approximate district markers for the `data_gap` queue, shown as "Districts with crash records far from any camera" (centre of each district's crash records) |
| `street_types.json` | exploratory views (`rain_effect.json` is exported but not shown: the AI misses too many motorcycles to compare rain with dry) |

One display asset of v2's own: `dashboard-v2/src/assets/districts.geojson`, 50 district outlines
(OpenStreetMap, ODbL) simplified from the pipeline's OSM scrape by `scripts/export_v2_districts.py`;
fetched on first use. The map shades a district when its row is hovered (Trust districts, Atlas district
queue) and outlines the open district lightly. Not part of the contract.

A second display asset: `dashboard-v2/src/assets/camera_directions.json`, built by
`scripts/export_v2_directions.py`. It holds the approximate TRAFFIC direction for 56 of the 100 cameras: the
camera's own `detail_en` text ("From X towards Y"), with X and Y looked up on OpenStreetMap Nominatim
(cached, at most 1 request/s). A place counts only if its OSM name contains the asked name, it is not a
road or an area, and it lies 150 m to 6 km from the camera. When the text's spelling finds nothing, a
hand-made table (`NAME_ALIASES`, mostly the Thai junction name) is tried; 4 cameras whose note the parser
cannot read are parsed by hand (`TEXT_OVERRIDES`, 1804 from its Thai note). The other 44 have no direction
text (18), name only a road (9), name a place OSM does not have within 6 km (16, e.g. 529 whose English
names a junction across the city), or name the camera's own junction (1). The Trust map draws it as an arrow beside
the dot: off on the city view, on once you drill into a district, camera or day, with a toggle either way. The data has no lens angle or view range, so there is no view cone. The
camera's own text, Thai and English as given, shows in the hover label and on the camera page.

Not used: the vehicle shares in `camera_hourly_mix.json` (the Overview day x hour grid counts planned slots from
`frame_quality.json`), `rain_effect.json`, `survey_priority.json` (the atlas carries `survey_rank`), `thumbs/`.

## Routes and drill tree (HashRouter; the URL holds the state)

Every page follows one header pattern: the page's question, ONE computed answer line, a KPI strip of 3-6
tiles (each a drill link), one primary chart, secondary cards, and technical detail in a closed disclosure.
Validation replaces the KPI strip with a tab bar and two labelled measure cards: its four headline numbers
used four different measures, which a tile row made look comparable.

```
/                                     Overview hub: status line; 6 KPI tiles; day x hour usable grid (all cameras)
                                      + "Needs attention" (by severity); people vs AI by band; why slots failed;
                                      camera map; data-flow strip -> /pipeline
/trust                                City (viewport-fit): KPIs; Districts | Cameras list in its own scroll
                                      (?view=cameras&level=low|medium|high&day=YYYY-MM-DD&sort=); full-height map
/trust/:district                      District: KPIs; camera table; map zoomed to its cameras
/trust/:district/:camera              Camera: KPIs; heat strip + hourly photos (day picker) in the left pane; map on the camera
/trust/:district/:camera/:date        Day (full width): KPIs; 10-minute slot strip; lost-slot runs; that day's photos
/validation                           One frame on every Validation URL: the question, one computed answer line, and
                                      a tab bar (The answer | By time of day | By road and rain | By vehicle type |
                                      Exploratory). The answer: people vs AI on the day photos as two labelled
                                      measures (count ratio, share, bars + 95% whiskers); the rule with the verdict
                                      and the picked detector's motorcycle result; "How we checked" in 4 steps;
                                      link cards that land on each detail. Every block names its photos + detector.
/validation?view=time                 By time of day: band rows (share dumbbell + count-ratio column); row → band
/validation/band/:band                Band (dawn/day/dusk/night/all): same two measures; per-type table by light
/validation/band/day/road             By road and rain (day photos): of every 10 (dot + 95% range), share gap;
                                      ?view=road redirects here
/validation?view=classes              By vehicle type vs the rule (limits in the headers); fixes tried in a closed
                                      disclosure; ?view=technical redirects here
/validation/exploratory/street-types  AI output, not validated; the old `rain` and `road-class` links open By road and rain
/atlas?queue=&item=                   Atlas (viewport-fit): 3 queue tiles; compact list with reason filter;
                                      map + selected-item reasons + caveats on the right; CSV
/pipeline, /pipeline/:node            How the data flows: real stages (pipeline/flows.py), 8 outside sources,
                                      5 dashboard views; each box opens its detail (files, numbers from the JSON,
                                      source URL, limit, link to the result)
```

At >= 1280 px every route fits the viewport (checked at 1440x900); from 1024 to 1279 px Overview, Atlas and Pipeline scroll the page instead of squeezing their cards, and every other route still fits at 1024x768. Overview has two sub-views (At a glance, Breakdowns) and Validation has one tab bar over its views (the answer page scrolls inside its pane below 1440x900); lists and long content scroll inside their panes. Chart marks share one hover/focus tooltip; Overview charts have Chart/Table twins.

The breadcrumb is derived from the URL alone (e.g. `Trust › ราชเทวี › CAM-150 › 28 Aug`); the up-arrow and
every crumb go up one or more levels; browser back/forward work. A camera under the wrong district redirects
to its canonical URL. Camera search strips leading zeros (`0150` → `150`), suggests up to 8 matches while
typing (number prefix, Thai name or district; arrows/Enter/Escape), and unknown numbers get a friendly
message.

**Clicks land on exactly what was clicked.** A heatmap cell opens Trust with `?day=&hour=` (hour runs as
`?hour=9-11`); the header, tiles, list and map all follow that window, and `?level=` scopes them the same
way. In hour view a camera is "n of 6 slots" (all usable / some lost / none usable), not the 95/85 levels,
which would turn one lost slot into "under 85%". Camera rows, map dots and camera heat cells carry the hour
to the day page, which outlines it. Queue links carry `&reason=` where the label names one reason. The example-photo level with human vs AI boxes is not in the data, so it is not shown.

**Camera issues** (`components/CameraIssues.tsx`, `data/cameraIssues.ts`). For a camera on the Atlas list "Check
this camera", every hour (heatmap) and 10-minute slot (day strip) with an issue carries a small dot in the issue's
chip colour, always on; on the strip the frozen issue is the frozen pattern itself. The camera-specific loss dot marks only lost slots
that are not frozen (blank, missing, corrupt), so it never doubles the frozen marks; the Atlas count it quotes
still includes frozen slots, and its details say so. Clock setting touches every
photo, so it is one purple bar with a clock icon over the hour axis / strip (`IssueSpanFlags`), and its chip
carries the same clock icon everywhere. Under the heatmap / strip the
legend is a row of issue pills: hover or focus one for its details (what was measured, where it shows, a photo
link), click it to show that issue alone (its cells in full colour, the rest faded, the week's longest frozen
run outlined in ink, night hours underlined) with a note (own Hide). The shown issue is `?issue=<code>` in the
URL, so heatmap clicks, "See a photo", previous/next day and the Atlas row's "Where it shows" link carry it; a
day page then opens the photo viewer on the first marked slot. The photo viewer and hourly photos name the
issues of the photo shown.

## Chart per data job

| Level | Chart | Why |
|---|---|---|
| Trust city / district | dot on a fixed 0–100% axis, light bar = camera range, n as text | usable share is a rate; no area encoding |
| Trust camera | calendar heat strip, 7 days × 16 hours, category per hour | missing / blank / frozen / other are distinct (pattern + colour), "no planned slot" differs from missing |
| Trust day | categorical 10-minute slot strip | each block is one planned slot; hover shows the file-name time |
| Validation all / band | dumbbell: filled dot = people, hollow ring = AI, bars = 95% range | paired comparison with uncertainty |
| Road type | sorted dot + 95% range, per-10 scale, n cameras | ratio with uncertainty |
| Street types | 100% composition bar | composition of shares |
| Atlas | list with reason chips + synced mini map | list is the work order; map is context |

## Design tokens ("soft canvas", light only)

Defined on `:root` in `dashboard-v2/src/styles.css`.

| Token | Value | Use |
|---|---|---|
| `--bg` | `#f3f4f6` | page |
| `--card` / `--border` | `#ffffff` / `#e5e7eb` | cards (radius 12px, hairline border) |
| `--text` / `--text-2` / `--text-3` | `#111827` / `#374151` / `#555e6c` | hierarchy |
| `--accent` / `--accent-strong` / `--accent-soft` | `#2563eb` / `#1d4ed8` / `#dbeafe` | the one accent: links, AI marks, selection |
| `--people` | `#374151` | people marks (filled) vs AI (hollow blue) |
| `--ok` / `--neutral` / `--bad` | `#15803d` / `#6b7280` / `#b91c1c` | status only (green good, grey neutral/middle level, red bad), always with icon + text; no amber (nothing is an owner decision) |
| `--class-moto` / `--class-car` / `--class-bus` / `--class-truck` | orange `#ea580c` / green `#16a34a` / two labelled slates `#334155`, `#64748b` | vehicle classes (orange so a motorcycle is never the accent blue) |
| `--pill-h`, `--fs-xs` | 22px, 12px | one pill spec; 12px text floor |
| slot categories | green (usable), grey hatch (missing), light grey (blank), slate dots (frozen), red stripes (other) | heat and slot strips |

Font: IBM Plex Sans Thai 400/500/600 (`@fontsource`). Motion (`motion/react`): drill slide/fade 220 ms,
map fly-to on selection, one-time count-up of headline numbers, chart marks tween on change;
`MotionConfig reducedMotion="user"` and the count-up honour prefers-reduced-motion.

## Decisions

- **Logic ported, UI not**: `roundHalfUp`, `readinessLevel` (classifies on the value rounded to 0.1),
  READINESS 95/85, formatters, `fetchJsonCached`, and the Raw → camel mappers come from branch
  `ui/82-atlas-redesign`. One percent formatter (`formatPercent`, half-up, one decimal); JSON precomputed
  values (`rq0.usable_pct`, `ai_ready_pct`) are shown as given.
- **AI tags**: `model_eval.selected !== true` → every AI number carries "AI output — not validated" and the
  top bar shows the same status; AI shares carry "Share of visible detected vehicles in usable frames."
- **Slots**: `ts` in `frame_quality.json` is the capture time, so a slot is the 10-minute bucket holding it
  (no collisions in this data). Buckets with no row are "no planned slot", never "missing".
- **District markers** (`data_gap` queue) are the centre of that district's crash records, labelled approximate.
  The queue ranks districts by MOT crash records more than 500 m from any of 278 cameras (our 100 + BMA list);
  it is not missing camera data, so v2 shows it as "Districts with crash records far from any camera"
  (display mapping only; `atlas.json` is unchanged). Selecting one flies no closer than zoom 10.5.
- **Small n**: one constant flags any group of 10 or fewer cameras or frames with a "small n" pill.
- **Shared outage note**: computed from `frame_quality` (every camera with no usable slot in the same hours),
  never hardcoded; worded "a shared outage, not zero traffic".
- **Map**: OpenFreeMap positron (`https://tiles.openfreemap.org/styles/positron`, no key, attribution shown);
  if the style cannot load, a plain background with camera dots is shown instead.
- **Libraries**: as pinned in the task, except d3-hierarchy, d3-selection, d3-transition, d3-shape and
  d3-interpolate are not installed: React owns the DOM, `motion` does the tweens, and no treemap is used
  (a rate is not an area). `@types/geojson` is pinned for the map types.
- **Rain**: shown as photo context only (Trust tile "Usable photos in rain", rain line beside the hour photo) and as a
  row split in the people check (By road and rain). The AI dry-vs-rain motorcycle comparison was removed on 25 Nov.
  So was the AI motorcycle share by road class: the AI misses more on primary roads than on secondary ones, so the
  difference between roads may be the AI's own error. By road and rain shows the roads against the people check.
- **Two detectors, named where their numbers appear**: AI shares, photo counts and exploratory views come
  from the dashboard detector (`meta.detector`, yolo26m-640); the per-class tables come from the detector
  tested in `model_eval.config` (rtdetr-x-640, day test frames, n = 24). `fix_attempts` is shown as an
  exploratory table on Validation.
- **Robustness**: malformed URLs decode safely; an error boundary keeps the shell alive; unknown atlas
  queues/items and `CAM-150`-style camera ids redirect to canonical URLs. Maps add dots on `style.load`,
  resize with their box, and fall back to plain dots on failure or after 15 s. Drill transitions do not wait
  for an exit animation. Heat and slot strips are one tab stop each with arrow-key roving focus and a live
  detail line.
- **Desktop first** (≥1280, checked at 1440×900 and 1024×768). Phone/tablet layouts stack but are not polished.
- **Map room** (6 Dec): list left, map right from 820 px (820–1023: the map is pinned while the list scrolls when the window is at least
  640 px tall, and unpinned while expanded; ≥1280 the
  map column is wider); below 820 the map stacks under the list. Below 1024 a map is `min(68vh, 560px)` tall.
  The key starts folded on a map smaller than 560×460 and open on a larger one; expanded, it starts open above
  600 px window width and folded on a phone (set inside MapView from the map's own box, not by the page).
  Expanded on a phone, the list is a bottom sheet that starts small (title, search, picked place) and opens with
  "List"; the map credit and key sit above it. Framing leaves out the panel (left column or sheet) so no dot is under it.

## Known gaps

- Phone/tablet not polished; the map code (MapLibre) is its own ~1.1 MB chunk.
- No example photo with human vs AI boxes (not in the data).
- The committed hourly photos were picked before the fix in #106: 6,675 of 10,577 are usable frames but not the one
  closest to HH:30 (each photo shows its own time).

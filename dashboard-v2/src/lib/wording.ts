// Fixed reader-facing wording (CLAUDE.md "Claims", task wording rules). Use these constants; do not
// paraphrase them in components.

/** The metric claim, word for word. Show it wherever an AI vehicle share appears. */
export const METRIC_CLAIM = 'Share of visible detected vehicles in usable frames.'

export const AI_NOT_VALIDATED = 'AI output — not validated'
export const EXPLORATORY_BADGE = 'Exploratory'

export const CLOCK_NOTE = 'Camera clock setting differs; the file-name time is the reference.'
/** One short line under a usable hour photo. */
export const PHOTO_OK_NOTE = 'AI boxes, not checked by people.'
export const RAIN_NOTE = 'Association in this data week, not a causal effect.'
/** Rain counts from this many mm in the hour (same cut-off as the dry-vs-rain comparison). */
export const RAIN_MIN_MM = 0.5
export const RAIN_DEFINITION = 'Rain = nearest BMA gauge, at least 0.5 mm in the hour.'
export const RAIN_GAUGE_NOTE = 'Measured at a BMA rain gauge, not at the camera. Rain is very local, so the road in the photo may look dry or wet.'

export const PP_NOTE = 'pp = percentage points.'

/** Exploratory rain view: the warning card (why no rain effect is reported). Visible text stays short; the rest is in the notes. */
export const RAIN_WARNING = {
  title: "Why we don't report a rain effect",
  inside: "Inside the AI's error",
  notSmaller: "Not clearly smaller than the AI's miss",
  noComparison: 'No comparison',
  /** change = rain minus dry (signed), miss = absolute; both from the data, in points. */
  summary: (change: number, miss: number) => `Motorcycle share: ${Math.round(Math.abs(change))} points ${change < 0 ? 'lower' : 'higher'} in rain vs ${Math.round(Math.abs(miss))} points missed`,
  barChange: 'Rain minus dry',
  barMiss: 'AI minus people, day',
  /** Screen-reader text of one bar: its label, value and 95% range. */
  barLabel: (label: string, value: string, range: string | null) => `${label}: ${value}${range ? `, 95% range ${range}` : ''}`,
  /** The full sentences, for the folded notes. */
  takeaway: (miss: number, change: number) => `Even on day photos the AI misses about ${miss} points of the motorcycle share people see. A ${change}-point change in rain sits inside that error, and the AI may miss more in rain, so this data can't separate an AI miss from a real change in the mix.`,
  fallback: "This change is not clearly smaller than the AI's own miss on day photos, so it stays a lead until people check rain photos.",
  photoQuality: (verdict: string) => `Photo quality in rain: ${verdict}`,
  exampleLink: (label: string) => `See a rain photo: ${label}`,
  notes: (nCameras: number, qualityCameras: number | null) => [
    `Points = percentage points. Rain minus dry hours: same camera and date, hours 13:00–17:59, ${nCameras} cameras. AI minus people: share of motorcycles among visible detected vehicles in usable people-checked day photos. Bars show the size; the thin line on each bar is its 95% range.`,
    qualityCameras != null && qualityCameras !== nCameras ? `Photo quality in rain uses ${qualityCameras} cameras, a different set from the ${nCameras} here.` : null,
    RAIN_DEFINITION,
  ],
}

/** The rain-hours chart card (same camera and date, within the afternoon window the comparison uses). */
export const RAIN_CHART_SUB = `Same camera and date, 13:00–17:59. ${RAIN_DEFINITION}`

/** Trust city: the "Usable photos in rain" tile (photo quality, not AI output). */
export const RAIN_TILE = {
  label: 'Usable photos in rain',
  noChange: 'No clear change',
  tipLabel: 'About usable photos in rain',
  sub: (nCameras: number | null, filtered: boolean) => `rain vs dry hours · ${nCameras != null ? `${nCameras} cameras` : 'cameras not available'}${filtered ? ' · not filtered' : ''}`,
  /** The answer first, then what it is. */
  tip: (verdict: string, mean: string, range: string | null) =>
    `${verdict}: mean ${mean}${range ? `, 95% range ${range}` : ''}. Photo quality, not AI output. Same camera and hour. ${RAIN_DEFINITION} ${RAIN_NOTE}`,
}

/** Hour page: one short line beside the photo; what "nearest gauge" means is in the tip. */
export const RAIN_LINE = {
  rain: (mm: number) => `${mm.toFixed(1)} mm rain`,
  dry: 'No rain',
  missing: 'Rain: not available',
  loading: 'Rain: loading…',
  gaugeDistance: (distance: string) => `gauge ${distance}`,
  tipLabel: 'About this rain reading',
  tip: (name: string | null) => `${name ? `Gauge: ${name}. ` : ''}Measured at the gauge, not at the camera; rain is very local. Rain = 0.5 mm or more in the hour.`,
}

/** Shown in place of a value that the data does not have (never 0). */
export const NOT_AVAILABLE_TEXT = 'not available'

/** "726 m" under 1 km, "1.5 km" from 1 km up; null when unknown. */
export function gaugeDistanceText(meters: number | null | undefined): string | null {
  if (meters == null || !Number.isFinite(meters)) return null
  return meters >= 1000 ? `${(meters / 1000).toFixed(1)} km` : `${Math.round(meters)} m`
}
export const MISSING_NOTE = 'A missing image is not zero vehicles: the camera simply gave no photo.'
export const CRASH_NOTE = 'Crash records are counts, not risk.'

/** Groups this small are flagged "small n" (cameras or frames, whichever the row counts). */
export const SMALL_N = 10
export const SMALL_N_NOTE = `Small n: ${SMALL_N} or fewer cameras or frames. Read as a direction only.`

/** fix_attempts id prefix (before ":") → what that group of setups tried (findings.json). */
export const FIX_GROUPS: Record<string, string> = {
  calibration: 'add calibration to a detector setup',
  upscale_or_open_vocab: 'use upscaled input or an open-vocabulary detector, plus calibration',
}

export const BAND_LABELS: Record<string, string> = {
  day: 'Day',
  dusk: 'Dusk',
  night: 'Night',
  dawn: 'Dawn',
  all: 'All bands',
}

export const CLASS_LABELS: Record<string, string> = {
  car: 'Cars',
  motorcycle: 'Motorcycles',
  bus: 'Buses',
  truck: 'Trucks / vans',
  person: 'Person (includes riders)',
  bicycle: 'Bicycles',
}

export const ROAD_CLASS_LABELS: Record<string, string> = {
  trunk: 'Trunk road',
  primary: 'Primary road',
  secondary: 'Secondary road',
  tertiary: 'Tertiary road',
  unclassified: 'Minor road',
}

export function roadClassLabel(value: string | null | undefined): string {
  if (!value) return 'Road class not available'
  return ROAD_CLASS_LABELS[value] ?? value
}

/** Atlas reason codes → short plain labels (from ui/82-atlas-redesign AtlasPage). Texts are never rewritten. */
export const REASON_LABELS: Record<string, string> = {
  frozen: 'Frozen image',
  clock_setting: 'Clock setting',
  camera_specific_loss: 'Camera-specific loss',
  night_visibility: 'Dark night view (screening)',
  usable_share: 'Usable photos',
  no_otp_sensor: 'No traffic count nearby',
  primary_road: 'Road priority',
  uncovered_records: 'Records > 500 m from cameras',
  district_total_records: 'District record total',
}

/** Chip text where the mixed chip colour would be too light to read (WCAG AA on the chip background). */
export const REASON_TEXT_COLORS: Record<string, string> = { night_visibility: '#854d0e' }

/** One colour per reason type (Atlas pills, filter chips, detail list, issue bars on heatmap / strip).
 * Frozen = the strip's frozen swatch. Issue colours checked with the dataviz palette validator. */
export const REASON_COLORS: Record<string, string> = {
  frozen: '#475569',
  clock_setting: '#7c3aed',
  camera_specific_loss: '#be123c',
  night_visibility: '#ca8a04',
  usable_share: '#15803d',
  no_otp_sensor: '#0f766e',
  primary_road: '#0369a1',
  uncovered_records: '#a21caf',
  district_total_records: '#57534e',
}

export const QUEUE_NOUNS: Record<string, [string, string]> = {
  check_camera: ['camera to check', 'cameras to check'],
  count_by_hand: ['camera to count by hand', 'cameras to count by hand'],
  data_gap: ['district with crash records far from cameras', 'districts with crash records far from cameras'],
}

/**
 * Display titles that replace an atlas.json queue title in this site (the file is not edited). data_gap
 * ranks districts by crash records more than 500 m from any camera; it is not missing camera data.
 */
export const QUEUE_TITLES: Record<string, string> = {
  data_gap: 'Crash records far from any camera',
}

/** Short queue names for compact lists ("check · count by hand · far from cameras"). */
export const QUEUE_SHORT: Record<string, string> = {
  check_camera: 'check',
  count_by_hand: 'count by hand',
  data_gap: 'crash records far from cameras',
}

export function queueTitle(queue: { id: string; title: string }): string {
  return QUEUE_TITLES[queue.id] ?? queue.title
}

/** Atlas reason source codes → readable names (the code stays in the hover title). */
export const SOURCE_LABELS: Record<string, string> = {
  RQ0: 'Photo quality check',
  A3b: 'Camera health check',
  A3c: 'Night visibility screening',
  A3d: 'Camera-specific loss check',
  A4: 'OTP 2022 sensor match',
  A4b: 'Crash-record coverage',
  A4c: 'Crash records vs snapshot hours',
  A9: 'People vs AI check by road class',
}

/** Abbreviations and terms, expanded on first use or in a glossary tip. */
export const GLOSSARY: Record<string, string> = {
  BMA: 'Bangkok Metropolitan Administration (city government; cameras, rain gauges)',
  OTP: 'Office of Transport and Traffic Policy and Planning (traffic sensors, 2022)',
  MOT: 'Ministry of Transport (crash records)',
  LDD: 'Land Development Department (land use)',
  'pp / points': 'percentage points: the gap between two percentages (e.g. 30% vs 10% is 20 points)',
  'count ratio': "AI motorcycles per photo ÷ people's motorcycles per photo; \"1 in 4\" means the AI finds about one of every four motorcycles people count",
  share: 'motorcycles as a % of all visible vehicles counted in the same photos (a different number from the count ratio)',
  detector: 'the AI model that draws a box around each vehicle it sees in a photo',
  'photo / frame': 'one CCTV snapshot; "frame" in the results files',
  'tune / test half': 'the labelled photos were split in two: detector settings were picked on the tune half, and the verdict was judged only on the test half',
  '95% range': 'the range the value would likely fall in with a different sample of cameras (camera-level)',
  'share gap': "the AI's share of visible vehicles minus people's, in percentage points; minus means the AI shows too few",
  'count error': "the average miss in the count per photo, as a % of people's average count (0% = perfect)",
  'boxes found / correct': "found = of the boxes people drew, the share the AI also drew; correct = of the boxes the AI drew, the share that match a person's box",
  'small n': `${SMALL_N} or fewer cameras or photos in the group; read the number as a direction only`,
  'AI only': 'numbers made by the AI detector alone, with no people check behind them',
  'usable frames': 'photos that passed the quality check: not missing, blank, frozen or otherwise broken',
  labeller: 'whoever draws the reference boxes or counts the vehicles on a photo; an "AI labeller" is an AI doing that job instead of a person',
  silhouette: 'a 0 to 1 score of how clearly cameras fall into separate groups; about 0.3 means the groups overlap a lot',
  'k-means vs Ward': 'two common ways to group similar cameras; "agree poorly" means they put many cameras in different groups',
}

/** Reasons in the check queue, faults first, with the words used in breakdown lines. */
const BREAKDOWN: Array<[string, string]> = [
  ['frozen', 'frozen'],
  ['camera_specific_loss', 'camera-specific loss'],
  ['clock_setting', 'clock setting'],
  ['night_visibility', 'dark-night screening'],
]

/**
 * "5 frozen, 6 camera-specific loss, 20 clock setting, 10 dark-night screening" for check_camera (atlas.json
 * reason codes, counted per item); null for other queues. Items can carry more than one reason.
 */
export function queueBreakdown(queue: { id: string; items: Array<{ reasons: Array<{ code: string }> }> }): string | null {
  if (queue.id !== 'check_camera') return null
  const counts = new Map<string, number>()
  queue.items.forEach((item) => new Set(item.reasons.map((reason) => reason.code)).forEach((code) => counts.set(code, (counts.get(code) ?? 0) + 1)))
  const known = BREAKDOWN.filter(([code]) => counts.get(code)).map(([code, word]) => `${counts.get(code)} ${word}`)
  const other = [...counts].filter(([code]) => !BREAKDOWN.some(([known]) => known === code)).map(([code, n]) => `${n} ${code}`)
  const parts = [...known, ...other]
  if (!parts.length) return null
  const total = [...counts.values()].reduce((sum, n) => sum + n, 0)
  return `${parts.join(', ')}${total > queue.items.length ? '; some cameras have more than one' : ''}`
}

export function queueCountText(queueId: string, n: number, fallback: string): string {
  const nouns = QUEUE_NOUNS[queueId]
  return nouns ? `${n} ${n === 1 ? nouns[0] : nouns[1]}` : `${n} ${fallback}`
}

/** Full-screen photo (Trust day / hour page): short labels only. */
export const PHOTO_FULL = {
  openLabel: 'View the photo full screen',
  openTitle: 'View the photo full screen (F)',
  close: 'Close',
  closeLabel: 'Close full screen (Esc)',
  closeTitle: 'Close (Esc or F)',
  dialogLabel: (what: string) => `Full-screen photo: ${what}`,
  boxes: 'AI boxes',
  boxKey: 'Box colours',
  prev: 'Prev',
  next: 'Next',
  prevHour: 'Prev hour',
  nextHour: 'Next hour',
  play: 'Play',
  pause: 'Pause',
  noPhoto: 'No photo',
  usable: 'Usable',
  controls: 'Photo controls',
} as const

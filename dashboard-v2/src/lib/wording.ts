// Fixed reader-facing wording (CLAUDE.md "Claims", task wording rules). Use these constants; do not
// paraphrase them in components.

/** The metric claim, word for word. Show it wherever an AI vehicle share appears. */
export const METRIC_CLAIM = 'Share of visible detected vehicles in usable frames.'

export const AI_NOT_VALIDATED = 'AI output — not validated'
export const EXPLORATORY_BADGE = 'Exploratory · AI output, not validated'

export const CLOCK_NOTE = 'Camera clock setting differs; the file-name time is the reference.'
export const RAIN_NOTE = 'Association in this data week, not a causal effect.'
export const MISSING_NOTE = 'A missing image is not zero vehicles: the camera simply gave no photo.'
export const CRASH_NOTE = 'Crash records are counts, not risk.'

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
  no_otp_sensor: 'No OTP sensor nearby',
  primary_road: 'Primary road',
  uncovered_records: 'Records > 500 m from cameras',
  district_total_records: 'District record total',
}

export const QUEUE_NOUNS: Record<string, [string, string]> = {
  check_camera: ['camera to check', 'cameras to check'],
  count_by_hand: ['camera to count by hand', 'cameras to count by hand'],
  data_gap: ['district with a data gap', 'districts with a data gap'],
}

export function queueCountText(queueId: string, n: number, fallback: string): string {
  const nouns = QUEUE_NOUNS[queueId]
  return nouns ? `${n} ${n === 1 ? nouns[0] : nouns[1]}` : `${n} ${fallback}`
}

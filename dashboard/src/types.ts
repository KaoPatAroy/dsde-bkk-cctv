export type CameraStatus = 'active' | 'review'

// One set of usable-photo levels for every page (Map, Trust, Camera). Values are % of planned 10-min slots
// that gave a usable photo (passed the quality check).
export const AI_READY_REVIEW_THRESHOLD = 85
export const AI_READY_HIGH_THRESHOLD = 95

export type ReadinessLevel = 'high' | 'medium' | 'low'

export const READINESS_COLORS: Record<ReadinessLevel, string> = { high: '#8bd936', medium: '#f1b84b', low: '#ef6548' }

export const READINESS_LABELS: Record<ReadinessLevel, string> = {
  high: `${AI_READY_HIGH_THRESHOLD}%+ usable`,
  medium: `${AI_READY_REVIEW_THRESHOLD}–${AI_READY_HIGH_THRESHOLD}% usable`,
  low: `Under ${AI_READY_REVIEW_THRESHOLD}% usable · check camera`,
}

/** Round half-up to `digits` decimals; the epsilon absorbs float error (0.9595 * 100 = 95.94999…). */
export function roundHalfUp(value: number, digits = 1): number {
  const factor = 10 ** digits
  return Math.round(value * factor + 1e-9) / factor
}

/**
 * `percentage` is 0–100. Classified on the value rounded to 0.1, i.e. the number the page shows,
 * so a shown "85.0%" is always in the 85–95% band. null = no data (never treated as 0).
 */
export function readinessLevel(percentage: number | null | undefined): ReadinessLevel | null {
  if (percentage == null || !Number.isFinite(percentage)) return null
  const shown = roundHalfUp(percentage, 1)
  if (shown >= AI_READY_HIGH_THRESHOLD) return 'high'
  if (shown >= AI_READY_REVIEW_THRESHOLD) return 'medium'
  return 'low'
}

export interface StreetTypeDefinition {
  streetType: string
  nCameras: number
  description: string
  color: string
}

export interface DashboardMeta {
  contractVersion: string
  generatedAt: string
  isMock: boolean
  provisional: boolean
  provisionalReason: string | null
  dateStart: string
  dateEnd: string
  sectionsPending: string[]
  analysisNotes: {
    streetTypes: string | null
    rainEffect: string | null
    surveyPriority: string | null
  }
}

export interface Camera {
  cameraId: string
  location: string
  locationSource: string
  locationDetail: string
  locationEn: string
  locationDetailEn: string
  latitude: number
  longitude: number
  ipAddress: string
  imageCount: number
  status: CameraStatus
  streetType: string | null
  /** Rounded to 0.1 for display. */
  aiReadyPercentage: number
  /** Unrounded 0-100; classify usable-photo levels on this. */
  usablePercentage: number
  carShare: number | null
  motorcycleShare: number | null
  busShare: number | null
  truckShare: number | null
  personMean: number | null
  roadClass: string | null
  landUse: string | null
  district: string | null
  framesOk: number
  mainFailReason: string | null
  crashes500m: number | null
  rainyHours: number | null
  rainHoursObserved: number
  nearestRainStation: string | null
  rainStationDistM: number | null
  thumb: string | null
}

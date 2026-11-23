// Usable-photo levels, one set for every page. Values are % of planned 10-min slots that gave a usable
// photo (passed the quality check). Ported from ui/82-atlas-redesign `types.ts`.

export const AI_READY_REVIEW_THRESHOLD = 85
export const AI_READY_HIGH_THRESHOLD = 95

export type ReadinessLevel = 'high' | 'medium' | 'low'

export const READINESS_LABELS: Record<ReadinessLevel, string> = {
  high: `${AI_READY_HIGH_THRESHOLD}%+ usable`,
  medium: `${AI_READY_REVIEW_THRESHOLD}–${AI_READY_HIGH_THRESHOLD}% usable`,
  low: `Under ${AI_READY_REVIEW_THRESHOLD}% usable · check camera`,
}

/**
 * Round half-up to `digits` decimals on the magnitude, then reapply the sign (−1.45 → −1.5). The epsilon
 * absorbs float error (0.9595 * 100 = 95.94999…).
 */
export function roundHalfUp(value: number, digits = 1): number {
  const factor = 10 ** digits
  const magnitude = Math.round(Math.abs(value) * factor + 1e-9) / factor
  return value < 0 ? -magnitude : magnitude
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

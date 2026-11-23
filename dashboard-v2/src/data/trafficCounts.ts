// traffic_counts.json (contract 0.9.0): nearest OTP 2022 sensor and BMA 2026 intersection count per camera.
// Context only: neither is the photo week, and BMA counts have no motorcycle class.
import { useResource } from './client'

export const COUNT_CLASSES = ['car', 'van', 'bus', 'minibus', 'truck', 'three_wheeler'] as const
export type CountClass = (typeof COUNT_CLASSES)[number]

export interface TrafficCounts {
  otp: { name: string | null; distM: number | null; period: string }
  bma: { crossroads: string | null; roads: string | null; distM: number | null; nDays: number | null; firstDate: string | null; lastDate: string | null; shares: Partial<Record<CountClass, number | null>> }
}

interface RawRow {
  camera_id: string
  otp: { name?: string | null; dist_m?: number | null; period?: string }
  bma: { crossroads?: string | null; roads?: string | null; dist_m?: number | null; n_days?: number | null; first_date?: string | null; last_date?: string | null; shares?: Record<string, number | null> }
}

function mapCounts(raw: RawRow[]): Map<string, TrafficCounts> {
  if (!Array.isArray(raw)) throw new Error('Not a traffic counts file')
  return new Map(raw.map((row) => [String(row.camera_id), {
    otp: { name: row.otp?.name ?? null, distM: row.otp?.dist_m ?? null, period: row.otp?.period ?? '2022' },
    bma: {
      crossroads: row.bma?.crossroads ?? null, roads: row.bma?.roads ?? null, distM: row.bma?.dist_m ?? null,
      nDays: row.bma?.n_days ?? null, firstDate: row.bma?.first_date ?? null, lastDate: row.bma?.last_date ?? null,
      shares: (row.bma?.shares ?? {}) as Partial<Record<CountClass, number | null>>,
    },
  }]))
}

/** Within this distance a count describes the camera's own road (same rule as the Atlas). */
export const COUNT_NEAR_M = 150

export function useTrafficCounts() {
  return useResource<RawRow[], Map<string, TrafficCounts>>('data/traffic_counts.json', mapCounts)
}

// camera_hourly_mix.json, rain fields only: rain_mm per camera, date and hour at the nearest BMA gauge.
// 3 MB, so only the Trust day/hour page loads it (lazily, never blocking the photo).
import { finiteOrNull, useResource } from './client'

interface RawHourlyRow {
  camera_id: string
  date: string
  hour: number
  rain_mm?: number | null
}

export function rainKey(cameraId: string, date: string, hour: number): string {
  return `${cameraId}|${date}|${hour}`
}

/** "cam|date|hour" → rain_mm in that hour (null = the gauge gave no value, never 0). */
function mapRainHourly(raw: RawHourlyRow[]): Map<string, number | null> {
  const map = new Map<string, number | null>()
  for (const row of Array.isArray(raw) ? raw : []) map.set(rainKey(String(row.camera_id), row.date, row.hour), finiteOrNull(row.rain_mm))
  return map
}

export function useRainHourly() {
  return useResource<RawHourlyRow[], Map<string, number | null>>('data/camera_hourly_mix.json', mapRainHourly)
}

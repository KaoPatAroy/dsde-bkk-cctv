// camera_frames_week.json (or camera_frames.json), street_types.json, rain_effect.json (all detector output → shown as not validated).
import { finiteOrNull, useResource } from './client'

export interface CameraFrame {
  cameraId: string
  date: string
  hour: number
  /** Relative path; null = no usable frame that hour (missing, never zero vehicles). */
  path: string | null
  ts: string | null
  aiVehicles: number | null
  aiMotorcycles: number | null
}

interface RawCameraFrame {
  camera_id: string
  date: string
  hour: number
  path: string | null
  ts: string | null
  ai_vehicles: number | null
  ai_motorcycles: number | null
}

function mapCameraFrames(raw: RawCameraFrame[]): Map<string, CameraFrame[]> {
  const byCamera = new Map<string, CameraFrame[]>()
  for (const row of Array.isArray(raw) ? raw : []) {
    const frame: CameraFrame = {
      cameraId: String(row.camera_id),
      date: row.date,
      hour: row.hour,
      path: row.path ?? null,
      ts: row.ts ?? null,
      aiVehicles: finiteOrNull(row.ai_vehicles),
      aiMotorcycles: finiteOrNull(row.ai_motorcycles),
    }
    byCamera.set(frame.cameraId, [...(byCamera.get(frame.cameraId) ?? []), frame])
  }
  for (const frames of byCamera.values()) frames.sort((a, b) => a.hour - b.hour)
  return byCamera
}

/** Hourly photos for all 7 days (contract 0.7.0); falls back to the one-day camera_frames.json if absent. */
export function useCameraFrames() {
  const week = useResource<RawCameraFrame[], Map<string, CameraFrame[]>>('data/camera_frames_week.json', mapCameraFrames)
  // Same path as `week` (one shared, cached fetch) unless the week file is missing.
  const fallback = useResource<RawCameraFrame[], Map<string, CameraFrame[]>>(
    week.status === 'absent' ? 'data/camera_frames.json' : 'data/camera_frames_week.json', mapCameraFrames)
  return week.status === 'absent' ? fallback : week
}

export interface StreetType {
  streetType: string
  nCameras: number
  description: string
  shares: { car: number | null; motorcycle: number | null; bus: number | null; truck: number | null }
}

interface RawStreetType {
  street_type: string
  n_cameras: number
  description: string
  share_car?: number | null
  share_motorcycle?: number | null
  share_bus?: number | null
  share_truck?: number | null
}

function mapStreetTypes(raw: RawStreetType[]): StreetType[] {
  return (Array.isArray(raw) ? raw : []).map((row) => ({
    streetType: row.street_type,
    nCameras: row.n_cameras,
    description: row.description,
    shares: {
      car: finiteOrNull(row.share_car),
      motorcycle: finiteOrNull(row.share_motorcycle),
      bus: finiteOrNull(row.share_bus),
      truck: finiteOrNull(row.share_truck),
    },
  }))
}

export function useStreetTypes() {
  return useResource<RawStreetType[], StreetType[]>('data/street_types.json', mapStreetTypes)
}

export interface RainComparison {
  scope: string
  nCameras: number
  /** Fractions 0–1. */
  motoShareDry: number | null
  motoShareRain: number | null
  differencePp: number | null
  ci: [number, number] | null
}

interface RawRain {
  scope: string
  n_cameras: number
  moto_share_dry?: number | null
  moto_share_rain?: number | null
  diff_pp?: number | null
  ci_low_pp?: number | null
  ci_high_pp?: number | null
}

function mapRain(raw: RawRain[]): RainComparison[] {
  return (Array.isArray(raw) ? raw : []).map((row) => ({
    scope: row.scope,
    nCameras: row.n_cameras,
    motoShareDry: finiteOrNull(row.moto_share_dry),
    motoShareRain: finiteOrNull(row.moto_share_rain),
    differencePp: finiteOrNull(row.diff_pp),
    ci: row.ci_low_pp != null && row.ci_high_pp != null ? [row.ci_low_pp, row.ci_high_pp] : null,
  }))
}

export function useRainComparison() {
  return useResource<RawRain[], RainComparison[]>('data/rain_effect.json', mapRain)
}

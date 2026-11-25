// camera_frames_week.json (or camera_frames.json), street_types.json (all detector output → shown as not validated).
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

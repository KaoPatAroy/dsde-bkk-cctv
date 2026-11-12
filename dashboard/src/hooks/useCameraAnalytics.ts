import { useEffect, useState } from 'react'

export interface CameraHourlyPoint {
  cameraId: string
  date: string
  hour: number
  framesExpected: number
  framesOk: number
  meanCar: number | null
  meanMotorcycle: number | null
  meanBus: number | null
  meanTruck: number | null
  meanPerson: number | null
  rainMm: number | null
  isRain: boolean | null
}

export interface CameraFrameQuality {
  cameraId: string
  timestamp: string
  status: 'ok' | 'missing' | 'blank' | 'frozen' | 'dark' | 'blur' | 'glare' | 'corrupt'
}

interface RawHourlyPoint {
  camera_id: string
  date: string
  hour: number
  n_frames_expected: number
  n_frames_ok: number
  mean_car: number | null
  mean_motorcycle: number | null
  mean_bus: number | null
  mean_truck: number | null
  mean_person: number | null
  rain_mm: number | null
  is_rain: boolean | null
}

interface RawFrameQuality {
  camera_id: string
  ts: string
  status: CameraFrameQuality['status']
}

interface CameraAnalyticsState {
  hourly: CameraHourlyPoint[]
  quality: CameraFrameQuality[]
  loading: boolean
  error: string | null
}

async function fetchJson<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(path, { signal })
  if (!response.ok) throw new Error(`โหลดข้อมูลวิเคราะห์ไม่สำเร็จ (${response.status})`)
  return response.json() as Promise<T>
}

export function useCameraAnalytics(cameraId: string | undefined): CameraAnalyticsState {
  const [state, setState] = useState<CameraAnalyticsState>({ hourly: [], quality: [], loading: true, error: null })

  useEffect(() => {
    if (!cameraId) {
      setState({ hourly: [], quality: [], loading: false, error: null })
      return
    }

    const controller = new AbortController()
    const dataRoot = `${import.meta.env.BASE_URL}data`

    Promise.all([
      fetchJson<RawHourlyPoint[]>(`${dataRoot}/camera_hourly_mix.json`, controller.signal),
      fetchJson<RawFrameQuality[]>(`${dataRoot}/frame_quality.json`, controller.signal),
    ])
      .then(([hourlyRows, qualityRows]) => {
        const hourly = (Array.isArray(hourlyRows) ? hourlyRows : [])
          .filter((row) => row.camera_id === cameraId)
          .map((row) => ({
            cameraId: row.camera_id,
            date: row.date,
            hour: row.hour,
            framesExpected: row.n_frames_expected,
            framesOk: row.n_frames_ok,
            meanCar: row.mean_car,
            meanMotorcycle: row.mean_motorcycle,
            meanBus: row.mean_bus,
            meanTruck: row.mean_truck,
            meanPerson: row.mean_person,
            rainMm: row.rain_mm,
            isRain: row.is_rain,
          }))
        const quality = (Array.isArray(qualityRows) ? qualityRows : [])
          .filter((row) => row.camera_id === cameraId)
          .map((row) => ({ cameraId: row.camera_id, timestamp: row.ts, status: row.status }))

        setState({ hourly, quality, loading: false, error: null })
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') return
        setState({ hourly: [], quality: [], loading: false, error: error instanceof Error ? error.message : 'เกิดข้อผิดพลาด' })
      })

    return () => controller.abort()
  }, [cameraId])

  return state
}

import { useEffect, useState } from 'react'
import { fetchJsonCached } from '../lib/dataClient'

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

export function useCameraAnalytics(cameraId: string | undefined): CameraAnalyticsState {
  const [state, setState] = useState<CameraAnalyticsState>({ hourly: [], quality: [], loading: true, error: null })

  useEffect(() => {
    if (!cameraId) {
      setState({ hourly: [], quality: [], loading: false, error: null })
      return
    }

    let cancelled = false
    const dataRoot = `${import.meta.env.BASE_URL}data`
    setState({ hourly: [], quality: [], loading: true, error: null })

    Promise.all([
      fetchJsonCached<RawHourlyPoint[]>(`${dataRoot}/camera_hourly_mix.json`),
      fetchJsonCached<RawFrameQuality[]>(`${dataRoot}/frame_quality.json`),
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

        if (!cancelled) setState({ hourly, quality, loading: false, error: null })
      })
      .catch((error: unknown) => {
        if (!cancelled) setState({ hourly: [], quality: [], loading: false, error: error instanceof Error ? error.message : 'Unable to load camera analytics.' })
      })

    return () => { cancelled = true }
  }, [cameraId])

  return state
}

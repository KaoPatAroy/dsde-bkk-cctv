import { useEffect, useState } from 'react'
import { fetchJsonCached } from '../lib/dataClient'

export interface CompareHourlyRow {
  cameraId: string
  date: string
  hour: number
  framesOk: number
  meanCar: number | null
  meanMotorcycle: number | null
  meanBus: number | null
  meanTruck: number | null
  rainMm: number | null
  isRain: boolean | null
}

export interface RainEffectRow {
  scope: string
  nCameras: number
  motorcycleShareDry: number
  motorcycleShareRain: number
  differencePercentagePoints: number
  confidenceIntervalLow: number
  confidenceIntervalHigh: number
}

interface RawHourlyRow {
  camera_id: string
  date: string
  hour: number
  n_frames_ok: number
  mean_car: number | null
  mean_motorcycle: number | null
  mean_bus: number | null
  mean_truck: number | null
  rain_mm: number | null
  is_rain: boolean | null
}

interface RawRainEffectRow {
  scope: string
  n_cameras: number
  moto_share_dry: number
  moto_share_rain: number
  diff_pp: number
  ci_low_pp: number
  ci_high_pp: number
}

interface CompareDataState {
  hourly: CompareHourlyRow[]
  rainEffects: RainEffectRow[]
  loading: boolean
  error: string | null
}

export function useCompareData(): CompareDataState {
  const [state, setState] = useState<CompareDataState>({ hourly: [], rainEffects: [], loading: true, error: null })

  useEffect(() => {
    let cancelled = false
    const dataRoot = `${import.meta.env.BASE_URL}data`
    setState({ hourly: [], rainEffects: [], loading: true, error: null })

    Promise.all([
      fetchJsonCached<RawHourlyRow[]>(`${dataRoot}/camera_hourly_mix.json`),
      fetchJsonCached<RawRainEffectRow[]>(`${dataRoot}/rain_effect.json`),
    ])
      .then(([hourlyRows, rainEffectRows]) => {
        const hourly = (Array.isArray(hourlyRows) ? hourlyRows : []).map((row) => ({
          cameraId: row.camera_id,
          date: row.date,
          hour: row.hour,
          framesOk: row.n_frames_ok,
          meanCar: row.mean_car,
          meanMotorcycle: row.mean_motorcycle,
          meanBus: row.mean_bus,
          meanTruck: row.mean_truck,
          rainMm: row.rain_mm,
          isRain: row.is_rain,
        }))
        const rainEffects = (Array.isArray(rainEffectRows) ? rainEffectRows : []).map((row) => ({
          scope: row.scope,
          nCameras: row.n_cameras,
          motorcycleShareDry: row.moto_share_dry,
          motorcycleShareRain: row.moto_share_rain,
          differencePercentagePoints: row.diff_pp,
          confidenceIntervalLow: row.ci_low_pp,
          confidenceIntervalHigh: row.ci_high_pp,
        }))
        if (!cancelled) setState({ hourly, rainEffects, loading: false, error: null })
      })
      .catch((error: unknown) => {
        if (!cancelled) setState({ hourly: [], rainEffects: [], loading: false, error: error instanceof Error ? error.message : 'Unable to load comparison data.' })
      })

    return () => { cancelled = true }
  }, [])

  return state
}

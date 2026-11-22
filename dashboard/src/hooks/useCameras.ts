import { useEffect, useState } from 'react'
import { fetchJsonCached } from '../lib/dataClient'
import { AI_READY_HIGH_THRESHOLD, roundHalfUp, type Camera, type DashboardMeta, type StreetTypeDefinition } from '../types'

interface RawMeta {
  contract_version: string
  generated_at: string
  is_mock: boolean
  provisional?: boolean
  provisional_reason?: string | null
  date_start: string
  date_end: string
  sections_pending?: string[]
  analysis_notes?: {
    street_types?: string | null
    rain_effect?: string | null
    survey_priority?: string | null
  }
}

interface RawCamera {
  camera_id: string
  name_th: string
  name_en: string
  detail_th: string
  detail_en: string
  lat: number
  lon: number
  road_class: string | null
  land_use: string | null
  district: string | null
  n_frames_total: number
  n_frames_ok: number
  ai_ready_pct: number
  main_fail_reason: string | null
  street_type: string | null
  share_car: number | null
  share_motorcycle: number | null
  share_bus: number | null
  share_truck: number | null
  person_mean: number | null
  nearest_rain_station: string | null
  rain_station_dist_m: number | null
  crashes_500m: number | null
  thumb: string | null
}

interface RawHourlyMix {
  camera_id: string
  is_rain: boolean | null
}

interface RawStreetType {
  street_type: string
  n_cameras: number
  description: string
}

interface CameraState {
  cameras: Camera[]
  meta: DashboardMeta | null
  streetTypes: StreetTypeDefinition[]
  loading: boolean
  error: string | null
}

const streetTypeColors = ['#ff6b55', '#61c9f2', '#f5c451', '#b27cf0', '#57d6a2', '#f28ac2']

function summarizeRain(rows: RawHourlyMix[]) {
  const summary = new Map<string, { rainyHours: number; observedHours: number }>()
  rows.forEach((row) => {
    if (row.is_rain == null) return
    const current = summary.get(row.camera_id) ?? { rainyHours: 0, observedHours: 0 }
    current.observedHours += 1
    if (row.is_rain) current.rainyHours += 1
    summary.set(row.camera_id, current)
  })
  return summary
}

export function useCameras({ withRain = true }: { withRain?: boolean } = {}): CameraState {
  const [state, setState] = useState<CameraState>({ cameras: [], meta: null, streetTypes: [], loading: true, error: null })

  useEffect(() => {
    let cancelled = false
    const dataRoot = `${import.meta.env.BASE_URL}data`
    setState((current) => ({ ...current, loading: true, error: null }))

    Promise.all([
      fetchJsonCached<RawMeta>(`${dataRoot}/meta.json`),
      fetchJsonCached<RawCamera[]>(`${dataRoot}/cameras.json`),
      fetchJsonCached<RawStreetType[]>(`${dataRoot}/street_types.json`),
      withRain ? fetchJsonCached<RawHourlyMix[]>(`${dataRoot}/camera_hourly_mix.json`) : Promise.resolve([]),
    ])
      .then(([rawMeta, rawCameras, rawStreetTypes, hourlyMix]) => {
        if (!Array.isArray(rawCameras) || rawCameras.length === 0) throw new Error('No cameras with coordinates were found.')
        const rainByCamera = summarizeRain(Array.isArray(hourlyMix) ? hourlyMix : [])
        const streetTypes = (Array.isArray(rawStreetTypes) ? rawStreetTypes : []).map((streetType, index) => ({
          streetType: streetType.street_type,
          nCameras: streetType.n_cameras,
          description: streetType.description,
          color: streetTypeColors[index % streetTypeColors.length],
        }))
        const cameras = rawCameras
          .filter((camera) => camera.camera_id && Number.isFinite(camera.lat) && Number.isFinite(camera.lon))
          .map((camera) => ({
            cameraId: camera.camera_id,
            location: camera.name_th,
            locationSource: camera.name_th,
            locationDetail: camera.detail_th,
            locationEn: camera.name_en,
            locationDetailEn: camera.detail_en,
            latitude: camera.lat,
            longitude: camera.lon,
            ipAddress: '—',
            imageCount: camera.n_frames_total,
            status: camera.ai_ready_pct * 100 >= AI_READY_HIGH_THRESHOLD ? 'active' : 'review',
            streetType: camera.street_type,
            aiReadyPercentage: roundHalfUp(camera.ai_ready_pct * 100, 1),
            usablePercentage: camera.ai_ready_pct * 100,
            carShare: camera.share_car == null ? null : roundHalfUp(camera.share_car * 100, 1),
            motorcycleShare: camera.share_motorcycle == null ? null : roundHalfUp(camera.share_motorcycle * 100, 1),
            busShare: camera.share_bus == null ? null : roundHalfUp(camera.share_bus * 100, 1),
            truckShare: camera.share_truck == null ? null : roundHalfUp(camera.share_truck * 100, 1),
            personMean: camera.person_mean,
            roadClass: camera.road_class,
            landUse: camera.land_use,
            district: camera.district,
            framesOk: camera.n_frames_ok,
            mainFailReason: camera.main_fail_reason,
            crashes500m: camera.crashes_500m,
            rainyHours: rainByCamera.get(camera.camera_id)?.rainyHours ?? null,
            rainHoursObserved: rainByCamera.get(camera.camera_id)?.observedHours ?? 0,
            nearestRainStation: camera.nearest_rain_station,
            rainStationDistM: camera.rain_station_dist_m,
            thumb: camera.thumb,
          } satisfies Camera))

        const meta: DashboardMeta = {
          contractVersion: rawMeta.contract_version,
          generatedAt: rawMeta.generated_at,
          isMock: rawMeta.is_mock,
          provisional: Boolean(rawMeta.provisional),
          provisionalReason: rawMeta.provisional_reason ?? null,
          dateStart: rawMeta.date_start,
          dateEnd: rawMeta.date_end,
          sectionsPending: rawMeta.sections_pending ?? [],
          analysisNotes: {
            streetTypes: rawMeta.analysis_notes?.street_types ?? null,
            rainEffect: rawMeta.analysis_notes?.rain_effect ?? null,
            surveyPriority: rawMeta.analysis_notes?.survey_priority ?? null,
          },
        }

        if (!cancelled) setState({ cameras, meta, streetTypes, loading: false, error: null })
      })
      .catch((error: unknown) => {
        if (!cancelled) setState({ cameras: [], meta: null, streetTypes: [], loading: false, error: error instanceof Error ? error.message : 'Unable to load camera data.' })
      })

    return () => { cancelled = true }
  }, [withRain])

  return state
}

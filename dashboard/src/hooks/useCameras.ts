import { useEffect, useState } from 'react'
import type { Camera, DashboardMeta, StreetType } from '../types'

interface RawMeta {
  contract_version: string
  generated_at: string
  is_mock: boolean
  provisional?: boolean
  provisional_reason?: string | null
  date_start: string
  date_end: string
  sections_pending?: string[]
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
  date: string
  hour: number
  rain_mm: number | null
}

interface CameraState {
  cameras: Camera[]
  meta: DashboardMeta | null
  rainObservedAt: string | null
  loading: boolean
  error: string | null
}

const streetTypes = new Set<StreetType>(['motorcycle-heavy', 'bus corridor', 'truck/van-heavy'])

function normalizeStreetType(value: string | null): StreetType {
  return value && streetTypes.has(value as StreetType) ? value as StreetType : 'unclassified'
}

function latestRainSnapshot(rows: RawHourlyMix[]) {
  const latestKey = rows.reduce((latest, row) => {
    const key = `${row.date}T${String(row.hour).padStart(2, '0')}:00:00`
    return key > latest ? key : latest
  }, '')

  const rainByCamera = new Map<string, number | null>()
  rows.forEach((row) => {
    const key = `${row.date}T${String(row.hour).padStart(2, '0')}:00:00`
    if (key === latestKey) rainByCamera.set(row.camera_id, row.rain_mm)
  })

  return { latestKey: latestKey || null, rainByCamera }
}

async function fetchJson<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(path, { signal })
  if (!response.ok) throw new Error(`โหลดข้อมูลไม่สำเร็จ (${response.status})`)
  return response.json() as Promise<T>
}

export function useCameras({ withRain = true }: { withRain?: boolean } = {}): CameraState {
  const [state, setState] = useState<CameraState>({ cameras: [], meta: null, rainObservedAt: null, loading: true, error: null })

  useEffect(() => {
    const controller = new AbortController()
    const dataRoot = `${import.meta.env.BASE_URL}data`

    Promise.all([
      fetchJson<RawMeta>(`${dataRoot}/meta.json`, controller.signal),
      fetchJson<RawCamera[]>(`${dataRoot}/cameras.json`, controller.signal),
      withRain ? fetchJson<RawHourlyMix[]>(`${dataRoot}/camera_hourly_mix.json`, controller.signal) : Promise.resolve([]),
    ])
      .then(([rawMeta, rawCameras, hourlyMix]) => {
        if (!Array.isArray(rawCameras) || rawCameras.length === 0) throw new Error('ไม่พบข้อมูลกล้องที่มีพิกัด')
        const { latestKey, rainByCamera } = latestRainSnapshot(Array.isArray(hourlyMix) ? hourlyMix : [])
        const cameras = rawCameras
          .filter((camera) => camera.camera_id && Number.isFinite(camera.lat) && Number.isFinite(camera.lon))
          .map((camera) => ({
            cameraId: camera.camera_id,
            location: camera.name_th,
            locationDetail: camera.detail_th,
            locationEn: camera.name_en,
            locationDetailEn: camera.detail_en,
            latitude: camera.lat,
            longitude: camera.lon,
            ipAddress: '—',
            imageCount: camera.n_frames_total,
            status: camera.ai_ready_pct >= 0.9 ? 'active' : 'review',
            streetType: normalizeStreetType(camera.street_type),
            aiReadyPercentage: Math.round(camera.ai_ready_pct * 1000) / 10,
            carShare: camera.share_car == null ? null : Math.round(camera.share_car * 1000) / 10,
            motorcycleShare: camera.share_motorcycle == null ? null : Math.round(camera.share_motorcycle * 1000) / 10,
            busShare: camera.share_bus == null ? null : Math.round(camera.share_bus * 1000) / 10,
            truckShare: camera.share_truck == null ? null : Math.round(camera.share_truck * 1000) / 10,
            personMean: camera.person_mean,
            roadClass: camera.road_class,
            landUse: camera.land_use,
            district: camera.district,
            framesOk: camera.n_frames_ok,
            mainFailReason: camera.main_fail_reason,
            crashes500m: camera.crashes_500m,
            rainMm: rainByCamera.get(camera.camera_id) ?? null,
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
        }

        setState({ cameras, meta, rainObservedAt: latestKey, loading: false, error: null })
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') return
        setState({ cameras: [], meta: null, rainObservedAt: null, loading: false, error: error instanceof Error ? error.message : 'เกิดข้อผิดพลาด' })
      })

    return () => controller.abort()
  }, [withRain])

  return state
}

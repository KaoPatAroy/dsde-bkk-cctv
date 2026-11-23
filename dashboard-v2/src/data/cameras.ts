// meta.json + cameras.json, Raw → camel (mapper ported from ui/82-atlas-redesign `useCameras.ts`).
import { useResource } from './client'

export interface DashboardMeta {
  contractVersion: string
  generatedAt: string
  isMock: boolean
  provisional: boolean
  provisionalReason: string | null
  dateStart: string
  dateEnd: string
  sectionsPending: string[]
  detectorName: string | null
  analysisNotes: { streetTypes: string | null; rainEffect: string | null; surveyPriority: string | null }
}

export interface Camera {
  cameraId: string
  nameTh: string
  nameEn: string
  detailTh: string
  /** English detail text; for most cameras it says which way the traffic goes ("From X towards Y"). */
  detailEn: string
  latitude: number
  longitude: number
  roadClass: string | null
  landUse: string | null
  /** Thai district name; null when unknown. */
  district: string | null
  framesTotal: number
  framesOk: number
  /**
   * Unrounded 0–100 (`ai_ready_pct` × 100, as given). Display with usableText() and classify with
   * readinessLevel(); both round to 0.1 first, so the level always matches the shown number.
   */
  usablePercentage: number
  mainFailReason: string | null
  streetType: string | null
  /** Fractions 0–1, detector output (not validated). */
  shareCar: number | null
  shareMotorcycle: number | null
  shareBus: number | null
  shareTruck: number | null
  personMean: number | null
  nearestRainStation: string | null
  rainStationDistM: number | null
  crashes500m: number | null
  thumb: string | null
}

interface RawMeta {
  contract_version: string
  generated_at: string
  is_mock: boolean
  provisional?: boolean
  provisional_reason?: string | null
  date_start: string
  date_end: string
  sections_pending?: string[]
  detector?: { name?: string | null } | null
  analysis_notes?: { street_types?: string | null; rain_effect?: string | null; survey_priority?: string | null }
}

interface RawCamera {
  camera_id: string
  name_th: string
  name_en: string
  detail_th: string
  detail_en?: string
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

function mapMeta(raw: RawMeta): DashboardMeta {
  return {
    contractVersion: raw.contract_version,
    generatedAt: raw.generated_at,
    isMock: Boolean(raw.is_mock),
    provisional: Boolean(raw.provisional),
    provisionalReason: raw.provisional_reason ?? null,
    dateStart: raw.date_start,
    dateEnd: raw.date_end,
    sectionsPending: raw.sections_pending ?? [],
    detectorName: raw.detector?.name ?? null,
    analysisNotes: {
      streetTypes: raw.analysis_notes?.street_types ?? null,
      rainEffect: raw.analysis_notes?.rain_effect ?? null,
      surveyPriority: raw.analysis_notes?.survey_priority ?? null,
    },
  }
}

export interface CameraIndex {
  list: Camera[]
  byId: Map<string, Camera>
  /** District name → its cameras, sorted by camera number. */
  byDistrict: Map<string, Camera[]>
}

export const NO_DISTRICT = 'District not available'

function mapCameras(raw: RawCamera[]): CameraIndex {
  if (!Array.isArray(raw) || raw.length === 0) throw new Error('cameras.json is empty')
  const list = raw
    .filter((camera) => camera.camera_id && Number.isFinite(camera.lat) && Number.isFinite(camera.lon))
    .map((camera): Camera => ({
      cameraId: String(camera.camera_id),
      nameTh: camera.name_th,
      nameEn: camera.name_en,
      detailTh: camera.detail_th,
      detailEn: camera.detail_en ?? '',
      latitude: camera.lat,
      longitude: camera.lon,
      roadClass: camera.road_class,
      landUse: camera.land_use,
      district: camera.district,
      framesTotal: camera.n_frames_total,
      framesOk: camera.n_frames_ok,
      usablePercentage: camera.ai_ready_pct * 100,
      mainFailReason: camera.main_fail_reason,
      streetType: camera.street_type,
      shareCar: camera.share_car,
      shareMotorcycle: camera.share_motorcycle,
      shareBus: camera.share_bus,
      shareTruck: camera.share_truck,
      personMean: camera.person_mean,
      nearestRainStation: camera.nearest_rain_station,
      rainStationDistM: camera.rain_station_dist_m,
      crashes500m: camera.crashes_500m,
      thumb: camera.thumb,
    }))
    .sort((a, b) => a.cameraId.localeCompare(b.cameraId, undefined, { numeric: true }))
  const byDistrict = new Map<string, Camera[]>()
  for (const camera of list) {
    const key = camera.district ?? NO_DISTRICT
    byDistrict.set(key, [...(byDistrict.get(key) ?? []), camera])
  }
  return { list, byId: new Map(list.map((camera) => [camera.cameraId, camera])), byDistrict }
}

export function useMeta() {
  return useResource<RawMeta, DashboardMeta>('data/meta.json', mapMeta)
}

export function useCameras() {
  return useResource<RawCamera[], CameraIndex>('data/cameras.json', mapCameras)
}

/** "0150" → "150"; returns null for anything that is not a camera number. */
export function normaliseCameraQuery(query: string): string | null {
  const trimmed = query.trim().replace(/^cam[-\s]?/i, '')
  if (!/^\d+$/.test(trimmed)) return null
  return trimmed.replace(/^0+(?=\d)/, '')
}

/** The camera's own traffic-direction text ("From X towards Y"), verbatim; null when its text is not a direction. */
export function trafficText(camera: Camera): string | null {
  const text = (camera.detailEn ?? '').trim().replace(/\s+/g, ' ')
  return /\b(from|towards)\b/i.test(text) ? text : null
}

// atlas.json, Raw → camel (mapper ported from ui/82-atlas-redesign `useAtlas.ts`; absent state kept).
import { finiteOrNull, useResource } from './client'

export interface AtlasReason {
  code: string
  text: string
  source: string
  value: number | string | null
}

export interface AtlasItem {
  kind: 'camera' | 'district'
  id: string
  name: string
  latitude: number | null
  longitude: number | null
  reasons: AtlasReason[]
  surveyRank: number | null
  surveyRankLabel: string | null
}

export interface AtlasStat {
  value: number | null
  ci95: [number, number] | null
  nCameras: number | null
  nRecords: number | null
  source: string | null
  text: string
}

export interface AtlasQueue {
  id: string
  title: string
  user: string
  summary: string
  items: AtlasItem[]
  outsideScheduleShare: AtlasStat | null
}

export interface AtlasData {
  contractVersion: string
  generatedAt: string
  status: string
  queues: AtlasQueue[]
  caveats: string[]
}

interface RawAtlasItem {
  kind: 'camera' | 'district'
  id: string | number
  name?: string | null
  lat?: number | null
  lon?: number | null
  reasons?: Array<{ code: string; text: string; source: string; value?: number | string | null }>
  survey_rank?: number | null
  survey_rank_label?: string | null
}

interface RawAtlasStat {
  value?: number | null
  ci95?: [number, number] | null
  n_cameras?: number | null
  n_records?: number | null
  source?: string | null
  text?: string | null
}

interface RawAtlas {
  contract_version: string
  generated_at: string
  status: string
  queues?: Array<{ id: string; title: string; user: string; summary: string; items?: RawAtlasItem[]; stats?: { outside_schedule_share?: RawAtlasStat | null } | null }>
  caveats?: string[]
}

function mapStat(raw: RawAtlasStat | null | undefined): AtlasStat | null {
  if (!raw) return null
  return {
    value: finiteOrNull(raw.value),
    ci95: raw.ci95 ?? null,
    nCameras: finiteOrNull(raw.n_cameras),
    nRecords: finiteOrNull(raw.n_records),
    source: raw.source ?? null,
    text: raw.text ?? 'Not available.',
  }
}

function mapAtlas(raw: RawAtlas): AtlasData {
  if (!raw || !Array.isArray(raw.queues)) throw new Error('atlas.json has no queues')
  return {
    contractVersion: raw.contract_version,
    generatedAt: raw.generated_at,
    status: raw.status,
    caveats: Array.isArray(raw.caveats) ? raw.caveats : [],
    queues: raw.queues.map((queue) => ({
      id: queue.id,
      title: queue.title,
      user: queue.user,
      summary: queue.summary,
      outsideScheduleShare: mapStat(queue.stats?.outside_schedule_share),
      items: (queue.items ?? []).map((item) => ({
        kind: item.kind,
        id: String(item.id),
        name: item.name ?? String(item.id),
        latitude: finiteOrNull(item.lat),
        longitude: finiteOrNull(item.lon),
        reasons: (item.reasons ?? []).map((reason) => ({ code: reason.code, text: reason.text, source: reason.source, value: reason.value ?? null })),
        surveyRank: finiteOrNull(item.survey_rank),
        surveyRankLabel: item.survey_rank_label ?? null,
      })),
    })),
  }
}

/** status 'absent' = atlas.json missing or unreadable: the atlas was not computed. */
export function useAtlas() {
  return useResource<RawAtlas, AtlasData>('data/atlas.json', mapAtlas)
}

interface RawCoveragePoints {
  cover_m?: number
  records?: Array<{ lat: number; lon: number; district?: string | null; covered_500?: boolean; dist_m?: number }>
  cameras?: Array<{ lat: number; lon: number; source?: string }>
}

/** One MOT crash record (counts only, never risk): `covered` = within cover_m of any of the 278 cameras. */
export interface CrashRecord {
  latitude: number
  longitude: number
  district: string | null
  covered: boolean
  distM: number | null
}

export interface Coverage {
  markers: Map<string, DistrictMarker>
  records: CrashRecord[]
  cameras: Array<{ latitude: number; longitude: number; source: 'study' | 'registry' }>
  coverM: number
}

export interface DistrictMarker {
  latitude: number
  longitude: number
  nRecords: number
}

/** District → centre of its crash records (an approximate marker for district items, which have no coordinates). */
function districtMarkers(raw: RawCoveragePoints): Map<string, DistrictMarker> {
  const sums = new Map<string, { lat: number; lon: number; n: number }>()
  for (const record of raw.records ?? []) {
    if (!record.district || !Number.isFinite(record.lat) || !Number.isFinite(record.lon)) continue
    const current = sums.get(record.district) ?? { lat: 0, lon: 0, n: 0 }
    current.lat += record.lat
    current.lon += record.lon
    current.n += 1
    sums.set(record.district, current)
  }
  return new Map([...sums].map(([district, sum]) => [district, { latitude: sum.lat / sum.n, longitude: sum.lon / sum.n, nRecords: sum.n }]))
}

function mapCoverage(raw: RawCoveragePoints): Coverage {
  const ok = (lat: unknown, lon: unknown) => Number.isFinite(lat) && Number.isFinite(lon)
  return {
    markers: districtMarkers(raw),
    records: (raw.records ?? []).filter((record) => ok(record.lat, record.lon)).map((record) => ({
      latitude: record.lat, longitude: record.lon, district: record.district ?? null, covered: Boolean(record.covered_500), distM: Number.isFinite(record.dist_m) ? record.dist_m! : null,
    })),
    cameras: (raw.cameras ?? []).filter((camera) => ok(camera.lat, camera.lon)).map((camera) => ({ latitude: camera.lat, longitude: camera.lon, source: camera.source === 'study' ? 'study' as const : 'registry' as const })),
    coverM: raw.cover_m ?? 500,
  }
}

/** coverage_points.json: district markers, crash records and the 278 camera points. */
export function useCoverage() {
  return useResource<RawCoveragePoints, Coverage>('data/coverage_points.json', mapCoverage)
}

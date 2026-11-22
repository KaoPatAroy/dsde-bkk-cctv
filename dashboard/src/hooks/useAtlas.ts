import { useEffect, useState } from 'react'
import { fetchJsonCached } from '../lib/dataClient'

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

interface RawAtlasReason {
  code: string
  text: string
  source: string
  value?: number | string | null
}

interface RawAtlasItem {
  kind: 'camera' | 'district'
  id: string | number
  name?: string | null
  lat?: number | null
  lon?: number | null
  reasons?: RawAtlasReason[]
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

interface RawAtlasQueue {
  id: string
  title: string
  user: string
  summary: string
  items?: RawAtlasItem[]
  stats?: { outside_schedule_share?: RawAtlasStat | null } | null
}

interface RawAtlas {
  contract_version: string
  generated_at: string
  status: string
  queues?: RawAtlasQueue[]
  caveats?: string[]
}

interface AtlasState {
  atlas: AtlasData | null
  loading: boolean
  /** true when atlas.json is missing or unreadable: the atlas was not computed. */
  absent: boolean
}

function finiteOrNull(value: number | null | undefined) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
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

export function useAtlas(): AtlasState {
  const [state, setState] = useState<AtlasState>({ atlas: null, loading: true, absent: false })

  useEffect(() => {
    let cancelled = false
    const dataRoot = `${import.meta.env.BASE_URL}data`

    fetchJsonCached<RawAtlas>(`${dataRoot}/atlas.json`)
      .then((raw) => {
        if (!raw || !Array.isArray(raw.queues)) throw new Error('atlas.json has no queues')
        const atlas: AtlasData = {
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
        if (!cancelled) setState({ atlas, loading: false, absent: false })
      })
      .catch(() => {
        if (!cancelled) setState({ atlas: null, loading: false, absent: true })
      })

    return () => { cancelled = true }
  }, [])

  return state
}

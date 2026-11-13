import { useEffect, useState } from 'react'
import { fetchJsonCached } from '../lib/dataClient'

export type SurveyConfidence = 'high' | 'medium' | 'low'

export interface SurveyPriority {
  rank: number
  cameraId: string
  score: number
  reasons: string[]
  confidence: SurveyConfidence
}

interface RawSurveyPriority {
  rank: number
  camera_id: string
  score: number
  reasons: string[]
  confidence: string
}

interface SurveyPriorityState {
  priorities: SurveyPriority[]
  loading: boolean
  error: string | null
}

export function useSurveyPriorities(): SurveyPriorityState {
  const [state, setState] = useState<SurveyPriorityState>({ priorities: [], loading: true, error: null })

  useEffect(() => {
    let cancelled = false
    const dataRoot = `${import.meta.env.BASE_URL}data`

    fetchJsonCached<RawSurveyPriority[]>(`${dataRoot}/survey_priority.json`)
      .then((rows) => {
        const priorities = (Array.isArray(rows) ? rows : [])
          .filter((row) => row.camera_id && Number.isFinite(row.rank) && Number.isFinite(row.score) && ['high', 'medium', 'low'].includes(row.confidence))
          .map((row) => ({
            rank: row.rank,
            cameraId: row.camera_id,
            score: row.score,
            reasons: Array.isArray(row.reasons) ? row.reasons : [],
            confidence: row.confidence as SurveyConfidence,
          }))
          .sort((left, right) => left.rank - right.rank || right.score - left.score || left.cameraId.localeCompare(right.cameraId, undefined, { numeric: true }))

        if (!cancelled) setState({ priorities, loading: false, error: null })
      })
      .catch((error: unknown) => {
        if (!cancelled) setState({ priorities: [], loading: false, error: error instanceof Error ? error.message : 'Unable to load survey priorities.' })
      })

    return () => { cancelled = true }
  }, [])

  return state
}

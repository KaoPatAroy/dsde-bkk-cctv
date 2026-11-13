import { useEffect, useState } from 'react'
import { fetchJsonCached } from '../lib/dataClient'

export type FrameQualityStatus = 'ok' | 'missing' | 'blank' | 'frozen' | 'dark' | 'blur' | 'glare' | 'corrupt'

export interface TrustFrameQuality {
  cameraId: string
  timestamp: string
  status: FrameQualityStatus
}

export interface ModelClassMetric {
  className: string
  precision: number
  recall: number
  f1: number
  support: number
}

export interface ModelLightingMetric extends ModelClassMetric {
  lighting: string
}

export interface ModelEvaluation {
  framesLabelled: number | null
  thresholdF1: number | null
  byClass: ModelClassMetric[]
  byLighting: ModelLightingMetric[]
  interAnnotator: {
    overlapFrames: number | null
    countAgreement: number | null
  }
  note: string | null
}

interface RawFrameQuality {
  camera_id: string
  ts: string
  status: FrameQualityStatus
}

interface RawClassMetric {
  class: string
  precision: number
  recall: number
  f1: number
  support: number
}

interface RawLightingMetric extends RawClassMetric {
  lighting: string
}

interface RawModelEvaluation {
  n_frames_labelled: number | null
  threshold_f1: number | null
  by_class?: RawClassMetric[]
  by_lighting?: RawLightingMetric[]
  inter_annotator?: {
    n_overlap: number | null
    count_agreement: number | null
  }
  note?: string | null
}

interface TrustDataState {
  quality: TrustFrameQuality[]
  modelEvaluation: ModelEvaluation | null
  loading: boolean
  error: string | null
}

export function useTrustData(): TrustDataState {
  const [state, setState] = useState<TrustDataState>({ quality: [], modelEvaluation: null, loading: true, error: null })

  useEffect(() => {
    let cancelled = false
    const dataRoot = `${import.meta.env.BASE_URL}data`
    setState({ quality: [], modelEvaluation: null, loading: true, error: null })

    Promise.all([
      fetchJsonCached<RawFrameQuality[]>(`${dataRoot}/frame_quality.json`),
      fetchJsonCached<RawModelEvaluation>(`${dataRoot}/model_eval.json`).catch(() => null),
    ])
      .then(([qualityRows, rawEvaluation]) => {
        const quality = (Array.isArray(qualityRows) ? qualityRows : []).map((row) => ({
          cameraId: row.camera_id,
          timestamp: row.ts,
          status: row.status,
        }))
        const modelEvaluation = rawEvaluation ? {
          framesLabelled: rawEvaluation.n_frames_labelled,
          thresholdF1: rawEvaluation.threshold_f1,
          byClass: (rawEvaluation.by_class ?? []).map((row) => ({ className: row.class, precision: row.precision, recall: row.recall, f1: row.f1, support: row.support })),
          byLighting: (rawEvaluation.by_lighting ?? []).map((row) => ({ lighting: row.lighting, className: row.class, precision: row.precision, recall: row.recall, f1: row.f1, support: row.support })),
          interAnnotator: {
            overlapFrames: rawEvaluation.inter_annotator?.n_overlap ?? null,
            countAgreement: rawEvaluation.inter_annotator?.count_agreement ?? null,
          },
          note: rawEvaluation.note ?? null,
        } satisfies ModelEvaluation : null

        if (!cancelled) setState({ quality, modelEvaluation, loading: false, error: null })
      })
      .catch((error: unknown) => {
        if (!cancelled) setState({ quality: [], modelEvaluation: null, loading: false, error: error instanceof Error ? error.message : 'Unable to load trust data.' })
      })

    return () => { cancelled = true }
  }, [])

  return state
}

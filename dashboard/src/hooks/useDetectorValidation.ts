import { useEffect, useState } from 'react'
import { fetchJsonCached } from '../lib/dataClient'

interface RawDetectorClassValidation {
  class: string
  count_mae_pct_day?: number | null
  share_bias_pp_day?: number | null
  selected?: boolean | null
  passed?: boolean | null
}

interface RawDetectorValidation {
  n_frames_labelled?: number | null
  selected?: boolean | null
  decision?: string | null
  by_class?: RawDetectorClassValidation[]
  decision_detail?: {
    n_day_test_frames?: number | null
  }
}

export interface DetectorClassValidation {
  className: string
  countErrorPercentage: number | null
  shareBiasPercentagePoints: number | null
  selected: boolean | null
  passed: boolean | null
}

interface DetectorValidationState {
  framesLabelled: number | null
  testDayFrames: number | null
  selected: boolean | null
  decision: string | null
  classes: DetectorClassValidation[]
  loading: boolean
}

export function useDetectorValidation(): DetectorValidationState {
  const [state, setState] = useState<DetectorValidationState>({ framesLabelled: null, testDayFrames: null, selected: null, decision: null, classes: [], loading: true })

  useEffect(() => {
    let cancelled = false
    const dataRoot = `${import.meta.env.BASE_URL}data`

    fetchJsonCached<RawDetectorValidation>(`${dataRoot}/model_eval.json`)
      .then((evaluation) => {
        if (cancelled) return
        setState({
          framesLabelled: evaluation?.n_frames_labelled ?? null,
          testDayFrames: evaluation?.decision_detail?.n_day_test_frames ?? null,
          selected: typeof evaluation?.selected === 'boolean' ? evaluation.selected : null,
          decision: typeof evaluation?.decision === 'string' ? evaluation.decision : null,
          classes: (evaluation?.by_class ?? []).map((row) => ({
            className: row.class,
            countErrorPercentage: row.count_mae_pct_day ?? null,
            shareBiasPercentagePoints: row.share_bias_pp_day ?? null,
            selected: row.selected ?? null,
            passed: row.passed ?? null,
          })),
          loading: false,
        })
      })
      .catch(() => {
        if (!cancelled) setState({ framesLabelled: null, testDayFrames: null, selected: null, decision: null, classes: [], loading: false })
      })

    return () => { cancelled = true }
  }, [])

  return state
}

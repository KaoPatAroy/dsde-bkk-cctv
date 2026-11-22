import { useEffect, useState } from 'react'
import { fetchJsonCached } from '../lib/dataClient'

interface RawDetectorClassValidation {
  class: string
  precision?: number | null
  recall?: number | null
  f1?: number | null
  support?: number | null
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
    rule?: string | null
  }
}

export interface DetectorClassValidation {
  className: string
  precision: number | null
  recall: number | null
  f1: number | null
  support: number | null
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
  /** Pre-registered pass rule, verbatim from model_eval.json decision_detail.rule. */
  rule: string | null
  classes: DetectorClassValidation[]
  loading: boolean
}

export function useDetectorValidation(): DetectorValidationState {
  const [state, setState] = useState<DetectorValidationState>({ framesLabelled: null, testDayFrames: null, selected: null, decision: null, rule: null, classes: [], loading: true })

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
          rule: typeof evaluation?.decision_detail?.rule === 'string' ? evaluation.decision_detail.rule : null,
          classes: (evaluation?.by_class ?? []).map((row) => ({
            className: row.class,
            precision: row.precision ?? null,
            recall: row.recall ?? null,
            f1: row.f1 ?? null,
            support: row.support ?? null,
            countErrorPercentage: row.count_mae_pct_day ?? null,
            shareBiasPercentagePoints: row.share_bias_pp_day ?? null,
            selected: row.selected ?? null,
            passed: row.passed ?? null,
          })),
          loading: false,
        })
      })
      .catch(() => {
        if (!cancelled) setState({ framesLabelled: null, testDayFrames: null, selected: null, decision: null, rule: null, classes: [], loading: false })
      })

    return () => { cancelled = true }
  }, [])

  return state
}

export interface PlainRule {
  maxShareGapPoints: number
  maxCountErrorPercent: number
}

/** Reads the numbers out of the pre-registered rule string, e.g. "|share bias| <= 5.0 pp and count MAE <= 30.0% ...". */
export function parsePassRule(rule: string | null): PlainRule | null {
  if (!rule) return null
  const share = rule.match(/share bias\|?\s*<=\s*([\d.]+)\s*pp/i)
  const count = rule.match(/MAE\s*<=\s*([\d.]+)\s*%/i)
  if (!share || !count) return null
  return { maxShareGapPoints: Number(share[1]), maxCountErrorPercent: Number(count[1]) }
}

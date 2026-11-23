// model_eval.json, Raw → camel (mapper ported from ui/82-atlas-redesign `useDetectorValidation.ts`).
import { useResource } from './client'

export interface DetectorMetrics {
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

export interface LightingMetrics extends DetectorMetrics {
  lighting: string
}

export interface ModelEval {
  framesLabelled: number | null
  testDayFrames: number | null
  /** `true` only when a detector meets the pre-registered rule. Anything else → AI numbers are not validated. */
  selected: boolean | null
  decision: string | null
  /** Pre-registered pass rule, verbatim from model_eval.json decision_detail.rule. */
  rule: string | null
  basis: string | null
  config: string | null
  /** How the config was chosen, e.g. "config and threshold chosen on the TUNE half; verdict on the TEST half". */
  selectionBasis: string | null
  synthetic: boolean
  classes: DetectorMetrics[]
  byLighting: LightingMetrics[]
}

interface RawMetrics {
  class: string
  precision?: number | null
  recall?: number | null
  f1?: number | null
  support?: number | null
  count_mae_pct_day?: number | null
  share_bias_pp_day?: number | null
  count_mae_pct?: number | null
  share_bias_pp?: number | null
  selected?: boolean | null
  passed?: boolean | null
  lighting?: string
}

interface RawModelEval {
  n_frames_labelled?: number | null
  selected?: boolean | null
  decision?: string | null
  config?: string | null
  selection_basis?: string | null
  synthetic?: boolean
  by_class?: RawMetrics[]
  by_lighting?: RawMetrics[]
  decision_detail?: { n_day_test_frames?: number | null; rule?: string | null; basis?: string | null }
}

function mapMetrics(row: RawMetrics): DetectorMetrics {
  return {
    className: row.class,
    precision: row.precision ?? null,
    recall: row.recall ?? null,
    f1: row.f1 ?? null,
    support: row.support ?? null,
    countErrorPercentage: row.count_mae_pct_day ?? row.count_mae_pct ?? null,
    shareBiasPercentagePoints: row.share_bias_pp_day ?? row.share_bias_pp ?? null,
    selected: row.selected ?? null,
    passed: row.passed ?? null,
  }
}

function mapModelEval(raw: RawModelEval): ModelEval {
  return {
    framesLabelled: raw?.n_frames_labelled ?? null,
    testDayFrames: raw?.decision_detail?.n_day_test_frames ?? null,
    selected: typeof raw?.selected === 'boolean' ? raw.selected : null,
    decision: typeof raw?.decision === 'string' ? raw.decision : null,
    rule: typeof raw?.decision_detail?.rule === 'string' ? raw.decision_detail.rule : null,
    basis: raw?.decision_detail?.basis ?? null,
    config: raw?.config ?? null,
    selectionBasis: raw?.selection_basis ?? null,
    synthetic: Boolean(raw?.synthetic),
    classes: (raw?.by_class ?? []).map(mapMetrics),
    byLighting: (raw?.by_lighting ?? []).map((row) => ({ ...mapMetrics(row), lighting: row.lighting ?? 'unknown' })),
  }
}

export function useModelEval() {
  return useResource<RawModelEval, ModelEval>('data/model_eval.json', mapModelEval)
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

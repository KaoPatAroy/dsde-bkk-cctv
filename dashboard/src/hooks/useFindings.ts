import { useEffect, useState } from 'react'
import { fetchJsonCached } from '../lib/dataClient'

export type FindingBandName = 'day' | 'dusk' | 'night' | 'dawn' | 'all'

export interface FindingBand {
  band: FindingBandName
  nFrames: number
  nCameras: number | null
  humanCi95: [number, number] | null
  aiCi95: [number, number] | null
  differenceCi95: [number, number] | null
  humanMotorcycleSharePercentage: number
  aiMotorcycleSharePercentage: number
  humanMotorcyclesPerFrame: number | null
  aiMotorcyclesPerFrame: number | null
}

export interface UsableFinding {
  usablePercentage: number
  nSlots: number | null
  nUsable: number | null
  worstCamera: string | null
  worstUsablePercentage: number | null
}

export interface FindingVerdict {
  detectorsTested: number
  detectorsPassing: number
  decision: string
  aiLabellerAccepted: boolean
}

export interface FindingFixAttempt {
  id: string
  label: string
  exploratory: boolean
  motorcycleShareBiasPercentagePoints: number | null
  motorcycleCountErrorPercentage: number | null
  passesMotorcycle: boolean
  validClasses: string[]
}

export interface CameraHealthFinding {
  cameraId: string
  score: number
  reasons: string[]
}

interface CoverageCount {
  n: number
  nWithin: number
  share: number
}

export interface CrashCoverageFinding {
  claim: string
  nRecords: number | null
  nCamerasUnion: number | null
  nCamerasStudy: number | null
  union500: CoverageCount | null
  studyOnly500: CoverageCount | null
}

export interface AiMissGroup {
  groupType: string
  group: string
  nCameras: number | null
  /** AI motorcycle count / human motorcycle count (0–1+). */
  ratio: number | null
  ratioCi95: [number, number] | null
  differencePercentagePoints: number | null
  differenceCi95: [number, number] | null
}

export interface RainUsableFinding {
  nCameras: number | null
  medianPercentagePoints: number | null
  meanPercentagePoints: number | null
  meanCi95: [number, number] | null
}

export interface FindingsData {
  usable: UsableFinding | null
  /** Exploratory lead (A15): where the AI misses most. [] = not computed. */
  whereAiMisses: AiMissGroup[]
  /** Usable-photo share, rain minus dry hours (association only). null = not computed. */
  rainUsable: RainUsableFinding | null
  bands: FindingBand[]
  verdict: FindingVerdict | null
  fixAttempts: FindingFixAttempt[]
  cameraHealth: CameraHealthFinding[]
  coverage: CrashCoverageFinding | null
  pending: string[]
}

interface RawFindingBand {
  band: FindingBandName
  n_frames: number
  n_cameras?: number
  human_ci95?: [number, number] | null
  ai_ci95?: [number, number] | null
  diff_ci95?: [number, number] | null
  human_moto_share_pct: number
  ai_moto_share_pct: number
  human_moto_per_frame?: number | null
  ai_moto_per_frame?: number | null
}

interface RawUsable {
  usable_pct?: number | null
  n_slots?: number | null
  n_usable?: number | null
  worst_camera?: string | null
  worst_usable_pct?: number | null
}

interface RawFindingVerdict {
  detectors_tested: number
  detectors_passing: number
  decision: string
  ai_labeller_accepted: boolean
}

interface RawFixAttempt {
  id: string
  label: string
  exploratory?: boolean
  moto_share_bias_pp: number | null
  moto_mae_pct: number | null
  passes_moto: boolean
  valid_classes?: string[]
}

interface RawCameraHealth {
  camera_id: string
  score: number
  reasons?: string[]
}

interface RawCoverageCount {
  n: number
  n_within: number
  share: number
}

interface RawCoverage {
  claim?: string
  n_records?: number
  n_cameras_union?: number
  n_cameras_study?: number
  union?: { all?: Record<string, RawCoverageCount> }
  study_only?: { all?: Record<string, RawCoverageCount> }
}

interface RawAiMiss {
  group_type: string
  group: string
  n_cameras?: number | null
  ai_over_human_moto_count?: number | null
  ratio_ci95?: [number, number] | null
  diff_pp?: number | null
  diff_ci95?: [number, number] | null
}

interface RawRainUsable {
  n_cameras?: number | null
  median_pp?: number | null
  mean_pp?: number | null
  mean_ci95?: [number, number] | null
}

interface RawFindings {
  rq0?: RawUsable | null
  where_ai_misses?: RawAiMiss[] | null
  rain_usable?: RawRainUsable | null
  rq1_by_band?: RawFindingBand[]
  rq1_verdict?: RawFindingVerdict | null
  fix_attempts?: RawFixAttempt[]
  camera_health?: RawCameraHealth[] | null
  coverage?: RawCoverage | null
  pending?: string[]
}

interface FindingsState {
  findings: FindingsData | null
  loading: boolean
  error: string | null
}

function mapCoverageCount(value: RawCoverageCount | undefined): CoverageCount | null {
  if (!value) return null
  return { n: value.n, nWithin: value.n_within, share: value.share }
}

export function useFindings(): FindingsState {
  const [state, setState] = useState<FindingsState>({ findings: null, loading: true, error: null })

  useEffect(() => {
    let cancelled = false
    const dataRoot = `${import.meta.env.BASE_URL}data`

    fetchJsonCached<RawFindings>(`${dataRoot}/findings.json`)
      .then((raw) => {
        const coverage = raw.coverage ? {
          claim: raw.coverage.claim ?? 'Counts of crash records near cameras; not risk.',
          nRecords: raw.coverage.n_records ?? raw.coverage.union?.all?.['500']?.n ?? null,
          nCamerasUnion: raw.coverage.n_cameras_union ?? null,
          nCamerasStudy: raw.coverage.n_cameras_study ?? null,
          union500: mapCoverageCount(raw.coverage.union?.all?.['500']),
          studyOnly500: mapCoverageCount(raw.coverage.study_only?.all?.['500']),
        } satisfies CrashCoverageFinding : null

        const findings: FindingsData = {
          usable: raw.rq0 && typeof raw.rq0.usable_pct === 'number' ? {
            usablePercentage: raw.rq0.usable_pct,
            nSlots: raw.rq0.n_slots ?? null,
            nUsable: raw.rq0.n_usable ?? null,
            worstCamera: raw.rq0.worst_camera ?? null,
            worstUsablePercentage: raw.rq0.worst_usable_pct ?? null,
          } : null,
          whereAiMisses: (raw.where_ai_misses ?? []).map((row) => ({
            groupType: row.group_type,
            group: row.group,
            nCameras: row.n_cameras ?? null,
            ratio: row.ai_over_human_moto_count ?? null,
            ratioCi95: row.ratio_ci95 ?? null,
            differencePercentagePoints: row.diff_pp ?? null,
            differenceCi95: row.diff_ci95 ?? null,
          })),
          rainUsable: raw.rain_usable ? {
            nCameras: raw.rain_usable.n_cameras ?? null,
            medianPercentagePoints: raw.rain_usable.median_pp ?? null,
            meanPercentagePoints: raw.rain_usable.mean_pp ?? null,
            meanCi95: raw.rain_usable.mean_ci95 ?? null,
          } : null,
          bands: (raw.rq1_by_band ?? []).map((row) => ({
            band: row.band,
            nFrames: row.n_frames,
            nCameras: row.n_cameras ?? null,
            humanCi95: row.human_ci95 ?? null,
            aiCi95: row.ai_ci95 ?? null,
            differenceCi95: row.diff_ci95 ?? null,
            humanMotorcycleSharePercentage: row.human_moto_share_pct,
            aiMotorcycleSharePercentage: row.ai_moto_share_pct,
            humanMotorcyclesPerFrame: row.human_moto_per_frame ?? null,
            aiMotorcyclesPerFrame: row.ai_moto_per_frame ?? null,
          })),
          verdict: raw.rq1_verdict ? {
            detectorsTested: raw.rq1_verdict.detectors_tested,
            detectorsPassing: raw.rq1_verdict.detectors_passing,
            decision: raw.rq1_verdict.decision,
            aiLabellerAccepted: raw.rq1_verdict.ai_labeller_accepted,
          } : null,
          fixAttempts: (raw.fix_attempts ?? []).map((row) => ({
            id: row.id,
            label: row.label,
            exploratory: row.exploratory ?? true,
            motorcycleShareBiasPercentagePoints: row.moto_share_bias_pp,
            motorcycleCountErrorPercentage: row.moto_mae_pct,
            passesMotorcycle: row.passes_moto,
            validClasses: row.valid_classes ?? [],
          })),
          cameraHealth: (raw.camera_health ?? [])
            .map((row) => ({ cameraId: row.camera_id, score: row.score, reasons: row.reasons ?? [] }))
            .sort((left, right) => left.score - right.score || left.cameraId.localeCompare(right.cameraId, undefined, { numeric: true })),
          coverage,
          pending: raw.pending ?? [],
        }

        if (!cancelled) setState({ findings, loading: false, error: null })
      })
      .catch((error: unknown) => {
        if (!cancelled) setState({ findings: null, loading: false, error: error instanceof Error ? error.message : 'Unable to load validation findings.' })
      })

    return () => { cancelled = true }
  }, [])

  return state
}

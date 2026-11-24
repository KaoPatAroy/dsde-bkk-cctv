// findings.json, Raw → camel (mapper ported from ui/82-atlas-redesign `useFindings.ts`).
import { ppText } from '../lib/format'
import { NOT_AVAILABLE_TEXT, RAIN_TILE } from '../lib/wording'
import { useResource } from './client'

export type FindingBandName = 'day' | 'dusk' | 'night' | 'dawn' | 'all'
export type Interval = [number, number]

export interface FindingBand {
  band: FindingBandName
  nFrames: number
  nCameras: number | null
  humanCi95: Interval | null
  aiCi95: Interval | null
  differenceCi95: Interval | null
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

/** Exploratory fixes tried after the verdict (not pre-registered). */
export interface FixAttempt {
  id: string
  label: string
  exploratory: boolean
  motoShareBiasPp: number | null
  motoCountErrorPct: number | null
  passesMoto: boolean | null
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
  ratioCi95: Interval | null
  differencePercentagePoints: number | null
  differenceCi95: Interval | null
}

export interface RainUsableFinding {
  nCameras: number | null
  medianPercentagePoints: number | null
  meanPercentagePoints: number | null
  meanCi95: Interval | null
}

/** Two-person check on the shared photos (FINAL, contract 0.10.0). */
export interface HumanAgreementClass {
  icc: number | null
  weightedKappa: number | null
  meanA: number | null
  meanB: number | null
  meanAbsoluteDifference: number | null
}

export interface HumanAgreementFinding {
  nFrames: number
  nLabellers: number
  motorcycle: HumanAgreementClass | null
  car: HumanAgreementClass | null
  /** Each person's motorcycle share of visible vehicles on the shared photos (%). */
  motorcycleShareA: number | null
  motorcycleShareB: number | null
}

export interface MissRate {
  nHit: number | null
  ratePercentage: number | null
  ci95: Interval | null
}

/** Where the AI misses human-boxed motorcycles (A16, EXPLORATORY, contract 0.10.0). */
export interface ErrorTaxonomyFinding {
  nBoxes: number
  nCameras: number
  nBoxFrames: number | null
  missedEntirely: MissRate
  found: MissRate | null
  foundAsOtherClass: MissRate | null
  caveat: string | null
}

/** Readable camera clocks vs the file-name time (A13, FINAL, contract 0.10.0). */
export interface ClockCheckFinding {
  nCameras: number
  nReadable: number
  nOff: number
  nNotReadable: number
  thresholdSeconds: number
}

export interface FindingsData {
  usable: UsableFinding | null
  /** Exploratory lead (A15): where the AI misses most. [] = not computed. */
  whereAiMisses: AiMissGroup[]
  /** Usable-photo share, rain minus dry hours (association only). null = not computed. */
  rainUsable: RainUsableFinding | null
  bands: FindingBand[]
  verdict: FindingVerdict | null
  fixAttempts: FixAttempt[]
  /** null = camera_health missing (not checked), never an empty list. */
  cameraHealth: CameraHealthFinding[] | null
  coverage: CrashCoverageFinding | null
  /** null = not exported (older data or source missing). */
  humanAgreement: HumanAgreementFinding | null
  errorTaxonomy: ErrorTaxonomyFinding | null
  clockCheck: ClockCheckFinding | null
  pending: string[]
}

interface RawFindingBand {
  band: FindingBandName
  n_frames: number
  n_cameras?: number
  human_ci95?: Interval | null
  ai_ci95?: Interval | null
  diff_ci95?: Interval | null
  human_moto_share_pct: number
  ai_moto_share_pct: number
  human_moto_per_frame?: number | null
  ai_moto_per_frame?: number | null
}

interface RawCoverageCount {
  n: number
  n_within: number
  share: number
}

interface RawAgreementClass { icc2_1?: number | null; weighted_kappa?: number | null; mean_a?: number | null; mean_b?: number | null; mae?: number | null }
interface RawMissRate { n_hit?: number | null; rate_pct?: number | null; ci95?: Interval | null }

interface RawFindings {
  human_agreement?: {
    n_frames?: number | null
    n_labellers?: number | null
    classes?: Record<string, RawAgreementClass | undefined>
    moto_share_pct_a?: number | null
    moto_share_pct_b?: number | null
  } | null
  error_taxonomy?: {
    n_boxes?: number | null
    n_cameras?: number | null
    n_box_frames?: number | null
    missed_entirely?: RawMissRate | null
    found?: RawMissRate | null
    found_as_other_class?: RawMissRate | null
    caveat?: string | null
  } | null
  clock_check?: { n_cameras?: number | null; n_readable?: number | null; n_off?: number | null; n_not_readable?: number | null; threshold_s?: number | null } | null
  rq0?: { usable_pct?: number | null; n_slots?: number | null; n_usable?: number | null; worst_camera?: string | null; worst_usable_pct?: number | null } | null
  where_ai_misses?: Array<{ group_type: string; group: string; n_cameras?: number | null; ai_over_human_moto_count?: number | null; ratio_ci95?: Interval | null; diff_pp?: number | null; diff_ci95?: Interval | null }> | null
  rain_usable?: { n_cameras?: number | null; median_pp?: number | null; mean_pp?: number | null; mean_ci95?: Interval | null } | null
  rq1_by_band?: RawFindingBand[]
  rq1_verdict?: { detectors_tested: number; detectors_passing: number; decision: string; ai_labeller_accepted: boolean } | null
  fix_attempts?: Array<{ id: string; label: string; exploratory?: boolean; moto_share_bias_pp?: number | null; moto_mae_pct?: number | null; passes_moto?: boolean | null; valid_classes?: string[] }> | null
  camera_health?: Array<{ camera_id: string; score: number; reasons?: string[] }> | null
  coverage?: {
    claim?: string
    n_records?: number
    n_cameras_union?: number
    n_cameras_study?: number
    union?: { all?: Record<string, RawCoverageCount> }
    study_only?: { all?: Record<string, RawCoverageCount> }
  } | null
  pending?: string[]
}

function mapCoverageCount(value: RawCoverageCount | undefined): CoverageCount | null {
  if (!value) return null
  return { n: value.n, nWithin: value.n_within, share: value.share }
}

function mapAgreementClass(value: RawAgreementClass | undefined): HumanAgreementClass | null {
  if (!value) return null
  return { icc: value.icc2_1 ?? null, weightedKappa: value.weighted_kappa ?? null, meanA: value.mean_a ?? null, meanB: value.mean_b ?? null, meanAbsoluteDifference: value.mae ?? null }
}

function mapMissRate(value: RawMissRate | null | undefined): MissRate | null {
  if (!value) return null
  return { nHit: value.n_hit ?? null, ratePercentage: value.rate_pct ?? null, ci95: value.ci95 ?? null }
}

function mapHumanAgreement(raw: RawFindings['human_agreement']): HumanAgreementFinding | null {
  if (!raw || typeof raw.n_frames !== 'number') return null
  return {
    nFrames: raw.n_frames,
    nLabellers: raw.n_labellers ?? 2,
    motorcycle: mapAgreementClass(raw.classes?.motorcycle),
    car: mapAgreementClass(raw.classes?.car),
    motorcycleShareA: raw.moto_share_pct_a ?? null,
    motorcycleShareB: raw.moto_share_pct_b ?? null,
  }
}

function mapErrorTaxonomy(raw: RawFindings['error_taxonomy']): ErrorTaxonomyFinding | null {
  const missed = mapMissRate(raw?.missed_entirely)
  if (!raw || !missed || missed.ratePercentage == null || typeof raw.n_boxes !== 'number' || typeof raw.n_cameras !== 'number') return null
  return { nBoxes: raw.n_boxes, nCameras: raw.n_cameras, nBoxFrames: raw.n_box_frames ?? null, missedEntirely: missed, found: mapMissRate(raw.found), foundAsOtherClass: mapMissRate(raw.found_as_other_class), caveat: raw.caveat ?? null }
}

function mapClockCheck(raw: RawFindings['clock_check']): ClockCheckFinding | null {
  if (!raw || typeof raw.n_readable !== 'number' || typeof raw.n_off !== 'number') return null
  return { nCameras: raw.n_cameras ?? raw.n_readable + (raw.n_not_readable ?? 0), nReadable: raw.n_readable, nOff: raw.n_off, nNotReadable: raw.n_not_readable ?? 0, thresholdSeconds: raw.threshold_s ?? 120 }
}

function mapFindings(raw: RawFindings): FindingsData {
  return {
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
      motoShareBiasPp: row.moto_share_bias_pp ?? null,
      motoCountErrorPct: row.moto_mae_pct ?? null,
      passesMoto: row.passes_moto ?? null,
      validClasses: row.valid_classes ?? [],
    })),
    cameraHealth: raw.camera_health == null ? null : raw.camera_health.map((row) => ({ cameraId: String(row.camera_id), score: row.score, reasons: row.reasons ?? [] })),
    coverage: raw.coverage ? {
      claim: raw.coverage.claim ?? 'Counts of crash records near cameras; not risk.',
      nRecords: raw.coverage.n_records ?? raw.coverage.union?.all?.['500']?.n ?? null,
      nCamerasUnion: raw.coverage.n_cameras_union ?? null,
      nCamerasStudy: raw.coverage.n_cameras_study ?? null,
      union500: mapCoverageCount(raw.coverage.union?.all?.['500']),
      studyOnly500: mapCoverageCount(raw.coverage.study_only?.all?.['500']),
    } : null,
    humanAgreement: mapHumanAgreement(raw.human_agreement),
    errorTaxonomy: mapErrorTaxonomy(raw.error_taxonomy),
    clockCheck: mapClockCheck(raw.clock_check),
    pending: raw.pending ?? [],
  }
}

/** Usable photos in rain: "No clear change" when the 95% range includes 0, else the signed mean; null without data. */
export function rainUsableVerdict(rain: RainUsableFinding | null): { clear: boolean; text: string } | null {
  const range = rain?.meanCi95 ?? null
  if (!rain || rain.meanPercentagePoints == null || !range) return null
  const clear = range[0] > 0 || range[1] < 0
  return { clear, text: clear ? ppText(rain.meanPercentagePoints) ?? NOT_AVAILABLE_TEXT : RAIN_TILE.noChange }
}

export function useFindings() {
  return useResource<RawFindings, FindingsData>('data/findings.json', mapFindings)
}

export const BAND_ORDER: FindingBandName[] = ['dawn', 'day', 'dusk', 'night']

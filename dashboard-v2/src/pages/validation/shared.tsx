// Validation building blocks shared by the section's views (and BandTrack by the Overview).
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, Cpu, Images, MinusCircle, XCircle } from 'lucide-react'
import { useAppData } from '../../AppData'
import type { FindingBand, Interval } from '../../data/findings'
import type { DetectorMetrics, PlainRule } from '../../data/modelEval'
import { countRatioText, fractionToPercent, oneInN, percentText, ppText, rangeText } from '../../lib/format'
import { roundHalfUp } from '../../lib/readiness'
import { BAND_LABELS, CLASS_LABELS } from '../../lib/wording'
import { Track } from '../../components/charts'
import { NotAvailable } from '../../components/ui'

export const SHARE_DOMAIN: [number, number] = [0, 70]
export const SHARE_TICKS = [0, 10, 20, 30, 40, 50, 60, 70]

/** Key for every people-vs-AI chart: shape and colour both differ (filled dark = people, hollow blue = AI). */
export function PeopleAiLegend({ range = true, whiskers = false, splitRange = false }: { range?: boolean; whiskers?: boolean; splitRange?: boolean }) {
  return (
    <ul className={`legend val-legend${whiskers ? ' legend-whiskers' : ''}`} aria-label="Chart key">
      <li><span className="legend-mark mark-people" aria-hidden="true" />People (counted by hand)</li>
      <li><span className="legend-mark mark-ai hollow" aria-hidden="true" />AI detector</li>
      {range && splitRange ? (
        <>
          <li><span className="legend-range" aria-hidden="true" />People&apos;s 95% range (grey bar)</li>
          <li><span className="legend-range legend-range-ai" aria-hidden="true" />AI&apos;s 95% range (light-blue bar)</li>
          <li className="muted">camera-level</li>
        </>
      ) : range ? <li><span className="legend-range" aria-hidden="true" />95% range (camera-level)</li> : null}
    </ul>
  )
}

/** People vs AI motorcycle share for one band: filled dot = people, hollow ring = AI, bars = 95% ranges. */
export function BandTrack({ band, height = 26 }: { band: FindingBand; height?: number }) {
  return (
    <Track
      domain={SHARE_DOMAIN}
      ticks={SHARE_TICKS}
      height={height}
      connect={[band.aiMotorcycleSharePercentage, band.humanMotorcycleSharePercentage]}
      marks={[
        { key: 'people', value: band.humanMotorcycleSharePercentage, range: band.humanCi95, className: 'mark-people', tip: `${BAND_LABELS[band.band] ?? band.band} · people: ${percentText(band.humanMotorcycleSharePercentage)}${band.humanCi95 ? ` (95% range ${rangeText(band.humanCi95)})` : ''}` },
        { key: 'ai', value: band.aiMotorcycleSharePercentage, range: band.aiCi95, className: 'mark-ai', hollow: true, tip: `${BAND_LABELS[band.band] ?? band.band} · AI: ${percentText(band.aiMotorcycleSharePercentage)}${band.aiCi95 ? ` (95% range ${rangeText(band.aiCi95)})` : ''}` },
      ]}
    />
  )
}

/** "1 in 4" / "none" / null for a band's count ratio (AI per photo ÷ people per photo). */
export function bandRatioLabel(band: FindingBand): string | null {
  const text = countRatioText(band.aiMotorcyclesPerFrame, band.humanMotorcyclesPerFrame)
  if (text === 'none') return 'none'
  const n = oneInN(band.aiMotorcyclesPerFrame, band.humanMotorcyclesPerFrame)
  return n ? `1 in ${n}` : null
}

/** AI minus people, motorcycle share, as words: "20 points lower" (null when either value is missing). */
export function shareGapWords(ai: number | null | undefined, people: number | null | undefined): string | null {
  if (ai == null || people == null) return null
  const gap = roundHalfUp(ai - people, 1)
  if (gap === 0) return 'the same'
  return `${Math.abs(gap).toFixed(1).replace(/\.0$/, '')} points ${gap < 0 ? 'lower' : 'higher'}`
}

/** Two labelled bars on one scale: people (filled dark) over AI (light blue, outlined); optional 95% whiskers. */
export function BarPair({ people, ai, max, format, ranges }: { people: number | null; ai: number | null; max: number; format: (value: number) => string; ranges?: { people?: Interval | null; ai?: Interval | null } }) {
  const pct = (value: number) => Math.max(0, Math.min(100, (value / max) * 100))
  const row = (who: 'people' | 'ai', value: number | null, label: string, range?: Interval | null) => (
    <div className={`bar-row bar-${who}`}>
      <span className="bar-who">{label}</span>
      <span className="bar-track" title={range ? `${label}: 95% range ${rangeText(range)}` : undefined}>
        {value != null ? <span className="bar-fill" style={{ width: `${Math.max(1.5, pct(value))}%` }} /> : null}
        {range ? <span className="bar-range" style={{ left: `${pct(range[0])}%`, width: `${Math.max(0.5, pct(range[1]) - pct(range[0]))}%` }} aria-hidden="true" /> : null}
      </span>
      <span className="bar-value num">{value != null ? format(value) : <NotAvailable />}</span>
    </div>
  )
  return (
    <div className="bar-pair">
      {row('people', people, 'People', ranges?.people)}
      {row('ai', ai, 'AI', ranges?.ai)}
    </div>
  )
}

/** Measure 1: motorcycles per photo, people vs AI, and the count ratio in words. */
export function CountMeasure({ band }: { band: FindingBand }) {
  const ratio = bandRatioLabel(band)
  const max = Math.max(band.humanMotorcyclesPerFrame ?? 0, band.aiMotorcyclesPerFrame ?? 0) || 1
  return (
    <div className="measure">
      <p className="measure-kicker">Measure 1 · count</p>
      <h3 className="measure-q">How many motorcycles in a photo?</h3>
      <BarPair people={band.humanMotorcyclesPerFrame} ai={band.aiMotorcyclesPerFrame} max={max} format={(value) => `${value.toFixed(2)} per photo`} />
      <p className="measure-answer">
        {ratio === 'none'
          ? 'The AI found none of the motorcycles people counted.'
          : ratio
            ? <>The AI finds <strong>about {ratio}</strong> of the motorcycles people count <span className="muted">(count ratio)</span>.</>
            : <NotAvailable />}
      </p>
    </div>
  )
}

/** Measure 2: motorcycle share of visible vehicles, people vs AI, and the gap in points. */
export function ShareMeasure({ band }: { band: FindingBand }) {
  const gap = shareGapWords(band.aiMotorcycleSharePercentage, band.humanMotorcycleSharePercentage)
  return (
    <div className="measure">
      <p className="measure-kicker">Measure 2 · share</p>
      <h3 className="measure-q">What share of vehicles are motorcycles?</h3>
      <BarPair
        people={band.humanMotorcycleSharePercentage}
        ai={band.aiMotorcycleSharePercentage}
        max={100}
        format={(value) => `${percentText(value)} of vehicles`}
        ranges={{ people: band.humanCi95, ai: band.aiCi95 }}
      />
      <p className="measure-answer">
        {gap ? <>The AI&apos;s share is <strong>{gap}</strong> than people&apos;s <span className="muted">(percentage points)</span>.</> : <NotAvailable />}
      </p>
      {band.humanCi95 && band.aiCi95 ? <p className="measure-foot">{`95% range (camera-level): people ${rangeText(band.humanCi95)}, AI ${rangeText(band.aiCi95)}${band.differenceCi95 ? `; gap ${rangeText(band.differenceCi95, ' points')}` : ''}.`}</p> : null}
    </div>
  )
}

/**
 * Where a number comes from: which photos and which detector, as two small labelled chips.
 * site = meta.detector (the site's AI shares); eval = model_eval.config (the per-type tables).
 */
export function SourceLine({ photos, detector }: { photos: ReactNode; detector: 'site' | 'eval' }) {
  const { meta, modelEval } = useAppData()
  const name = detector === 'site' ? meta?.detectorName : modelEval?.config
  const role = detector === 'site' ? "behind this site's AI numbers" : 'picked on the tune half'
  return (
    <p className="val-source">
      <Link className="val-source-item" to="/pipeline/labels" title="How the human labels were made (Pipeline)"><Images size={13} aria-hidden="true" /><span className="val-source-key">Photos</span>{photos}</Link>
      <Link className="val-source-item" to="/pipeline/detect" title="How the detector ran (Pipeline)"><Cpu size={13} aria-hidden="true" /><span className="val-source-key">Detector</span>{name ? <><code>{name}</code><span className="muted">({role})</span></> : <NotAvailable />}</Link>
    </p>
  )
}

/**
 * The source of the numbers in a card, as one chip for its header: "yolo26m-640 · 55 day photos".
 * Two detectors appear in this section, so every card with AI numbers names its own at the top.
 */
export function SourceChip({ detector, photos }: { detector: 'site' | 'eval' | string; photos: string }) {
  const { meta, modelEval } = useAppData()
  const name = detector === 'site' ? meta?.detectorName : detector === 'eval' ? modelEval?.config : detector
  const role = detector === 'site' ? "the detector behind this site's AI numbers" : detector === 'eval' ? 'the detector picked on the tune half, used in the per-type tables' : 'detector setups'
  return (
    <span className="src-chip" title={`Numbers here: ${name ?? 'detector not named'} (${role}), on ${photos}.`}>
      <Cpu size={12} aria-hidden="true" />
      <code>{name ?? '…'}</code>
      <span className="src-chip-sep" aria-hidden="true">·</span>
      <span>{photos}</span>
    </span>
  )
}

function RuleCell({ metrics }: { metrics: DetectorMetrics }) {
  if (metrics.passed == null) return <span className="rule-cell muted"><MinusCircle size={14} aria-hidden="true" /> Not judged (not a vehicle type in the mix)</span>
  if (metrics.passed) return <span className="rule-cell pass"><CheckCircle2 size={14} aria-hidden="true" /> Passes</span>
  // People boxed none of this type: the "fail" rests on the count error alone, from very few vehicles.
  if (metrics.support === 0) return <span className="rule-cell fail-thin" title="Fails on the count error only: people boxed none of this type on the test photos, so there is very little data to judge."><MinusCircle size={14} aria-hidden="true" /> Fails* · very little data</span>
  return <span className="rule-cell fail"><XCircle size={14} aria-hidden="true" /> Fails</span>
}

function cell(value: string | null) {
  return value ?? <NotAvailable />
}

/** Per-class metrics with plain labels; the limits from the pass rule sit in the headers. null = no data, never 0. */
export function ClassTable({ rows, withRule, rule = null }: { rows: DetectorMetrics[]; withRule: boolean; rule?: PlainRule | null }) {
  return (
    <div className="table-wrap">
      <table className="data-table val-class-table">
        <thead>
          <tr>
            <th scope="col">Vehicle type</th>
            <th scope="col" className="num-col">Share gap<br /><span className="th-sub">AI − people, points{rule ? ` · limit ±${rule.maxShareGapPoints}` : ''}</span></th>
            <th scope="col" className="num-col">Count error<br /><span className="th-sub">% of people&apos;s count{rule ? ` · limit ${rule.maxCountErrorPercent}%` : ''}</span></th>
            <th scope="col" className="num-col">Boxes found<br /><span className="th-sub">of people&apos;s boxes</span></th>
            <th scope="col" className="num-col">Boxes correct<br /><span className="th-sub">of the AI&apos;s boxes</span></th>
            {withRule ? <th scope="col" className="num-col">People&apos;s boxes<br /><span className="th-sub">number</span></th> : null}
            {withRule ? <th scope="col">Pass rule</th> : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            // by_class: people's boxes (support) come from the test half's blind-box photos, the count error from
            // per-photo counts on the day test photos. support 0 + a count error = two different photo sets.
            const noBoxes = withRule && row.support === 0
            const flagCount = noBoxes && row.countErrorPercentage != null
            return (
              <tr key={row.className}>
                <th scope="row">{CLASS_LABELS[row.className] ?? row.className}</th>
                {/* No boxes on either side: a 0.0 gap would read as perfect agreement, so it is n/a. */}
                <td className="num-col">{row.recall == null && row.precision == null ? <span className="not-available">n/a</span> : cell(ppText(row.shareBiasPercentagePoints)?.replace(' pp', '') ?? null)}</td>
                <td className="num-col">
                  {flagCount
                    ? <span title="From per-photo counts on the day test photos, where people did count some. People's boxes (0) come from a different, smaller photo set.">{percentText(row.countErrorPercentage, 0)}<sup className="val-mark">*</sup></span>
                    : cell(percentText(row.countErrorPercentage, 0))}
                </td>
                <td className="num-col">{row.recall == null && noBoxes ? <span className="not-available">n/a: people boxed none</span> : cell(fractionToPercent(row.recall))}</td>
                <td className="num-col">{cell(fractionToPercent(row.precision))}</td>
                {withRule ? <td className="num-col">{row.support == null ? <NotAvailable /> : row.support}{noBoxes ? <sup className="val-mark">*</sup> : null}</td> : null}
                {withRule ? <td><RuleCell metrics={row} /></td> : null}
              </tr>
            )
          })}
        </tbody>
      </table>
      {withRule && rows.some((row) => row.support === 0) ? (
        <p className="table-notes val-footnote">
          {`* Two different photo sets. People's boxes come from the test half's photos with blind human boxes: people boxed no ${rows.filter((row) => row.support === 0).map((row) => (CLASS_LABELS[row.className] ?? row.className).toLowerCase()).join(' or ')} there, so boxes found cannot be computed.`}
          {rows.some((row) => row.support === 0 && row.countErrorPercentage != null)
            ? ` The count error of ${rows.filter((row) => row.support === 0 && row.countErrorPercentage != null).map((row) => (CLASS_LABELS[row.className] ?? row.className).toLowerCase()).join(' and ')} comes from per-photo counts on the day test photos, where people did count some; with so few per photo, a small miss is a large %.`
            : ''}
        </p>
      ) : null}
    </div>
  )
}

export function ClassTableNotes() {
  return (
    <dl className="table-notes table-defs">
      <div><dt>Share gap</dt><dd>the AI&apos;s share of visible vehicles minus people&apos;s, in percentage points; minus = the AI shows too few.</dd></div>
      <div><dt>Count error</dt><dd>average miss in the count per photo, as a % of people&apos;s average count.</dd></div>
      <div><dt>Boxes found</dt><dd>of the boxes people drew, the share the AI also found.</dd></div>
      <div><dt>Boxes correct</dt><dd>of the boxes the AI drew, the share that match a person&apos;s box.</dd></div>
    </dl>
  )
}

import { CheckCircle2, MinusCircle, XCircle } from 'lucide-react'
import type { FindingBand } from '../../data/findings'
import { parsePassRule, type DetectorMetrics } from '../../data/modelEval'
import { fractionToPercent, percentText, ppText, rangeText } from '../../lib/format'
import { BAND_LABELS, CLASS_LABELS } from '../../lib/wording'
import { Track } from '../../components/charts'
import { NotAvailable } from '../../components/ui'

export const SHARE_DOMAIN: [number, number] = [0, 70]
export const SHARE_TICKS = [0, 10, 20, 30, 40, 50, 60, 70]

export function PeopleAiLegend() {
  return (
    <ul className="legend" aria-label="Marks">
      <li><span className="legend-mark mark-people" aria-hidden="true" />People (careful human count)</li>
      <li><span className="legend-mark mark-ai hollow" aria-hidden="true" />AI detector</li>
      <li><span className="legend-range" aria-hidden="true" />95% range (camera-level)</li>
    </ul>
  )
}

/** The pre-registered rule in one plain line, numbers parsed from model_eval.decision_detail.rule. */
export function PassRuleCaption({ rule }: { rule: string | null }) {
  const parsed = parsePassRule(rule)
  if (!parsed && !rule) return <p className="rule-caption">Pass rule not available.</p>
  return (
    <p className="rule-caption">
      {parsed
        ? `Rule, written down before the check: on day frames, the AI's share within ${parsed.maxShareGapPoints} points of people's, and its count error within ${parsed.maxCountErrorPercent}%.`
        : `Rule: ${rule}`}
    </p>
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

function RuleCell({ metrics }: { metrics: DetectorMetrics }) {
  if (metrics.passed == null) return <span className="rule-cell muted"><MinusCircle size={14} aria-hidden="true" /> Not a vehicle-mix class</span>
  if (metrics.passed) return <span className="rule-cell pass"><CheckCircle2 size={14} aria-hidden="true" /> Passes</span>
  return <span className="rule-cell fail"><XCircle size={14} aria-hidden="true" /> Fails</span>
}

function cell(value: string | null) {
  return value ?? <NotAvailable />
}

/** Per-class metrics with plain labels. null = no data, never 0. */
export function ClassTable({ rows, withRule, countLabel }: { rows: DetectorMetrics[]; withRule: boolean; countLabel: string }) {
  return (
    <div className="table-wrap">
      <table className="data-table">
        <thead>
          <tr>
            <th scope="col">Class</th>
            <th scope="col" className="num-col">AI minus people<br /><span className="th-sub">share, points</span></th>
            <th scope="col" className="num-col">Count error<br /><span className="th-sub">{countLabel}</span></th>
            <th scope="col" className="num-col">Found</th>
            <th scope="col" className="num-col">Correct</th>
            {withRule ? <th scope="col" className="num-col">Human boxes</th> : null}
            {withRule ? <th scope="col">Pre-set rule</th> : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.className}>
              <th scope="row">{CLASS_LABELS[row.className] ?? row.className}</th>
              <td className="num-col">{cell(ppText(row.shareBiasPercentagePoints)?.replace(' pp', '') ?? null)}</td>
              <td className="num-col">{cell(percentText(row.countErrorPercentage, 0))}</td>
              <td className="num-col">{cell(fractionToPercent(row.recall))}</td>
              <td className="num-col">{cell(fractionToPercent(row.precision))}</td>
              {withRule ? <td className="num-col">{row.support == null ? <NotAvailable /> : row.support}</td> : null}
              {withRule ? <td><RuleCell metrics={row} /></td> : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function ClassTableNotes() {
  return (
    <dl className="table-notes table-defs">
      <div><dt>AI minus people</dt><dd>the AI's share of visible vehicles minus people's, in percentage points (points).</dd></div>
      <div><dt>Count error</dt><dd>average miss in the count per photo, as a % of people's average count.</dd></div>
      <div><dt>Found</dt><dd>of the boxes people drew, the share the AI also found.</dd></div>
      <div><dt>Correct</dt><dd>of the boxes the AI drew, the share that match a person's box.</dd></div>
    </dl>
  )
}

import { AlertTriangle, ArrowRight, BarChart3, CheckCircle2, ClipboardList, FlaskConical, XCircle } from 'lucide-react'
import { Link } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import { DataStatusBadge } from '../components/DataStatusBadge'
import { METRIC_CLAIM } from '../components/MetricClaim'
import { PageHeader } from '../components/PageHeader'
import { useCameras } from '../hooks/useCameras'
import { parsePassRule, useDetectorValidation } from '../hooks/useDetectorValidation'
import { type FindingBand, useFindings } from '../hooks/useFindings'
import { oneInN, percentText } from '../lib/format'
import { roundHalfUp } from '../types'

const bandOrder = ['day', 'dusk', 'night', 'dawn', 'all']
const evaluatedClasses = new Set(['car', 'motorcycle', 'bus', 'truck'])

function formatNumber(value: number | null, suffix = '') {
  return value == null ? '—' : `${roundHalfUp(value, 1).toFixed(1)}${suffix}`
}

function formatSigned(value: number | null, suffix = '') {
  return value == null ? '—' : `${value > 0 ? '+' : ''}${roundHalfUp(value, 1).toFixed(1)}${suffix}`
}

function formatFraction(value: number | null) {
  return value == null ? '—' : `${roundHalfUp(value * 100, 0).toFixed(0)}%`
}

function bandLabel(value: string) {
  return `${value.slice(0, 1).toUpperCase()}${value.slice(1)}`
}

/** Plain label with the technical term always visible underneath (no hover needed); `detail` adds a title. */
function Term({ label, term, detail }: { label: string; term: string; detail?: string }) {
  return <span title={detail}>{label}<small className="term-gloss">({term})</small></span>
}

function missGroupLabel(groupType: string, group: string) {
  if (groupType === 'road_class') return `Road type: ${group}`
  if (groupType === 'rain') return group === 'rain' ? 'Rain hours' : group === 'dry' ? 'Dry hours' : `Rain: ${group}`
  return `${groupType}: ${group}`
}

function ScrollHint() {
  return <p className="table-scroll-hint" aria-hidden="true">Scroll sideways for more columns →</p>
}

function MotorcycleShareChart({ bands }: { bands: FindingBand[] }) {
  const orderedBands = [...bands].sort((left, right) => bandOrder.indexOf(left.band) - bandOrder.indexOf(right.band))
  const width = 920
  const height = 410
  const margin = { top: 34, right: 24, bottom: 88, left: 56 }
  const plotWidth = width - margin.left - margin.right
  const plotHeight = height - margin.top - margin.bottom
  const upperValues = orderedBands.flatMap((band) => [band.humanCi95?.[1] ?? band.humanMotorcycleSharePercentage, band.aiCi95?.[1] ?? band.aiMotorcycleSharePercentage])
  const maximum = Math.max(10, Math.ceil(Math.max(...upperValues, 0) / 10) * 10)
  const y = (value: number) => margin.top + plotHeight - value / maximum * plotHeight
  const groupWidth = plotWidth / Math.max(orderedBands.length, 1)
  const barWidth = 30
  const ticks = Array.from({ length: maximum / 10 + 1 }, (_, index) => index * 10)

  const errorBar = (x: number, interval: [number, number] | null, color: string, key: string) => interval ? <g key={key} stroke={color} strokeWidth="2"><line x1={x} x2={x} y1={y(interval[1])} y2={y(interval[0])} /><line x1={x - 6} x2={x + 6} y1={y(interval[1])} y2={y(interval[1])} /><line x1={x - 6} x2={x + 6} y1={y(interval[0])} y2={y(interval[0])} /></g> : null

  return (
    <div className="validation-chart-scroll">
      <svg className="validation-share-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Grouped bar chart comparing the motorcycle share people counted with the AI share, by time of day, with 95% ranges">
        {ticks.map((tick) => <g key={tick}><line x1={margin.left} x2={width - margin.right} y1={y(tick)} y2={y(tick)} className="validation-grid-line" /><text x={margin.left - 11} y={y(tick) + 4} textAnchor="end" className="validation-axis-label">{tick}%</text></g>)}
        <text x={16} y={margin.top + plotHeight / 2} transform={`rotate(-90 16 ${margin.top + plotHeight / 2})`} textAnchor="middle" className="validation-axis-title">Motorcycle share of visible detected vehicles</text>
        {orderedBands.map((band, index) => {
          const center = margin.left + groupWidth * (index + .5)
          const humanX = center - barWidth - 5
          const aiX = center + 5
          const humanHeight = margin.top + plotHeight - y(band.humanMotorcycleSharePercentage)
          const aiHeight = margin.top + plotHeight - y(band.aiMotorcycleSharePercentage)
          return <g key={band.band}>
            <rect x={humanX} y={y(band.humanMotorcycleSharePercentage)} width={barWidth} height={humanHeight} rx="3" className="validation-bar human"><title>{`${bandLabel(band.band)} · people: ${band.humanMotorcycleSharePercentage.toFixed(1)}%`}</title></rect>
            <rect x={aiX} y={y(band.aiMotorcycleSharePercentage)} width={barWidth} height={aiHeight} rx="3" className="validation-bar ai"><title>{`${bandLabel(band.band)} · AI: ${band.aiMotorcycleSharePercentage.toFixed(1)}% — AI output, not validated`}</title></rect>
            {errorBar(humanX + barWidth / 2, band.humanCi95, '#a9e7ff', `${band.band}-human`)}
            {errorBar(aiX + barWidth / 2, band.aiCi95, '#ffc09f', `${band.band}-ai`)}
            <text x={humanX + barWidth / 2} y={Math.max(18, y(band.humanCi95?.[1] ?? band.humanMotorcycleSharePercentage) - 9)} textAnchor="middle" className="validation-value human-value">{band.humanMotorcycleSharePercentage.toFixed(1)}%</text>
            <text x={aiX + barWidth / 2} y={Math.max(18, y(band.aiCi95?.[1] ?? band.aiMotorcycleSharePercentage) - 9)} textAnchor="middle" className="validation-value ai-value">{band.aiMotorcycleSharePercentage.toFixed(1)}%</text>
            <text x={center} y={height - 54} textAnchor="middle" className="validation-band-label">{bandLabel(band.band)}</text>
            <text x={center} y={height - 34} textAnchor="middle" className="validation-sample-label">{band.nFrames} photos{band.nCameras == null ? '' : ` · ${band.nCameras} cameras`}</text>
          </g>
        })}
      </svg>
    </div>
  )
}

export function ValidationPage() {
  const { cameras, meta, loading: camerasLoading, error: camerasError } = useCameras({ withRain: false })
  const { findings, loading: findingsLoading, error: findingsError } = useFindings()
  const { framesLabelled, testDayFrames, selected, classes, rule, loading: detectorLoading } = useDetectorValidation()
  const loading = camerasLoading || findingsLoading || detectorLoading
  const error = camerasError ?? findingsError
  const verdict = findings?.verdict
  const classRows = classes.filter((row) => evaluatedClasses.has(row.className))
  const aiValidated = selected === true
  const plainRule = parsePassRule(rule)
  const day = findings?.bands.find((band) => band.band === 'day') ?? null
  const night = findings?.bands.find((band) => band.band === 'night') ?? null
  const dayRatio = oneInN(day?.aiMotorcyclesPerFrame, day?.humanMotorcyclesPerFrame)
  const nightRatio = oneInN(night?.aiMotorcyclesPerFrame, night?.humanMotorcyclesPerFrame)
  const labelledFrames = framesLabelled ?? findings?.bands.find((band) => band.band === 'all')?.nFrames ?? null

  const headline = day ? <>
    In daytime photos people counted <b>{percentText(day.humanMotorcycleSharePercentage, 0)}</b> motorcycles among visible vehicles; the AI reported <b>{percentText(day.aiMotorcycleSharePercentage, 0)}</b>
    {dayRatio ? <> and finds about 1 in {dayRatio} motorcycles (count ratio)</> : null}.
    {verdict ? <> {verdict.detectorsPassing} of {verdict.detectorsTested} detectors pass the rule set before testing.</> : null}
  </> : undefined

  return (
    <AppShell cameraCount={cameras.length} dataStart={meta?.dateStart} dataEnd={meta?.dateEnd} isMock={meta?.isMock}>
      <section className="compare-page validation-page">
        <PageHeader
          title="Validation"
          subtitle="Can the AI count?"
          badges={<><DataStatusBadge status="human" /><DataStatusBadge status="ai" validated={aiValidated} /></>}
          headline={headline}
          dateStart={meta?.dateStart}
          dateEnd={meta?.dateEnd}
        />

        {loading ? <div className="compare-state validation-state">Loading validation data…</div> : error || !findings ? <div className="validation-empty"><AlertTriangle size={24} /><h2>Validation data is not available</h2><p>The human-count check has not been exported for this data yet.</p><Link to="/">Back to Overview</Link></div> : <>
          <section className="validation-kpis" aria-label="Detector check summary">
            <article><span>Detectors tested</span><strong>{verdict?.detectorsTested ?? '—'}</strong></article>
            <article className="failed"><span>Detectors that pass the rule</span><strong>{verdict?.detectorsPassing ?? '—'}</strong></article>
            <article><span>Photos counted by people</span><strong>{labelledFrames ?? '—'}</strong></article>
            <article><span>Daytime test photos</span><strong>{testDayFrames ?? '—'}</strong></article>
          </section>
          {(plainRule || rule) && <p className="validation-rule"><b>The pass rule, fixed before testing:</b> {plainRule ? <>on daytime test photos, the AI&apos;s share of a vehicle class must be within {plainRule.maxShareGapPoints} percentage points of the people&apos;s share, and its count error at most {plainRule.maxCountErrorPercent}% of the people&apos;s mean count.</> : rule}</p>}

          <section className="validation-chart-panel goodvision-widget">
            <header className="widget-chrome"><div><BarChart3 size={18} aria-hidden="true" /><strong>Motorcycle share: people vs AI</strong></div><span>VISIBLE VEHICLES</span></header>
            <div className="validation-panel-heading"><div><span>BY TIME OF DAY · BARS WITH 95% RANGE</span><h2>{nightRatio && dayRatio ? `Daytime: AI finds about 1 in ${dayRatio} motorcycles · night: about 1 in ${nightRatio}` : 'Motorcycle share by time of day'}</h2></div></div>
            <div className="validation-chart-legend"><span className="human"><i />People counting the photos</span><span className="ai"><i />AI output — not validated</span><span className="range">┬┴ 95% range (camera bootstrap)</span></div>
            <MotorcycleShareChart bands={findings.bands} />
            <p className="validation-sample-note">Small sample: {labelledFrames ?? '—'} photos counted by people. {METRIC_CLAIM}</p>
          </section>

          <section className="validation-verdict-panel goodvision-widget">
            <header className="widget-chrome"><div><FlaskConical size={18} aria-hidden="true" /><strong>Result per vehicle class</strong></div><span className="failed">{verdict ? `${verdict.detectorsTested} TESTED · ${verdict.detectorsPassing} PASS` : 'NOT AVAILABLE'}</span></header>
            <div className="validation-verdict-copy"><strong>{verdict?.decision ? `Verdict: ${verdict.decision}.` : 'No verdict was exported.'}</strong></div>
            <ScrollHint />
            <div className="validation-data-table verdict-table">
              <div className="validation-table-head"><span>Class</span><span><Term label="Share gap vs people" term="share bias" detail="Day frames: AI share minus human share, in percentage points" /></span><span><Term label="Count error" term="count MAE" detail="Day frames, as % of the mean human count" /></span><span>Passes rule</span></div>
              {classRows.map((row) => <div className="validation-table-row" key={row.className}><strong>{row.className}</strong><span>{formatSigned(row.shareBiasPercentagePoints, ' pts')}</span><span>{formatNumber(row.countErrorPercentage, '%')}</span><span className={row.selected ? 'pass' : 'fail'}>{row.selected ? <><CheckCircle2 size={14} aria-hidden="true" /> Yes</> : <><XCircle size={14} aria-hidden="true" /> No</>}</span></div>)}
            </div>
            <details className="ux-details validation-technical">
              <summary>Technical detail: box matching per class</summary>
              <div className="validation-data-table tech-table">
                <div className="validation-table-head"><span>Class</span><span><Term label="Boxes correct" term="precision" /></span><span><Term label="Vehicles found" term="recall" /></span><span><Term label="Balance score" term="F1" detail="Harmonic mean of precision and recall" /></span><span><Term label="Human boxes" term="support" /></span></div>
                {classes.map((row) => <div className="validation-table-row" key={row.className}><strong>{row.className}</strong><span>{formatFraction(row.precision)}</span><span>{formatFraction(row.recall)}</span><span>{formatFraction(row.f1)}</span><span>{row.support ?? '—'}</span></div>)}
              </div>
            </details>
          </section>

          <section className="validation-fixes-panel goodvision-widget">
            <header className="widget-chrome"><div><FlaskConical size={18} aria-hidden="true" /><strong>Other setups tried</strong></div><span>EXPLORATORY</span></header>
            <div className="validation-panel-heading compact-heading"><div><span>NOT PART OF THE PRE-SET TEST</span><h2>{findings.fixAttempts.length} setups · {findings.fixAttempts.filter((attempt) => attempt.passesMotorcycle).length} pass for motorcycles</h2></div></div>
            <ScrollHint />
            <div className="validation-data-table fixes-table">
              <div className="validation-table-head"><span>Setup</span><span><Term label="Share gap vs people" term="share bias" detail="Motorcycle share bias, percentage points" /></span><span><Term label="Count error" term="count MAE" detail="Motorcycle count MAE, % of mean human count" /></span><span>Passes</span></div>
              {findings.fixAttempts.map((attempt) => <div className="validation-table-row" key={attempt.id}><div className="validation-attempt-name"><strong>{attempt.label}</strong></div><span>{formatSigned(attempt.motorcycleShareBiasPercentagePoints, ' pts')}</span><span>{formatNumber(attempt.motorcycleCountErrorPercentage, '%')}</span><span className={attempt.passesMotorcycle ? 'pass' : 'fail'}>{attempt.passesMotorcycle ? <><CheckCircle2 size={14} aria-hidden="true" /> Yes</> : <><XCircle size={14} aria-hidden="true" /> No</>}</span></div>)}
            </div>
          </section>

          {findings.whereAiMisses.length > 0 && <section className="validation-misses-panel goodvision-widget">
            <header className="widget-chrome"><div><FlaskConical size={18} aria-hidden="true" /><strong>Where the AI misses most</strong></div><span className="widget-badges"><DataStatusBadge status="exploratory" size="small" /><DataStatusBadge status="ai" validated={aiValidated} size="small" /></span></header>
            <div className="validation-panel-heading compact-heading"><div><span>DAYTIME PHOTOS · A LEAD, NOT A FINDING</span><h2>Motorcycles the AI finds, per 10 that people count</h2></div></div>
            <ScrollHint />
            <div className="validation-data-table misses-table">
              <div className="validation-table-head"><span>Group</span><span>AI finds, of every 10</span><span>95% range</span><span>Cameras</span></div>
              {findings.whereAiMisses.map((row) => <div className="validation-table-row" key={`${row.groupType}:${row.group}`}>
                <strong>{missGroupLabel(row.groupType, row.group)}</strong>
                <span>{row.ratio == null ? '—' : `about ${(row.ratio * 10).toFixed(1)}`}</span>
                <span>{row.ratioCi95 ? `${(row.ratioCi95[0] * 10).toFixed(1)}–${(row.ratioCi95[1] * 10).toFixed(1)}` : '—'}</span>
                <span>{row.nCameras ?? '—'}</span>
              </div>)}
            </div>
            <p className="validation-sample-note">Few cameras per group. Road type goes together with view distance, so this does not say why the AI misses. Rain rows: an association in this data week, not a causal effect.</p>
          </section>}

          <Link className="next-step-link" to="/atlas"><ClipboardList size={18} aria-hidden="true" /><span><b>Next: what to check, count or audit</b>The Atlas lists cameras to check or count by hand, and districts to audit.</span><ArrowRight size={16} aria-hidden="true" /></Link>
        </>}
      </section>
    </AppShell>
  )
}

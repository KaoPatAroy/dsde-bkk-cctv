import { AlertTriangle, BarChart3, CalendarDays, CheckCircle2, FlaskConical, Info, XCircle } from 'lucide-react'
import { AppShell } from '../components/AppShell'
import { useCameras } from '../hooks/useCameras'
import { useDetectorValidation } from '../hooks/useDetectorValidation'
import { type FindingBand, useFindings } from '../hooks/useFindings'

const bandOrder = ['day', 'dusk', 'night', 'dawn', 'all']
const evaluatedClasses = new Set(['car', 'motorcycle', 'bus', 'truck'])

function formatNumber(value: number | null, suffix = '') {
  return value == null ? '—' : `${value.toFixed(1)}${suffix}`
}

function bandLabel(value: string) {
  return `${value.slice(0, 1).toUpperCase()}${value.slice(1)}`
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
      <svg className="validation-share-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Grouped bar chart comparing human and AI motorcycle share by time of day with 95 percent confidence intervals">
        {ticks.map((tick) => <g key={tick}><line x1={margin.left} x2={width - margin.right} y1={y(tick)} y2={y(tick)} className="validation-grid-line" /><text x={margin.left - 11} y={y(tick) + 4} textAnchor="end" className="validation-axis-label">{tick}%</text></g>)}
        <text x={16} y={margin.top + plotHeight / 2} transform={`rotate(-90 16 ${margin.top + plotHeight / 2})`} textAnchor="middle" className="validation-axis-title">Share of visible vehicles</text>
        {orderedBands.map((band, index) => {
          const center = margin.left + groupWidth * (index + .5)
          const humanX = center - barWidth - 5
          const aiX = center + 5
          const humanHeight = margin.top + plotHeight - y(band.humanMotorcycleSharePercentage)
          const aiHeight = margin.top + plotHeight - y(band.aiMotorcycleSharePercentage)
          return <g key={band.band}>
            <rect x={humanX} y={y(band.humanMotorcycleSharePercentage)} width={barWidth} height={humanHeight} rx="3" className="validation-bar human"><title>{`${bandLabel(band.band)} human: ${band.humanMotorcycleSharePercentage.toFixed(1)}%`}</title></rect>
            <rect x={aiX} y={y(band.aiMotorcycleSharePercentage)} width={barWidth} height={aiHeight} rx="3" className="validation-bar ai"><title>{`${bandLabel(band.band)} detector: ${band.aiMotorcycleSharePercentage.toFixed(1)}% — not validated`}</title></rect>
            {errorBar(humanX + barWidth / 2, band.humanCi95, '#a9e7ff', `${band.band}-human`)}
            {errorBar(aiX + barWidth / 2, band.aiCi95, '#ffc09f', `${band.band}-ai`)}
            <text x={humanX + barWidth / 2} y={Math.max(18, y(band.humanCi95?.[1] ?? band.humanMotorcycleSharePercentage) - 9)} textAnchor="middle" className="validation-value human-value">{band.humanMotorcycleSharePercentage.toFixed(1)}%</text>
            <text x={aiX + barWidth / 2} y={Math.max(18, y(band.aiCi95?.[1] ?? band.aiMotorcycleSharePercentage) - 9)} textAnchor="middle" className="validation-value ai-value">{band.aiMotorcycleSharePercentage.toFixed(1)}%</text>
            <text x={center} y={height - 54} textAnchor="middle" className="validation-band-label">{bandLabel(band.band)}</text>
            <text x={center} y={height - 34} textAnchor="middle" className="validation-sample-label">{band.nFrames} frames · {band.nCameras} cameras</text>
          </g>
        })}
      </svg>
    </div>
  )
}

export function ValidationPage() {
  const { cameras, meta, loading: camerasLoading, error: camerasError } = useCameras({ withRain: false })
  const { findings, loading: findingsLoading, error: findingsError } = useFindings()
  const { framesLabelled, testDayFrames, selected, classes, loading: detectorLoading } = useDetectorValidation()
  const loading = camerasLoading || findingsLoading || detectorLoading
  const error = camerasError ?? findingsError
  const verdict = findings?.verdict
  const classRows = classes.filter((row) => evaluatedClasses.has(row.className))
  const detectorInvalid = selected === false
  const dataBadge = detectorInvalid ? 'NOT VALIDATED' : meta?.isMock ? 'MOCK DATA' : meta?.provisional ? 'PROVISIONAL' : 'VERIFIED'
  const dataBadgeClass = detectorInvalid ? 'invalid' : meta?.isMock ? 'mock' : meta?.provisional ? 'provisional' : 'verified'

  return (
    <AppShell cameraCount={cameras.length} dataStart={meta?.dateStart} dataEnd={meta?.dateEnd}>
      <section className="validation-page">
        <header className="compare-header validation-header">
          <div>
            <div className="project-title-row"><h1>AI vs human validation</h1>{meta && <span className={`data-badge ${dataBadgeClass}`}>{dataBadge}</span>}</div>
            <p>Motorcycle share of visible vehicles, checked against blind human labels.</p>
          </div>
          <div className="compare-period validation-period"><CalendarDays size={17} /><span>Historical data week</span><strong>{meta ? `${meta.dateStart} – ${meta.dateEnd}` : '—'}</strong></div>
        </header>

        {loading ? <div className="compare-state validation-state">Loading validation data…</div> : error || !findings ? <div className="validation-empty"><AlertTriangle size={24} /><h2>Validation data is not available</h2><p>{error ?? 'findings.json is missing.'}</p></div> : <>
          <section className="validation-kpis" aria-label="Detector validation summary">
            <article><span>DETECTORS TESTED</span><strong>{verdict?.detectorsTested ?? '—'}</strong></article>
            <article className="failed"><span>PASSING THE RULE</span><strong>{verdict?.detectorsPassing ?? '—'}</strong></article>
            <article><span>HUMAN-LABELLED FRAMES</span><strong>{framesLabelled ?? findings.bands.find((band) => band.band === 'all')?.nFrames ?? '—'}</strong></article>
            <article><span>TEST DAY FRAMES</span><strong>{testDayFrames ?? '—'}</strong></article>
          </section>

          <section className="validation-chart-panel goodvision-widget">
            <header className="widget-chrome"><div><BarChart3 size={18} /><strong>AI vs human motorcycle share</strong></div><span>VISIBLE VEHICLES</span></header>
            <div className="validation-panel-heading"><div><span>BY TIME OF DAY · 95% CONFIDENCE INTERVAL</span><h2>Human counts remain higher in every time band</h2></div><Info size={18} /></div>
            <div className="validation-chart-legend"><span className="human"><i />Human count</span><span className="ai"><i />Detector output — not validated</span></div>
            <MotorcycleShareChart bands={findings.bands} />
            <p className="validation-sample-note">Small samples: {framesLabelled ?? findings.bands.find((band) => band.band === 'all')?.nFrames ?? '—'} human-labelled frames; detector verdict uses {testDayFrames ?? '—'} test day frames.</p>
          </section>

          <section className="validation-verdict-panel goodvision-widget">
            <header className="widget-chrome"><div><FlaskConical size={18} /><strong>Detector verdict</strong></div><span className="failed">{verdict ? `${verdict.detectorsTested} TESTED · ${verdict.detectorsPassing} PASS` : 'NOT AVAILABLE'}</span></header>
            <div className="validation-verdict-copy"><strong>{verdict?.decision ?? 'No detector verdict was exported.'}</strong><span>A class is usable only when it passes the rule fixed in advance.</span></div>
            <div className="validation-data-table verdict-table">
              <div className="validation-table-head"><span>Class</span><span>Share bias</span><span>Count error</span><span>Usable</span></div>
              {classRows.map((row) => <div className="validation-table-row" key={row.className}><strong>{row.className}</strong><span>{formatNumber(row.shareBiasPercentagePoints, ' pp')}</span><span>{formatNumber(row.countErrorPercentage, '%')}</span><span className={row.selected ? 'pass' : 'fail'}>{row.selected ? <><CheckCircle2 size={14} /> Usable</> : <><XCircle size={14} /> Not usable</>}</span></div>)}
            </div>
          </section>

          <section className="validation-fixes-panel goodvision-widget">
            <header className="widget-chrome"><div><FlaskConical size={18} /><strong>Fix attempts</strong></div><span>EXPLORATORY</span></header>
            <div className="validation-panel-heading"><div><span>MOTORCYCLE · TEST DAY FRAMES</span><h2>Alternative setups tested after the registered evaluation</h2></div><Info size={18} /></div>
            <div className="validation-data-table fixes-table">
              <div className="validation-table-head"><span>Setup</span><span>Share bias</span><span>Count error</span><span>Passes</span></div>
              {findings.fixAttempts.map((attempt) => <div className="validation-table-row" key={attempt.id}><div className="validation-attempt-name"><strong>{attempt.label}</strong>{attempt.exploratory && <small>EXPLORATORY</small>}</div><span>{formatNumber(attempt.motorcycleShareBiasPercentagePoints, ' pp')}</span><span>{formatNumber(attempt.motorcycleCountErrorPercentage, '%')}</span><span className={attempt.passesMotorcycle ? 'pass' : 'fail'}>{attempt.passesMotorcycle ? <><CheckCircle2 size={14} /> Yes</> : <><XCircle size={14} /> No</>}</span></div>)}
            </div>
          </section>
        </>}
      </section>
    </AppShell>
  )
}

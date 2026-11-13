import { useMemo, useState } from 'react'
import { AlertTriangle, CalendarDays, CheckCircle2, FlaskConical, Info, Search, ShieldCheck } from 'lucide-react'
import { Link } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import { useCameras } from '../hooks/useCameras'
import { type FrameQualityStatus, useTrustData } from '../hooks/useTrustData'
import { AI_READY_HIGH_THRESHOLD, AI_READY_REVIEW_THRESHOLD } from '../types'

type ReadinessFilter = 'all' | 'ready' | 'review'
type CoverageSort = 'lowest' | 'camera'

interface CoverageSummary {
  total: number
  ok: number
  statuses: Partial<Record<FrameQualityStatus, number>>
}

const statusLabels: Record<FrameQualityStatus, string> = {
  ok: 'Usable',
  missing: 'Missing',
  blank: 'Blank',
  frozen: 'Frozen',
  dark: 'Dark',
  blur: 'Blur',
  glare: 'Glare',
  corrupt: 'Corrupt',
}

const failureOrder: FrameQualityStatus[] = ['missing', 'blank', 'frozen', 'corrupt', 'blur', 'dark', 'glare']

function percent(value: number | null) {
  if (value == null) return '—'
  return `${(value * 100).toFixed(1)}%`
}

function metricPercent(value: number | null) {
  return value == null ? '—' : `${value.toFixed(1)}%`
}

function percentagePoints(value: number | null) {
  return value == null ? '—' : `${value > 0 ? '+' : ''}${value.toFixed(1)} pp`
}

function dateSpanDays(start: string | undefined, end: string | undefined) {
  if (!start || !end) return 0
  const startTime = Date.parse(`${start}T00:00:00Z`)
  const endTime = Date.parse(`${end}T00:00:00Z`)
  return Number.isFinite(startTime) && Number.isFinite(endTime) ? Math.max(0, Math.round((endTime - startTime) / 86_400_000) + 1) : 0
}

function selectionLabel(selected: boolean | null) {
  if (selected === true) return 'Usable'
  if (selected === false) return 'Not usable'
  return 'N/A'
}

function shortDate(date: string) {
  return new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: '2-digit', month: 'short', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`))
}

function coverageClass(value: number | null) {
  if (value == null) return 'empty'
  if (value * 100 >= AI_READY_HIGH_THRESHOLD) return 'high'
  if (value * 100 >= AI_READY_REVIEW_THRESHOLD) return 'medium'
  return 'low'
}

export function TrustPage() {
  const { cameras, meta, loading: camerasLoading, error: camerasError } = useCameras({ withRain: false })
  const { quality, modelEvaluation, loading: trustLoading, error: trustError } = useTrustData()
  const [query, setQuery] = useState('')
  const [readiness, setReadiness] = useState<ReadinessFilter>('all')
  const [sort, setSort] = useState<CoverageSort>('lowest')

  const { dates, byCell, byCamera, statusTotals } = useMemo(() => {
    const dateSet = new Set<string>()
    const cellMap = new Map<string, CoverageSummary>()
    const cameraMap = new Map<string, CoverageSummary>()
    const totals: Partial<Record<FrameQualityStatus, number>> = {}

    quality.forEach((row) => {
      const date = row.timestamp.slice(0, 10)
      dateSet.add(date)
      const cellKey = `${row.cameraId}:${date}`
      const cell = cellMap.get(cellKey) ?? { total: 0, ok: 0, statuses: {} }
      const camera = cameraMap.get(row.cameraId) ?? { total: 0, ok: 0, statuses: {} }
      cell.total += 1
      camera.total += 1
      if (row.status === 'ok') {
        cell.ok += 1
        camera.ok += 1
      }
      cell.statuses[row.status] = (cell.statuses[row.status] ?? 0) + 1
      camera.statuses[row.status] = (camera.statuses[row.status] ?? 0) + 1
      totals[row.status] = (totals[row.status] ?? 0) + 1
      cellMap.set(cellKey, cell)
      cameraMap.set(row.cameraId, camera)
    })

    return { dates: [...dateSet].sort(), byCell: cellMap, byCamera: cameraMap, statusTotals: totals }
  }, [quality])

  const totalSlots = quality.length
  const usableSlots = statusTotals.ok ?? 0
  const overallCoverage = totalSlots ? usableSlots / totalSlots : 0
  const readyCameras = cameras.filter((camera) => {
    const summary = byCamera.get(camera.cameraId)
    return summary && summary.total > 0 && summary.ok / summary.total * 100 >= AI_READY_REVIEW_THRESHOLD
  }).length
  const topFailure = failureOrder
    .map((status) => ({ status, count: statusTotals[status] ?? 0 }))
    .sort((left, right) => right.count - left.count)[0]

  const visibleCameras = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase()
    return cameras
      .filter((camera) => {
        const summary = byCamera.get(camera.cameraId)
        const coverage = summary?.total ? summary.ok / summary.total * 100 : 0
        if (readiness === 'ready' && coverage < AI_READY_REVIEW_THRESHOLD) return false
        if (readiness === 'review' && coverage >= AI_READY_REVIEW_THRESHOLD) return false
        return !normalized || camera.cameraId.toLocaleLowerCase().includes(normalized) || camera.location.toLocaleLowerCase().includes(normalized) || camera.district?.toLocaleLowerCase().includes(normalized)
      })
      .sort((left, right) => {
        if (sort === 'camera') return left.cameraId.localeCompare(right.cameraId, undefined, { numeric: true })
        const leftSummary = byCamera.get(left.cameraId)
        const rightSummary = byCamera.get(right.cameraId)
        const leftCoverage = leftSummary?.total ? leftSummary.ok / leftSummary.total : -1
        const rightCoverage = rightSummary?.total ? rightSummary.ok / rightSummary.total : -1
        return leftCoverage - rightCoverage || left.cameraId.localeCompare(right.cameraId, undefined, { numeric: true })
      })
  }, [byCamera, cameras, query, readiness, sort])

  const evaluationPending = meta?.sectionsPending.includes('model_eval') ?? true
  const hasModelRows = Boolean(modelEvaluation?.byClass.length)
  const showModelResults = hasModelRows && (!evaluationPending || Boolean(modelEvaluation?.synthetic))
  const modelReady = Boolean(showModelResults && !modelEvaluation?.synthetic)
  const modelStatus = modelEvaluation?.synthetic ? 'TEST DATA' : modelReady ? 'EVALUATED' : 'PENDING'
  const dataDays = dateSpanDays(meta?.dateStart, meta?.dateEnd)
  const loading = camerasLoading || trustLoading
  const error = camerasError ?? trustError
  const dataBadge = meta?.isMock ? 'MOCK DATA' : meta?.provisional ? 'PROVISIONAL' : 'VERIFIED'

  return (
    <AppShell cameraCount={cameras.length} dataStart={meta?.dateStart} dataEnd={meta?.dateEnd}>
      <section className="compare-page trust-page">
        <header className="compare-header trust-header">
          <div>
            <div className="project-title-row"><h1>Data trust & coverage</h1>{meta && <span className={`data-badge ${meta.isMock ? 'mock' : meta.provisional ? 'provisional' : 'verified'}`}>{dataBadge}</span>}</div>
            <p>Inspect usable-frame coverage before interpreting visible detected vehicle shares.</p>
          </div>
          <div className="compare-period trust-period"><CalendarDays size={17} /><span>Historical data week</span><strong>{meta ? `${meta.dateStart} – ${meta.dateEnd}` : '—'}</strong></div>
        </header>

        {loading ? <div className="compare-state trust-state">Loading trust data…</div> : error ? <div className="compare-state trust-state error">{error}</div> : <>
          <section className="compare-filters trust-filter-bar" aria-label="Coverage filters">
            <label className="trust-search"><Search size={17} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search camera, location, or district…" /></label>
            <div className="trust-filter-group"><span>Readiness</span><div>{(['all', 'ready', 'review'] as ReadinessFilter[]).map((value) => <button type="button" key={value} className={readiness === value ? 'active' : ''} onClick={() => setReadiness(value)}>{value === 'all' ? 'All cameras' : value === 'ready' ? 'Ready' : 'Needs review'}</button>)}</div></div>
            <label className="trust-sort"><span>Sort</span><select value={sort} onChange={(event) => setSort(event.target.value as CoverageSort)}><option value="lowest">Lowest coverage first</option><option value="camera">Camera ID</option></select></label>
          </section>

          <section className="coverage-panel goodvision-widget">
            <header className="widget-chrome"><div><ShieldCheck size={18} /><strong>Coverage heatmap</strong></div><span>{cameras.length} CAMERAS · {dataDays || dates.length} DAYS</span></header>
            <div className="widget-context-heading coverage-context-heading"><div><span>TRUST GATE · USABLE FRAMES</span><h2>Where usable frames are available</h2><p>Each cell is the share of expected 10-minute slots that passed the trust gate for one camera-day.</p></div><Info size={18} /></div>

            <section className="trust-summary-strip" aria-label="Coverage summary">
              <article><span>USABLE COVERAGE</span><strong>{percent(overallCoverage)}</strong><small>{usableSlots.toLocaleString()} / {totalSlots.toLocaleString()} slots</small></article>
              <article><span>CAMERAS</span><strong>{byCamera.size}</strong><small>of {cameras.length} represented</small></article>
              <article><span>TRUST-GATE READY</span><strong>{readyCameras}</strong><small>≥ {AI_READY_REVIEW_THRESHOLD}% usable</small></article>
              <article className="warning"><span>MOST COMMON GAP</span><strong>{topFailure?.count ? statusLabels[topFailure.status] : '—'}</strong><small>{topFailure?.count ? `${topFailure.count.toLocaleString()} slots` : '—'}</small></article>
            </section>

            <div className="coverage-legend"><span><i className="high"></i>≥ {AI_READY_HIGH_THRESHOLD}% high</span><span><i className="medium"></i>{AI_READY_REVIEW_THRESHOLD}–&lt;{AI_READY_HIGH_THRESHOLD}% usable</span><span><i className="low"></i>&lt; {AI_READY_REVIEW_THRESHOLD}% review</span><b>{visibleCameras.length} cameras shown</b></div>

            <div className="coverage-table-scroll">
              <div className="coverage-table" style={{ gridTemplateColumns: `minmax(250px, 1.4fr) repeat(${dates.length}, minmax(88px, .7fr)) 88px` }}>
                <div className="coverage-table-header camera">CAMERA</div>
                {dates.map((date) => <div className="coverage-table-header" key={date}>{shortDate(date)}</div>)}
                <div className="coverage-table-header">WEEK</div>
                {visibleCameras.map((camera) => {
                  const week = byCamera.get(camera.cameraId)
                  const weekValue = week?.total ? week.ok / week.total : null
                  return <div className="coverage-row" key={camera.cameraId} style={{ gridColumn: '1 / -1', gridTemplateColumns: `minmax(250px, 1.4fr) repeat(${dates.length}, minmax(88px, .7fr)) 88px` }}>
                    <Link className="coverage-camera" to={`/camera/${camera.cameraId}`}><strong>CAM-{camera.cameraId}</strong><span>{camera.location}</span></Link>
                    {dates.map((date) => {
                      const cell = byCell.get(`${camera.cameraId}:${date}`)
                      const value = cell?.total ? cell.ok / cell.total : null
                      const failures = cell ? failureOrder.filter((status) => cell.statuses[status]).map((status) => `${statusLabels[status]} ${cell.statuses[status]}`).join(', ') : 'No expected slots'
                      const label = value == null ? `${shortDate(date)} · no observations` : `${shortDate(date)} · ${percent(value)} usable · ${cell?.ok}/${cell?.total} slots${failures ? ` · ${failures}` : ''}`
                      return <div className={`coverage-cell ${coverageClass(value)}`} key={date} title={label} aria-label={label}><strong>{value == null ? '—' : `${Math.round(value * 100)}%`}</strong></div>
                    })}
                    <div className={`coverage-week ${coverageClass(weekValue)}`}><strong>{weekValue == null ? '—' : percent(weekValue)}</strong></div>
                  </div>
                })}
              </div>
            </div>

            <footer className="trust-method-note"><Info size={14} /><p>Missing, blank, frozen, corrupt, blurred, dark, or glare-affected slots do not contribute detected-vehicle observations. A missing image is not treated as zero traffic.</p></footer>
          </section>

          <section className="model-eval-panel goodvision-widget">
            <header className="widget-chrome"><div><FlaskConical size={18} /><strong>Model evaluation</strong></div><span className={modelEvaluation?.synthetic ? 'test-data' : modelReady ? 'ready' : 'pending'}>{modelStatus}</span></header>
            <div className="widget-context-heading model-eval-context"><div><span>DETECTOR VALIDATION · HUMAN LABELS</span><h2>Accuracy evidence</h2><p>Precision, recall, and F1 are reported only after comparison with human-labelled frames.</p></div><Info size={18} /></div>
            {showModelResults && modelEvaluation ? <>
              <div className={`model-decision-banner${modelEvaluation.synthetic ? ' synthetic' : ''}`}><div><span>{modelEvaluation.synthetic ? 'TEST DATA · NOT AN EVALUATION' : 'DECISION'}</span><strong>{modelEvaluation.decision ?? 'No plain-language decision was exported.'}</strong><small>{modelEvaluation.config ? `Evaluated configuration: ${modelEvaluation.config}${modelEvaluation.confidenceThreshold == null ? '' : ` · confidence threshold ${modelEvaluation.confidenceThreshold}`}` : 'No detector configuration was exported.'}{modelEvaluation.selected === false ? ' · no detector meets the rule for any vehicle class' : ''}</small></div><div><span>USABLE CLASSES</span><strong>{modelEvaluation.validClasses.length ? modelEvaluation.validClasses.join(', ') : 'None'}</strong></div></div>
              <div className="model-eval-summary"><article><span>LABELLED FRAMES</span><strong>{modelEvaluation.framesLabelled?.toLocaleString() ?? '—'}</strong></article><article><span>F1 THRESHOLD</span><strong>{modelEvaluation.thresholdF1?.toFixed(2) ?? '—'}</strong></article><article><span>HUMAN AGREEMENT</span><strong>{percent(modelEvaluation.interAnnotator.countAgreement)}</strong></article></div>
              <div className="model-metric-table"><div className="model-metric-head"><span>CLASS</span><span>STATUS</span><span>PRECISION</span><span>RECALL</span><span>F1</span><span>SUPPORT</span><span>COUNT MAE</span><span>SHARE BIAS</span></div>{modelEvaluation.byClass.map((metric) => <div className="model-metric-row" key={metric.className}><strong>{metric.className}</strong><span><b className={`model-selection ${metric.selected === true ? 'usable' : metric.selected === false ? 'not-usable' : 'na'}`}>{selectionLabel(metric.selected)}</b></span><span>{percent(metric.precision)}</span><span>{percent(metric.recall)}</span><span>{percent(metric.f1)}</span><span>{metric.support?.toLocaleString() ?? '—'}</span><span>{metricPercent(metric.countMaePercentageDay)}</span><span>{percentagePoints(metric.shareBiasPercentagePointsDay)}</span></div>)}</div>
              {modelEvaluation.byLighting.length > 0 && <div className="model-lighting-section"><header><span>LIGHTING BREAKDOWN</span><strong>Pre-registered day / night checks</strong></header><div className="model-lighting-table"><div className="model-lighting-head"><span>LIGHTING</span><span>CLASS</span><span>PRECISION</span><span>RECALL</span><span>F1</span><span>COUNT MAE</span><span>SHARE BIAS</span></div>{modelEvaluation.byLighting.map((metric, index) => <div className="model-lighting-row" key={`${metric.lighting}-${metric.className}-${index}`}><strong>{metric.lighting}</strong><span>{metric.className}</span><span>{percent(metric.precision)}</span><span>{percent(metric.recall)}</span><span>{percent(metric.f1)}</span><span>{metricPercent(metric.countMaePercentage)}</span><span>{percentagePoints(metric.shareBiasPercentagePoints)}</span></div>)}</div></div>}
            </> : <div className="model-pending-state"><div className="model-pending-icon"><AlertTriangle size={25} /></div><div><span>HUMAN-LABEL CHECK NOT COMPLETE</span><h2>Detector accuracy is not validated yet</h2><p>{modelEvaluation?.note ?? 'No model evaluation rows are available yet.'}</p><ul><li><CheckCircle2 size={14} />Coverage above is measured from the trust gate and remains usable.</li><li><AlertTriangle size={14} />{meta?.provisionalReason ?? 'Visible vehicle shares remain provisional until detector validation is complete.'}</li></ul></div></div>}
            <footer className="trust-method-note"><Info size={14} /><p>{modelReady ? 'Metrics are shown only where the exported evaluation contains observations; missing values remain “—”. Usable-class badges follow the exported detector-selection decision.' : modelEvaluation?.synthetic ? 'Synthetic results are test data and are not treated as evidence that the detector was evaluated.' : 'Precision, recall, and F1 will appear only after human labels are evaluated and model_eval is removed from sections_pending. This page does not infer missing results.'}</p></footer>
          </section>
        </>}
      </section>
    </AppShell>
  )
}

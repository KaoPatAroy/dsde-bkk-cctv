import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, ArrowRight, CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, FlaskConical, Info, MapPinned, Search, ShieldCheck, Wrench, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import { CameraHealthTimeline } from '../components/CameraHealthTimeline'
import { useCameras } from '../hooks/useCameras'
import { useFindings } from '../hooks/useFindings'
import { type FrameQualityStatus, useTrustData } from '../hooks/useTrustData'
import { AI_READY_HIGH_THRESHOLD, AI_READY_REVIEW_THRESHOLD } from '../types'

type ReadinessFilter = 'all' | 'ready' | 'review'
type CoverageSort = 'lowest' | 'camera'

interface CoverageSummary {
  total: number
  ok: number
  statuses: Partial<Record<FrameQualityStatus, number>>
}

interface SelectedCoverage {
  cameraId: string
  date: string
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

function coverageStatus(value: number | null) {
  if (value == null) return 'No data'
  if (value * 100 >= AI_READY_HIGH_THRESHOLD) return 'High coverage'
  if (value * 100 >= AI_READY_REVIEW_THRESHOLD) return 'Ready'
  return 'Needs review'
}

export function TrustPage() {
  const { cameras, meta, loading: camerasLoading, error: camerasError } = useCameras({ withRain: false })
  const { quality, modelEvaluation, loading: trustLoading, error: trustError } = useTrustData()
  const { findings } = useFindings()
  const [query, setQuery] = useState('')
  const [readiness, setReadiness] = useState<ReadinessFilter>('review')
  const [sort, setSort] = useState<CoverageSort>('lowest')
  const [page, setPage] = useState(1)
  const [selectedCoverage, setSelectedCoverage] = useState<SelectedCoverage | null>(null)
  const [showAllHealth, setShowAllHealth] = useState(false)
  const [showAllTimeline, setShowAllTimeline] = useState(false)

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
        return !normalized || camera.cameraId.toLocaleLowerCase().includes(normalized) || `cam-${camera.cameraId}`.includes(normalized) || camera.location.toLocaleLowerCase().includes(normalized) || camera.district?.toLocaleLowerCase().includes(normalized)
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

  const pageSize = 20
  const pageCount = Math.max(1, Math.ceil(visibleCameras.length / pageSize))
  const currentPage = Math.min(page, pageCount)
  const paginatedCameras = visibleCameras.slice((currentPage - 1) * pageSize, currentPage * pageSize)
  const reviewCameras = Math.max(0, cameras.length - readyCameras)
  const selectedCamera = selectedCoverage ? cameras.find((camera) => camera.cameraId === selectedCoverage.cameraId) : undefined
  const selectedCell = selectedCoverage ? byCell.get(`${selectedCoverage.cameraId}:${selectedCoverage.date}`) : undefined
  const selectedCoverageValue = selectedCell?.total ? selectedCell.ok / selectedCell.total : null
  const selectedFailures = selectedCell ? failureOrder
    .map((status) => ({ status, count: selectedCell.statuses[status] ?? 0 }))
    .filter((failure) => failure.count > 0) : []
  const camerasById = useMemo(() => new Map(cameras.map((camera) => [camera.cameraId, camera])), [cameras])
  const healthRows = showAllHealth ? findings?.cameraHealth ?? [] : findings?.cameraHealth.slice(0, 10) ?? []
  const timelineCameras = useMemo(() => {
    if (showAllTimeline || !findings?.cameraHealth.length) return cameras
    const priorityIds = new Set(findings.cameraHealth.slice(0, 10).map((item) => item.cameraId))
    return cameras.filter((camera) => priorityIds.has(camera.cameraId))
  }, [cameras, findings?.cameraHealth, showAllTimeline])
  const crashCoverage = findings?.coverage ?? null

  const evaluationPending = meta?.sectionsPending.includes('model_eval') ?? true
  const hasModelRows = Boolean(modelEvaluation?.byClass.length)
  const showModelResults = hasModelRows && (!evaluationPending || Boolean(modelEvaluation?.synthetic))
  const modelReady = Boolean(showModelResults && !modelEvaluation?.synthetic)
  const detectorInvalid = modelEvaluation?.selected !== true
  const modelStatus = modelEvaluation?.synthetic ? 'TEST DATA' : modelReady ? 'EVALUATED' : 'PENDING'
  const dayFinding = findings?.bands.find((band) => band.band === 'day')
  const nightFinding = findings?.bands.find((band) => band.band === 'night')
  const keyFinding = dayFinding && nightFinding
    ? `Day: AI ${dayFinding.aiMotorcycleSharePercentage.toFixed(1)}% vs human ${dayFinding.humanMotorcycleSharePercentage.toFixed(1)}%. Night: AI ${nightFinding.aiMotorcycleSharePercentage.toFixed(1)}% vs human ${nightFinding.humanMotorcycleSharePercentage.toFixed(1)}%.`
    : null
  const dataDays = dateSpanDays(meta?.dateStart, meta?.dateEnd)
  const loading = camerasLoading || trustLoading
  const error = camerasError ?? trustError
  const dataBadge = detectorInvalid ? 'NOT VALIDATED' : meta?.isMock ? 'MOCK DATA' : meta?.provisional ? 'PROVISIONAL' : 'VERIFIED'
  const dataBadgeClass = detectorInvalid ? 'invalid' : meta?.isMock ? 'mock' : meta?.provisional ? 'provisional' : 'verified'

  useEffect(() => {
    if (!selectedCoverage) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSelectedCoverage(null)
    }
    document.addEventListener('keydown', closeOnEscape)
    return () => document.removeEventListener('keydown', closeOnEscape)
  }, [selectedCoverage])

  return (
    <AppShell cameraCount={cameras.length} dataStart={meta?.dateStart} dataEnd={meta?.dateEnd}>
      <section className="compare-page trust-page">
        <header className="compare-header trust-header">
          <div>
            <div className="project-title-row"><h1>Data trust &amp; coverage</h1>{meta && <span className={`data-badge ${dataBadgeClass}`}>{dataBadge}</span>}</div>
          </div>
          <div className="compare-period trust-period"><CalendarDays size={17} /><span>Historical data week</span><strong>{meta ? `${meta.dateStart} – ${meta.dateEnd}` : '—'}</strong></div>
        </header>

        {loading ? <div className="compare-state trust-state">Loading trust data…</div> : error ? <div className="compare-state trust-state error">{error}</div> : <>
          <section className="trust-status-overview" aria-label="Trust status">
            <article className="usable"><ShieldCheck size={22} /><div><strong>{percent(overallCoverage)} usable</strong><span>{readyCameras}/{cameras.length} cameras ready</span></div></article>
            <article className="validation"><FlaskConical size={22} /><div><strong>{modelReady ? 'AI evaluated' : 'AI not validated'}</strong><span>{modelReady ? 'Results available' : 'Use with caution'}</span></div></article>
            <button type="button" className="review" onClick={() => { setReadiness('review'); setPage(1) }}><AlertTriangle size={22} /><div><strong>{reviewCameras} need review</strong><span>Open filtered list</span></div><ArrowRight size={16} /></button>
          </section>

          <section className="compare-filters trust-filter-bar" aria-label="Coverage filters">
            <div className="trust-search"><Search size={16} /><input aria-label="Search cameras" value={query} onChange={(event) => { setQuery(event.target.value); setPage(1) }} placeholder="Search camera, location, or district" />{query && <button type="button" aria-label="Clear search" onClick={() => { setQuery(''); setPage(1) }}><X size={14} /></button>}</div>
            <div className="trust-filter-group"><span>Readiness</span><div>{(['all', 'ready', 'review'] as ReadinessFilter[]).map((value) => <button type="button" key={value} className={readiness === value ? 'active' : ''} onClick={() => { setReadiness(value); setPage(1) }}>{value === 'all' ? `All ${cameras.length}` : value === 'ready' ? `Ready ≥${AI_READY_REVIEW_THRESHOLD}%` : `Review <${AI_READY_REVIEW_THRESHOLD}%`}</button>)}</div></div>
            <label className="trust-sort"><span>Sort</span><select value={sort} onChange={(event) => { setSort(event.target.value as CoverageSort); setPage(1) }}><option value="lowest">Lowest coverage first</option><option value="camera">Camera ID</option></select></label>
          </section>

          <section className="coverage-panel goodvision-widget">
            <header className="widget-chrome"><div><ShieldCheck size={18} /><strong>Coverage heatmap</strong></div><span>{cameras.length} CAMERAS · {dataDays || dates.length} DAYS</span></header>
            <div className="widget-context-heading coverage-context-heading compact-heading"><div><span>SELECT A CELL FOR DETAILS</span><h2>Camera availability</h2></div></div>

            <section className="trust-summary-strip" aria-label="Coverage summary">
              <article><span>USABLE COVERAGE</span><strong>{percent(overallCoverage)}</strong><small>{usableSlots.toLocaleString()} / {totalSlots.toLocaleString()} slots</small></article>
              <article><span>CAMERAS</span><strong>{byCamera.size}</strong><small>of {cameras.length} represented</small></article>
              <article><span>CAMERAS READY</span><strong>{readyCameras}</strong><small>≥ {AI_READY_REVIEW_THRESHOLD}% usable</small></article>
              <article className="warning"><span>MOST COMMON GAP</span><strong>{topFailure?.count ? statusLabels[topFailure.status] : '—'}</strong><small>{topFailure?.count ? `${topFailure.count.toLocaleString()} slots` : '—'}</small></article>
            </section>

            <div className="coverage-legend"><span><i className="high"></i>High ≥ {AI_READY_HIGH_THRESHOLD}%</span><span><i className="medium"></i>Ready {AI_READY_REVIEW_THRESHOLD}–&lt;{AI_READY_HIGH_THRESHOLD}%</span><span><i className="low"></i>Needs review &lt; {AI_READY_REVIEW_THRESHOLD}%</span><span><i className="empty"></i>No data</span><b>{visibleCameras.length} results · page {currentPage}/{pageCount}</b></div>

            <div className="coverage-table-scroll">
              <div className="coverage-table" style={{ gridTemplateColumns: `minmax(250px, 1.4fr) repeat(${dates.length}, minmax(88px, .7fr)) 88px` }}>
                <div className="coverage-table-header camera">CAMERA</div>
                {dates.map((date) => <div className="coverage-table-header" key={date}>{shortDate(date)}</div>)}
                <div className="coverage-table-header">WEEK</div>
                {paginatedCameras.map((camera) => {
                  const week = byCamera.get(camera.cameraId)
                  const weekValue = week?.total ? week.ok / week.total : null
                  return <div className="coverage-row" key={camera.cameraId} style={{ gridColumn: '1 / -1', gridTemplateColumns: `minmax(250px, 1.4fr) repeat(${dates.length}, minmax(88px, .7fr)) 88px` }}>
                    <Link className="coverage-camera" to={`/camera/${camera.cameraId}`}><strong>CAM-{camera.cameraId}</strong><span>{camera.location}</span></Link>
                    {dates.map((date) => {
                      const cell = byCell.get(`${camera.cameraId}:${date}`)
                      const value = cell?.total ? cell.ok / cell.total : null
                      const failures = cell ? failureOrder.filter((status) => cell.statuses[status]).map((status) => `${statusLabels[status]} ${cell.statuses[status]}`).join(', ') : 'No expected slots'
                      const label = value == null ? `${shortDate(date)} · no observations` : `${shortDate(date)} · ${percent(value)} usable · ${coverageStatus(value)} · ${cell?.ok}/${cell?.total} slots${failures ? ` · ${failures}` : ''}`
                      const isSelected = selectedCoverage?.cameraId === camera.cameraId && selectedCoverage.date === date
                      return <button type="button" className={`coverage-cell ${coverageClass(value)}${isSelected ? ' selected' : ''}`} key={date} title={label} aria-label={`${label}. Open details.`} aria-pressed={isSelected} onClick={() => setSelectedCoverage({ cameraId: camera.cameraId, date })}><strong>{value == null ? '—' : `${(value * 100).toFixed(1)}%`}</strong></button>
                    })}
                    <div className={`coverage-week ${coverageClass(weekValue)}`} title={`Weekly aggregate · ${coverageStatus(weekValue)}`}><strong>{weekValue == null ? '—' : percent(weekValue)}</strong></div>
                  </div>
                })}
              </div>
            </div>

            {visibleCameras.length ? <nav className="coverage-pagination" aria-label="Coverage table pages"><span>Showing {(currentPage - 1) * pageSize + 1}–{Math.min(currentPage * pageSize, visibleCameras.length)} of {visibleCameras.length} cameras</span><div><button type="button" disabled={currentPage === 1} onClick={() => setPage((current) => Math.max(1, current - 1))}><ChevronLeft size={15} /> Previous</button><strong>{currentPage} / {pageCount}</strong><button type="button" disabled={currentPage === pageCount} onClick={() => setPage((current) => Math.min(pageCount, current + 1))}>Next <ChevronRight size={15} /></button></div></nav> : <div className="trust-results-empty"><Search size={20} /><strong>No cameras match these filters</strong><span>Clear the search or choose another readiness group.</span></div>}

          </section>

          {findings?.cameraHealth.length ? <section className="health-timeline-panel goodvision-widget">
            <header className="widget-chrome"><div><Wrench size={18} /><strong>Camera health</strong></div><button type="button" className="widget-header-action" onClick={() => setShowAllTimeline((current) => !current)}>{showAllTimeline ? 'Show priority 10' : `Show all ${cameras.length}`}</button></header>
            <div className="trust-finding-heading"><div><span>WORST HEALTH FIRST</span><h2>{showAllTimeline ? 'All camera timelines' : '10 cameras to check first'}</h2></div><b>{timelineCameras.length} shown</b></div>
            <CameraHealthTimeline quality={quality} health={findings.cameraHealth} cameras={timelineCameras} />
          </section> : null}

          {(findings?.cameraHealth.length || crashCoverage) && <section className="trust-findings-grid">
            {findings?.cameraHealth.length ? <section className="camera-health-panel goodvision-widget">
              <header className="widget-chrome"><div><Wrench size={18} /><strong>Cameras to fix first</strong></div><span>HEALTH SCORE</span></header>
              <div className="trust-finding-heading"><div><span>LOWEST SCORE FIRST</span><h2>Camera operations queue</h2></div><b>{findings.cameraHealth.length} cameras</b></div>
              <div className="camera-health-list">
                {healthRows.map((item) => {
                  const camera = camerasById.get(item.cameraId)
                  return <article key={item.cameraId}><div className="camera-health-title"><Link to={`/camera/${item.cameraId}`}><strong>CAM-{item.cameraId}</strong><span>{camera?.location ?? 'Camera location unavailable'}</span></Link><b>{item.score.toFixed(2)}</b></div><div className="camera-health-track" aria-label={`Health score ${item.score.toFixed(2)} out of 1`}><i style={{ width: `${Math.max(0, Math.min(100, item.score * 100))}%` }} /></div><ul>{item.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul></article>
                })}
              </div>
              {findings.cameraHealth.length > 10 && <button type="button" className="camera-health-toggle" onClick={() => setShowAllHealth((current) => !current)}>{showAllHealth ? 'Show 10 cameras' : `Show all ${findings.cameraHealth.length} cameras`}</button>}
            </section> : null}

            {crashCoverage ? <section className="crash-coverage-summary goodvision-widget">
              <header className="widget-chrome"><div><MapPinned size={18} /><strong>Crash-record coverage</strong></div><span>COUNTS ONLY</span></header>
              <div className="trust-finding-heading"><div><span>WITHIN 500 M</span><h2>Records near camera locations</h2></div><Info size={18} /></div>
              <div className="crash-coverage-kpis"><article><strong>{crashCoverage.union500 ? `${(crashCoverage.union500.share * 100).toFixed(1)}%` : '—'}</strong><span>{crashCoverage.union500 ? `${crashCoverage.union500.nWithin.toLocaleString()} of ${crashCoverage.union500.n.toLocaleString()} records` : 'All cameras'}</span></article><article><strong>{crashCoverage.studyOnly500 ? `${(crashCoverage.studyOnly500.share * 100).toFixed(1)}%` : '—'}</strong><span>Our 100 cameras alone</span></article></div>
              <div className="trust-data-notes"><strong>{crashCoverage.nCamerasUnion} cameras · our {crashCoverage.nCamerasStudy} alone: {crashCoverage.studyOnly500 ? `${(crashCoverage.studyOnly500.share * 100).toFixed(1)}%` : 'not available'}.</strong><span>{crashCoverage.claim || 'Counts only, not risk.'}</span></div>
            </section> : null}
          </section>}

          <section className="model-eval-panel goodvision-widget">
            <header className="widget-chrome"><div><FlaskConical size={18} /><strong>Model evaluation</strong></div><span className={modelEvaluation?.synthetic ? 'test-data' : modelReady ? 'ready' : 'pending'}>{modelStatus}</span></header>
            <div className="widget-context-heading model-eval-context compact-heading"><div><span>AI VS HUMAN LABELS</span><h2>Accuracy evidence</h2></div></div>
            {showModelResults && modelEvaluation ? <>
              <div className={`model-decision-banner${modelEvaluation.synthetic ? ' synthetic' : ''}`}><div><span>{modelEvaluation.synthetic ? 'TEST DATA · NOT AN EVALUATION' : 'DECISION'}</span><strong>{modelEvaluation.decision ?? 'No plain-language decision was exported.'}</strong><small>{modelEvaluation.config ? `Evaluated configuration: ${modelEvaluation.config}${modelEvaluation.confidenceThreshold == null ? '' : ` · confidence threshold ${modelEvaluation.confidenceThreshold}`}` : 'No detector configuration was exported.'}{modelEvaluation.selected === false ? ' · no detector meets the rule for any vehicle class' : ''}</small></div><div><span>USABLE CLASSES</span><strong>{modelEvaluation.validClasses.length ? modelEvaluation.validClasses.join(', ') : 'None'}</strong></div></div>
              <div className="model-eval-summary"><article><span>LABELLED FRAMES</span><strong>{modelEvaluation.framesLabelled?.toLocaleString() ?? '—'}</strong></article><article><span>F1 THRESHOLD</span><strong>{modelEvaluation.thresholdF1?.toFixed(2) ?? '—'}</strong></article><article><span>HUMAN AGREEMENT</span><strong>{percent(modelEvaluation.interAnnotator.countAgreement)}</strong></article></div>
              {modelEvaluation.selected === false && !modelEvaluation.synthetic && keyFinding && <aside className="model-key-finding"><AlertTriangle size={18} aria-hidden="true" /><div><span>KEY FINDING</span><strong>{keyFinding}</strong></div></aside>}
              <Link className="model-validation-link" to="/validation">Open AI vs human validation <ArrowRight size={15} /></Link>
              <div className="model-metric-table"><div className="model-metric-head"><span>CLASS</span><span>STATUS</span><span>PRECISION</span><span>RECALL</span><span>F1</span><span>SUPPORT</span><span>COUNT MAE (DAY)</span><span>SHARE BIAS (DAY)</span></div>{modelEvaluation.byClass.map((metric) => <div className="model-metric-row" key={metric.className}><strong>{metric.className}</strong><span><b className={`model-selection ${metric.selected === true ? 'usable' : metric.selected === false ? 'not-usable' : 'na'}`}>{selectionLabel(metric.selected)}</b></span><span>{percent(metric.precision)}</span><span>{percent(metric.recall)}</span><span>{percent(metric.f1)}</span><span>{metric.support?.toLocaleString() ?? '—'}</span><span>{metricPercent(metric.countMaePercentageDay)}</span><span>{percentagePoints(metric.shareBiasPercentagePointsDay)}</span></div>)}</div>
              {modelEvaluation.byLighting.length > 0 && <div className="model-lighting-section"><header><span>LIGHTING BREAKDOWN</span><strong>Pre-registered day / night checks</strong></header><div className="model-lighting-table"><div className="model-lighting-head"><span>LIGHTING</span><span>CLASS</span><span>PRECISION</span><span>RECALL</span><span>F1</span><span>COUNT MAE</span><span>SHARE BIAS</span></div>{modelEvaluation.byLighting.map((metric, index) => <div className="model-lighting-row" key={`${metric.lighting}-${metric.className}-${index}`}><strong>{metric.lighting}</strong><span>{metric.className}</span><span>{percent(metric.precision)}</span><span>{percent(metric.recall)}</span><span>{percent(metric.f1)}</span><span>{metricPercent(metric.countMaePercentage)}</span><span>{percentagePoints(metric.shareBiasPercentagePoints)}</span></div>)}</div></div>}
            </> : <div className="model-pending-state"><div className="model-pending-icon"><AlertTriangle size={25} /></div><div><span>HUMAN-LABEL CHECK NOT COMPLETE</span><h2>Detector accuracy is not validated yet</h2><p>{modelEvaluation?.note ?? 'No model evaluation rows are available yet.'}</p><ul><li><CheckCircle2 size={14} />Coverage above is measured from the trust gate and remains usable.</li><li><AlertTriangle size={14} />{meta?.provisionalReason ?? 'Visible vehicle shares remain provisional until detector validation is complete.'}</li></ul></div></div>}
          </section>

          {selectedCoverage && selectedCamera && <div className="coverage-detail-backdrop" role="presentation" onClick={() => setSelectedCoverage(null)}><aside className="coverage-detail-drawer" role="dialog" aria-modal="true" aria-labelledby="coverage-detail-title" onClick={(event) => event.stopPropagation()}><header><div><span>CAMERA-DAY COVERAGE</span><h2 id="coverage-detail-title">CAM-{selectedCamera.cameraId}</h2><p>{selectedCamera.location}</p></div><button type="button" aria-label="Close coverage details" autoFocus onClick={() => setSelectedCoverage(null)}><X size={18} /></button></header><div className={`coverage-detail-score ${coverageClass(selectedCoverageValue)}`}><div><span>{shortDate(selectedCoverage.date)}</span><strong>{selectedCoverageValue == null ? '—' : percent(selectedCoverageValue)}</strong></div><div className="coverage-detail-track" aria-hidden="true"><i style={{ width: `${Math.max(0, Math.min(100, (selectedCoverageValue ?? 0) * 100))}%` }} /></div><small>{selectedCoverageValue == null ? 'No expected slots' : 'Share of expected slots with usable frames'}</small></div><div className="coverage-detail-stats"><article><span>USABLE</span><strong>{selectedCell?.ok ?? '—'}</strong></article><article><span>EXPECTED</span><strong>{selectedCell?.total ?? '—'}</strong></article><article><span>GAPS</span><strong>{selectedCell ? selectedCell.total - selectedCell.ok : '—'}</strong></article></div><section className="coverage-failure-list"><h3>Gap breakdown</h3>{selectedFailures.length ? selectedFailures.map((failure) => <div key={failure.status}><span><i className={failure.status}></i>{statusLabels[failure.status]}</span><strong>{failure.count}</strong></div>) : <p>{selectedCell ? 'No quality gaps in this camera-day.' : 'No observations are available.'}</p>}</section><Link className="coverage-detail-link" to={`/camera/${selectedCamera.cameraId}`}>Open camera detail <ArrowRight size={16} /></Link></aside></div>}
        </>}
      </section>
    </AppShell>
  )
}

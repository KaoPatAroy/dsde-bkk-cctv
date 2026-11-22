import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, ArrowRight, BadgeCheck, ChevronLeft, ChevronRight, ClipboardList, Info, MapPinned, Search, ShieldCheck, SlidersHorizontal, Wrench, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import { CameraHealthTimeline } from '../components/CameraHealthTimeline'
import { DataStatusBadge } from '../components/DataStatusBadge'
import { PageHeader } from '../components/PageHeader'
import { ReadinessLegend } from '../components/ReadinessLegend'
import { useCameras } from '../hooks/useCameras'
import { type RainUsableFinding, useFindings } from '../hooks/useFindings'
import { type FrameQualityStatus, useTrustData } from '../hooks/useTrustData'
import { cameraSetText, fractionToPercent, usableText } from '../lib/format'
import { AI_READY_HIGH_THRESHOLD, AI_READY_REVIEW_THRESHOLD, READINESS_LABELS, readinessLevel, type ReadinessLevel } from '../types'

type ReadinessFilter = 'all' | ReadinessLevel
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

/** 0–1 share → "84.9%" (cut, not rounded, so it never crosses a level threshold). */
function percent(value: number | null) {
  if (value == null) return '—'
  return usableText(value * 100)
}

function dateSpanDays(start: string | undefined, end: string | undefined) {
  if (!start || !end) return 0
  const startTime = Date.parse(`${start}T00:00:00Z`)
  const endTime = Date.parse(`${end}T00:00:00Z`)
  return Number.isFinite(startTime) && Number.isFinite(endTime) ? Math.max(0, Math.round((endTime - startTime) / 86_400_000) + 1) : 0
}

function shortDate(date: string) {
  return new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: '2-digit', month: 'short', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`))
}

/** CSS class for a 0–1 usable share, from the one shared set of levels. */
function coverageClass(value: number | null) {
  return value == null ? 'empty' : readinessLevel(value * 100) ?? 'empty'
}

function coverageStatus(value: number | null) {
  const level = value == null ? null : readinessLevel(value * 100)
  return level ? READINESS_LABELS[level] : 'No data'
}

function signedPoints(value: number) {
  return `${value > 0 ? '+' : ''}${value.toFixed(1)}`
}

/** One line on rain and usable photos. Association wording only. */
function rainUsableText(rain: RainUsableFinding) {
  const mean = rain.meanPercentagePoints ?? 0
  const ci = rain.meanCi95
  const spansZero = ci != null && ci[0] <= 0 && ci[1] >= 0
  const verdict = ci == null ? 'Rain hours and usable photos' : spansZero ? 'Rain hours were not clearly linked to fewer usable photos' : mean < 0 ? 'Rain hours were associated with fewer usable photos' : 'Rain hours were associated with more usable photos'
  return `${verdict}: rain minus dry, same camera and hour, ${signedPoints(mean)} points on average${ci ? ` (95% range ${signedPoints(ci[0])} to ${signedPoints(ci[1])})` : ''}${rain.medianPercentagePoints != null ? `, median ${signedPoints(rain.medianPercentagePoints)}` : ''}${rain.nCameras != null ? `, ${rain.nCameras} cameras` : ''}. An association in this data week, not a causal effect.`
}

const filterLabels: Record<ReadinessLevel, string> = {
  high: `${AI_READY_HIGH_THRESHOLD}%+`,
  medium: `${AI_READY_REVIEW_THRESHOLD}–${AI_READY_HIGH_THRESHOLD}%`,
  low: `Under ${AI_READY_REVIEW_THRESHOLD}%`,
}

export function TrustPage() {
  const { cameras, meta, loading: camerasLoading, error: camerasError } = useCameras({ withRain: false })
  const { quality, loading: trustLoading, error: trustError } = useTrustData()
  const { findings } = useFindings()
  const [query, setQuery] = useState('')
  const [readiness, setReadiness] = useState<ReadinessFilter>('all')
  const [sort, setSort] = useState<CoverageSort>('lowest')
  const [page, setPage] = useState(1)
  const [selectedCoverage, setSelectedCoverage] = useState<SelectedCoverage | null>(null)
  const [showAllHealth, setShowAllHealth] = useState(false)
  const [showAllTimeline, setShowAllTimeline] = useState(false)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const drawerReturnRef = useRef<HTMLElement | null>(null)
  const drawerCloseRef = useRef<HTMLButtonElement | null>(null)

  const { dates, byCell, statusTotals } = useMemo(() => {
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
  // Show the precomputed JSON value when there is one (findings rq0.usable_pct); else compute.
  const overallCoverage = findings?.usable ? findings.usable.usablePercentage / 100 : totalSlots ? usableSlots / totalSlots : null
  // Week value per camera = cameras.json ai_ready_pct (same number as Map and Camera pages).
  const cameraWeek = useMemo(() => new Map(cameras.map((camera) => [camera.cameraId, camera.usablePercentage / 100])), [cameras])
  const cameraLevel = useMemo(() => {
    const levels = new Map<string, ReadinessLevel | null>()
    cameras.forEach((camera) => levels.set(camera.cameraId, readinessLevel(camera.usablePercentage)))
    return levels
  }, [cameras])
  const levelCounts = useMemo(() => {
    const counts: Record<ReadinessLevel, number> = { high: 0, medium: 0, low: 0 }
    cameraLevel.forEach((level) => { if (level) counts[level] += 1 })
    return counts
  }, [cameraLevel])
  const topFailure = failureOrder
    .map((status) => ({ status, count: statusTotals[status] ?? 0 }))
    .sort((left, right) => right.count - left.count)[0]

  const visibleCameras = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase()
    return cameras
      .filter((camera) => {
        if (readiness !== 'all' && cameraLevel.get(camera.cameraId) !== readiness) return false
        return !normalized || camera.cameraId.toLocaleLowerCase().includes(normalized) || `cam-${camera.cameraId}`.includes(normalized) || camera.location.toLocaleLowerCase().includes(normalized) || camera.district?.toLocaleLowerCase().includes(normalized)
      })
      .sort((left, right) => {
        if (sort === 'camera') return left.cameraId.localeCompare(right.cameraId, undefined, { numeric: true })
        const leftCoverage = cameraWeek.get(left.cameraId) ?? -1
        const rightCoverage = cameraWeek.get(right.cameraId) ?? -1
        return leftCoverage - rightCoverage || left.cameraId.localeCompare(right.cameraId, undefined, { numeric: true })
      })
  }, [cameraLevel, cameraWeek, cameras, query, readiness, sort])

  const pageSize = 20
  const pageCount = Math.max(1, Math.ceil(visibleCameras.length / pageSize))
  const currentPage = Math.min(page, pageCount)
  const paginatedCameras = visibleCameras.slice((currentPage - 1) * pageSize, currentPage * pageSize)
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
  const dataDays = dateSpanDays(meta?.dateStart, meta?.dateEnd)
  const loading = camerasLoading || trustLoading
  const error = camerasError ?? trustError
  const readyCount = levelCounts.high + levelCounts.medium

  const headline = overallCoverage == null ? undefined : <>
    <b>{percent(overallCoverage)}</b> of planned photo slots gave a usable photo. {readyCount} of {cameras.length} cameras are at {AI_READY_REVIEW_THRESHOLD}%+; {levelCounts.low} {levelCounts.low === 1 ? 'is' : 'are'} under {AI_READY_REVIEW_THRESHOLD}%.
    {topFailure?.count ? <> Most common gap: {statusLabels[topFailure.status].toLowerCase()} ({topFailure.count.toLocaleString()} slots) — missing is not zero traffic.</> : null}
  </>

  useEffect(() => {
    if (!selectedCoverage) return
    drawerCloseRef.current?.focus()
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSelectedCoverage(null)
    }
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('keydown', closeOnEscape)
      drawerReturnRef.current?.focus()
    }
  }, [selectedCoverage])

  return (
    <AppShell cameraCount={cameras.length} dataStart={meta?.dateStart} dataEnd={meta?.dateEnd} isMock={meta?.isMock}>
      <section className="compare-page trust-page">
        <PageHeader
          title="Trust"
          subtitle="Are the photos usable?"
          badges={<DataStatusBadge status="quality" />}
          headline={headline}
          dateStart={meta?.dateStart}
          dateEnd={meta?.dateEnd}
        />

        {loading ? <div className="compare-state trust-state">Loading trust data…</div> : error ? <div className="compare-state trust-state error">{error}</div> : <>
          {findings?.rainUsable && findings.rainUsable.meanPercentagePoints != null && <p className="trust-rain-line"><Info size={14} aria-hidden="true" />{rainUsableText(findings.rainUsable)}</p>}

          <section className="trust-status-overview" aria-label="Trust status">
            <article className="usable"><ShieldCheck size={22} aria-hidden="true" /><div><strong>{percent(overallCoverage)} usable</strong><span>{usableSlots.toLocaleString()} of {totalSlots.toLocaleString()} planned slots</span></div></article>
            <button type="button" className="review" onClick={() => { setReadiness('low'); setPage(1) }}><AlertTriangle size={22} aria-hidden="true" /><div><strong>{levelCounts.low} under {AI_READY_REVIEW_THRESHOLD}% usable</strong><span>Show these cameras</span></div><ArrowRight size={16} aria-hidden="true" /></button>
            <Link className="validation" to="/validation"><BadgeCheck size={22} aria-hidden="true" /><div><strong>Next: can the AI count?</strong><span>See Validation</span></div><ArrowRight size={16} aria-hidden="true" /></Link>
          </section>

          <section className={`compare-filters trust-filter-bar${filtersOpen ? ' filters-open' : ''}`} aria-label="Coverage filters">
            <button type="button" className="trust-filters-toggle" aria-expanded={filtersOpen} onClick={() => setFiltersOpen((open) => !open)}><SlidersHorizontal size={15} aria-hidden="true" />Filters{readiness !== 'all' ? ' · 1 on' : ''}</button>
            <div className="trust-search"><Search size={16} aria-hidden="true" /><input aria-label="Search cameras" value={query} onChange={(event) => { setQuery(event.target.value); setPage(1) }} placeholder="Search camera, place, or district" />{query && <button type="button" aria-label="Clear search" onClick={() => { setQuery(''); setPage(1) }}><X size={14} /></button>}</div>
            <div className="trust-filter-group"><span>Usable photos</span><div>{(['all', 'high', 'medium', 'low'] as ReadinessFilter[]).map((value) => <button type="button" key={value} aria-pressed={readiness === value} className={readiness === value ? 'active' : ''} onClick={() => { setReadiness(value); setPage(1) }}>{value === 'all' ? `All ${cameras.length}` : `${filterLabels[value]} · ${levelCounts[value]}`}</button>)}</div></div>
            <label className="trust-sort"><span>Sort</span><select value={sort} onChange={(event) => { setSort(event.target.value as CoverageSort); setPage(1) }}><option value="lowest">Lowest first</option><option value="camera">Camera number</option></select></label>
          </section>

          <section className="coverage-panel goodvision-widget">
            <header className="widget-chrome"><div><ShieldCheck size={18} aria-hidden="true" /><strong>Usable photos by camera and day</strong></div><span className="nowrap-pill">{cameras.length} cameras · {dataDays || dates.length} days</span></header>

            <div className="coverage-legend"><ReadinessLegend showNoData /><b>{visibleCameras.length} cameras · page {currentPage}/{pageCount} · select a cell for details</b></div>

            <div className="coverage-table-scroll">
              <div className="coverage-table" style={{ gridTemplateColumns: `minmax(250px, 1.4fr) repeat(${dates.length}, minmax(88px, .7fr)) 88px` }}>
                <div className="coverage-table-header camera">CAMERA</div>
                {dates.map((date) => <div className="coverage-table-header" key={date}>{shortDate(date)}</div>)}
                <div className="coverage-table-header">WEEK</div>
                {paginatedCameras.map((camera) => {
                  const weekValue = cameraWeek.get(camera.cameraId) ?? null
                  return <div className="coverage-row" key={camera.cameraId} style={{ gridColumn: '1 / -1', gridTemplateColumns: `minmax(250px, 1.4fr) repeat(${dates.length}, minmax(88px, .7fr)) 88px` }}>
                    <Link className="coverage-camera" to={`/camera/${camera.cameraId}`}><strong>CAM-{camera.cameraId}</strong><span>{camera.location}</span></Link>
                    {dates.map((date) => {
                      const cell = byCell.get(`${camera.cameraId}:${date}`)
                      const value = cell?.total ? cell.ok / cell.total : null
                      const failures = cell ? failureOrder.filter((status) => cell.statuses[status]).map((status) => `${statusLabels[status]} ${cell.statuses[status]}`).join(', ') : 'No planned slots'
                      const label = value == null ? `${shortDate(date)} · no observations` : `${shortDate(date)} · ${percent(value)} usable · ${coverageStatus(value)} · ${cell?.ok}/${cell?.total} slots${failures ? ` · ${failures}` : ''}`
                      const isSelected = selectedCoverage?.cameraId === camera.cameraId && selectedCoverage.date === date
                      return <button type="button" className={`coverage-cell ${coverageClass(value)}${isSelected ? ' selected' : ''}`} key={date} title={label} aria-label={`${label}. Open details.`} aria-pressed={isSelected} onClick={(event) => { drawerReturnRef.current = event.currentTarget; setSelectedCoverage({ cameraId: camera.cameraId, date }) }}><strong>{percent(value)}</strong></button>
                    })}
                    <div className={`coverage-week ${coverageClass(weekValue)}`} title={`Week · ${coverageStatus(weekValue)}`}><strong>{weekValue == null ? '—' : percent(weekValue)}</strong></div>
                  </div>
                })}
              </div>
            </div>

            {visibleCameras.length ? <nav className="coverage-pagination" aria-label="Coverage table pages"><span>Showing {(currentPage - 1) * pageSize + 1}–{Math.min(currentPage * pageSize, visibleCameras.length)} of {visibleCameras.length} cameras</span><div><button type="button" disabled={currentPage === 1} onClick={() => setPage((current) => Math.max(1, current - 1))}><ChevronLeft size={15} /> Previous</button><strong>{currentPage} / {pageCount}</strong><button type="button" disabled={currentPage === pageCount} onClick={() => setPage((current) => Math.min(pageCount, current + 1))}>Next <ChevronRight size={15} /></button></div></nav> : <div className="trust-results-empty"><Search size={20} /><strong>No cameras match these filters</strong><span>Clear the search or choose another group.</span></div>}
          </section>

          {findings?.cameraHealth.length ? <section className="health-timeline-panel goodvision-widget">
            <header className="widget-chrome"><div><Wrench size={18} aria-hidden="true" /><strong>Camera health timeline</strong></div><button type="button" className="widget-header-action" onClick={() => setShowAllTimeline((current) => !current)}>{showAllTimeline ? 'Show lowest 10' : `Show all ${cameras.length}`}</button></header>
            <div className="trust-finding-heading"><div><span>LOWEST HEALTH SCORE FIRST</span><h2>{showAllTimeline ? 'All camera timelines' : '10 cameras with the lowest health score'}</h2></div><b>{timelineCameras.length} shown</b></div>
            <CameraHealthTimeline quality={quality} health={findings.cameraHealth} cameras={timelineCameras} />
          </section> : null}

          {(findings?.cameraHealth.length || crashCoverage) && <section className="trust-findings-grid">
            {findings?.cameraHealth.length ? <section className="camera-health-panel goodvision-widget">
              <header className="widget-chrome"><div><Wrench size={18} aria-hidden="true" /><strong>Camera health scores</strong></div><span>0 – 1 · 1 = HEALTHY</span></header>
              <div className="trust-finding-heading"><div><span>LOWEST SCORE FIRST</span><h2>Why each camera scores lower</h2></div><Link className="trust-atlas-link" to="/atlas?queue=check_camera"><ClipboardList size={15} aria-hidden="true" />What to check next: Atlas</Link></div>
              <div className="camera-health-list">
                {healthRows.map((item) => {
                  const camera = camerasById.get(item.cameraId)
                  return <article key={item.cameraId}><div className="camera-health-title"><Link to={`/camera/${item.cameraId}`}><strong>CAM-{item.cameraId}</strong><span>{camera?.location ?? 'Camera location unavailable'}</span></Link><b>{item.score.toFixed(2)}</b></div><div className="camera-health-track" aria-label={`Health score ${item.score.toFixed(2)} out of 1`}><i style={{ width: `${Math.max(0, Math.min(100, item.score * 100))}%` }} /></div><ul>{item.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul></article>
                })}
              </div>
              {findings.cameraHealth.length > 10 && <button type="button" className="camera-health-toggle" onClick={() => setShowAllHealth((current) => !current)}>{showAllHealth ? 'Show 10 cameras' : `Show all ${findings.cameraHealth.length} cameras`}</button>}
              <p className="trust-clock-note"><Info size={13} aria-hidden="true" />Clock offsets mean the camera clock setting differs; the file-name time is the reference.</p>
            </section> : null}

            {crashCoverage ? <section className="crash-coverage-summary goodvision-widget">
              <header className="widget-chrome"><div><MapPinned size={18} aria-hidden="true" /><strong>Crash-record coverage</strong></div><span>COUNTS ONLY</span></header>
              <div className="trust-finding-heading"><div><span>WITHIN 500 M</span><h2>Crash records near cameras</h2></div><DataStatusBadge status="records" size="small" /></div>
              <div className="crash-coverage-kpis"><article><strong>{fractionToPercent(crashCoverage.union500?.share) ?? '—'}</strong><span>{crashCoverage.union500 ? `${crashCoverage.union500.nWithin.toLocaleString()} of ${crashCoverage.union500.n.toLocaleString()} records${cameraSetText(crashCoverage.nCamerasUnion, crashCoverage.nCamerasStudy) ? ` · ${cameraSetText(crashCoverage.nCamerasUnion, crashCoverage.nCamerasStudy)}` : ''}` : 'Not available'}</span></article><article><strong>{fractionToPercent(crashCoverage.studyOnly500?.share) ?? '—'}</strong><span>{crashCoverage.nCamerasStudy != null ? `Our ${crashCoverage.nCamerasStudy} cameras alone` : 'Study cameras alone'}</span></article></div>
              <div className="trust-data-notes"><span>Counts of records, not risk.</span><Link to="/map?layer=crashes">See on the map <ArrowRight size={13} aria-hidden="true" /></Link></div>
            </section> : null}
          </section>}

          {selectedCoverage && selectedCamera && <div className="coverage-detail-backdrop" role="presentation" onClick={() => setSelectedCoverage(null)}><aside className="coverage-detail-drawer" role="dialog" aria-modal="true" aria-labelledby="coverage-detail-title" onClick={(event) => event.stopPropagation()}><header><div><span>CAMERA-DAY USABLE PHOTOS</span><h2 id="coverage-detail-title">CAM-{selectedCamera.cameraId}</h2><p>{selectedCamera.location}</p></div><button type="button" ref={drawerCloseRef} aria-label="Close details" onClick={() => setSelectedCoverage(null)}><X size={18} /></button></header><div className={`coverage-detail-score ${coverageClass(selectedCoverageValue)}`}><div><span>{shortDate(selectedCoverage.date)}</span><strong>{selectedCoverageValue == null ? '—' : percent(selectedCoverageValue)}</strong></div><div className="coverage-detail-track" aria-hidden="true"><i style={{ width: `${Math.max(0, Math.min(100, (selectedCoverageValue ?? 0) * 100))}%` }} /></div><small>{selectedCoverageValue == null ? 'No planned slots' : `${coverageStatus(selectedCoverageValue)} · share of planned slots with a usable photo`}</small></div><div className="coverage-detail-stats"><article><span>USABLE</span><strong>{selectedCell?.ok ?? '—'}</strong></article><article><span>PLANNED</span><strong>{selectedCell?.total ?? '—'}</strong></article><article><span>GAPS</span><strong>{selectedCell ? selectedCell.total - selectedCell.ok : '—'}</strong></article></div><section className="coverage-failure-list"><h3>Gap breakdown</h3>{selectedFailures.length ? selectedFailures.map((failure) => <div key={failure.status}><span><i className={failure.status}></i>{statusLabels[failure.status]}</span><strong>{failure.count}</strong></div>) : <p>{selectedCell ? 'No quality gaps in this camera-day.' : 'No observations are available.'}</p>}</section><Link className="coverage-detail-link" to={`/camera/${selectedCamera.cameraId}`}>Open camera detail <ArrowRight size={16} /></Link></aside></div>}
        </>}
      </section>
    </AppShell>
  )
}

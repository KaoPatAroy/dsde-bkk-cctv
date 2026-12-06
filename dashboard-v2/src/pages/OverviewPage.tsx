// Overview = quick-view hub in two sub-views (?view=), each one screen at 1440×900:
//  • At a glance: answer, 6 KPI tiles (each a drill link), usable day × hour grid + "Needs attention".
//  • Breakdowns: people vs AI by time of day, why slots failed, camera map, data flow.
import { lazy, Suspense, useMemo, useState, type KeyboardEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { AlertTriangle, ChevronRight, Info, OctagonAlert } from 'lucide-react'
import { useAppData } from '../AppData'
import { useAtlas } from '../data/atlas'
import { cityHourGrid, dailyUsable, healthMatches, levelCounts, lostStatusCounts, lowRuns, outageInHours, outageWindowText, type GridRow } from '../data/derived'
import { BAND_ORDER, useFindings } from '../data/findings'
import { categoryOf, useQuality } from '../data/quality'
import { cameraSetText, countRatioPhrase, countRatioText, dayText, fractionToPercent, hourParam, hourText, intText, oneInN, percentText, rangeText, usableText } from '../lib/format'
import { readinessLevel } from '../lib/readiness'
import { BAND_LABELS, CRASH_NOTE, METRIC_CLAIM, QUEUE_NOUNS, QUEUE_SHORT, queueBreakdown, queueCountText, queueTitle, queueTotal } from '../lib/wording'
import { atlasPath, cameraLabel, cameraPath, validationPath } from '../routes'
import { GlossaryTip, KpiStrip, KpiTile, PageHeader, Panel, SubNav, TableToggle, useSubView } from '../components/hub'
import { DotRow, MiniBars, MiniDumbbell, MiniStack, Spark } from '../components/micro'
import { cameraPoint, OPEN_CAMERA } from '../components/mapPoints'
import { useCameraDirections } from '../data/directions'
import type { MapPoint } from '../components/MapView'
import { CATEGORY_SHORT } from '../components/quality'
import { useChartTipApi } from '../components/ChartTip'
import { SOURCE_COUNT } from './pipeline/model'
import { BandTrack } from './validation/shared'
import { AbsentBlock, AiTag, LoadingBlock, MetricClaim, NotAvailable, SmallN, UsableValue } from '../components/ui'

const MapView = lazy(() => import('../components/MapView').then((module) => ({ default: module.MapView })))

const VIEWS = [{ id: 'glance', label: 'At a glance' }, { id: 'breakdowns', label: 'Breakdowns' }] as const
type ViewId = (typeof VIEWS)[number]['id']

const FLOW_STEPS = [
  { id: 'images', label: 'Camera images' },
  { id: 'quality', label: 'Quality check' },
  { id: 'detect', label: 'AI detection' },
  { id: 'enrich', label: 'Outside datasets joined' },
  { id: 'aggregate', label: 'Hourly shares' },
  { id: 'export', label: 'Files for this site' },
  { id: 'overview', label: 'Dashboard views' },
]

type Severity = 'high' | 'medium' | 'info'

/** Level words for the map's table twin (same cut-offs as the map key). */
const LEVEL_TEXT = { high: '95%+', medium: '85–95%', low: 'Under 85%' } as const

interface AttentionItem {
  key: string
  severity: Severity
  title: string
  count: number
  to: string
  chips: Array<{ label: string; to: string }>
  /** One plain line under the chips (e.g. why the slots were lost). */
  note?: string
}

const SEVERITY_ORDER: Record<Severity, number> = { high: 0, medium: 1, info: 2 }
const SEVERITY_ICON = { high: OctagonAlert, medium: AlertTriangle, info: Info }
const SEVERITY_TEXT: Record<Severity, string> = { high: 'High', medium: 'Medium', info: 'Info' }

/** One measure across ordered steps → one hue (accent) in tonal steps; under half usable = grey hatch. */
function heatClass(pct: number | null): string {
  if (pct == null) return 'heat-none'
  if (pct < 50) return 'heat-low'
  if (pct < 85) return 'heat-1'
  if (pct < 95) return 'heat-2'
  if (pct < 99) return 'heat-3'
  return 'heat-4'
}

const HEAT_STEPS: Array<{ cls: string; label: string }> = [
  { cls: 'heat-4', label: '99–100%' },
  { cls: 'heat-3', label: '95–99%' },
  { cls: 'heat-2', label: '85–95%' },
  { cls: 'heat-1', label: '50–85%' },
  { cls: 'heat-low', label: 'Under 50%' },
  { cls: 'heat-none', label: 'No planned slot' },
]

/** Key for the day × hour grid: same classes as the cells, so the swatches always match. */
function HeatLegend({ grid }: { grid: GridRow[] }) {
  const hasEmpty = grid.some((row) => row.cells.some((cell) => !cell.planned))
  return (
    <ul className="legend heat-legend" aria-label="Usable share colour key">
      <li className="heat-legend-title">Usable slots:</li>
      {HEAT_STEPS.filter((step) => hasEmpty || step.cls !== 'heat-none').map((step) => (
        <li key={step.cls}><span className={`heat-swatch ${step.cls}`} aria-hidden="true" />{step.label}</li>
      ))}
    </ul>
  )
}

function cellText(date: string, hour: number, ok: number, planned: number, pct: number | null) {
  return `${dayText(date, true)} ${String(hour).padStart(2, '0')}:00 · ${planned ? `${usableText(pct)} usable (${ok} of ${planned} slots)` : 'no planned slots'}`
}

/** Day × hour grid: one tab stop, arrow keys move, Enter opens that day's cameras; the shared tooltip follows. */
function CityHeat({ grid }: { grid: GridRow[] }) {
  const navigate = useNavigate()
  const tip = useChartTipApi()
  const [active, setActive] = useState<{ row: number; col: number; by: 'mouse' | 'key' } | null>(null)
  const cols = grid[0]?.cells.length ?? 0
  const activate = (row: number, col: number, by: 'mouse' | 'key' = 'key') => {
    setActive({ row, col, by })
    const element = document.getElementById(`city-heat-${row}-${col}`)
    const cell = grid[row]?.cells[col]
    if (element && cell) tip.show(cellText(grid[row].date, cell.hour, cell.ok, cell.planned, cell.pct), element)
  }
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const position = active ?? { row: 0, col: 0 }
    const moves: Record<string, [number, number]> = { ArrowRight: [0, 1], ArrowLeft: [0, -1], ArrowDown: [1, 0], ArrowUp: [-1, 0] }
    if (moves[event.key]) {
      event.preventDefault()
      const [dr, dc] = active ? moves[event.key] : [0, 0]
      activate(Math.max(0, Math.min(grid.length - 1, position.row + dr)), Math.max(0, Math.min(cols - 1, position.col + dc)))
    } else if (event.key === 'Enter' && active) {
      event.preventDefault()
      navigate(`/trust?view=cameras&day=${grid[active.row].date}&hour=${grid[active.row].cells[active.col].hour}`)
    }
  }
  return (
    <div className="city-heat">
      <div className="city-heat-row city-heat-head" aria-hidden="true">
        <span />
        {grid[0]?.cells.map((cell) => <span key={cell.hour} className="city-heat-hour">{String(cell.hour).padStart(2, '0')}</span>)}
      </div>
      <div className="city-heat-body">
        <div className="city-heat-days">
          {grid.map((row) => {
            const ok = row.cells.reduce((sum, cell) => sum + cell.ok, 0)
            const planned = row.cells.reduce((sum, cell) => sum + cell.planned, 0)
            return (
              <Link key={row.date} to={`/trust?view=cameras&day=${row.date}`} className="city-heat-day" aria-label={`${dayText(row.date, true)}: ${usableText(planned ? (ok / planned) * 100 : null)} usable. Show cameras for this day`}>
                {dayText(row.date, true)}
              </Link>
            )
          })}
        </div>
        <div
          className="city-heat-grid heat-grid"
          role="grid"
          tabIndex={0}
          aria-label="Usable share by day and hour. Arrow keys move, Enter shows the cameras for that hour."
          aria-activedescendant={active ? `city-heat-${active.row}-${active.col}` : undefined}
          onKeyDown={onKeyDown}
          onFocus={() => { if (!active) activate(0, 0) }}
          onBlur={() => { setActive(null); tip.hide() }}
          onMouseLeave={() => { if (active?.by === 'mouse') { setActive(null); tip.hide() } }}
        >
          {grid.map((row, rowIndex) => (
            <div key={row.date} role="row" className="city-heat-cells">
              {row.cells.map((cell, colIndex) => (
                <span
                  key={cell.hour}
                  id={`city-heat-${rowIndex}-${colIndex}`}
                  role="gridcell"
                  aria-label={cellText(row.date, cell.hour, cell.ok, cell.planned, cell.pct)}
                  className={`city-heat-cell ${heatClass(cell.planned ? cell.pct : null)}${active && (active.row !== rowIndex || active.col !== colIndex) ? ' is-faded' : ''}${active?.row === rowIndex && active.col === colIndex ? ' is-active' : ''}`}
                  onMouseEnter={() => activate(rowIndex, colIndex, 'mouse')}
                  onClick={() => navigate(`/trust?view=cameras&day=${row.date}&hour=${cell.hour}`)}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function CityHeatTable({ grid }: { grid: GridRow[] }) {
  return (
    <div className="pane-scroll">
      <table className="tbl tbl-compact">
        <thead><tr><th scope="col">Day</th>{grid[0]?.cells.map((cell) => <th key={cell.hour} scope="col" className="t-num">{String(cell.hour).padStart(2, '0')}</th>)}</tr></thead>
        <tbody>
          {grid.map((row) => (
            <tr key={row.date}>
              <th scope="row">{dayText(row.date)}</th>
              {row.cells.map((cell) => <td key={cell.hour} className="t-num">{cell.planned ? usableText(cell.pct) : '—'}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function OverviewPage() {
  const [view, setView] = useSubView<ViewId>(VIEWS.map((item) => item.id))
  const findings = useFindings()
  const atlas = useAtlas()
  const quality = useQuality()
  const { meta, cameras, camerasStatus } = useAppData()
  const data = findings.data
  const usable = data?.usable ?? null
  const day = data?.bands.find((band) => band.band === 'day') ?? null
  const verdict = data?.verdict ?? null
  const ratio = day ? oneInN(day.aiMotorcyclesPerFrame, day.humanMotorcyclesPerFrame) : null
  const ratioText = day ? countRatioText(day.aiMotorcyclesPerFrame, day.humanMotorcyclesPerFrame) : null
  const coverage = data?.coverage ?? null
  const cameraSet = cameraSetText(coverage?.nCamerasUnion, coverage?.nCamerasStudy)
  const studyCoverage = coverage?.studyOnly500 && coverage.nCamerasStudy != null
    ? `our ${coverage.nCamerasStudy} alone ${fractionToPercent(coverage.studyOnly500.share)}` : null
  const queues = atlas.data?.queues ?? []
  const atlasItems = queues.flatMap((queue) => queue.items)
  const atlasCameras = new Set(atlasItems.filter((item) => item.kind === 'camera').map((item) => item.id)).size
  const atlasDistricts = new Set(atlasItems.filter((item) => item.kind === 'district').map((item) => item.id)).size
  const levels = cameras ? levelCounts(cameras.list) : null
  // Chart/Table twin per card, kept in the URL (?table=heat or ?table=bands).
  const [params, setParams] = useSearchParams()
  const tables = new Set((params.get('table') ?? '').split(',').filter(Boolean))
  const setTable = (card: string, on: boolean) => {
    const next = new URLSearchParams(params)
    const set = new Set(tables)
    if (on) set.add(card)
    else set.delete(card)
    if (set.size) next.set('table', [...set].join(','))
    else next.delete('table')
    setParams(next, { replace: true })
  }
  const heatTable = tables.has('heat')
  const bandTable = tables.has('bands')
  const mapTable = tables.has('map')
  const lostTable = tables.has('lost')
  const setLostTable = (on: boolean) => setTable('lost', on)
  const setMapTable = (on: boolean) => setTable('map', on)
  const setHeatTable = (on: boolean) => setTable('heat', on)
  const setBandTable = (on: boolean) => setTable('bands', on)

  const daily = useMemo(() => (quality.data ? dailyUsable(quality.data) : []), [quality.data])
  const grid = useMemo(() => (quality.data ? cityHourGrid(quality.data) : []), [quality.data])
  const runs = useMemo(() => lowRuns(grid), [grid])
  // The day's shared outage (10-minute bins, 95% of cameras without a usable photo) when it falls inside a low run.
  const outages = useMemo(() => (quality.data ? runs.map((run) => outageInHours(quality.data, run.date, run.firstHour, run.lastHour)) : []), [quality.data, runs])
  const worstDay = daily.reduce<typeof daily[number] | null>((worst, item) => (item.pct != null && (worst?.pct == null || item.pct < worst.pct) ? item : worst), null)
  const lost = quality.data ? lostStatusCounts(quality.data.totals) : []

  // "Needs attention" only says all clear when every input it checks has loaded (missing is never calm).
  const inputs = [
    { name: 'cameras.json', status: camerasStatus },
    { name: 'findings.json', status: findings.status },
    { name: 'frame_quality.json', status: quality.status },
    { name: 'atlas.json', status: atlas.status },
  ]
  const inputsLoading = inputs.some((input) => input.status === 'loading')
  const inputsMissing = [...inputs.filter((input) => input.status === 'absent').map((input) => input.name), ...(findings.status === 'ready' && findings.data.cameraHealth == null ? ['camera health (findings.json camera_health)'] : [])]

  const attention: AttentionItem[] = useMemo(() => {
    const items: AttentionItem[] = []
    if (cameras) {
      const low = cameras.list.filter((camera) => readinessLevel(camera.usablePercentage) === 'low').sort((a, b) => a.usablePercentage - b.usablePercentage)
      if (low.length) items.push({ key: 'low', severity: 'high', title: 'Cameras under 85% usable', count: low.length, to: '/trust?view=cameras&level=low', chips: low.map((camera) => ({ label: `${cameraLabel(camera.cameraId)} ${usableText(camera.usablePercentage)}`, to: cameraPath(cameras, camera.cameraId) })) })
    }
    // Frozen for a long run = the atlas check_camera items with reason code 'frozen'.
    const frozen = (queues.find((queue) => queue.id === 'check_camera')?.items ?? []).filter((item) => item.reasons.some((reason) => reason.code === 'frozen'))
    if (frozen.length) items.push({ key: 'frozen', severity: 'high', title: `Frozen image for long runs (${frozen.length} camera${frozen.length === 1 ? '' : 's'})`, count: frozen.length, to: `${atlasPath('check_camera')}&reason=frozen`, chips: frozen.map((item) => ({ label: cameraLabel(item.id), to: atlasPath('check_camera', item.id) })) })
    if (worstDay?.pct != null) {
      const runIndex = runs.findIndex((item) => item.date === worstDay.date)
      const run = runIndex >= 0 ? runs[runIndex] : null
      const outage = runIndex >= 0 ? outages[runIndex] : null
      items.push({ key: 'day', severity: 'medium', title: `Largest data loss: ${dayText(worstDay.date, true)}`, count: worstDay.planned - worstDay.ok, to: `/trust?view=cameras&day=${worstDay.date}`, chips: [{ label: `${usableText(worstDay.pct)} usable all day${run ? ` · ${hourText(run.firstHour)}–${hourText(run.lastHour + 1)} under half` : ''}`, to: `/trust?view=cameras&day=${worstDay.date}${run ? `&hour=${hourParam(run.firstHour, run.lastHour)}` : ''}` }], note: outage ? outageWindowText(outage) : undefined })
    }
    const clock = data?.cameraHealth ? healthMatches(data.cameraHealth, /clock off/i) : []
    const clockBase = data?.clockCheck ?? null
    if (clock.length) items.push({ key: 'clock', severity: 'medium', title: clockBase ? `Camera clock setting differs (of ${clockBase.nReadable} readable clocks)` : 'Camera clock setting differs', note: clockBase ? `Printed time more than ${clockBase.thresholdSeconds / 60} min from the file-name time, which is the reference. ${clockBase.nNotReadable} cameras give no usable clock reading.` : undefined, count: clockBase ? clockBase.nOff : clock.length, to: `${atlasPath('check_camera')}&reason=clock_setting`, chips: clock.map((row) => ({ label: cameraLabel(row.cameraId), to: cameraPath(cameras, row.cameraId) })) })
    const gap = queues.find((queue) => queue.id === 'data_gap')
    if (gap?.items.length) items.push({ key: 'gap', severity: 'info', title: 'Districts with crash records far from any camera', count: gap.items.length, to: atlasPath('data_gap'), chips: gap.items.map((item) => ({ label: item.name, to: atlasPath('data_gap', item.id) })) })
    return items.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || b.count - a.count)
  }, [cameras, data, worstDay, runs, outages, queues])

  // Same camera dots as every other map (components/mapPoints).
  const directions = useCameraDirections()
  const points: MapPoint[] = useMemo(() => (cameras?.list ?? []).map((camera) => cameraPoint(camera, directions, { action: OPEN_CAMERA })), [cameras, directions])

  const bands = BAND_ORDER.map((name) => data?.bands.find((band) => band.band === name)).filter((band) => band != null)
  const allBand = data?.bands.find((band) => band.band === 'all') ?? null
  const navigate = useNavigate()

  return (
    <div className="fit-page hub-overview">
      <div className="fit-head">
        <PageHeader
          title="Can Bangkok’s free CCTV snapshots count who uses the streets?"
          answer={[
            usable ? `Photos: ${usableText(usable.usablePercentage)} usable` : null,
            verdict ? `AI: not reliable yet (${verdict.detectorsPassing} of ${verdict.detectorsTested} detectors pass)` : null,
            queues.length ? `${atlasCameras} cameras and ${atlasDistricts} districts listed in Atlas to check next` : null,
          ].filter(Boolean).join(' · ') || ' '}
          aside={<><GlossaryTip terms={['count ratio', 'MOT', 'BMA']} /><AiTag /></>}
        />
        <div className="subnav">
          <SubNav views={VIEWS} current={view} onChange={setView} label="Overview view" />
          <p className="status-line">
            {meta ? <>Data week {dayText(meta.dateStart)}–{dayText(meta.dateEnd)} {meta.dateStart.slice(0, 4)}</> : null}
            {cameras ? <span>· {cameras.list.length} cameras</span> : null}
            <span>· fixed snapshot, not live</span>
          </p>
        </div>
      </div>

      {view === 'glance' ? (
        <>
          {findings.status === 'absent' ? <AbsentBlock what="Headline numbers (findings.json)" onRetry={findings.retry} /> : null}
          <KpiStrip cols={6}>
            <KpiTile
              label="Usable slots"
              value={usable ? usableText(usable.usablePercentage) : findings.status === 'loading' ? '…' : <NotAvailable />}
              meta={usable ? `${intText(usable.nUsable)} of ${intText(usable.nSlots)} planned` : undefined}
              spark={daily.length ? <Spark values={daily.map((item) => item.pct)} domain={[80, 100]} labels={daily.map((item) => `${dayText(item.date)} ${usableText(item.pct)}`)} highlight={worstDay ? daily.indexOf(worstDay) : undefined} /> : null}
              to="/trust"
              tip="Share of planned 10-minute snapshots that gave a usable photo. Bars: each day of the week."
            />
            <KpiTile
              label="Cameras by level"
              value={levels ? <>{levels.high}<span className="kpi-slash"> / </span>{levels.medium}<span className="kpi-slash"> / </span>{levels.low}</> : '…'}
              meta="95%+ · 85–95% · under 85%"
              spark={levels ? <MiniStack height={12} parts={[{ key: 'h', value: levels.high, className: 'level-bg-high' }, { key: 'm', value: levels.medium, className: 'level-bg-medium' }, { key: 'l', value: levels.low, className: 'level-bg-low' }]} /> : null}
              to="/trust?view=cameras&level=low"
              ariaLabel="Cameras by usable level; open the cameras under 85%"
            />
            <KpiTile
              label="AI finds (day)"
              value={ratio ? `1 in ${ratio}` : ratioText === 'none' ? 'None' : findings.status === 'loading' ? '…' : <NotAvailable />}
              meta={day ? countRatioPhrase(day.aiMotorcyclesPerFrame, day.humanMotorcyclesPerFrame) ?? undefined : undefined}
              tip={day && day.aiMotorcyclesPerFrame != null && day.humanMotorcyclesPerFrame != null ? `Two different measures. Count ratio: the AI found ${day.aiMotorcyclesPerFrame.toFixed(2)} motorcycles per photo where people counted ${day.humanMotorcyclesPerFrame.toFixed(2)}${ratio ? ` (about 1 in ${ratio})` : ''}. Share of visible vehicles that are motorcycles: people ${percentText(day.humanMotorcycleSharePercentage)}, AI ${percentText(day.aiMotorcycleSharePercentage)} (the dots). ${METRIC_CLAIM}` : undefined}
              spark={day ? <MiniDumbbell people={day.humanMotorcycleSharePercentage} ai={day.aiMotorcycleSharePercentage} /> : null}
              to={validationPath('day')}
              flag={<AiTag compact />}
            />
            <KpiTile
              label="Detectors passing"
              value={verdict ? <>{verdict.detectorsPassing}<span className="kpi-slash"> of </span>{verdict.detectorsTested}</> : findings.status === 'loading' ? '…' : <NotAvailable />}
              meta="pre-set accuracy rule"
              spark={verdict ? <DotRow n={verdict.detectorsTested} filled={verdict.detectorsPassing} /> : null}
              to={validationPath()}
              tone={verdict && verdict.detectorsPassing === 0 ? 'bad' : undefined}
            />
            <KpiTile
              label="Crash-record coverage"
              value={coverage?.union500 ? fractionToPercent(coverage.union500.share) : findings.status === 'loading' ? '…' : <NotAvailable />}
              meta={coverage?.union500 ? `within 500 m of ${cameraSet ?? 'our study cameras + BMA list'}${studyCoverage ? ` · ${studyCoverage}` : ''}` : undefined}
              spark={coverage?.union500 && coverage.studyOnly500 ? <MiniBars values={[{ value: coverage.union500.share * 100, className: 'mb-a' }, { value: coverage.studyOnly500.share * 100, className: 'mb-b' }]} /> : null}
              to="/atlas?queue=data_gap"
              tip={`Share of the ${intText(coverage?.nRecords ?? null)} MOT (Ministry of Transport) crash records from 2025–26 within 500 m of ${cameraSet ?? 'our study cameras + BMA list'}${studyCoverage ? ` · ${studyCoverage}` : ''}. The first bar shows the combined set. The second shows the study cameras. ${CRASH_NOTE}`}
            />
            <KpiTile
              label="Atlas actions"
              value={queues.length ? queues.map((queue, index) => <span key={queue.id}>{index > 0 ? <span className="kpi-slash"> / </span> : null}<Link to={atlasPath(queue.id)} className="kpi-num-link" aria-label={`${queueCountText(queue.id, queue.items.length, queue.title, queueTotal(queue))}: open this queue`}>{queue.items.length}</Link>{queueTotal(queue) != null ? <span className="kpi-of" aria-hidden="true"> of {queueTotal(queue)}</span> : null}</span>) : atlas.status === 'loading' ? '…' : <NotAvailable />}
              meta={queues.length ? queues.map((queue) => QUEUE_SHORT[queue.id] ?? queueTitle(queue)).join(' · ') : undefined}
              tip={(() => {
                const check = queues.find((queue) => queue.id === 'check_camera')
                const text = check ? queueBreakdown(check) : null
                // A capped list's total goes in the tip: the tile line has room for the three names only.
                const capped = queues.filter((queue) => queueTotal(queue) != null).map((queue) => `${queueCountText(queue.id, queue.items.length, queue.title, queueTotal(queue))} are listed.`)
                return `Each number opens its own list.${check && text ? ` ${check.items.length} ${QUEUE_NOUNS.check_camera[1]}: ${text}.` : ''}${capped.length ? ` ${capped.join(' ')}` : ''}`
              })()}
            />
          </KpiStrip>

          <div className="grid12 fit-grow">
            <Panel
              className="c-8 pane-card"
              title="Usable share by day and hour, all cameras"
              sub="Darker green = more slots usable. Click a cell for that hour's cameras, a day name for the whole day."
              tools={<TableToggle table={heatTable} onChange={setHeatTable} />}
            >
              {quality.status === 'loading' ? <LoadingBlock height={200} label="Loading slot data…" /> : null}
              {quality.status === 'absent' ? <AbsentBlock what="Slot data (frame_quality.json)" onRetry={quality.retry} /> : null}
              {grid.length ? (heatTable ? <CityHeatTable grid={grid} /> : <><CityHeat grid={grid} /><HeatLegend grid={grid} /></>) : null}
              {runs.length ? (
                <p className="panel-foot">
                  {runs.map((run, index) => `${dayText(run.date)} ${hourText(run.firstHour)}–${hourText(run.lastHour + 1)}: ${usableText(run.pct)} usable (under half of all planned slots).${outages[index] ? ` ${outageWindowText(outages[index]!)}` : ''}`).join(' ')}
                </p>
              ) : null}
            </Panel>

            <Panel className="c-4 pane-card" title="Needs attention" sub={attention.length ? `${attention.length} items, most severe first (scroll for all)` : 'Most severe first'}>
              <div className="pane-scroll">
                {inputsLoading ? <LoadingBlock height={120} label="Checking…" /> : null}
                {!inputsLoading && attention.length === 0 && inputsMissing.length === 0 ? <p className="all-clear">All clear: nothing flagged in this data.</p> : null}
                {!inputsLoading && attention.length > 0 ? (
                  <ul className="attention">
                    {attention.map((item) => {
                      const Icon = SEVERITY_ICON[item.severity]
                      return (
                        <li key={item.key} className={`att att-${item.severity}`}>
                          <div className="att-head">
                            <Icon size={14} className="att-icon" aria-hidden="true" />
                            <span className="att-sev">{SEVERITY_TEXT[item.severity]}</span>
                            <Link to={item.to} className="att-title">{item.title}</Link>
                            <span className="att-count num">{intText(item.count)}</span>
                          </div>
                          <div className="att-chips">
                            {item.chips.slice(0, 4).map((chip) => <Link key={chip.label} to={chip.to} className="chip chip-link">{chip.label}</Link>)}
                            {item.chips.length > 4 ? <Link to={item.to} className="chip chip-more" aria-label={`${item.chips.length - 4} more: open the full list`}>+{item.chips.length - 4} more</Link> : null}
                          </div>
                          {item.note ? <p className="att-note">{item.note}</p> : null}
                        </li>
                      )
                    })}
                  </ul>
                ) : null}
                {!inputsLoading && inputsMissing.length > 0 ? <p className="note"><Info size={14} aria-hidden="true" /><span>Not checked: {inputsMissing.join(', ')} could not be loaded.</span></p> : null}
              </div>
            </Panel>
          </div>
        </>
      ) : (
        <div className="grid12 fit-grow breakdowns">
          <div className="c-5 break-stack">
          <Panel className="pane-card is-fit-content" title="People vs AI by time of day" sub="Motorcycle share of visible vehicles · click a band" to={`${validationPath()}?view=time`} toLabel="Open Validation, by time of day" tools={<><AiTag compact /><TableToggle table={bandTable} onChange={setBandTable} /></>}>
            {findings.status === 'absent' ? <AbsentBlock what="People vs AI (findings.json)" onRetry={findings.retry} /> : null}
            {bandTable ? (
              <table className="tbl tbl-compact">
                <thead><tr><th scope="col">Band</th><th scope="col" className="t-num">People</th><th scope="col" className="t-num">AI</th><th scope="col" className="t-num">Frames</th><th scope="col" className="t-num">Cameras</th></tr></thead>
                <tbody>
                  {[...bands, ...(allBand ? [allBand] : [])].map((band) => (
                    <tr key={band.band} onClick={() => navigate(validationPath(band.band))}>
                      <th scope="row"><Link to={validationPath(band.band)}>{BAND_LABELS[band.band]}</Link></th>
                      <td className="t-num">{percentText(band.humanMotorcycleSharePercentage)}{band.humanCi95 ? ` (${rangeText(band.humanCi95)})` : ''}</td>
                      <td className="t-num">{percentText(band.aiMotorcycleSharePercentage)}{band.aiCi95 ? ` (${rangeText(band.aiCi95)})` : ''}</td>
                      <td className="t-num">{band.nFrames}<SmallN n={band.nFrames} /></td>
                      <td className="t-num">{band.nCameras ?? <NotAvailable />}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="mini-bands track-list">
                {bands.map((band) => (
                  <div key={band.band} className="mini-band track-row">
                    <Link to={validationPath(band.band)} className="mini-band-label">{BAND_LABELS[band.band]}</Link>
                    <BandTrack band={band} height={20} />
                    <span className="mini-band-value num">{percentText(band.humanMotorcycleSharePercentage)} · {percentText(band.aiMotorcycleSharePercentage)}</span>
                  </div>
                ))}
              </div>
            )}
            <p className="panel-foot"><span className="legend-mark mark-people" aria-hidden="true" /> people · <span className="legend-mark mark-ai hollow" aria-hidden="true" /> AI · bars = 95% range</p>
            <MetricClaim />
          </Panel>

          <Panel className="pane-card" title="Why slots failed" sub={quality.data ? `${intText(quality.data.planned - quality.data.totals.ok)} lost slots` : undefined} tools={<TableToggle table={lostTable} onChange={setLostTable} />} to="/trust" toLabel="Open Trust">
            {quality.status === 'absent' ? <AbsentBlock what="Slot data (frame_quality.json)" onRetry={quality.retry} /> : null}
            {lost.length && quality.data ? (
              lostTable ? (
                <table className="tbl tbl-compact lost-table">
                  <thead><tr><th scope="col">Reason</th><th scope="col" className="t-num">Slots</th><th scope="col" className="t-num">Share of lost</th></tr></thead>
                  <tbody>
                    {lost.map((item) => (
                      <tr key={item.status}>
                        <th scope="row">{item.status}</th>
                        <td className="t-num">{intText(item.n)}</td>
                        <td className="t-num">{percentText((item.n / (quality.data!.planned - quality.data!.totals.ok)) * 100)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <>
                  <MiniStack height={18} interactive parts={lost.map((item) => ({ key: item.status, value: item.n, className: item.status === 'blur' ? 'cat-blur' : `cat-${categoryOf(item.status)}`, label: `${item.status}: ${item.n}` }))} />
                  <ul className="legend lost-legend">
                    {lost.map((item) => (
                      <li key={item.status}><span className={`cat-swatch ${item.status === 'blur' ? 'cat-blur' : `cat-${categoryOf(item.status)}`}`} aria-hidden="true" /><span className="lost-label">{item.status === 'blur' || item.status === 'corrupt' ? item.status : CATEGORY_SHORT[categoryOf(item.status)]}</span><span className="num">{intText(item.n)}</span><span className="num muted">{percentText((item.n / (quality.data!.planned - quality.data!.totals.ok)) * 100)}</span></li>
                    ))}
                  </ul>
                </>
              )
            ) : quality.status === 'loading' ? <LoadingBlock height={120} /> : null}
          </Panel>
          </div>

          <Panel className="c-7 pane-card" title="Cameras by usable level" sub={mapTable ? 'Whole week, lowest first. Click a row for its camera.' : 'Whole week. Click a dot for its camera.'} tools={<TableToggle table={mapTable} onChange={setMapTable} />} to="/trust" toLabel="Open Trust">
            {mapTable ? (
              <div className="pane-scroll">
                <table className="tbl tbl-compact">
                  <thead><tr><th scope="col">Camera</th><th scope="col">District</th><th scope="col" className="t-num">Usable</th><th scope="col">Level</th></tr></thead>
                  <tbody>
                    {[...(cameras?.list ?? [])].sort((a, b) => a.usablePercentage - b.usablePercentage).map((camera) => {
                      const level = readinessLevel(camera.usablePercentage)
                      return (
                        <tr key={camera.cameraId} onClick={() => navigate(cameraPath(cameras, camera.cameraId))}>
                          <th scope="row"><Link to={cameraPath(cameras, camera.cameraId)}>{cameraLabel(camera.cameraId)}</Link></th>
                          <td className="thai t-muted">{camera.district ?? <NotAvailable />}</td>
                          <td className="t-num"><UsableValue percentage={camera.usablePercentage} /></td>
                          <td>{level ? LEVEL_TEXT[level] : <NotAvailable />}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <>
                <div className="fit-map">
                  <Suspense fallback={<LoadingBlock height={300} label="Loading map…" />}>
                    <MapView points={points} focusIds={[]} arrowsDefault={false} onSelect={(id) => navigate(cameraPath(cameras, id))} ariaLabel={`Map of the ${cameras?.list.length ?? ''} cameras by usable level`} height="100%" />
                  </Suspense>
                </div>
              </>
            )}
          </Panel>

          <Panel className="c-12" title="Data flow" sub={`From the camera images and ${SOURCE_COUNT} outside datasets. Click a step.`} to="/pipeline" toLabel="Open the pipeline">
            <nav className="flow-strip" aria-label="Pipeline steps">
              {FLOW_STEPS.map((step, index) => (
                <span key={step.id} className="flow-step">
                  {index > 0 ? <ChevronRight size={14} className="flow-sep" aria-hidden="true" /> : null}
                  <Link to={`/pipeline/${step.id}`} className="flow-chip">{step.label}</Link>
                </span>
              ))}
            </nav>
          </Panel>
        </div>
      )}
    </div>
  )
}

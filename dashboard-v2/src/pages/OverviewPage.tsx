// Overview = quick-view hub: status line, 6 KPI tiles (each a drill link), main day × hour chart with a
// "Needs attention" list, then three small widgets. No paragraphs; every number comes from the JSON.
import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, ChevronRight, Info, OctagonAlert } from 'lucide-react'
import { useAppData } from '../AppData'
import { useAtlas } from '../data/atlas'
import { cityHourGrid, dailyUsable, healthMatches, levelCounts, lostStatusCounts, lowRuns, type GridRow } from '../data/derived'
import { BAND_ORDER, useFindings } from '../data/findings'
import { useQuality } from '../data/quality'
import { cameraSetText, countRatioText, dayText, fractionToPercent, intText, oneInN, percentText, usableText } from '../lib/format'
import { readinessLevel, READINESS_LABELS } from '../lib/readiness'
import { BAND_LABELS, METRIC_CLAIM, queueCountText } from '../lib/wording'
import { atlasPath, cameraLabel, cameraPath, validationPath } from '../routes'
import { KpiStrip, KpiTile, PageHeader, Panel } from '../components/hub'
import { DotRow, MiniBars, MiniDumbbell, MiniStack, Spark } from '../components/micro'
import { MapView, type MapPoint } from '../components/MapView'
import { CATEGORY_SHORT } from '../components/quality'
import { categoryOf } from '../data/quality'
import { BandTrack } from './validation/shared'
import { AiTag, LoadingBlock, MetricClaim, NotAvailable } from '../components/ui'

const FLOW_STEPS = [
  { id: 'images', label: 'CCTV snapshots' },
  { id: 'quality', label: 'Quality gate' },
  { id: 'detect', label: 'Detect' },
  { id: 'enrich', label: 'Enrich + 7 outside sources' },
  { id: 'aggregate', label: 'Aggregate' },
  { id: 'export', label: 'Export (contract JSON)' },
  { id: 'overview', label: 'Dashboard views' },
]

type Severity = 'high' | 'medium' | 'info'

interface AttentionItem {
  key: string
  severity: Severity
  title: string
  count: number
  to: string
  chips: Array<{ label: string; to: string }>
}

const SEVERITY_ORDER: Record<Severity, number> = { high: 0, medium: 1, info: 2 }
const SEVERITY_ICON = { high: OctagonAlert, medium: AlertTriangle, info: Info }
const SEVERITY_TEXT: Record<Severity, string> = { high: 'High', medium: 'Medium', info: 'Info' }

function heatFill(pct: number | null): string | undefined {
  if (pct == null || pct < 50) return undefined
  const t = Math.max(0, Math.min(1, (pct - 50) / 50))
  return `rgba(37, 99, 235, ${(0.1 + 0.8 * t ** 2).toFixed(3)})`
}

function CityHeat({ grid }: { grid: GridRow[] }) {
  return (
    <div className="city-heat">
      <div className="city-heat-row city-heat-head" aria-hidden="true">
        <span />
        {grid[0]?.cells.map((cell) => <span key={cell.hour} className="city-heat-hour">{String(cell.hour).padStart(2, '0')}</span>)}
      </div>
      {grid.map((row) => {
        const ok = row.cells.reduce((sum, cell) => sum + cell.ok, 0)
        const planned = row.cells.reduce((sum, cell) => sum + cell.planned, 0)
        return (
          <div key={row.date} className="city-heat-row">
            <Link to={`/trust?view=cameras&day=${row.date}`} className="city-heat-day" aria-label={`${dayText(row.date, true)}: ${usableText(planned ? (ok / planned) * 100 : null)} usable. Show cameras for this day`}>
              {dayText(row.date, true)}
            </Link>
            {row.cells.map((cell) => (
              <Link
                key={cell.hour}
                to={`/trust?view=cameras&day=${row.date}`}
                tabIndex={-1}
                aria-hidden="true"
                className={`city-heat-cell${cell.pct != null && cell.pct < 50 ? ' is-low' : ''}${cell.planned === 0 ? ' is-none' : ''}`}
                style={{ background: heatFill(cell.pct) }}
                title={`${dayText(row.date)} ${String(cell.hour).padStart(2, '0')}:00 · ${cell.planned ? `${usableText(cell.pct)} usable (${cell.ok} of ${cell.planned} slots)` : 'no planned slots'}`}
              />
            ))}
          </div>
        )
      })}
    </div>
  )
}

export function OverviewPage() {
  const findings = useFindings()
  const atlas = useAtlas()
  const quality = useQuality()
  const { meta, cameras } = useAppData()
  const data = findings.data
  const usable = data?.usable ?? null
  const day = data?.bands.find((band) => band.band === 'day') ?? null
  const verdict = data?.verdict ?? null
  const ratio = day ? oneInN(day.aiMotorcyclesPerFrame, day.humanMotorcyclesPerFrame) : null
  const ratioText = day ? countRatioText(day.aiMotorcyclesPerFrame, day.humanMotorcyclesPerFrame) : null
  const coverage = data?.coverage ?? null
  const queues = atlas.data?.queues ?? []
  const levels = cameras ? levelCounts(cameras.list) : null

  const daily = useMemo(() => (quality.data ? dailyUsable(quality.data) : []), [quality.data])
  const grid = useMemo(() => (quality.data ? cityHourGrid(quality.data) : []), [quality.data])
  const runs = useMemo(() => lowRuns(grid), [grid])
  const worstDay = daily.reduce<typeof daily[number] | null>((worst, item) => (item.pct != null && (worst?.pct == null || item.pct < worst.pct) ? item : worst), null)
  const lost = quality.data ? lostStatusCounts(quality.data.totals) : []

  const attention: AttentionItem[] = useMemo(() => {
    const items: AttentionItem[] = []
    if (cameras) {
      const low = cameras.list.filter((camera) => readinessLevel(camera.usablePercentage) === 'low').sort((a, b) => a.usablePercentage - b.usablePercentage)
      if (low.length) items.push({ key: 'low', severity: 'high', title: 'Cameras under 85% usable', count: low.length, to: '/trust?view=cameras&level=low', chips: low.map((camera) => ({ label: `${cameraLabel(camera.cameraId)} ${usableText(camera.usablePercentage)}`, to: cameraPath(cameras, camera.cameraId) })) })
    }
    const health = data?.cameraHealth ?? []
    // Frozen for hours = the atlas check_camera items with reason code 'frozen' (not every camera with a few frozen slots).
    const frozen = (queues.find((queue) => queue.id === 'check_camera')?.items ?? []).filter((item) => item.reasons.some((reason) => reason.code === 'frozen'))
    if (frozen.length) items.push({ key: 'frozen', severity: 'high', title: `Frozen image for hours (${frozen.length} camera${frozen.length === 1 ? '' : 's'})`, count: frozen.length, to: `${atlasPath('check_camera')}&reason=frozen`, chips: frozen.map((item) => ({ label: cameraLabel(item.id), to: atlasPath('check_camera', item.id) })) })
    if (worstDay?.pct != null) {
      const run = runs.find((item) => item.date === worstDay.date)
      items.push({ key: 'day', severity: 'medium', title: `Largest data loss: ${dayText(worstDay.date, true)}`, count: worstDay.planned - worstDay.ok, to: `/trust?view=cameras&day=${worstDay.date}`, chips: [{ label: `${usableText(worstDay.pct)} usable${run ? ` · ${String(run.firstHour).padStart(2, '0')}–${String(run.lastHour + 1).padStart(2, '0')}h under half` : ''}`, to: `/trust?view=cameras&day=${worstDay.date}` }] })
    }
    const clock = healthMatches(health, /clock off/i)
    if (clock.length) items.push({ key: 'clock', severity: 'medium', title: 'Camera clock setting differs', count: clock.length, to: atlasPath('check_camera'), chips: clock.map((row) => ({ label: cameraLabel(row.cameraId), to: cameraPath(cameras, row.cameraId) })) })
    const gap = queues.find((queue) => queue.id === 'data_gap')
    if (gap?.items.length) items.push({ key: 'gap', severity: 'info', title: 'Districts with a data gap', count: gap.items.length, to: atlasPath('data_gap'), chips: gap.items.map((item) => ({ label: item.name, to: atlasPath('data_gap', item.id) })) })
    return items.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || b.count - a.count)
  }, [cameras, data, worstDay, runs, queues])

  const points: MapPoint[] = useMemo(() => (cameras?.list ?? []).map((camera) => {
    const level = readinessLevel(camera.usablePercentage)
    return { id: camera.cameraId, latitude: camera.latitude, longitude: camera.longitude, tone: level ?? 'neutral', label: `${cameraLabel(camera.cameraId)} · ${usableText(camera.usablePercentage)} usable${level ? ` (${READINESS_LABELS[level]})` : ''}` }
  }), [cameras])

  const queueParts = queues.map((queue, index) => ({ key: queue.id, value: queue.items.length, className: `q-${index}`, label: `${queue.title}: ${queue.items.length}` }))
  const bands = BAND_ORDER.map((name) => data?.bands.find((band) => band.band === name)).filter((band) => band != null)

  return (
    <div className="hub hub-overview">
      <PageHeader
        title="Can Bangkok’s free CCTV snapshots count who uses the streets?"
        answer={[
          usable ? `Photos: ${usableText(usable.usablePercentage)} usable` : null,
          verdict ? `AI: ${verdict.detectorsPassing} of ${verdict.detectorsTested} detectors pass${ratioText && ratioText !== 'none' ? `, finds ${ratioText} motorcycles` : ''}` : null,
          queues.length ? `Next: ${queues.map((queue) => queueCountText(queue.id, queue.items.length, queue.title)).join(', ')}` : null,
        ].filter(Boolean).join(' · ')}
      />
      <p className="status-line">
        {meta ? <>Data week {dayText(meta.dateStart)}–{dayText(meta.dateEnd)} {meta.dateStart.slice(0, 4)}</> : null}
        <span>· {cameras?.list.length ?? '…'} cameras</span>
        <span>· static snapshot</span>
        {meta ? <span>· contract {meta.contractVersion}</span> : null}
        <AiTag compact />
      </p>

      {findings.status === 'loading' ? <LoadingBlock height={90} /> : null}

      <KpiStrip cols={6}>
        <KpiTile
          label="Usable slots"
          value={usable ? usableText(usable.usablePercentage) : <NotAvailable />}
          meta={usable ? `${intText(usable.nUsable)} of ${intText(usable.nSlots)} planned` : undefined}
          spark={daily.length ? <Spark values={daily.map((item) => item.pct)} domain={[80, 100]} labels={daily.map((item) => `${dayText(item.date)} ${usableText(item.pct)}`)} highlight={worstDay ? daily.indexOf(worstDay) : undefined} /> : null}
          to="/trust"
          tip="Share of planned 10-minute snapshots that gave a usable photo. Bars: each day of the week."
        />
        <KpiTile
          label="Cameras by level"
          value={levels ? <>{levels.high}<span className="kpi-slash"> / </span>{levels.medium}<span className="kpi-slash"> / </span>{levels.low}</> : <NotAvailable />}
          meta="95%+ · 85–95% · under 85%"
          spark={levels ? <MiniStack height={12} parts={[{ key: 'h', value: levels.high, className: 'level-bg-high' }, { key: 'm', value: levels.medium, className: 'level-bg-medium' }, { key: 'l', value: levels.low, className: 'level-bg-low' }]} /> : null}
          to="/trust?view=cameras&level=low"
          ariaLabel="Cameras by usable level; open the cameras under 85%"
        />
        <KpiTile
          label="AI finds (day)"
          value={ratio ? `1 in ${ratio}` : ratioText === 'none' ? 'None' : <NotAvailable />}
          meta={day ? `motorcycles · people ${percentText(day.humanMotorcycleSharePercentage)} vs AI ${percentText(day.aiMotorcycleSharePercentage)}` : undefined}
          spark={day ? <MiniDumbbell people={day.humanMotorcycleSharePercentage} ai={day.aiMotorcycleSharePercentage} /> : null}
          to={validationPath('day')}
          flag={<AiTag compact />}
          tone="bad"
          sub={<span className="kpi-claim">{METRIC_CLAIM}</span>}
        />
        <KpiTile
          label="Detectors passing"
          value={verdict ? <>{verdict.detectorsPassing}<span className="kpi-slash"> of </span>{verdict.detectorsTested}</> : <NotAvailable />}
          meta="pre-set accuracy rule"
          spark={verdict ? <DotRow n={verdict.detectorsTested} filled={verdict.detectorsPassing} /> : null}
          to={validationPath()}
          tone={verdict && verdict.detectorsPassing === 0 ? 'bad' : undefined}
        />
        <KpiTile
          label="Crash-record coverage"
          value={coverage?.union500 ? fractionToPercent(coverage.union500.share) : <NotAvailable />}
          meta={coverage?.studyOnly500 ? `within 500 m · ours ${fractionToPercent(coverage.studyOnly500.share)}` : undefined}
          sub={cameraSetText(coverage?.nCamerasUnion, coverage?.nCamerasStudy) ?? undefined}
          spark={coverage?.union500 && coverage.studyOnly500 ? <MiniBars values={[{ value: coverage.union500.share * 100, className: 'mb-a' }, { value: coverage.studyOnly500.share * 100, className: 'mb-b' }]} /> : null}
          to="/trust"
          tip={`${intText(coverage?.nRecords ?? null)} crash records (MOT 2025–26). Counts, not risk.`}
        />
        <KpiTile
          label="Atlas actions"
          value={queues.length ? queues.map((queue, index) => <span key={queue.id}>{index > 0 ? <span className="kpi-slash"> / </span> : null}{queue.items.length}</span>) : atlas.status === 'loading' ? '…' : <NotAvailable />}
          meta="check · count by hand · data gap"
          spark={queues.length ? <MiniStack height={12} parts={queueParts} /> : null}
          to={atlas.status === 'ready' ? '/atlas' : undefined}
        />
      </KpiStrip>

      <div className="grid12">
        <Panel className="c-8" title="Usable share by day and hour, all cameras" sub="Darker = more slots usable; hatched = under half usable. Click a day for its cameras." to="/trust" toLabel="Open Trust">
          {quality.status === 'loading' ? <LoadingBlock height={220} label="Loading slot data…" /> : null}
          {grid.length ? <CityHeat grid={grid} /> : null}
          {runs.length ? (
            <p className="panel-foot">
              {runs.map((run) => `${dayText(run.date)} ${String(run.firstHour).padStart(2, '0')}–${String(run.lastHour + 1).padStart(2, '0')}h: ${usableText(run.pct)} usable`).join(' · ')} (under half of all planned slots)
            </p>
          ) : null}
        </Panel>

        <Panel className="c-4" title="Needs attention" sub="Most severe first">
          {attention.length === 0 ? <p className="all-clear">All clear: nothing flagged in this data.</p> : (
            <ul className="attention">
              {attention.map((item) => {
                const Icon = SEVERITY_ICON[item.severity]
                return (
                  <li key={item.key} className={`att att-${item.severity}`}>
                    <div className="att-head">
                      <Icon size={14} className="att-icon" aria-label={SEVERITY_TEXT[item.severity]} />
                      <Link to={item.to} className="att-title">{item.title}</Link>
                      <span className="att-count num">{intText(item.count)}</span>
                    </div>
                    <div className="att-chips">
                      {item.chips.slice(0, 4).map((chip) => <Link key={chip.label} to={chip.to} className="chip chip-link">{chip.label}</Link>)}
                      {item.chips.length > 4 ? <Link to={item.to} className="chip chip-more">+{item.chips.length - 4}</Link> : null}
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </Panel>

        <Panel className="c-5" title="People vs AI by time of day" sub="Motorcycle share of visible vehicles" to={validationPath()} toLabel="Open Validation" tools={<AiTag compact />}>
          <div className="mini-bands">
            {bands.map((band) => (
              <Link key={band.band} to={validationPath(band.band)} className="mini-band">
                <span className="mini-band-label">{BAND_LABELS[band.band]}</span>
                <BandTrack band={band} height={20} />
                <span className="mini-band-value num">{percentText(band.humanMotorcycleSharePercentage)} · {percentText(band.aiMotorcycleSharePercentage)}</span>
              </Link>
            ))}
          </div>
          <p className="panel-foot"><span className="legend-mark mark-people" aria-hidden="true" /> people · <span className="legend-mark mark-ai hollow" aria-hidden="true" /> AI</p>
          <MetricClaim />
        </Panel>

        <Panel className="c-3" title="Why slots failed" sub={quality.data ? `${intText(quality.data.planned - quality.data.totals.ok)} lost slots` : undefined} to="/trust" toLabel="Open Trust">
          {lost.length ? (
            <>
              <MiniStack height={14} parts={lost.map((item) => ({ key: item.status, value: item.n, className: `cat-${categoryOf(item.status)}`, label: `${item.status}: ${item.n}` }))} />
              <ul className="lost-legend">
                {lost.map((item) => (
                  <li key={item.status}><span className={`cat-swatch cat-${categoryOf(item.status)}`} aria-hidden="true" /><span>{item.status === 'blur' || item.status === 'corrupt' ? item.status : CATEGORY_SHORT[categoryOf(item.status)]}</span><span className="num">{intText(item.n)}</span></li>
                ))}
              </ul>
            </>
          ) : quality.status === 'loading' ? <LoadingBlock height={120} /> : <NotAvailable />}
        </Panel>

        <Panel className="c-4" title="Cameras by usable level" sub="Click a dot for its camera" to="/trust" toLabel="Open Trust">
          <MapView points={points} focusIds={[]} onSelect={(id) => window.location.assign(`#${cameraPath(cameras, id)}`)} ariaLabel={`Map of the ${cameras?.list.length ?? ""} cameras by usable level`} height={210} />
        </Panel>

        <Panel className="c-12" title="Data flow" sub="From the camera images and 7 outside datasets. Click a step." to="/pipeline" toLabel="Open the pipeline">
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
    </div>
  )
}

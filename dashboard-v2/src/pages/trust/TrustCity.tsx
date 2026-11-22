// Trust city level: header (question, one answer, KPI strip) + one list card (districts or cameras) with
// its own scroll. URL: ?view=districts|cameras&level=low|medium|high&day=YYYY-MM-DD&hour=6..21&sort=...
import { useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import { X } from 'lucide-react'
import { useAppData } from '../../AppData'
import type { CameraIndex } from '../../data/cameras'
import type { Resource } from '../../data/client'
import { cityWindow, dailyUsable, healthMatches, levelCounts, lostMetaText, lostStatusCounts, outageText, sharedOutage } from '../../data/derived'
import { useFindings } from '../../data/findings'
import { categoryOf, FIRST_HOUR, LAST_HOUR, type QualityIndex } from '../../data/quality'
import { dayText, intText, usableText, windowText } from '../../lib/format'
import { READINESS_LABELS, readinessLevel, type ReadinessLevel } from '../../lib/readiness'
import { atlasPath } from '../../routes'
import { KpiStrip, KpiTile, PageHeader, Panel } from '../../components/hub'
import { MiniStack, Spark } from '../../components/micro'
import { AbsentBlock, LoadingBlock, NotAvailable } from '../../components/ui'
import { CameraTable, DistrictTable, type DistrictRow } from './tables'

type View = 'districts' | 'cameras'

/** ?day= and ?hour= from a heatmap click: hour counts only with a day and inside 06–21. */
export interface SlotWindow { day: string | null; hour: number | null; hourEnd: number | null }

/** ?day= and ?hour= ("7" or "9-11") from a heatmap click: hours count only with a day and inside 06–21. */
export function readWindow(params: URLSearchParams): SlotWindow {
  const day = params.get('day')
  const match = /^(\d{1,2})(?:-(\d{1,2}))?$/.exec(params.get('hour') ?? '')
  const inRange = (value: number) => value >= FIRST_HOUR && value <= LAST_HOUR
  if (!day || !match) return { day, hour: null, hourEnd: null }
  const hour = Number(match[1])
  const hourEnd = match[2] != null ? Number(match[2]) : hour
  if (!inRange(hour) || !inRange(hourEnd) || hourEnd < hour) return { day, hour: null, hourEnd: null }
  return { day, hour, hourEnd }
}

function useCityParams() {
  const [params, setParams] = useSearchParams()
  const view: View = params.get('view') === 'cameras' || params.get('level') || params.get('day') ? 'cameras' : 'districts'
  const levelParam = params.get('level')
  const level = levelParam === 'low' || levelParam === 'medium' || levelParam === 'high' ? (levelParam as ReadinessLevel) : null
  const { day, hour, hourEnd } = readWindow(params)
  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params)
    Object.entries(patch).forEach(([key, value]) => (value == null ? next.delete(key) : next.set(key, value)))
    setParams(next, { replace: true })
  }
  return { view, level, day, hour, hourEnd, update }
}

export function TrustCityHeader({ cameras, quality }: { cameras: CameraIndex; quality: Resource<QualityIndex> }) {
  const findings = useFindings()
  const { level, day, hour, hourEnd, update } = useCityParams()
  // With ?day= (and ?hour=) every tile below follows that window; without it, the whole week.
  const win = useMemo(() => (day && quality.data ? cityWindow(quality.data, cameras.list.map((camera) => camera.cameraId), day, hour, hourEnd) : null), [cameras, quality.data, day, hour, hourEnd])
  const outage = useMemo(() => (day && quality.data ? sharedOutage(quality.data, day, hour ?? FIRST_HOUR, hourEnd ?? hour ?? LAST_HOUR) : null), [quality.data, day, hour, hourEnd])
  const usable = findings.data?.usable ?? null
  const weekLevels = levelCounts(cameras.list)
  const daily = useMemo(() => (quality.data ? dailyUsable(quality.data) : []), [quality.data])
  const clock = findings.data?.cameraHealth ? healthMatches(findings.data.cameraHealth, /clock off/i) : null
  const lost = win ? lostStatusCounts(win.counts) : quality.data ? lostStatusCounts(quality.data.totals) : []
  const scope = day ? windowText(day, hour, hourEnd) : null
  const winPct = win && win.planned ? (win.ok / win.planned) * 100 : null
  const dayIndex = day ? daily.findIndex((item) => item.date === day) : -1
  const hourWindow = hour != null
  return (
    <div className="fit-head">
      <PageHeader
        title="Are the photos usable?"
        answer={day && win
          ? `${scope}: ${win.planned ? `${intText(win.ok)} of ${intText(win.planned)} planned slots usable (${usableText(winPct)}).` : 'no planned slots in this data.'}${outage ? ` ${outageText(outage, false)}` : ''}`
          : usable ? `${usableText(usable.usablePercentage)} of ${intText(usable.nSlots)} planned slots gave a usable photo, across ${cameras.list.length} cameras.` : 'Usable share not available.'}
      />
      {day && !win ? (
        // Window open but slot data still loading: never show the week's numbers under the window's label.
        <KpiStrip cols={4}>
          {['Usable slots', hourWindow ? 'Cameras with any lost slot' : 'Cameras under 85%', 'Clock setting differs', 'Lost slots'].map((label) => <KpiTile key={label} label={label} value="…" sub={scope} />)}
        </KpiStrip>
      ) : (
      <KpiStrip cols={4}>
        {win ? (
          <KpiTile
            label="Usable slots"
            value={win.planned ? usableText(winPct) : <NotAvailable />}
            meta={`${intText(win.ok)} of ${intText(win.planned)}`}
            sub={scope}
            spark={daily.length ? <Spark values={daily.map((item) => item.pct)} domain={[80, 100]} labels={daily.map((item) => `${dayText(item.date)} ${usableText(item.pct)}`)} highlight={dayIndex >= 0 ? dayIndex : undefined} /> : null}
            tip="A slot is one planned 10-minute snapshot. Usable = a photo that passed the quality check. Bars: each day of the week, this day darker."
          />
        ) : (
          <KpiTile
            label="Usable slots"
            value={usable ? usableText(usable.usablePercentage) : <NotAvailable />}
            meta={usable ? `${intText(usable.nUsable)} of ${intText(usable.nSlots)}` : undefined}
            spark={daily.length ? <Spark values={daily.map((item) => item.pct)} domain={[80, 100]} labels={daily.map((item) => `${dayText(item.date)} ${usableText(item.pct)}`)} /> : null}
            tip="A slot is one planned 10-minute snapshot. Usable = a photo that passed the quality check. Bars: each day."
          />
        )}
        {win && hourWindow ? (
          <KpiTile
            label="Cameras with any lost slot"
            value={<>{win.anyLost}<span className="kpi-slash"> of {win.withSlots}</span></>}
            meta={`${win.allUsable} all usable · ${win.noneUsable} none usable`}
            sub={scope}
            spark={<MiniStack height={12} parts={[{ key: 'h', value: win.allUsable, className: 'level-bg-high' }, { key: 'm', value: win.anyLost - win.noneUsable, className: 'level-bg-medium' }, { key: 'l', value: win.noneUsable, className: 'level-bg-low' }]} />}
            tone={win.anyLost > 0 ? 'bad' : undefined}
            tip="Cameras with a planned slot in these hours. One hour holds only 6 slots, so these hours use all usable / some lost / none usable instead of the 95% and 85% levels."
          />
        ) : win ? (
          <KpiTile
            label="Cameras under 85%"
            value={<>{win.levels.low}<span className="kpi-slash"> of {win.withSlots}</span></>}
            meta={`${win.levels.high} at 95%+ · ${win.levels.medium} at 85–95%`}
            sub={scope}
            spark={<MiniStack height={12} parts={[{ key: 'h', value: win.levels.high, className: 'level-bg-high' }, { key: 'm', value: win.levels.medium, className: 'level-bg-medium' }, { key: 'l', value: win.levels.low, className: 'level-bg-low' }]} />}
            tone={win.levels.low > 0 ? 'bad' : undefined}
            tip="Each camera's usable share on this day only, among cameras with a planned slot that day."
          />
        ) : (
          <KpiTile
            label="Cameras under 85%"
            value={<>{weekLevels.low}<span className="kpi-slash"> of {cameras.list.length}</span></>}
            meta={`${weekLevels.high} at 95%+ · ${weekLevels.medium} at 85–95%`}
            spark={<MiniStack height={12} parts={[{ key: 'h', value: weekLevels.high, className: 'level-bg-high' }, { key: 'm', value: weekLevels.medium, className: 'level-bg-medium' }, { key: 'l', value: weekLevels.low, className: 'level-bg-low' }]} />}
            onClick={() => update(level === 'low' ? { level: null } : { view: 'cameras', level: 'low', day: null, hour: null })}
            active={level === 'low'}
            tone={weekLevels.low > 0 ? 'bad' : undefined}
            ariaLabel="Show only cameras under 85% usable"
          />
        )}
        <KpiTile
          label="Clock setting differs"
          value={clock ? <>{clock.length}<span className="kpi-slash"> cameras</span></> : findings.status === 'loading' ? '…' : <NotAvailable />}
          meta="file-name time is the reference"
          sub={day ? 'camera setting, whole week' : undefined}
          to={`${atlasPath('check_camera')}&reason=clock_setting`}
        />
        <KpiTile
          label="Lost slots"
          value={win ? intText(win.planned - win.ok) : quality.data ? intText(quality.data.planned - quality.data.totals.ok) : '…'}
          meta={quality.data ? lostMetaText(lost) : undefined}
          sub={scope ?? undefined}
          spark={lost.length ? <MiniStack height={12} parts={lost.map((item) => ({ key: item.status, value: item.n, className: `cat-${categoryOf(item.status)}` }))} /> : null}
          tip="Missing (no photo), frozen (unchanged image), blank, corrupt or blurred. A missing photo is not zero vehicles."
        />
      </KpiStrip>
      )}
    </div>
  )
}

export function TrustCityPane({ cameras, quality, onHoverDistrict, hoveredDistrict, onHoverCamera, hoveredCamera }: { cameras: CameraIndex; quality: Resource<QualityIndex>; onHoverDistrict: (district: string | null) => void; hoveredDistrict: string | null; onHoverCamera: (id: string | null) => void; hoveredCamera: string | null }) {
  const { view, level, day, hour, hourEnd, update } = useCityParams()
  const { meta } = useAppData()

  const districtRows: DistrictRow[] = useMemo(() => {
    if (!quality.data) return []
    return [...cameras.byDistrict].map(([district, list]) => {
      let planned = 0
      let ok = 0
      list.forEach((camera) => {
        const stats = quality.data.byCamera.get(camera.cameraId)
        planned += stats?.planned ?? 0
        ok += stats?.counts.ok ?? 0
      })
      const values = list.map((camera) => camera.usablePercentage)
      return { district, nCameras: list.length, planned, usable: ok, usablePercentage: planned > 0 ? (ok / planned) * 100 : null, cameraRange: [Math.min(...values), Math.max(...values)] as [number, number] }
    })
  }, [cameras, quality.data])

  const cameraRows = useMemo(() => cameras.list.filter((camera) => !level || readinessLevel(camera.usablePercentage) === level), [cameras, level])

  const dayValid = !day || (meta && day >= meta.dateStart && day <= meta.dateEnd)

  return (
    <Panel
      className="pane-card"
      title={view === 'districts' ? `Districts (${districtRows.length})` : `Cameras (${cameraRows.length})`}
      sub={view === 'districts' ? 'Usable share combined over each district’s planned slots. Click a header to sort, a row to open.' : day ? `Usable share on ${windowText(day, hour, hourEnd)} only. Click a header to sort, a row to open.` : 'Usable share over the week. Click a header to sort, a row to open.'}
      tools={(
        <>
          <div className="segmented" role="group" aria-label="List">
            <button type="button" aria-pressed={view === 'districts'} onClick={() => update({ view: null, level: null, day: null, hour: null })}>Districts</button>
            <button type="button" aria-pressed={view === 'cameras'} onClick={() => update({ view: 'cameras' })}>Cameras</button>
          </div>
        </>
      )}
    >
      {view === 'cameras' ? (
        <div className="filter-row" role="group" aria-label="Filter cameras by level">
          <button type="button" className="filter-chip" aria-pressed={!level} onClick={() => update({ level: null })}>All</button>
          {(['low', 'medium', 'high'] as ReadinessLevel[]).map((item) => (
            <button key={item} type="button" className="filter-chip" aria-pressed={level === item} onClick={() => update({ level: level === item ? null : item })}>
              <span className={`legend-dot level-bg-${item}`} aria-hidden="true" />{READINESS_LABELS[item].replace(' · check camera', '')}
            </button>
          ))}
          {day ? (
            <button type="button" className="clear-chip" onClick={() => update({ day: null, hour: null })} aria-label={`Clear filter ${windowText(day, hour, hourEnd)}`}>
              {windowText(day, hour, hourEnd)} <X size={12} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      ) : null}
      {quality.status === 'loading' ? <LoadingBlock height={300} label="Loading slot data…" /> : null}
      {quality.status === 'absent' ? <AbsentBlock what="Slot quality" /> : null}
      {!dayValid ? <p className="muted">{day} is outside this data week.</p> : null}
      {quality.data && dayValid ? (
        <div className="pane-scroll">
          {view === 'districts'
            ? <DistrictTable rows={districtRows} hovered={hoveredDistrict} onHover={onHoverDistrict} />
            : cameraRows.length ? <CameraTable cameras={cameraRows} quality={quality.data} hovered={hoveredCamera} onHover={onHoverCamera} showDistrict day={day} hour={hour} hourEnd={hourEnd} /> : <p className="muted">No cameras at this level.</p>}
        </div>
      ) : null}
    </Panel>
  )
}

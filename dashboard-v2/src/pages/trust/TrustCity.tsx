// Trust city level: header (question, one answer, KPI strip) + one list card (districts or cameras) with
// its own scroll. URL: ?view=districts|cameras&level=low|medium|high&day=YYYY-MM-DD&hour=6..21&sort=...
import { useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import { X } from 'lucide-react'
import { useAppData } from '../../AppData'
import type { CameraIndex } from '../../data/cameras'
import type { Resource } from '../../data/client'
import { cityWindow, dailyUsable, healthMatches, levelCounts, lostMetaText, lostStatusCounts, outageInHours, outageWindowText } from '../../data/derived'
import { useFindings } from '../../data/findings'
import { categoryOf, FIRST_HOUR, LAST_HOUR, type QualityIndex } from '../../data/quality'
import { dayText, intText, ppText, rangeText, usableText, windowText } from '../../lib/format'
import { RAIN_DEFINITION, RAIN_NOTE } from '../../lib/wording'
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

/** Level names for the scope line ("Under 85% (4 of 100 cameras)"); same cut-offs as the filter chips. */
const LEVEL_SCOPE: Record<ReadinessLevel, string> = { low: 'Under 85%', medium: '85–95%', high: '95%+' }

export function TrustCityHeader({ cameras, quality }: { cameras: CameraIndex; quality: Resource<QualityIndex> }) {
  const findings = useFindings()
  const { level, day, hour, hourEnd, update } = useCityParams()
  // The tiles follow what the list shows: the ?level= filter (week level) and/or the ?day=&hour= window.
  // Without either, the whole network over the whole week (findings.rq0, as before).
  const subset = useMemo(() => (level ? cameras.list.filter((camera) => readinessLevel(camera.usablePercentage) === level) : cameras.list), [cameras, level])
  const subsetIds = useMemo(() => subset.map((camera) => camera.cameraId), [subset])
  const filtered = Boolean(level || day)
  const win = useMemo(() => (filtered && quality.data ? cityWindow(quality.data, subsetIds, day, hour, hourEnd) : null), [filtered, quality.data, subsetIds, day, hour, hourEnd])
  const outage = useMemo(() => (day && quality.data ? outageInHours(quality.data, day, hour, hourEnd) : null), [quality.data, day, hour, hourEnd])
  const usable = findings.data?.usable ?? null
  const weekLevels = levelCounts(cameras.list)
  const daily = useMemo(() => (quality.data ? dailyUsable(quality.data, level ? subsetIds : undefined) : []), [quality.data, level, subsetIds])
  const allClock = findings.data?.cameraHealth ? healthMatches(findings.data.cameraHealth, /clock off/i) : null
  const clock = allClock && level ? allClock.filter((row) => subsetIds.includes(row.cameraId)) : allClock
  // "20 of 56" only for the whole network: under a ?level= filter the readable base of that subset is unknown.
  const clockBase = !level ? findings.data?.clockCheck ?? null : null
  const lost = win ? lostStatusCounts(win.counts) : quality.data ? lostStatusCounts(quality.data.totals) : []
  const scope = [
    level ? `${LEVEL_SCOPE[level]} (${subset.length} of ${cameras.list.length} cameras)` : null,
    day ? windowText(day, hour, hourEnd) : null,
  ].filter(Boolean).join(' · ') || null
  const winPct = win && win.planned ? (win.ok / win.planned) * 100 : null
  const dayIndex = day ? daily.findIndex((item) => item.date === day) : -1
  const hourWindow = day != null && hour != null
  // Photo quality in rain hours: a whole-week, whole-network number, so it is hidden when a day or hour window is open.
  const rainUsable = !day ? findings.data?.rainUsable ?? null : null
  const rainRange = rainUsable?.meanCi95 ?? null
  const rainClear = rainRange != null && (rainRange[0] > 0 || rainRange[1] < 0)
  const rainValue = rainUsable?.meanPercentagePoints != null && rainRange ? (rainClear ? ppText(rainUsable.meanPercentagePoints) : 'No clear change') : null
  // A loss that hit (almost) every camera at once, named on the camera tile too.
  const outageShort = outage ? `shared outage ${outage.from}–${outage.to} (${outage.nDark === outage.nCameras ? 'every camera' : `${outage.nDark} of ${outage.nCameras} cameras`})` : null
  const cameraSub = [scope, outageShort].filter(Boolean).join(' · ') || undefined
  const toggleLow = () => update(level === 'low' ? { level: null } : { view: 'cameras', level: 'low', day: null, hour: null })
  return (
    <div className="fit-head">
      <PageHeader
        title="Are the photos usable?"
        answer={filtered && win
          ? `${scope}: ${win.planned ? `${intText(win.ok)} of ${intText(win.planned)} planned slots usable (${usableText(winPct)}).` : 'no planned slots in this data.'}${outage ? ` ${outageWindowText(outage)}` : ''}`
          : usable ? `${usableText(usable.usablePercentage)} of ${intText(usable.nSlots)} planned slots gave a usable photo, across ${cameras.list.length} cameras.` : 'Usable share not available.'}
      />
      {filtered && !win ? (
        // Filter or window open but slot data still loading: never show the network week under its label.
        <KpiStrip cols={4}>
          {['Usable slots', hourWindow ? 'Cameras with any lost slot' : 'Cameras under 85%', 'Clock setting differs', 'Lost slots'].map((label) => <KpiTile key={label} label={label} value="…" sub={scope ?? undefined} />)}
        </KpiStrip>
      ) : (
      <KpiStrip cols={rainUsable ? 5 : 4}>
        {win ? (
          <KpiTile
            label="Usable slots"
            value={win.planned ? usableText(winPct) : <NotAvailable />}
            meta={`${intText(win.ok)} of ${intText(win.planned)}`}
            sub={scope ?? undefined}
            spark={daily.length ? <Spark values={daily.map((item) => item.pct)} domain={[level === 'low' ? 50 : 80, 100]} labels={daily.map((item) => `${dayText(item.date)} ${usableText(item.pct)}`)} highlight={dayIndex >= 0 ? dayIndex : undefined} /> : null}
            tip={`A slot is one planned 10-minute snapshot. Usable = a photo that passed the quality check. Bars: each day of the week${level ? ' for these cameras' : ''}${day ? ', this day darker' : ''}.`}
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
            sub={cameraSub}
            spark={<MiniStack height={12} parts={[{ key: 'h', value: win.allUsable, className: 'level-bg-high' }, { key: 'm', value: win.anyLost - win.noneUsable, className: 'level-bg-medium' }, { key: 'l', value: win.noneUsable, className: 'level-bg-low' }]} />}
            tone={win.anyLost > 0 ? 'bad' : undefined}
            tip={`Cameras with a planned slot in these hours. One hour holds only 6 slots, so these hours use all usable / some lost / none usable instead of the 95% and 85% levels.${outage ? ` ${outageWindowText(outage)}` : ''}`}
          />
        ) : win ? (
          <KpiTile
            label="Cameras under 85%"
            value={<>{win.levels.low}<span className="kpi-slash"> of {win.withSlots}</span></>}
            meta={`${win.levels.high} at 95%+ · ${win.levels.medium} at 85–95%`}
            sub={cameraSub}
            spark={<MiniStack height={12} parts={[{ key: 'h', value: win.levels.high, className: 'level-bg-high' }, { key: 'm', value: win.levels.medium, className: 'level-bg-medium' }, { key: 'l', value: win.levels.low, className: 'level-bg-low' }]} />}
            tone={win.levels.low > 0 ? 'bad' : undefined}
            onClick={day ? undefined : toggleLow}
            active={!day && level === 'low'}
            ariaLabel={day ? undefined : level === 'low' ? 'Show all cameras again' : 'Show only cameras under 85% usable'}
            tip={`${day ? "Each camera's usable share on this day only, among cameras with a planned slot that day." : "Each camera's usable share over the week."}${outage ? ` ${outageWindowText(outage)}` : ''}`}
          />
        ) : (
          <KpiTile
            label="Cameras under 85%"
            value={<>{weekLevels.low}<span className="kpi-slash"> of {cameras.list.length}</span></>}
            meta={`${weekLevels.high} at 95%+ · ${weekLevels.medium} at 85–95%`}
            spark={<MiniStack height={12} parts={[{ key: 'h', value: weekLevels.high, className: 'level-bg-high' }, { key: 'm', value: weekLevels.medium, className: 'level-bg-medium' }, { key: 'l', value: weekLevels.low, className: 'level-bg-low' }]} />}
            onClick={toggleLow}
            active={level === 'low'}
            tone={weekLevels.low > 0 ? 'bad' : undefined}
            ariaLabel="Show only cameras under 85% usable"
          />
        )}
        <KpiTile
          label="Clock setting differs"
          value={clockBase ? <>{clockBase.nOff}<span className="kpi-slash"> of {clockBase.nReadable}</span></> : clock ? <>{clock.length}<span className="kpi-slash"> {clock.length === 1 ? 'camera' : 'cameras'}</span></> : findings.status === 'loading' ? '…' : <NotAvailable />}
          meta={clockBase ? `readable clocks off > ${clockBase.thresholdSeconds / 60} min` : 'flagged · file-name time is the reference'}
          tip={clockBase ? `Of ${clockBase.nCameras} cameras, ${clockBase.nReadable} print a time we could read; ${clockBase.nNotReadable} give no usable clock reading. The ${clockBase.nOff} here print a time more than ${clockBase.thresholdSeconds / 60} minutes from the file-name time, which is the reference: a different printed time means the camera clock setting is wrong.` : undefined}
          sub={filtered ? [level ? LEVEL_SCOPE[level] : null, 'camera setting, whole week'].filter(Boolean).join(' · ') : undefined}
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
        {rainUsable ? (
          <KpiTile
            label="Usable photos in rain"
            value={rainValue ?? <NotAvailable />}
            meta="rain vs dry hours, same camera and hour"
            sub={`${rainUsable.nCameras != null ? `${rainUsable.nCameras} cameras` : 'cameras not available'} · whole week${level ? ', all cameras' : ''}`}
            tip={`Photo quality only, not AI output. Median change ${ppText(rainUsable.medianPercentagePoints) ?? 'not available'}; mean ${ppText(rainUsable.meanPercentagePoints) ?? 'not available'}${rainRange ? ` (95% range ${rangeText(rainRange, ' pp')})` : ''}. pp = percentage points. ${rainClear ? '' : 'The range includes 0, so no clear change. '}${RAIN_DEFINITION} ${RAIN_NOTE}`}
          />
        ) : null}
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

// Trust city level: header (question, one answer, KPI strip) + one list card (districts or cameras) with
// its own scroll. URL: ?view=districts|cameras&level=low|medium|high&day=YYYY-MM-DD&sort=...
import { useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import { X } from 'lucide-react'
import { useAppData } from '../../AppData'
import type { CameraIndex } from '../../data/cameras'
import type { Resource } from '../../data/client'
import { dailyUsable, healthMatches, levelCounts, lostStatusCounts } from '../../data/derived'
import { useFindings } from '../../data/findings'
import { categoryOf, type QualityIndex } from '../../data/quality'
import { dayText, intText, usableText } from '../../lib/format'
import { READINESS_LABELS, readinessLevel, type ReadinessLevel } from '../../lib/readiness'
import { atlasPath } from '../../routes'
import { KpiStrip, KpiTile, PageHeader, Panel } from '../../components/hub'
import { MiniStack, Spark } from '../../components/micro'
import { AbsentBlock, LoadingBlock, NotAvailable } from '../../components/ui'
import { CameraTable, DistrictTable, type DistrictRow } from './tables'

type View = 'districts' | 'cameras'

function useCityParams() {
  const [params, setParams] = useSearchParams()
  const view: View = params.get('view') === 'cameras' || params.get('level') || params.get('day') ? 'cameras' : 'districts'
  const levelParam = params.get('level')
  const level = levelParam === 'low' || levelParam === 'medium' || levelParam === 'high' ? (levelParam as ReadinessLevel) : null
  const day = params.get('day')
  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params)
    Object.entries(patch).forEach(([key, value]) => (value == null ? next.delete(key) : next.set(key, value)))
    setParams(next, { replace: true })
  }
  return { view, level, day, update }
}

export function TrustCityHeader({ cameras, quality }: { cameras: CameraIndex; quality: Resource<QualityIndex> }) {
  const findings = useFindings()
  const { level, update } = useCityParams()
  const usable = findings.data?.usable ?? null
  const levels = levelCounts(cameras.list)
  const daily = useMemo(() => (quality.data ? dailyUsable(quality.data) : []), [quality.data])
  const clock = findings.data?.cameraHealth ? healthMatches(findings.data.cameraHealth, /clock off/i) : null
  const lost = quality.data ? lostStatusCounts(quality.data.totals) : []
  return (
    <div className="fit-head">
      <PageHeader
        title="Are the photos usable?"
        answer={usable ? `${usableText(usable.usablePercentage)} of ${intText(usable.nSlots)} planned slots gave a usable photo, across ${cameras.list.length} cameras.` : 'Usable share not available.'}
      />
      <KpiStrip cols={4}>
        <KpiTile
          label="Usable slots"
          value={usable ? usableText(usable.usablePercentage) : <NotAvailable />}
          meta={usable ? `${intText(usable.nUsable)} of ${intText(usable.nSlots)}` : undefined}
          spark={daily.length ? <Spark values={daily.map((item) => item.pct)} domain={[80, 100]} labels={daily.map((item) => `${dayText(item.date)} ${usableText(item.pct)}`)} /> : null}
          tip="A slot is one planned 10-minute snapshot. Usable = a photo that passed the quality check. Bars: each day."
        />
        <KpiTile
          label="Cameras under 85%"
          value={<>{levels.low}<span className="kpi-slash"> of {cameras.list.length}</span></>}
          meta={`${levels.high} at 95%+ · ${levels.medium} at 85–95%`}
          spark={<MiniStack height={12} parts={[{ key: 'h', value: levels.high, className: 'level-bg-high' }, { key: 'm', value: levels.medium, className: 'level-bg-medium' }, { key: 'l', value: levels.low, className: 'level-bg-low' }]} />}
          onClick={() => update(level === 'low' ? { level: null } : { view: 'cameras', level: 'low', day: null })}
          active={level === 'low'}
          tone={levels.low > 0 ? 'bad' : undefined}
          ariaLabel="Show only cameras under 85% usable"
        />
        <KpiTile
          label="Clock setting differs"
          value={clock ? <>{clock.length}<span className="kpi-slash"> cameras</span></> : findings.status === 'loading' ? '…' : <NotAvailable />}
          meta="file-name time is the reference"
          to={atlasPath('check_camera')}
        />
        <KpiTile
          label="Lost slots"
          value={quality.data ? intText(quality.data.planned - quality.data.totals.ok) : '…'}
          meta={lost.length ? lost.slice(0, 3).map((item) => `${item.n} ${item.status}`).join(' · ') : undefined}
          spark={lost.length ? <MiniStack height={12} parts={lost.map((item) => ({ key: item.status, value: item.n, className: `cat-${categoryOf(item.status)}` }))} /> : null}
          tip="Missing (no photo), frozen (unchanged image), blank, corrupt or blurred. A missing photo is not zero vehicles."
        />
      </KpiStrip>
    </div>
  )
}

export function TrustCityPane({ cameras, quality, onHoverDistrict, hoveredDistrict, onHoverCamera, hoveredCamera }: { cameras: CameraIndex; quality: Resource<QualityIndex>; onHoverDistrict: (district: string | null) => void; hoveredDistrict: string | null; onHoverCamera: (id: string | null) => void; hoveredCamera: string | null }) {
  const { view, level, day, update } = useCityParams()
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
      sub={view === 'districts' ? 'Usable share combined over each district’s planned slots. Click a header to sort, a row to open.' : day ? `Usable share on ${dayText(day, true)}. Click a header to sort, a row to open.` : 'Usable share over the week. Click a header to sort, a row to open.'}
      tools={(
        <>
          <div className="segmented" role="group" aria-label="List">
            <button type="button" aria-pressed={view === 'districts'} onClick={() => update({ view: null, level: null, day: null })}>Districts</button>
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
            <button type="button" className="clear-chip" onClick={() => update({ day: null })} aria-label="Clear day filter">
              {dayText(day)} <X size={12} aria-hidden="true" />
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
            : cameraRows.length ? <CameraTable cameras={cameraRows} quality={quality.data} hovered={hoveredCamera} onHover={onHoverCamera} showDistrict day={day} /> : <p className="muted">No cameras at this level.</p>}
        </div>
      ) : null}
    </Panel>
  )
}

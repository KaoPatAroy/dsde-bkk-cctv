import { Link } from 'react-router-dom'
import { useZoomFromOrigin } from '../../lib/drillZoom'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { Camera } from '../../data/cameras'
import type { Resource } from '../../data/client'
import { useCameraFrames } from '../../data/exploratory'
import { lostStatusCounts, windowStats } from '../../data/derived'
import { categoryOf, type QualityIndex, type Slot, type SlotCategory } from '../../data/quality'
import { dayText, hourText, usableText, windowText } from '../../lib/format'
import { CLOCK_NOTE, MISSING_NOTE } from '../../lib/wording'
import { cameraLabel, trustPath } from '../../routes'
import { CATEGORY_LABELS, CategoryLegend, SlotStrip } from '../../components/quality'
import { PhotoStrip } from '../../components/PhotoStrip'
import { InfoTip, KpiStrip, KpiTile, PageHeader, Panel } from '../../components/hub'
import { MiniStack } from '../../components/micro'
import { AbsentBlock, AiTag, LoadingBlock } from '../../components/ui'
import { NotFoundPage } from '../NotFoundPage'

interface LostRun {
  first: string
  last: string
  category: SlotCategory
  n: number
}

/** Consecutive planned slots with the same lost status → one run (gaps with no planned slot are skipped). */
function lostSlotRuns(slots: Array<Slot | null>): LostRun[] {
  const runs: LostRun[] = []
  let current: LostRun | null = null
  for (const slot of slots) {
    if (!slot) continue
    const category = categoryOf(slot.status)
    const time = slot.ts.slice(11, 16)
    if (category === 'ok') { current = null; continue }
    if (current && current.category === category) {
      current.last = time
      current.n += 1
    } else {
      current = { first: time, last: time, category, n: 1 }
      runs.push(current)
    }
  }
  return runs
}

function useDay(camera: Camera, date: string, quality: Resource<QualityIndex>) {
  const index = quality.data
  const valid = Boolean(index && index.dates.includes(date))
  const day = index?.byCamera.get(camera.cameraId)?.days.get(date)
  const position = index ? index.dates.indexOf(date) : -1
  return { index, valid, day, previous: index?.dates[position - 1], next: index?.dates[position + 1] }
}

export function TrustDayHeader({ camera, date, quality, hour = null, hourEnd = null }: { camera: Camera; date: string; quality: Resource<QualityIndex>; hour?: number | null; hourEnd?: number | null }) {
  const { valid, day, previous, next } = useDay(camera, date, quality)
  // Opened from an hour (?hour=): the answer leads with that hour, then the whole day.
  const opened = hour != null && day ? windowStats(quality.data?.byCamera.get(camera.cameraId), date, hour, hourEnd) : null
  const hourLabel = hour != null ? `${hourText(hour)}–${hourText((hourEnd ?? hour) + 1)}` : ''
  const dayAnswer = day ? `${day.counts.ok} of ${day.planned} planned slots usable (${usableText((day.counts.ok / day.planned) * 100)})` : ''
  const district = camera.district ?? 'District not available'
  const runs = day ? lostSlotRuns(day.slots) : []
  const longest = runs.reduce<LostRun | null>((best, run) => (!best || run.n > best.n ? run : best), null)
  const lost = day ? lostStatusCounts(day.counts) : []
  return (
    <div className="fit-head">
      <PageHeader
        title={<><span className="cam-id-lg">{cameraLabel(camera.cameraId)}</span> <span className="day-title">{dayText(date, true)}{hour != null ? ` · ${hourLabel}` : ''}</span></>}
        answer={quality.status === 'loading' ? ' ' : !valid ? 'Outside this data week.' : day
          ? opened ? `${hourLabel}: ${opened.planned ? `${opened.ok} of ${opened.planned} slots usable` : 'no planned slot'} · whole day ${dayAnswer}.` : `${dayAnswer}.`
          : 'No planned slots for this camera on this day: not available.'}
        aside={(
          <div className="day-nav">
            <AiTag />
            {previous ? <Link className="button-ghost" to={trustPath(district, camera.cameraId, previous)}><ChevronLeft size={16} aria-hidden="true" />{dayText(previous)}</Link> : <span className="button-ghost is-disabled"><ChevronLeft size={16} aria-hidden="true" />First day</span>}
            {next ? <Link className="button-ghost" to={trustPath(district, camera.cameraId, next)}>{dayText(next)}<ChevronRight size={16} aria-hidden="true" /></Link> : <span className="button-ghost is-disabled">Last day<ChevronRight size={16} aria-hidden="true" /></span>}
          </div>
        )}
      />
      {day ? (
        <KpiStrip cols={3}>
          <KpiTile label="Usable slots" value={usableText((day.counts.ok / day.planned) * 100)} meta={`${day.counts.ok} of ${day.planned}`} sub={hour != null ? 'whole day' : undefined} />
          <KpiTile
            label="Lost slots"
            value={day.planned - day.counts.ok}
            meta={lost.map((item) => `${item.n} ${item.status}`).join(' · ') || 'none'}
            spark={lost.length ? <MiniStack height={12} parts={lost.map((item) => ({ key: item.status, value: item.n, className: `cat-${categoryOf(item.status)}` }))} /> : null}
            sub={hour != null ? 'whole day' : undefined}
            tip={MISSING_NOTE}
          />
          <KpiTile label="Longest lost run (this day)" value={longest ? `${longest.n} slot${longest.n === 1 ? '' : 's'}` : 'None'} meta={longest ? `${longest.first}${longest.last !== longest.first ? `–${longest.last}` : ''} · ${CATEGORY_LABELS[longest.category]}` : undefined} />
        </KpiStrip>
      ) : null}
    </div>
  )
}

export function TrustDayPane({ camera, date, quality, hour = null, hourEnd = null }: { camera: Camera; date: string; quality: Resource<QualityIndex>; hour?: number | null; hourEnd?: number | null }) {
  const frames = useCameraFrames()
  const { index, valid, day } = useDay(camera, date, quality)
  // Opened from the camera heatmap: the page opens out of the clicked day row; a clicked cell then flies to its hour.
  useZoomFromOrigin('.fit-page', hour != null ? '.slot-hour.is-highlight' : '.slot-strip', Boolean(day))
  if (quality.status === 'loading') return <LoadingBlock height={360} label="Loading slot data…" />
  if (quality.status === 'absent') return <AbsentBlock what="Slot quality" />
  if (!valid || !index) return <NotFoundPage message={`${date} is outside this data week.`} />
  const runs = day ? lostSlotRuns(day.slots) : []
  const dayFrames = (frames.data?.get(camera.cameraId) ?? []).filter((frame) => frame.date === date)
  return (
    <div className="pane-scroll pane-stack">
      {day ? (
        <Panel title="10-minute slots" sub={hour != null ? `One block per planned slot, 06:00–21:59. Outlined: ${windowText(date, hour, hourEnd).split(', ')[1]}, the hour you opened; other hours are dimmed.` : 'One block per planned slot, 06:00–21:59. Arrow keys or hover for status and file-name time.'}>
          <SlotStrip day={day} highlight={hour != null ? [hour, hourEnd ?? hour] : undefined} />
          <CategoryLegend />
        </Panel>
      ) : null}
      <div className="grid12">
        <Panel className={dayFrames.length ? 'c-4' : 'c-12'} title="Lost slot times (file-name time)" sub="Times are the file-name time of the first and last photo in each run; the strip above names the 10-minute slot and its file-name time. Back-to-back slots with the same status are grouped." tools={<InfoTip text={CLOCK_NOTE} label="About times" />}>
          {runs.length === 0 ? <p className="muted">No lost slots.</p> : (
            <ul className="slot-times">
              {runs.map((run) => (
                <li key={run.first}>
                  <span className={`cat-swatch cat-${run.category}`} aria-hidden="true" />
                  <span className="num">{run.first}{run.last !== run.first ? `–${run.last}` : ''}</span>
                  <span>{CATEGORY_LABELS[run.category]}{run.n > 1 ? ` · ${run.n} slots` : ''}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        {dayFrames.length > 0 ? (
          <Panel className="c-8" title={`Hourly photos, ${dayText(date)}`} sub="The usable frame closest to half past each hour, with the AI's boxes drawn.">
            <PhotoStrip key={hour ?? 'none'} frames={dayFrames} initialHour={hour ?? undefined} />
          </Panel>
        ) : null}
      </div>
    </div>
  )
}

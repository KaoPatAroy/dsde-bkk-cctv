import { Link } from 'react-router-dom'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { Camera } from '../../data/cameras'
import type { Resource } from '../../data/client'
import { useCameraFrames } from '../../data/exploratory'
import { categoryOf, type QualityIndex, type Slot, type SlotCategory } from '../../data/quality'
import { dayText, intText, usableText } from '../../lib/format'
import { CLOCK_NOTE, MISSING_NOTE } from '../../lib/wording'
import { cameraLabel, trustPath } from '../../routes'
import { CATEGORY_LABELS, CategoryLegend, LossList, SlotStrip } from '../../components/quality'
import { PhotoStrip } from '../../components/PhotoStrip'
import { AbsentBlock, Card, CardHeader, LoadingBlock, Note, PageTitle } from '../../components/ui'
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

export function TrustDay({ camera, date, quality }: { camera: Camera; date: string; quality: Resource<QualityIndex> }) {
  const frames = useCameraFrames()
  if (quality.status === 'loading') return <LoadingBlock height={360} label="Loading slot data…" />
  if (quality.status === 'absent') return <AbsentBlock what="Slot quality" />
  const index = quality.data
  if (!index.dates.includes(date)) return <NotFoundPage message={`${date} is outside this data week (${index.dates[0]} to ${index.dates[index.dates.length - 1]}).`} />

  const district = camera.district ?? 'District not available'
  const day = index.byCamera.get(camera.cameraId)?.days.get(date)
  const position = index.dates.indexOf(date)
  const previous = index.dates[position - 1]
  const next = index.dates[position + 1]
  const lostRuns = day ? lostSlotRuns(day.slots) : []
  const dayFrames = (frames.data?.get(camera.cameraId) ?? []).filter((frame) => frame.date === date)

  return (
    <div className="stack">
      <PageTitle
        title={<><span className="cam-id-lg">{cameraLabel(camera.cameraId)}</span> <span className="day-title">{dayText(date, true)}</span></>}
        sentence={day
          ? `${day.counts.ok} of ${day.planned} planned slots usable (${usableText((day.counts.ok / day.planned) * 100)}); ${day.planned - day.counts.ok} lost.`
          : 'No planned slots for this camera on this day: not available.'}
        aside={(
          <div className="day-nav">
            {previous ? <Link className="button-ghost" to={trustPath(district, camera.cameraId, previous)}><ChevronLeft size={16} aria-hidden="true" />{dayText(previous)}</Link> : <span className="button-ghost is-disabled"><ChevronLeft size={16} aria-hidden="true" />First day</span>}
            {next ? <Link className="button-ghost" to={trustPath(district, camera.cameraId, next)}>{dayText(next)}<ChevronRight size={16} aria-hidden="true" /></Link> : <span className="button-ghost is-disabled">Last day<ChevronRight size={16} aria-hidden="true" /></span>}
          </div>
        )}
      />

      {day ? (
        <Card>
          <CardHeader title="10-minute slots" sub="One block per planned slot, 06:00–21:59. Hover a block for its status and file-name time." />
          <SlotStrip day={day} />
          <CategoryLegend />
          <Note>{MISSING_NOTE}</Note>
        </Card>
      ) : null}

      {day ? (
        <div className="grid-1-1">
          <Card>
            <CardHeader title="Lost slots this day" sub={`${intText(day.planned - day.counts.ok)} of ${intText(day.planned)}`} />
            <LossList counts={day.counts} planned={day.planned} />
          </Card>
          <Card>
            <CardHeader title="Lost slot times" sub="File-name times; back-to-back slots with the same status are grouped." />
            {lostRuns.length === 0 ? <p className="muted">No lost slots.</p> : (
              <ul className="slot-times">
                {lostRuns.map((run) => (
                  <li key={run.first}>
                    <span className={`cat-swatch cat-${run.category}`} aria-hidden="true" />
                    <span className="num">{run.first}{run.last !== run.first ? `–${run.last}` : ''}</span>
                    <span>{CATEGORY_LABELS[run.category]}{run.n > 1 ? ` · ${run.n} slots` : ''}</span>
                  </li>
                ))}
              </ul>
            )}
            <Note>{CLOCK_NOTE}</Note>
          </Card>
        </div>
      ) : null}

      {dayFrames.length > 0 ? (
        <Card>
          <CardHeader title={`Hourly photos, ${dayText(date)}`} sub="The usable frame closest to half past each hour, with the AI's boxes drawn." />
          <PhotoStrip frames={dayFrames} />
        </Card>
      ) : null}
    </div>
  )
}

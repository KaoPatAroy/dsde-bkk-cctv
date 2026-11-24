import { useCallback, useEffect, useMemo } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useZoomFromOrigin } from '../../lib/drillZoom'
import { ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react'
import type { Camera } from '../../data/cameras'
import type { Resource } from '../../data/client'
import { useCameraFrames } from '../../data/exploratory'
import { lostStatusCounts, outageWindowText, sharedOutageWindow, windowStats } from '../../data/derived'
import { categoryOf, type QualityIndex, type Slot, type SlotCategory } from '../../data/quality'
import { dayText, hourParam, hourText, usableText, windowText } from '../../lib/format'
import { CLOCK_NOTE, MISSING_NOTE } from '../../lib/wording'
import { cameraLabel, trustPath } from '../../routes'
import { CATEGORY_LABELS, CategoryLegend, SlotStrip } from '../../components/quality'
import { hourLostNotes, PhotoStrip } from '../../components/PhotoStrip'
import { useCameraFacts, useShownIssue } from './TrustCamera'
import { cameraIssues, dayDots, dayEvidence, DOT_ORDER, hasDayMarks, hourDots, issueSlot } from '../../data/cameraIssues'
import { IssueLegend, IssueMarkLegend, IssueMarkNote, issueLabel, revealMarks } from '../../components/CameraIssues'
import type { SlotMark } from '../../components/quality'
import { RainLine } from '../../components/RainLine'
import { SnapshotViewer } from '../../components/SnapshotViewer'
import { useSnapshotDay, type SnapDay } from '../../data/snapshots'
import { HOURS, SLOTS_PER_HOUR } from '../../data/quality'
import type { DayQuality } from '../../data/quality'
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

/**
 * Default photo: a usable slot (status ok). In the opened hour the one closest to half past; without an hour,
 * the usable slot nearest midday. Falls back to any frame (an opened lost hour shows its own photo), then any slot.
 */
function defaultSlot(day: DayQuality, snap: SnapDay | null, hour: number | null): number | null {
  const hasPhoto = (index: number) => {
    const slot = day.slots[index]
    if (!slot) return false
    return snap ? snap.byTs.get(slot.ts)?.frame != null : slot.status === 'ok'
  }
  const usable = (index: number) => day.slots[index]?.status === 'ok' && hasPhoto(index)
  const inHour = (h: number, test: (index: number) => boolean) => {
    const start = (h - HOURS[0]) * SLOTS_PER_HOUR
    return [3, 2, 4, 1, 5, 0].map((offset) => start + offset).find(test) ?? null
  }
  if (hour != null) {
    const own = inHour(hour, usable) ?? inHour(hour, hasPhoto)
    if (own != null) return own
  }
  const byMidday = [...HOURS].sort((a, b) => Math.abs(a - 12) - Math.abs(b - 12) || a - b)
  for (const h of byMidday) {
    const found = inHour(h, usable)
    if (found != null) return found
  }
  const any = day.slots.findIndex((_, index) => hasPhoto(index))
  return any >= 0 ? any : day.slots.findIndex(Boolean)
}

/** URL key in local file-name time, e.g. 1305. */
function slotParam(slot: Slot): string {
  return slot.ts.slice(11, 16).replace(':', '')
}

function slotInHour(index: number, hour: number, hourEnd: number | null): boolean {
  const h = HOURS[0] + Math.floor(index / SLOTS_PER_HOUR)
  return h >= hour && h <= (hourEnd ?? hour)
}

/**
 * The slot the URL asks for (?slot=HHMM). A value that is not a planned slot of this day, or lies outside the
 * opened hour, snaps to the nearest planned slot in that hour (else of the day); `bad` tells the page to rewrite
 * the URL to the slot it really shows.
 */
function resolveSlotParam(day: DayQuality, raw: string | null, hour: number | null, hourEnd: number | null): { index: number | null; bad: boolean } {
  if (raw == null) return { index: null, bad: false }
  const inRange = (index: number) => {
    if (hour == null) return true
    const h = HOURS[0] + Math.floor(index / SLOTS_PER_HOUR)
    return h >= hour && h <= (hourEnd ?? hour)
  }
  const exact = day.slots.findIndex((slot) => slot && slotParam(slot) === raw)
  if (exact >= 0 && inRange(exact)) return { index: exact, bad: false }
  const asked = /^\d{4}$/.test(raw) ? Number(raw.slice(0, 2)) * 60 + Number(raw.slice(2)) : null
  const minutes = (slot: Slot) => Number(slot.ts.slice(11, 13)) * 60 + Number(slot.ts.slice(14, 16))
  let best: number | null = null
  let bestGap = Infinity
  for (let index = 0; index < day.slots.length; index += 1) {
    const slot = day.slots[index]
    if (!slot || !inRange(index)) continue
    const gap = asked == null ? index : Math.abs(minutes(slot) - asked)
    if (gap < bestGap) { best = index; bestGap = gap }
  }
  return { index: best, bad: true }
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
  const [params] = useSearchParams()
  const keep = params.get('issue') ? `?issue=${params.get('issue')}` : ''
  const runs = day ? lostSlotRuns(day.slots) : []
  const longest = runs.reduce<LostRun | null>((best, run) => (!best || run.n > best.n ? run : best), null)
  const lost = day ? lostStatusCounts(day.counts) : []
  return (
    <div className={`fit-head is-day${opened ? ' is-hour' : ''}`}>
      <PageHeader
        title={<><span className="cam-id-lg">{cameraLabel(camera.cameraId)}</span> <span className="day-title">{dayText(date, true)}{hour != null ? <> · <span className="nowrap">{hourLabel}</span></> : null}</span></>}
        answer={quality.status === 'loading' ? ' ' : !valid ? 'Outside this data week.' : day
          ? opened ? <><strong className="answer-lead">{opened.planned ? `${opened.ok} of ${opened.planned} slots usable` : 'No planned slot'} in this hour</strong><span className="answer-rest"> · whole day {dayAnswer}.</span></> : `${dayAnswer}.`
          : 'No planned slots for this camera on this day: not available.'}
        aside={(
          <div className="day-nav">
            <AiTag />
            {previous ? <Link className="button-ghost" to={trustPath(district, camera.cameraId, previous) + keep}><ChevronLeft size={16} aria-hidden="true" />{dayText(previous)}</Link> : <span className="button-ghost is-disabled"><ChevronLeft size={16} aria-hidden="true" />First day</span>}
            {next ? <Link className="button-ghost" to={trustPath(district, camera.cameraId, next) + keep}>{dayText(next)}<ChevronRight size={16} aria-hidden="true" /></Link> : <span className="button-ghost is-disabled">Last day<ChevronRight size={16} aria-hidden="true" /></span>}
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
  const snap = useSnapshotDay(camera.cameraId, date)
  const { clock, atlasHits } = useCameraFacts(camera)
  const { index, valid, day } = useDay(camera, date, quality)
  const issues = useMemo(() => cameraIssues(camera.cameraId, atlasHits, quality.data ?? null), [camera.cameraId, atlasHits, quality.data])
  const [shown, setShown] = useShownIssue(issues)
  const [params, setParams] = useSearchParams()
  const onSelect = useCallback((slotIndex: number, issue?: string) => {
    const slot = day?.slots[slotIndex]
    if (!slot) return
    setParams((current) => {
      const next = new URLSearchParams(current)
      next.set('slot', slotParam(slot))
      if (issue) next.set('issue', issue)
      // Stepping or picking a slot in another hour moves the opened hour with it, so the URL never names a photo outside its hour.
      if (hour != null) {
        const slotHour = HOURS[0] + Math.floor(slotIndex / SLOTS_PER_HOUR)
        if (slotHour < hour || slotHour > (hourEnd ?? hour)) next.set('hour', hourParam(slotHour))
      }
      return next
    }, { replace: true })
  }, [day, hour, hourEnd, setParams])
  // A ?slot= that is not a planned slot (or lies outside the opened hour) snaps to the nearest slot in that
  // hour, and the URL is rewritten to the slot that is shown.
  const slotRaw = params.get('slot')
  const resolved = useMemo(() => (day ? resolveSlotParam(day, slotRaw, hour, hourEnd) : { index: null, bad: false }), [day, slotRaw, hour, hourEnd])
  useEffect(() => {
    if (!resolved.bad) return
    const slot = resolved.index != null ? day?.slots[resolved.index] : null
    setParams((current) => {
      const next = new URLSearchParams(current)
      if (slot) next.set('slot', slotParam(slot))
      else next.delete('slot')
      return next
    }, { replace: true })
  }, [resolved, day, setParams])
  // A network-wide outage this day (every camera dark at once) is named, so its "Missing" slots are not read as this camera's fault.
  const outage = useMemo(() => (quality.data && day ? sharedOutageWindow(quality.data, date) : null), [quality.data, day, date])
  // Opened from the camera heatmap: the clicked day row expands into this day's 10-minute strip.
  useZoomFromOrigin('.fit-page', '.slot-strip', Boolean(day))
  if (quality.status === 'loading') return <LoadingBlock height={360} label="Loading slot data…" />
  if (quality.status === 'absent') return <AbsentBlock what="Slot quality" />
  if (!valid || !index) return <NotFoundPage message={`${date} is outside this data week.`} />
  const runs = day ? lostSlotRuns(day.slots) : []
  const dayFrames = (frames.data?.get(camera.cameraId) ?? []).filter((frame) => frame.date === date)
  const snapDay = snap.status === 'ready' ? snap.data : null
  const shownForSlot = issues.find((issue) => issue.code === shown) ?? null
  const issueStart = shownForSlot && day ? issueSlot(shownForSlot, date, hour != null ? [hour, hourEnd ?? hour] : null) : null
  const picked = resolved.index ?? -1
  const selected = day ? (picked >= 0 ? picked : issueStart ?? defaultSlot(day, snapDay, hour)) : null
  const photosPanel = Boolean(snapDay) || snap.status === 'loading' || dayFrames.length > 0
  const district = camera.district ?? 'District not available'
  const shownIssue = issues.find((issue) => issue.code === shown) ?? null
  const mark: SlotMark | null = shownIssue && hasDayMarks(shownIssue, date)
    ? { cells: shownIssue.slots.get(date) ?? new Set(), strong: shownIssue.strongSlots.get(date) ?? new Set(), columns: shownIssue.columns, label: issueLabel(shownIssue) }
    : null
  const shownElsewhere = shownIssue && !mark ? shownIssue : null
  const dots = dayDots(issues, date)
  const clockIssue = issues.some((issue) => issue.code === 'clock_setting')
  const schedule = 'Planned window 06:00–20:59, with a final 21:00 slot on some camera-days.'
  // The photo names every issue on its slot, frozen included (the strip leaves frozen to its pattern).
  const selectedIssues = selected != null ? [...DOT_ORDER.filter((code) => issues.some((issue) => issue.code === code && issue.slots.get(date)?.has(selected))), ...(clockIssue ? ['clock_setting'] : [])] : []
  // Photos ready: the cards (head, strip, photo) share the viewport height with no scroll at >= 1100 px.
  const fit = Boolean(snapDay && day)
  const shownTs = selected != null ? day?.slots[selected]?.ts : undefined
  const rainLine = shownTs ? <RainLine camera={camera} date={date} hour={Number(shownTs.slice(11, 13))} /> : null
  const lostTimes = (
    <div className="lost-times">
      <h3 className="lost-times-title">Lost slot times (file-name time)</h3>
      <div className="lost-times-body">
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
        <p className="muted">Times are the file-name time of the first and last photo in each run; the strip names the 10-minute slot and its file-name time. Back-to-back slots with the same status are grouped.</p>
      </div>
    </div>
  )
  return (
    <div className={`pane-scroll pane-stack${fit ? ' is-hourfit' : ''}`}>
      {day ? (
        <Panel id="day-strip" className={fit ? 'is-tight' : ''} title="10-minute slots" sub={<span id="day-slot-description">{schedule} {hour != null ? `Blue box: ${windowText(date, hour, hourEnd).split(', ')[1]}, the hour you opened${mark ? '' : '; other hours are dimmed'}.` : snapDay ? 'Use the slot strip to pick a photo and read its status and file-name time.' : 'Arrow keys or hover for status and file-name time.'}{outage ? <> <strong className="outage-note">{outageWindowText(outage)}</strong></> : null}</span>}>
          {hour != null && selected != null && !slotInHour(selected, hour, hourEnd) ? (
            <div className="issue-mark-note is-elsewhere" role="status">
              <span className="issue-mark-text">No photo in {hourText(hour)}–{hourText((hourEnd ?? hour) + 1)} on this day, so the photo shown is from {day.slots[selected]?.ts.slice(11, 16)}. Not available, not zero vehicles.</span>
            </div>
          ) : null}
          {shownIssue && mark ? <IssueMarkNote issue={shownIssue} text={dayEvidence(shownIssue, date, (index) => day.slots[index]?.ts)} onClear={() => setShown(null)} /> : null}
          {shownElsewhere ? (
            <div className="issue-mark-note is-elsewhere" role="status">
              <span className="issue-mark-text">{issueLabel(shownElsewhere)}: {dayEvidence(shownElsewhere, date)}</span>
              {shownElsewhere.topDate && shownElsewhere.topDate !== date ? <Link className="explore-link" to={`${trustPath(district, camera.cameraId, shownElsewhere.topDate)}?issue=${shownElsewhere.code}`}>Open {dayText(shownElsewhere.topDate)} <ArrowRight size={14} aria-hidden="true" /></Link> : null}
              <button type="button" className="button-ghost issue-mark-clear" onClick={() => setShown(null)}>Hide</button>
            </div>
          ) : null}
          <SlotStrip day={day} mark={mark} dots={dots} spans={clockIssue ? ['clock_setting'] : []} highlight={hour != null ? [hour, hourEnd ?? hour] : undefined} selected={snapDay ? selected : null} onSelect={snapDay ? onSelect : undefined} />
          <div className={fit ? 'legend-row' : 'legend-flat'}>
          <CategoryLegend />
          <IssueLegend
            issues={issues}
            scope={{ kind: 'day', date, slotTs: (index) => day.slots[index]?.ts }}
            shown={mark ? shown : null}
            onShow={setShown}
            action={(issue) => {
              const slot = issueSlot(issue, date)
              if (slot != null && snapDay) return <button type="button" className="explore-link button-link" onClick={() => { onSelect(slot, issue.code); revealMarks('day-photos') }}>See its photo below <ArrowRight size={14} aria-hidden="true" /></button>
              if (!hasDayMarks(issue, date) && issue.topDate && issue.topDate !== date) return <Link className="explore-link" to={`${trustPath(district, camera.cameraId, issue.topDate)}?issue=${issue.code}`}>Open {dayText(issue.topDate)} <ArrowRight size={14} aria-hidden="true" /></Link>
              return null
            }}
          />
          </div>
          {mark ? <IssueMarkLegend unit="slot" strong={mark.strong.size > 0} columns={mark.columns.length > 0} /> : null}
        </Panel>
      ) : null}
      {fit && snapDay && day ? (
        <Panel id="day-photos" className="is-tight photo-card" title={`Every snapshot, ${dayText(date)}`} sub="Each 10-minute slot's own photo, at its file-name time. Step with Prev / Next or the Left / Right arrow keys, or play the day." bodyClassName="photo-card-body">
          <SnapshotViewer cameraId={camera.cameraId} day={day} snap={snapDay} selected={selected} onSelect={onSelect} clockNote={clock ? CLOCK_NOTE : undefined} issues={selectedIssues} extra={lostTimes} rain={rainLine} />
        </Panel>
      ) : (
      <div className="grid12">
        <Panel className={photosPanel ? 'c-4' : 'c-12'} title="Lost slot times (file-name time)" sub="Times are the file-name time of the first and last photo in each run; the strip above names the 10-minute slot and its file-name time. Back-to-back slots with the same status are grouped." tools={<InfoTip text={CLOCK_NOTE} label="About times" />}>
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
        {snapDay && day ? (
          <Panel id="day-photos" className="c-8" title={`Every snapshot, ${dayText(date)}`} sub="Each 10-minute slot's own photo, at its file-name time. Step with Prev / Next or the Left / Right arrow keys, or play the day.">
            <SnapshotViewer cameraId={camera.cameraId} day={day} snap={snapDay} selected={selected} onSelect={onSelect} clockNote={clock ? CLOCK_NOTE : undefined} issues={selectedIssues} rain={rainLine} />
          </Panel>
        ) : snap.status === 'loading' ? (
          <Panel className="c-8" title={`Every snapshot, ${dayText(date)}`}><LoadingBlock height={300} label="Loading the day's photos…" /></Panel>
        ) : dayFrames.length > 0 ? (
          <Panel id="day-photos" className="c-8" title={`Hourly photos, ${dayText(date)}`} sub="The usable frame closest to half past each hour, with the AI's boxes drawn.">
            <PhotoStrip key={hour ?? 'none'} frames={dayFrames} initialHour={hour ?? undefined} hourNotes={hourLostNotes(day)} hourIssues={hourDots(issues, date)} clockIssue={clockIssue} rain={(photoHour) => <RainLine camera={camera} date={date} hour={photoHour} />} />
          </Panel>
        ) : null}
      </div>
      )}
    </div>
  )
}

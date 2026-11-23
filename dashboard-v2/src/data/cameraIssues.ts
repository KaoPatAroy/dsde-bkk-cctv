// Where a camera's Atlas issues live in its own data: which hours (camera heatmap) and which 10-minute slots
// (day strip) show the issue, the strongest evidence (e.g. the longest frozen run), and where to see a photo.
import type { AtlasItem, AtlasQueue } from './atlas'
import { categoryOf, HOURS, SLOTS_PER_HOUR, type QualityIndex } from './quality'
import { sharedOutage } from './derived'

export interface CameraIssue {
  code: string
  /** Atlas wording of the reason, word for word. */
  text: string
  /** Plain wording shown instead when the Atlas text is technical (the Atlas text then goes in a tip). */
  plain: string | null
  source: string
  /** Heatmap cells ("date|hour") where the issue shows; empty for issues that touch every photo (clock). */
  cells: Set<string>
  /** Heatmap cells with the strongest evidence (e.g. the longest frozen run), outlined. */
  strong: Set<string>
  /** Night issue: the hour columns to mark. */
  columns: number[]
  /** Day strip: slot indexes per date where the issue shows, and the outlined ones. */
  slots: Map<string, Set<number>>
  strongSlots: Map<string, Set<number>>
  /** Loss issue: frozen slots per date that count as lost but carry no loss dot (the frozen blocks show them). */
  frozenLost: Map<string, number>
  /** The day where it shows most (a link target from days where it does not show). */
  topDate: string | null
  /** One place to look at a photo of it. */
  photo: { date: string; hour: number; slot: number | null; time: string | null } | null
  /** Short evidence line for the whole week (camera page). */
  evidence: string
}

/** Night = the last hours of the snapshot day (after sunset in late August Bangkok). */
export const NIGHT_HOURS = [19, 20, 21]
const PHOTO_DAY = '2026-08-28'
const cell = (date: string, hour: number) => `${date}|${hour}`
const hourOf = (index: number) => HOURS[0] + Math.floor(index / SLOTS_PER_HOUR)
const pad = (value: number) => String(value).padStart(2, '0')
/** Strip slot index → its 10-minute slot start, e.g. 9 → "07:30". */
export const slotTime = (index: number) => `${pad(hourOf(index))}:${pad((index % SLOTS_PER_HOUR) * 10)}`
const dayMonth = (date: string) => `${Number(date.slice(8))} Aug`
/** A slot's file-name time (HH:MM), the time reference everywhere; the slot start if the file has no time. */
const fileTime = (ts: string | undefined, index: number) => (ts ? ts.slice(11, 16) : slotTime(index))

/** Plain wording for Atlas texts that quote analysis terms. */
export const PLAIN_REASON: Record<string, string> = {
  night_visibility: 'At night the road is among the hardest to see of our 100 cameras. A rough screening score: it only partly agreed with a check by eye.',
}

export function cameraIssues(cameraId: string, hits: Array<{ queue: AtlasQueue; item: AtlasItem }>, quality: QualityIndex | null): CameraIssue[] {
  const camera = quality?.byCamera.get(cameraId)
  const reasons = hits.filter(({ queue }) => queue.id === 'check_camera').flatMap(({ item }) => item.reasons)
  return reasons.map((reason): CameraIssue => {
    const base: CameraIssue = {
      code: reason.code, text: reason.text, plain: PLAIN_REASON[reason.code] ?? null, source: reason.source,
      cells: new Set(), strong: new Set(), columns: [], slots: new Map(), strongSlots: new Map(), frozenLost: new Map(), topDate: null, photo: null, evidence: '',
    }
    if (!camera || !quality) return base
    const days = [...camera.days.entries()].sort(([a], [b]) => a.localeCompare(b))
    const add = (date: string, index: number) => {
      base.cells.add(cell(date, hourOf(index)))
      if (!base.slots.has(date)) base.slots.set(date, new Set())
      base.slots.get(date)?.add(index)
    }
    const topDate = () => [...base.slots.entries()].reduce<[string, number] | null>((best, [date, set]) => (!best || set.size > best[1] ? [date, set.size] : best), null)?.[0] ?? null
    const photoDay = camera.days.has(PHOTO_DAY) ? PHOTO_DAY : days[0]?.[0] ?? PHOTO_DAY

    if (reason.code === 'frozen') {
      let best = { date: '', start: 0, length: 0 }
      for (const [date, day] of days) {
        let runStart = -1
        day.slots.forEach((slot, index) => {
          const frozen = slot?.status === 'frozen'
          if (frozen) add(date, index)
          if (frozen && runStart < 0) runStart = index
          const runEnds = runStart >= 0 && (!frozen || index === day.slots.length - 1)
          if (runEnds) {
            const end = frozen ? index : index - 1
            if (end - runStart + 1 > best.length) best = { date, start: runStart, length: end - runStart + 1 }
            runStart = -1
          }
        })
      }
      if (best.length) {
        const run = new Set<number>()
        for (let index = best.start; index < best.start + best.length; index += 1) {
          base.strong.add(cell(best.date, hourOf(index)))
          run.add(index)
        }
        base.strongSlots.set(best.date, run)
        base.topDate = best.date
        const start = fileTime(camera.days.get(best.date)?.slots[best.start]?.ts, best.start)
        base.photo = { date: best.date, hour: hourOf(best.start), slot: best.start, time: start }
        // Where to look, not a second count (the Atlas text above has the measured numbers).
        base.evidence = `Frozen hours have a grey dot (on a day page, frozen slots are the grey dotted blocks, no red dot); the longest run (dark outline) starts ${dayMonth(best.date)} at ${start} (file-name time).`
      }
    } else if (reason.code === 'camera_specific_loss') {
      // The Atlas count includes frozen slots, but those already show the frozen pattern: the loss dot marks
      // only the other losses (blank, missing, corrupt), so the two issues never mark the same slot.
      for (const [date, day] of days) {
        const outage = sharedOutage(quality, date)
        day.slots.forEach((slot, index) => {
          if (!slot || slot.status === 'ok') return
          if (categoryOf(slot.status) === 'frozen') { base.frozenLost.set(date, (base.frozenLost.get(date) ?? 0) + 1); return }
          const hour = hourOf(index)
          if (outage && hour >= outage.firstHour && hour <= outage.lastHour) return
          add(date, index)
        })
      }
      base.topDate = topDate()
      // Ties the Atlas count to the dots: N frozen (grey dotted blocks, no red dot) + M other (red dot).
      const frozenLost = [...base.frozenLost.values()].reduce((sum, n) => sum + n, 0)
      const other = [...base.slots.values()].reduce((sum, set) => sum + set.size, 0)
      // No total here: the Atlas count above uses its own outage rule, so only the dots on screen are counted.
      const frozenNote = frozenLost ? ' The count above includes frozen slots: they are the grey dotted blocks, with no red dot.' : ''
      if (base.topDate) {
        const first = Math.min(...(base.slots.get(base.topDate) ?? []))
        base.photo = { date: base.topDate, hour: hourOf(first), slot: first, time: fileTime(camera.days.get(base.topDate)?.slots[first]?.ts, first) }
        base.evidence = `Red dots mark only the lost slots that are blank, missing or corrupt (${other} slot${other === 1 ? '' : 's'}).${frozenNote}`
      } else if (frozenLost) {
        base.evidence = 'All of these lost slots are frozen, so there is no red dot: the grey dotted blocks show them.'
      }
    } else if (reason.code === 'night_visibility') {
      base.columns = NIGHT_HOURS
      const from = (NIGHT_HOURS[0] - HOURS[0]) * SLOTS_PER_HOUR
      const to = (NIGHT_HOURS[NIGHT_HOURS.length - 1] - HOURS[0] + 1) * SLOTS_PER_HOUR
      for (const [date, day] of days) {
        for (let index = from; index < to; index += 1) if (day.slots[index] && categoryOf(day.slots[index]?.status) === 'ok') add(date, index)
      }
      base.topDate = base.slots.has(photoDay) ? photoDay : topDate()
      base.photo = { date: base.topDate ?? photoDay, hour: 20, slot: null, time: null }
      base.evidence = `Usable night hours (${NIGHT_HOURS[0]}:00–${NIGHT_HOURS[NIGHT_HOURS.length - 1]}:59) are marked: they count as usable, but the road is hard to see.`
    } else if (reason.code === 'clock_setting') {
      base.photo = { date: photoDay, hour: 12, slot: null, time: null }
      base.evidence = 'It affects every photo: the purple bar over the hours flags it. Compare the time printed on a photo with its file-name time.'
    }
    return base
  })
}

/** Can the issue be marked on the heatmap / on this day's strip? */
export const hasWeekMarks = (issue: CameraIssue) => issue.cells.size > 0 || issue.columns.length > 0
export const hasDayMarks = (issue: CameraIssue, date: string) => (issue.slots.get(date)?.size ?? 0) > 0

/** Evidence line for one day (day page). Says where to look on the strip, no counts. */
export function dayEvidence(issue: CameraIssue, date: string, slotTs?: (index: number) => string | undefined): string {
  const on = hasDayMarks(issue, date)
  const away = issue.topDate && issue.topDate !== date
  if (issue.code === 'frozen') {
    const run = issue.strongSlots.get(date)
    const longest = away ? ` The week's longest run is on ${dayMonth(issue.topDate ?? '')}.` : ''
    if (!on) return `No frozen slot on this day.${longest}`
    const first = run?.size ? Math.min(...run) : null
    return first != null ? `Frozen slots are marked; the week's longest run (dark outline) starts at ${fileTime(slotTs?.(first), first)} (file-name time).` : `Frozen slots on this day are marked.${longest}`
  }
  if (issue.code === 'camera_specific_loss') {
    const frozen = issue.frozenLost.get(date) ?? 0
    const outage = ' (Slots lost while all cameras were down at once are not counted.)'
    const example = away ? ` See ${dayMonth(issue.topDate ?? '')} for an example.` : ''
    if (on) return `A red dot marks each lost slot that is blank, missing or corrupt.${frozen ? ` ${frozen} more ${frozen === 1 ? 'is' : 'are'} frozen: grey dotted blocks, no red dot.` : ''}${outage}`
    return frozen ? `No red dot on this day: all ${frozen} of its lost slots are frozen (grey dotted blocks).${outage}${example}` : `This camera lost no slot of its own on this day.${example}`
  }
  if (issue.code === 'night_visibility') return on ? `Usable night slots (${NIGHT_HOURS[0]}:00–${NIGHT_HOURS[NIGHT_HOURS.length - 1]}:59) are marked: they count as usable, but the road is hard to see.` : 'No usable night slot on this day.'
  if (issue.code === 'clock_setting') return 'It affects every photo: the purple bar over the strip flags it. Compare the time printed on the photo below with its file-name time.'
  return issue.evidence
}

/** The slot to open in the day's photo viewer for this issue (first outlined, else first marked); with an
 * opened hour range, only a slot inside it (else null, so the hour's own default photo is used). */
export function issueSlot(issue: CameraIssue, date: string, within: [number, number] | null = null): number | null {
  const inside = (index: number) => !within || (hourOf(index) >= within[0] && hourOf(index) <= within[1])
  const strong = [...(issue.strongSlots.get(date) ?? [])].filter(inside)
  if (strong.length) return Math.min(...strong)
  const marked = new Set([...(issue.slots.get(date) ?? [])].filter(inside))
  if (!marked.size) return null
  if (issue.code === 'night_visibility') {
    const half = (20 - HOURS[0]) * SLOTS_PER_HOUR + 3
    return [...marked].sort((a, b) => Math.abs(a - half) - Math.abs(b - half))[0]
  }
  return Math.min(...marked)
}

/** Camera reasons that the camera page can point at (?issue=code). */
export const CAMERA_ISSUE_CODES = new Set(['frozen', 'camera_specific_loss', 'night_visibility', 'clock_setting'])

/** Fixed order of the issue dots (same order everywhere); clock touches every photo, so it is a bar over the time axis instead. */
export const DOT_ORDER = ['frozen', 'camera_specific_loss', 'night_visibility']
const ordered = (issues: CameraIssue[]) => DOT_ORDER.flatMap((code) => issues.filter((issue) => issue.code === code))

/** Heatmap: issue codes per "date|hour" cell. */
export function weekDots(issues: CameraIssue[]): Map<string, string[]> {
  const dots = new Map<string, string[]>()
  for (const issue of ordered(issues)) for (const key of issue.cells) dots.set(key, [...(dots.get(key) ?? []), issue.code])
  return dots
}

/** Day strip: issue codes per slot index on this date. Frozen has no dot here: every frozen-issue slot is a
 * frozen slot, which the strip already draws with the frozen pattern. */
export const PATTERN_ON_STRIP = new Set(['frozen'])
export function dayDots(issues: CameraIssue[], date: string): Map<number, string[]> {
  const dots = new Map<number, string[]>()
  for (const issue of ordered(issues).filter((item) => !PATTERN_ON_STRIP.has(item.code))) for (const index of issue.slots.get(date) ?? []) dots.set(index, [...(dots.get(index) ?? []), issue.code])
  return dots
}

/** Hourly photos: issue codes per hour on this date. */
export function hourDots(issues: CameraIssue[], date: string): Record<number, string[]> {
  const dots: Record<number, string[]> = {}
  for (const issue of ordered(issues)) {
    const hours = new Set([...issue.cells].filter((key) => key.startsWith(`${date}|`)).map((key) => Number(key.split('|')[1])))
    hours.forEach((hour) => { dots[hour] = [...(dots[hour] ?? []), issue.code] })
  }
  return dots
}

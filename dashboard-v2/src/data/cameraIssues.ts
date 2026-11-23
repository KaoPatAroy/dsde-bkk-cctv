// Where a camera's Atlas issues live in its own data: which hour cells of the heatmap show the issue, the
// strongest evidence (e.g. the longest frozen run), and one day/hour where a photo shows it.
import type { AtlasItem, AtlasQueue } from './atlas'
import { categoryOf, HOURS, SLOTS_PER_HOUR, type QualityIndex } from './quality'
import { sharedOutage } from './derived'

export interface CameraIssue {
  code: string
  /** Atlas wording of the reason and its analysis code. */
  text: string
  source: string
  /** Heatmap cells ("date|hour") where the issue shows; empty for issues that touch every photo (clock). */
  cells: Set<string>
  /** Cells with the strongest evidence (e.g. the longest frozen run), outlined. */
  strong: Set<string>
  /** Night issue: the hour columns to mark. */
  columns: number[]
  /** One place to look at a photo of it. */
  photo: { date: string; hour: number } | null
  /** Short evidence line for the card. */
  evidence: string
}

/** Night = the last hours of the snapshot day (after sunset in late August Bangkok). */
export const NIGHT_HOURS = [19, 20, 21]
const PHOTO_DAY = '2026-08-28'
const cell = (date: string, hour: number) => `${date}|${hour}`
const hourOf = (index: number) => HOURS[0] + Math.floor(index / SLOTS_PER_HOUR)

export function cameraIssues(cameraId: string, hits: Array<{ queue: AtlasQueue; item: AtlasItem }>, quality: QualityIndex | null): CameraIssue[] {
  const camera = quality?.byCamera.get(cameraId)
  const reasons = hits.filter(({ queue }) => queue.id === 'check_camera').flatMap(({ item }) => item.reasons)
  return reasons.map((reason): CameraIssue => {
    const base: CameraIssue = { code: reason.code, text: reason.text, source: reason.source, cells: new Set(), strong: new Set(), columns: [], photo: null, evidence: '' }
    if (!camera || !quality) return base
    const days = [...camera.days.entries()].sort(([a], [b]) => a.localeCompare(b))
    if (reason.code === 'frozen') {
      let best = { date: '', start: 0, length: 0 }
      for (const [date, day] of days) {
        let runStart = -1
        day.slots.forEach((slot, index) => {
          const frozen = slot?.status === 'frozen'
          if (frozen) base.cells.add(cell(date, hourOf(index)))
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
        for (let index = best.start; index < best.start + best.length; index += 1) base.strong.add(cell(best.date, hourOf(index)))
        base.photo = { date: best.date, hour: hourOf(best.start) }
        // Where to look, not a second count (the Atlas text above has the measured numbers).
        base.evidence = `Frozen hours are marked; the longest run (outlined) starts ${best.date.slice(8)} Aug ${String(hourOf(best.start)).padStart(2, '0')}:00.`
      }
    } else if (reason.code === 'camera_specific_loss') {
      let worst = { date: '', lost: 0 }
      for (const [date, day] of days) {
        const outage = sharedOutage(quality, date)
        let lostDay = 0
        day.slots.forEach((slot, index) => {
          if (!slot || slot.status === 'ok') return
          const hour = hourOf(index)
          if (outage && hour >= outage.firstHour && hour <= outage.lastHour) return
          lostDay += 1
          base.cells.add(cell(date, hour))
        })
        if (lostDay > worst.lost) worst = { date, lost: lostDay }
      }
      if (worst.lost) {
        base.photo = { date: worst.date, hour: [...base.cells].filter((key) => key.startsWith(worst.date)).map((key) => Number(key.split('|')[1]))[0] ?? HOURS[0] }
        base.evidence = `Hours with lost slots outside the shared outage are marked; most are on ${worst.date.slice(8)} Aug.`
      }
    } else if (reason.code === 'night_visibility') {
      base.columns = NIGHT_HOURS
      for (const [date, day] of days) NIGHT_HOURS.forEach((hour) => {
        const slots = day.slots.slice((hour - HOURS[0]) * SLOTS_PER_HOUR, (hour - HOURS[0] + 1) * SLOTS_PER_HOUR)
        if (slots.some((slot) => slot && categoryOf(slot.status) === 'ok')) base.cells.add(cell(date, hour))
      })
      base.photo = { date: camera.days.has(PHOTO_DAY) ? PHOTO_DAY : days[0]?.[0] ?? PHOTO_DAY, hour: 20 }
      base.evidence = `The night hours ${NIGHT_HOURS[0]}:00–${NIGHT_HOURS[NIGHT_HOURS.length - 1]}:59 are marked: those photos count as usable, but the road is hard to see.`
    } else if (reason.code === 'clock_setting') {
      base.photo = { date: camera.days.has(PHOTO_DAY) ? PHOTO_DAY : days[0]?.[0] ?? PHOTO_DAY, hour: 12 }
      base.evidence = 'It affects every photo, so no hour is marked: compare the time printed on a photo with its file-name time.'
    }
    return base
  })
}

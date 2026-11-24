// Numbers computed in the browser from the contract files (no new data). Each function says its source.
import type { Camera } from './cameras'
import type { CameraHealthFinding } from './findings'
import { emptyCounts, FIRST_HOUR, HOURS, SLOTS_PER_DAY, SLOTS_PER_HOUR, type CameraQuality, type QualityIndex, type SlotStatus } from './quality'
import { readinessLevel, type ReadinessLevel } from '../lib/readiness'
import { dayText, hourText, intText } from '../lib/format'

export interface DayUsable {
  date: string
  ok: number
  planned: number
  /** 0–100; null when nothing was planned. */
  pct: number | null
}

/** frame_quality: usable share per day over all cameras. */
export function dailyUsable(quality: QualityIndex, cameraIds?: string[]): DayUsable[] {
  const list = cameraIds ? cameraIds.map((id) => quality.byCamera.get(id)).filter((camera) => camera != null) : [...quality.byCamera.values()]
  return quality.dates.map((date) => {
    let ok = 0
    let planned = 0
    for (const camera of list) {
      const day = camera.days.get(date)
      if (!day) continue
      ok += day.counts.ok
      planned += day.planned
    }
    return { date, ok, planned, pct: planned > 0 ? (ok / planned) * 100 : null }
  })
}

export interface GridCell {
  hour: number
  ok: number
  planned: number
  pct: number | null
}

export interface GridRow {
  date: string
  cells: GridCell[]
}

/**
 * Usable share by day × hour over all cameras. Counts the same planned slots as camera_hourly_mix
 * (n_frames_ok / n_frames_expected), read from frame_quality, which this page already loads.
 */
export function cityHourGrid(quality: QualityIndex): GridRow[] {
  return quality.dates.map((date) => {
    const cells = HOURS.map((hour) => ({ hour, ok: 0, planned: 0, pct: null as number | null }))
    for (const camera of quality.byCamera.values()) {
      const day = camera.days.get(date)
      if (!day) continue
      day.slots.forEach((slot, index) => {
        if (!slot) return
        const cell = cells[Math.floor(index / SLOTS_PER_HOUR)]
        cell.planned += 1
        if (slot.status === 'ok') cell.ok += 1
      })
    }
    cells.forEach((cell) => { cell.pct = cell.planned > 0 ? (cell.ok / cell.planned) * 100 : null })
    return { date, cells }
  })
}

export interface LowRun {
  date: string
  firstHour: number
  lastHour: number
  pct: number
}

/** Runs of hours where under half of all planned slots were usable (e.g. a network-wide outage). */
export function lowRuns(grid: GridRow[], threshold = 50): LowRun[] {
  const runs: LowRun[] = []
  for (const row of grid) {
    let start = -1
    row.cells.forEach((cell, index) => {
      const low = cell.pct != null && cell.pct < threshold
      if (low && start < 0) start = index
      const endsHere = start >= 0 && (!low || index === row.cells.length - 1)
      if (!endsHere) return
      const last = low ? index : index - 1
      const run = row.cells.slice(start, last + 1)
      const ok = run.reduce((sum, item) => sum + item.ok, 0)
      const planned = run.reduce((sum, item) => sum + item.planned, 0)
      runs.push({ date: row.date, firstHour: row.cells[start].hour, lastHour: row.cells[last].hour, pct: planned > 0 ? (ok / planned) * 100 : 0 })
      start = -1
    })
  }
  return runs
}

export function levelCounts(cameras: Camera[]): Record<ReadinessLevel, number> {
  const counts: Record<ReadinessLevel, number> = { high: 0, medium: 0, low: 0 }
  cameras.forEach((camera) => { const level = readinessLevel(camera.usablePercentage); if (level) counts[level] += 1 })
  return counts
}

/** findings.camera_health: cameras whose notes match a pattern (e.g. /frozen/, /clock off/). */
export function healthMatches(health: CameraHealthFinding[], pattern: RegExp): CameraHealthFinding[] {
  return health.filter((row) => row.reasons.some((reason) => pattern.test(reason)))
}

/** frame_quality totals of the lost statuses, largest first. */
export function lostStatusCounts(totals: Record<SlotStatus, number>): Array<{ status: SlotStatus; n: number }> {
  return (Object.entries(totals) as Array<[SlotStatus, number]>)
    .filter(([status, n]) => status !== 'ok' && n > 0)
    .map(([status, n]) => ({ status, n }))
    .sort((a, b) => b.n - a.n)
}

/**
 * "1,494 missing · 553 frozen · 537 blank · +21 other": the largest lost statuses plus the remainder, so
 * the parts always add up to the lost total. "none" when nothing was lost.
 */
export function lostMetaText(lost: Array<{ status: SlotStatus; n: number }>, top = 3): string {
  if (!lost.length) return 'none'
  const shown = lost.slice(0, top).map((item) => `${intText(item.n)} ${item.status}`)
  const rest = lost.slice(top).reduce((sum, item) => sum + item.n, 0)
  return [...shown, ...(rest > 0 ? [`+${intText(rest)} other`] : [])].join(' · ')
}

export interface SharedOutage {
  date: string
  firstHour: number
  lastHour: number
  /** Cameras with at least one planned slot in those hours. */
  nCameras: number
  /** Of those, cameras with no usable slot at all in those hours. */
  nDark: number
}

/**
 * frame_quality: inside [firstHour, lastHour] of one day, the first run of hours in which (almost) every
 * camera with a planned slot had no usable slot (share of such cameras >= minShare). A loss that hits every
 * camera at once is a shared outage, not zero vehicles. null when no hour qualifies.
 */
export function sharedOutage(quality: QualityIndex, date: string, firstHour = FIRST_HOUR, lastHour = HOURS[HOURS.length - 1], minShare = 0.95): SharedOutage | null {
  const darkShare = (from: number, to: number) => {
    let nCameras = 0
    let nDark = 0
    for (const camera of quality.byCamera.values()) {
      const slots = (camera.days.get(date)?.slots ?? []).slice((from - FIRST_HOUR) * SLOTS_PER_HOUR, (to - FIRST_HOUR + 1) * SLOTS_PER_HOUR)
      if (!slots.some(Boolean)) continue
      nCameras += 1
      if (!slots.some((slot) => slot?.status === 'ok')) nDark += 1
    }
    return { nCameras, nDark }
  }
  let start: number | null = null
  let end: number | null = null
  for (let hour = firstHour; hour <= lastHour; hour += 1) {
    const { nCameras, nDark } = darkShare(hour, hour)
    const dark = nCameras > 0 && nDark / nCameras >= minShare
    if (dark && start == null) start = hour
    if (dark) end = hour
    if (!dark && start != null) break
  }
  if (start == null || end == null) return null
  return { date, firstHour: start, lastHour: end, ...darkShare(start, end) }
}

export interface OutageWindow {
  date: string
  /** First and last 10-minute bin of the window, "06:00" and "08:49" (the bin's last minute). */
  from: string
  to: string
  /** Cameras with a planned slot in the window / of those, cameras with no usable photo anywhere in it. */
  nCameras: number
  nDark: number
}

/**
 * The shared outage of one day, read from the data in 10-minute bins: a bin is dark when at least `minShare`
 * (95%) of the cameras planned in it have no usable photo. The window is the first run of two or more dark
 * bins in a row (the end is the last minute of the last dark bin). null when there is none.
 */
export function sharedOutageWindow(quality: QualityIndex, date: string, minShare = 0.95): OutageWindow | null {
  const cameras = [...quality.byCamera.values()].map((camera) => camera.days.get(date)?.slots ?? [])
  const dark: boolean[] = Array.from({ length: SLOTS_PER_DAY }, (_, bin) => {
    let planned = 0
    let lost = 0
    for (const slots of cameras) {
      const slot = slots[bin]
      if (!slot) continue
      planned += 1
      if (slot.status !== 'ok') lost += 1
    }
    return planned > 0 && lost / planned >= minShare
  })
  let first = -1
  let last = -1
  for (let bin = 0; bin < dark.length; bin += 1) {
    if (dark[bin] && first < 0) first = bin
    if (dark[bin]) last = bin
    if (!dark[bin] && first >= 0) { if (last - first >= 1) break; first = -1; last = -1 }
  }
  if (first < 0 || last - first < 1) return null
  const clock = (bin: number, plus = 0) => {
    const minutes = (FIRST_HOUR * SLOTS_PER_HOUR + bin) * 10 + plus
    return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
  }
  let nCameras = 0
  let nDark = 0
  for (const slots of cameras) {
    const inside = slots.slice(first, last + 1)
    if (!inside.some(Boolean)) continue
    nCameras += 1
    if (!inside.some((slot) => slot?.status === 'ok')) nDark += 1
  }
  return { date, from: clock(first), to: clock(last, 9), nCameras, nDark }
}

/** "06:00–08:49: 97 of 100 cameras had no usable photo at the same time: a shared outage, not zero traffic." */
export function outageWindowText(outage: OutageWindow): string {
  const who = outage.nDark === outage.nCameras ? `every camera (${outage.nDark} of ${outage.nCameras})` : `${outage.nDark} of ${outage.nCameras} cameras`
  return `${outage.from}–${outage.to}: ${who} had no usable photo at the same time: a shared outage, not zero traffic.`
}

/** "27 Aug 06:00–08:00: every camera (100 of 100) had no usable photo at the same time: a shared outage, not zero traffic." */
export function outageText(outage: SharedOutage, withDay = true): string {
  const who = outage.nDark === outage.nCameras ? `every camera (${outage.nDark} of ${outage.nCameras})` : `${outage.nDark} of ${outage.nCameras} cameras`
  return `${withDay ? `${dayText(outage.date)} ` : ''}${hourText(outage.firstHour)}–${hourText(outage.lastHour + 1)}: ${who} had no usable photo at the same time: a shared outage, not zero traffic.`
}

export interface WindowStats {
  ok: number
  planned: number
  counts: Record<SlotStatus, number>
  /** 0–100; null when nothing was planned in the window. */
  pct: number | null
}

/** frame_quality: one camera's slots for the whole week, one day, or one hour (or run of hours) of one day. */
export function windowStats(camera: CameraQuality | undefined, day?: string | null, hour?: number | null, hourEnd?: number | null): WindowStats | null {
  if (!camera) return null
  if (!day) return { ok: camera.counts.ok, planned: camera.planned, counts: camera.counts, pct: camera.planned ? (camera.counts.ok / camera.planned) * 100 : null }
  const dayQuality = camera.days.get(day)
  if (!dayQuality) return { ok: 0, planned: 0, counts: emptyCounts(), pct: null }
  if (hour == null) return { ok: dayQuality.counts.ok, planned: dayQuality.planned, counts: dayQuality.counts, pct: dayQuality.planned ? (dayQuality.counts.ok / dayQuality.planned) * 100 : null }
  const start = (hour - FIRST_HOUR) * SLOTS_PER_HOUR
  const counts = emptyCounts()
  let planned = 0
  const end = ((hourEnd ?? hour) - FIRST_HOUR + 1) * SLOTS_PER_HOUR
  for (const slot of dayQuality.slots.slice(start, end)) {
    if (!slot) continue
    planned += 1
    counts[slot.status] += 1
  }
  return { ok: counts.ok, planned, counts, pct: planned ? (counts.ok / planned) * 100 : null }
}

export interface CityWindow {
  ok: number
  planned: number
  counts: Record<SlotStatus, number>
  /** Cameras with at least one planned slot in the window. */
  withSlots: number
  /** Week-style levels (95/85) of each camera's share in the window. */
  levels: Record<ReadinessLevel, number>
  allUsable: number
  anyLost: number
  noneUsable: number
}

/** frame_quality: the week, one day or an hour run, summed over the given cameras, for the Trust city tiles. */
export function cityWindow(quality: QualityIndex, cameraIds: string[], day: string | null, hour?: number | null, hourEnd?: number | null): CityWindow {
  const out: CityWindow = { ok: 0, planned: 0, counts: emptyCounts(), withSlots: 0, levels: { high: 0, medium: 0, low: 0 }, allUsable: 0, anyLost: 0, noneUsable: 0 }
  cameraIds.forEach((cameraId) => {
    const stats = windowStats(quality.byCamera.get(cameraId), day, hour, hourEnd)
    if (!stats || !stats.planned) return
    out.withSlots += 1
    out.ok += stats.ok
    out.planned += stats.planned
    for (const [status, n] of Object.entries(stats.counts) as Array<[SlotStatus, number]>) out.counts[status] += n
    if (stats.ok === stats.planned) out.allUsable += 1
    else out.anyLost += 1
    if (stats.ok === 0) out.noneUsable += 1
    const level = readinessLevel(stats.pct)
    if (level) out.levels[level] += 1
  })
  return out
}

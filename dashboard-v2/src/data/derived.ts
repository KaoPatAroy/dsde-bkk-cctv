// Numbers computed in the browser from the contract files (no new data). Each function says its source.
import type { Camera } from './cameras'
import type { CameraHealthFinding } from './findings'
import { emptyCounts, FIRST_HOUR, HOURS, SLOTS_PER_HOUR, type CameraQuality, type QualityIndex, type SlotStatus } from './quality'
import { readinessLevel, type ReadinessLevel } from '../lib/readiness'

export interface DayUsable {
  date: string
  ok: number
  planned: number
  /** 0–100; null when nothing was planned. */
  pct: number | null
}

/** frame_quality: usable share per day over all cameras. */
export function dailyUsable(quality: QualityIndex): DayUsable[] {
  return quality.dates.map((date) => {
    let ok = 0
    let planned = 0
    for (const camera of quality.byCamera.values()) {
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

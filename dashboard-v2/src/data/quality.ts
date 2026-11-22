// frame_quality.json → per camera × day × 10-min slot index. `ts` is the capture time for frames that
// exist and the expected slot time for `missing` slots; a slot is the 10-minute bucket that holds it.
// A bucket with no row was not on that camera's schedule ("no planned slot"), which is not "missing".
import { useResource } from './client'

export type SlotStatus = 'ok' | 'missing' | 'blank' | 'frozen' | 'dark' | 'blur' | 'glare' | 'corrupt'
/** Display categories: rare faults (dark, blur, glare, corrupt) share one category. */
export type SlotCategory = 'ok' | 'missing' | 'blank' | 'frozen' | 'other' | 'none'

export const FIRST_HOUR = 6
export const LAST_HOUR = 21
export const HOURS = Array.from({ length: LAST_HOUR - FIRST_HOUR + 1 }, (_, index) => FIRST_HOUR + index)
export const SLOTS_PER_HOUR = 6
export const SLOTS_PER_DAY = HOURS.length * SLOTS_PER_HOUR

export interface Slot {
  ts: string
  status: SlotStatus
}

export interface DayQuality {
  date: string
  /** Index = (hour − 6) × 6 + minute / 10. null = no planned slot. */
  slots: Array<Slot | null>
  counts: Record<SlotStatus, number>
  planned: number
}

export interface CameraQuality {
  planned: number
  counts: Record<SlotStatus, number>
  days: Map<string, DayQuality>
}

export interface QualityIndex {
  dates: string[]
  byCamera: Map<string, CameraQuality>
  totals: Record<SlotStatus, number>
  planned: number
}

interface RawQualityRow {
  camera_id: string
  ts: string
  status: SlotStatus
}

export function emptyCounts(): Record<SlotStatus, number> {
  return { ok: 0, missing: 0, blank: 0, frozen: 0, dark: 0, blur: 0, glare: 0, corrupt: 0 }
}

export function categoryOf(status: SlotStatus | null | undefined): SlotCategory {
  if (!status) return 'none'
  if (status === 'ok' || status === 'missing' || status === 'blank' || status === 'frozen') return status
  return 'other'
}

export function slotIndex(ts: string): number | null {
  const hour = Number(ts.slice(11, 13))
  const minute = Number(ts.slice(14, 16))
  if (!Number.isFinite(hour) || !Number.isFinite(minute) || hour < FIRST_HOUR || hour > LAST_HOUR) return null
  return (hour - FIRST_HOUR) * SLOTS_PER_HOUR + Math.floor(minute / 10)
}

function mapQuality(raw: RawQualityRow[]): QualityIndex {
  if (!Array.isArray(raw)) throw new Error('frame_quality.json is not a list')
  const byCamera = new Map<string, CameraQuality>()
  const dates = new Set<string>()
  const totals = emptyCounts()
  let planned = 0
  for (const row of raw) {
    const cameraId = String(row.camera_id)
    const date = row.ts.slice(0, 10)
    const index = slotIndex(row.ts)
    dates.add(date)
    let camera = byCamera.get(cameraId)
    if (!camera) {
      camera = { planned: 0, counts: emptyCounts(), days: new Map() }
      byCamera.set(cameraId, camera)
    }
    let day = camera.days.get(date)
    if (!day) {
      day = { date, slots: Array.from({ length: SLOTS_PER_DAY }, () => null), counts: emptyCounts(), planned: 0 }
      camera.days.set(date, day)
    }
    camera.planned += 1
    camera.counts[row.status] = (camera.counts[row.status] ?? 0) + 1
    day.planned += 1
    day.counts[row.status] = (day.counts[row.status] ?? 0) + 1
    totals[row.status] = (totals[row.status] ?? 0) + 1
    planned += 1
    if (index != null && day.slots[index] == null) day.slots[index] = { ts: row.ts, status: row.status }
  }
  return { dates: [...dates].sort(), byCamera, totals, planned }
}

export function useQuality() {
  return useResource<RawQualityRow[], QualityIndex>('data/frame_quality.json', mapQuality)
}

export interface HourCell {
  hour: number
  planned: number
  usable: number
  /** Category shown for the hour: 'ok' when every planned slot is usable, else the most common loss. */
  category: SlotCategory
  lost: Partial<Record<SlotCategory, number>>
}

const LOSS_PRIORITY: SlotCategory[] = ['missing', 'blank', 'frozen', 'other']

export function hourCells(day: DayQuality | undefined): HourCell[] {
  return HOURS.map((hour, hourIndex) => {
    const slots = day ? day.slots.slice(hourIndex * SLOTS_PER_HOUR, (hourIndex + 1) * SLOTS_PER_HOUR) : []
    const lost: Partial<Record<SlotCategory, number>> = {}
    let planned = 0
    let usable = 0
    for (const slot of slots) {
      if (!slot) continue
      planned += 1
      const category = categoryOf(slot.status)
      if (category === 'ok') usable += 1
      else lost[category] = (lost[category] ?? 0) + 1
    }
    let category: SlotCategory = planned === 0 ? 'none' : 'ok'
    let best = 0
    for (const candidate of LOSS_PRIORITY) {
      const n = lost[candidate] ?? 0
      if (n > best) { best = n; category = candidate }
    }
    return { hour, planned, usable, category, lost }
  })
}

// Every displayed percent goes through `formatPercent` (half-up, one decimal). Ported from
// ui/82-atlas-redesign `lib/format.ts`.
import { roundHalfUp } from './readiness'

export const NOT_AVAILABLE = 'Not available'

/** The one percent formatter. 0–100 in. `keepZero` keeps "85.0%" (usable shares); otherwise "26%". */
export function formatPercent(value: number | null | undefined, { keepZero = false, digits = 1 } = {}): string | null {
  if (value == null || !Number.isFinite(value)) return null
  const fixed = roundHalfUp(value, digits).toFixed(digits)
  return `${keepZero ? fixed : fixed.replace(/\.0+$/, '')}%`
}

/** Percentage 0–100 → "95.9%" / "26%". */
export function percentText(value: number | null | undefined, digits = 1): string | null {
  return formatPercent(value, { digits })
}

/** Fraction 0–1 → "26%" / "7.8%". null → null. */
export function fractionToPercent(value: number | null | undefined): string | null {
  if (value == null || !Number.isFinite(value)) return null
  return formatPercent(value * 100)
}

/** The usable-photo percent (0–100 in), always with the decimal ("95.9%", "85.0%"). */
export function usableText(percentage: number | null | undefined): string {
  return formatPercent(percentage, { keepZero: true }) ?? NOT_AVAILABLE
}

/** "7.7–16.9%" for a [low, high] interval in percent; "−25.0 to −15.2 pp" when negative. */
export function rangeText(interval: [number, number] | null | undefined, suffix = '%'): string | null {
  if (!interval) return null
  const [low, high] = interval.map((value) => roundHalfUp(value, 1).toFixed(1).replace('-', '−'))
  // Negative bounds read badly with a dash ("−25.0–−15.2"), so they use "to".
  return interval[0] < 0 || interval[1] < 0 ? `${low} to ${high}${suffix}` : `${low}–${high}${suffix}`
}

/** Signed percentage points as words, "−2.2 points" (the plain form used on the rain views). */
export function pointsText(value: number | null | undefined): string | null {
  const text = ppText(value)
  return text ? text.replace(' pp', ' points') : null
}

/** Signed percentage points, "−2.2 pp". */
export function ppText(value: number | null | undefined): string | null {
  if (value == null || !Number.isFinite(value)) return null
  const rounded = roundHalfUp(value, 1)
  const sign = rounded > 0 ? '+' : rounded < 0 ? '−' : ''
  return `${sign}${Math.abs(rounded).toFixed(1)} pp`
}

/** "about 1 in 4" from a found/true count ratio (e.g. AI 1.02 vs human 3.67 per photo). */
export function oneInN(found: number | null | undefined, reference: number | null | undefined): number | null {
  if (found == null || reference == null || found <= 0 || reference <= 0) return null
  return Math.max(1, Math.round(reference / found))
}

/**
 * The count ratio as words: "about 1 in 4"; "none" when the AI found nothing that people counted;
 * null when either count is missing (never shown as 0).
 */
export function countRatioText(found: number | null | undefined, reference: number | null | undefined): string | null {
  if (found == null || reference == null || reference <= 0) return null
  if (found <= 0) return 'none'
  const n = oneInN(found, reference)
  return n == null ? null : `about 1 in ${n}`
}

/**
 * The count ratio as a full phrase that cannot be read as a share: "about 1 of every 4 motorcycles people
 * count"; "none of the motorcycles people count"; null when either count is missing.
 */
export function countRatioPhrase(found: number | null | undefined, reference: number | null | undefined): string | null {
  if (found == null || reference == null || reference <= 0) return null
  if (found <= 0) return 'none of the motorcycles people count'
  const n = oneInN(found, reference)
  return n == null ? null : `about 1 of every ${n} motorcycles people count`
}

/** "278 cameras (our 100 + BMA list)"; null when either count is missing (missing is never 0). */
export function cameraSetText(nUnion: number | null | undefined, nStudy: number | null | undefined): string | null {
  if (nUnion == null || nStudy == null) return null
  return `${nUnion} cameras (our ${nStudy} + BMA list)`
}

export function intText(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return NOT_AVAILABLE
  return value.toLocaleString('en-US')
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** Check the calendar as well as the ISO shape (Date normalises dates such as 30 February). */
export function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

/** "2026-08-28" → "28 Aug" (local date, no timezone shift). */
export function dayText(isoDate: string, withWeekday = false): string {
  const [year, month, day] = isoDate.slice(0, 10).split('-').map(Number)
  const base = `${day} ${MONTHS[month - 1]}`
  if (!withWeekday) return base
  const weekday = WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()]
  return `${weekday} ${base}`
}

export function weekText(start: string, end: string): string {
  const [year] = start.split('-')
  return `${dayText(start)} – ${dayText(end)} ${year}`
}

export function hourText(hour: number): string {
  return `${String(hour).padStart(2, '0')}:00`
}

/** "Thu 27 Aug, 07:00–08:00" for one hour, "Thu 27 Aug" for a day. */
export function windowText(day: string, hour?: number | null, hourEnd?: number | null): string {
  return hour == null ? dayText(day, true) : `${dayText(day, true)}, ${hourText(hour)}–${hourText((hourEnd ?? hour) + 1)}`
}

/** URL value for ?hour=: "7" for one hour, "9-11" for a run of hours (inclusive). */
export function hourParam(hour: number, hourEnd?: number | null): string {
  return hourEnd != null && hourEnd !== hour ? `${hour}-${hourEnd}` : String(hour)
}

/** Quoted CSV cell; the formula guard applies to text only (numbers such as -1.5 stay numbers). */
export function csvCell(value: string | number | null | undefined) {
  const source = value == null ? '' : String(value)
  const text = typeof value === 'string' && /^[=+\-@\t\r]/.test(source) ? `'${source}` : source
  return `"${text.replaceAll('"', '""')}"`
}

export function downloadCsv(filename: string, header: string[], rows: Array<Array<string | number | null | undefined>>) {
  const lines = [header.map(csvCell).join(','), ...rows.map((row) => row.map(csvCell).join(','))]
  const blob = new Blob([`﻿${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  // Some browsers start the download after click() returns; revoke later.
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
}


import { roundHalfUp } from '../types'

/** Fraction 0–1 → "26%" / "7.8%" (one decimal, trailing ".0" dropped). null → null. */
export function fractionToPercent(value: number | null | undefined): string | null {
  if (value == null || !Number.isFinite(value)) return null
  return percentText(value * 100)
}

/** Percentage 0–100 → "95.9%" / "26%". */
export function percentText(value: number | null | undefined, digits = 1): string | null {
  if (value == null || !Number.isFinite(value)) return null
  const rounded = roundHalfUp(value, digits).toFixed(digits)
  return `${rounded.replace(/\.0+$/, '')}%`
}

/**
 * The one usable-photo percent formatter (0–100 in): half-up to one decimal, always shown with
 * the decimal ("95.9%", "85.0%"). readinessLevel() classifies on this same rounded value.
 */
export function usableText(percentage: number | null | undefined): string {
  if (percentage == null || !Number.isFinite(percentage)) return 'No data'
  return `${roundHalfUp(percentage, 1).toFixed(1)}%`
}

/** "95% range 7.7–16.9%" for a [low, high] interval in percent. */
export function rangeText(interval: [number, number] | null | undefined, suffix = '%'): string | null {
  if (!interval) return null
  return `${interval[0].toFixed(1)}–${interval[1].toFixed(1)}${suffix}`
}

/** "about 1 in 4" from a found/true count ratio (e.g. AI 1.02 vs human 3.67 per photo). */
export function oneInN(found: number | null | undefined, reference: number | null | undefined): number | null {
  if (found == null || reference == null || found <= 0 || reference <= 0) return null
  return Math.max(1, Math.round(reference / found))
}

/** "278 cameras (our 100 + BMA list)"; null when either count is missing (missing is never 0). */
export function cameraSetText(nUnion: number | null | undefined, nStudy: number | null | undefined): string | null {
  if (nUnion == null || nStudy == null) return null
  return `${nUnion} cameras (our ${nStudy} + BMA list)`
}

export function csvCell(value: string | number | null | undefined) {
  const source = value == null ? '' : String(value)
  const text = /^[=+\-@]/.test(source) ? `'${source}` : source
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

export function downloadCsv(filename: string, header: string[], rows: Array<Array<string | number | null | undefined>>) {
  const lines = [header.map(csvCell).join(','), ...rows.map((row) => row.map(csvCell).join(','))]
  const blob = new Blob([`﻿${lines.join('\n')}`], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
}

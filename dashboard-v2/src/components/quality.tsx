// Completeness views: camera × day heat strip (hour cells) and the 10-minute slot strip for one day.
// Missing, blank, frozen and other faults are distinct categories; each has a pattern or glyph as well as
// a colour, and "no planned slot" is not the same as "missing".
import { Link } from 'react-router-dom'
import { motion } from 'motion/react'
import { categoryOf, hourCells, HOURS, SLOTS_PER_HOUR, type CameraQuality, type DayQuality, type SlotCategory, type SlotStatus } from '../data/quality'
import { dayText, hourText, percentText, usableText } from '../lib/format'

export const CATEGORY_LABELS: Record<SlotCategory, string> = {
  ok: 'Usable',
  missing: 'Missing (no photo)',
  blank: 'Blank image',
  frozen: 'Frozen (unchanged image)',
  other: 'Other fault (corrupt, blur)',
  none: 'No planned slot',
}

export const CATEGORY_SHORT: Record<SlotCategory, string> = {
  ok: 'usable',
  missing: 'missing',
  blank: 'blank',
  frozen: 'frozen',
  other: 'other fault',
  none: 'no planned slot',
}

const LEGEND_ORDER: SlotCategory[] = ['ok', 'missing', 'blank', 'frozen', 'other', 'none']

export function CategoryLegend({ categories = LEGEND_ORDER }: { categories?: SlotCategory[] }) {
  return (
    <ul className="legend" aria-label="Slot status">
      {categories.map((category) => (
        <li key={category}><span className={`cat-swatch cat-${category}`} aria-hidden="true" />{CATEGORY_LABELS[category]}</li>
      ))}
    </ul>
  )
}

function hourTitle(date: string, cell: ReturnType<typeof hourCells>[number]) {
  if (cell.planned === 0) return `${dayText(date)} ${hourText(cell.hour)}: no planned slot`
  const lost = Object.entries(cell.lost).map(([category, n]) => `${n} ${CATEGORY_LABELS[category as SlotCategory].toLowerCase()}`)
  return `${dayText(date)} ${hourText(cell.hour)}: ${cell.usable} of ${cell.planned} slots usable${lost.length ? ` · ${lost.join(', ')}` : ''}`
}

/** 7 days × 16 hours. Each row links to that day's slot strip. */
export function HeatStrip({ quality, dates, dayHref }: { quality: CameraQuality | undefined; dates: string[]; dayHref: (date: string) => string }) {
  return (
    <div className="heat-strip" role="table" aria-label="Usable photos by day and hour">
      <div className="heat-row heat-head" role="row">
        <span className="heat-day" role="columnheader">Day</span>
        <div className="heat-cells" role="presentation">
          {HOURS.map((hour) => <span key={hour} className="heat-hour" role="columnheader">{String(hour).padStart(2, '0')}</span>)}
        </div>
        <span className="heat-total" role="columnheader">Usable</span>
      </div>
      {dates.map((date) => {
        const day = quality?.days.get(date)
        const cells = hourCells(day)
        const pct = day && day.planned > 0 ? (day.counts.ok / day.planned) * 100 : null
        return (
          <Link key={date} to={dayHref(date)} className="heat-row heat-link" role="row" aria-label={`${dayText(date, true)}: ${day ? `${day.counts.ok} of ${day.planned} slots usable` : 'no slots'}. Open the day`}>
            <span className="heat-day" role="rowheader">{dayText(date, true)}</span>
            <div className="heat-cells" role="presentation">
              {cells.map((cell) => (
                <span key={cell.hour} className={`heat-cell cat-${cell.category}`} title={hourTitle(date, cell)} role="cell">
                  {cell.usable > 0 && cell.usable < cell.planned ? <span className="heat-count">{cell.usable}/{cell.planned}</span> : null}
                </span>
              ))}
            </div>
            <span className="heat-total num" role="cell">{pct == null ? 'Not available' : usableText(pct)}</span>
          </Link>
        )
      })}
    </div>
  )
}

/** One day's 10-minute slots (06:00–21:59 buckets). */
export function SlotStrip({ day }: { day: DayQuality }) {
  return (
    <div className="slot-strip" role="list" aria-label={`10-minute slots on ${dayText(day.date)}`}>
      {HOURS.map((hour, hourIndex) => (
        <div key={hour} className="slot-hour" role="presentation">
          <span className="slot-hour-label">{String(hour).padStart(2, '0')}</span>
          <div className="slot-hour-cells">
            {day.slots.slice(hourIndex * SLOTS_PER_HOUR, (hourIndex + 1) * SLOTS_PER_HOUR).map((slot, index) => {
              const category = categoryOf(slot?.status)
              const minute = String(index * 10).padStart(2, '0')
              const label = slot
                ? `${String(hour).padStart(2, '0')}:${minute} slot · ${CATEGORY_LABELS[category]} · file-name time ${slot.ts.slice(11, 19)}`
                : `${String(hour).padStart(2, '0')}:${minute} slot · no planned slot`
              return (
                <motion.span
                  key={`${day.date}-${hour}-${index}`}
                  className={`slot-cell cat-${category}`}
                  title={label}
                  aria-label={label}
                  role="listitem"
                  initial={{ opacity: 0, scaleY: 0.4 }}
                  animate={{ opacity: 1, scaleY: 1 }}
                  transition={{ duration: 0.2, delay: (hourIndex * SLOTS_PER_HOUR + index) * 0.002 }}
                />
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}

export interface LossCount {
  category: SlotCategory
  n: number
}

export function lossCounts(counts: Record<string, number>): LossCount[] {
  const merged: Partial<Record<SlotCategory, number>> = {}
  for (const [status, n] of Object.entries(counts)) {
    if (!n || status === 'ok') continue
    const category = categoryOf(status as SlotStatus)
    merged[category] = (merged[category] ?? 0) + n
  }
  return (Object.entries(merged) as Array<[SlotCategory, number]>).map(([category, n]) => ({ category, n })).sort((a, b) => b.n - a.n)
}

export function LossList({ counts, planned }: { counts: Record<string, number>; planned: number }) {
  const losses = lossCounts(counts)
  if (losses.length === 0) return <p className="muted">No lost slots.</p>
  return (
    <ul className="loss-list">
      {losses.map((loss) => (
        <li key={loss.category}>
          <span className={`cat-swatch cat-${loss.category}`} aria-hidden="true" />
          <span className="loss-label">{CATEGORY_LABELS[loss.category]}</span>
          <span className="num">{loss.n.toLocaleString('en-US')}</span>
          <span className="num muted">{percentText((loss.n / planned) * 100)}</span>
        </li>
      ))}
    </ul>
  )
}

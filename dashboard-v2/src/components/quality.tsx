// Completeness views: camera × day heat strip (hour cells) and the 10-minute slot strip for one day.
// Missing, blank, frozen and other faults are distinct categories; each has a pattern or glyph as well as
// a colour, and "no planned slot" is not the same as "missing".
import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { markDrillOrigin } from '../lib/drillZoom'
import { Link, useNavigate } from 'react-router-dom'
import { motion } from 'motion/react'
import { categoryOf, hourCells, HOURS, SLOTS_PER_HOUR, type CameraQuality, type DayQuality, type SlotCategory, type SlotStatus } from '../data/quality'
import { dayText, hourText, percentText, usableText } from '../lib/format'
import { NotAvailable } from './ui'
import { Clock } from 'lucide-react'
import { REASON_COLORS, REASON_LABELS } from '../lib/wording'

/** Small coloured dots in a cell, one per camera issue there (colours = the issue chips). */
function IssueDots({ codes }: { codes?: string[] }) {
  if (!codes?.length) return null
  return <span className="issue-dots" aria-hidden="true">{codes.map((code) => <i key={code} style={{ background: REASON_COLORS[code] }} />)}</span>
}
/** Issues that touch every photo (clock setting): one flag bar over the whole time axis, not a dot per cell. */
const SPAN_TEXT: Record<string, string> = { clock_setting: "the camera's own clock differs; times here are file-name time" }
export function IssueSpanFlags({ codes, unit }: { codes?: string[]; unit: 'hour' | 'slot' }) {
  if (!codes?.length) return null
  return (
    <>
      {codes.map((code) => (
        <p key={code} className="issue-span" style={{ '--rc': REASON_COLORS[code] ?? 'var(--neutral)' } as CSSProperties}>
          <Clock size={13} aria-hidden="true" /><strong>{REASON_LABELS[code] ?? code}</strong><span>· every {unit} · {SPAN_TEXT[code] ?? 'affects every photo'}</span>
        </p>
      ))}
    </>
  )
}
const dotsText = (codes?: string[]) => (codes?.length ? ` · issues: ${codes.map((code) => REASON_LABELS[code] ?? code).join(', ')}` : '')
import { useChartTipApi } from './ChartTip'

export const CATEGORY_LABELS: Record<SlotCategory, string> = {
  ok: 'Usable',
  missing: 'Missing (planned slot, no file)',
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

function clamp(value: number, low: number, high: number) {
  return Math.max(low, Math.min(high, value))
}

/**
 * 7 days × 16 hours. The cell grid is one tab stop: arrow keys move the active cell, Enter opens that day,
 * and the line under the grid states the active cell (keyboard and hover alike, not title-only).
 */
/** The three parts of one day row (label, hour cells, total), for the row-expands-into-the-day transition. */
function rowParts(element: Element, rowIndex: number): Array<Element | undefined> {
  const body = element.closest('.heat-body')
  return [
    body?.querySelectorAll('.heat-labels .heat-day')[rowIndex],
    body?.querySelectorAll('.heat-grid .heat-cells')[rowIndex],
    body?.querySelectorAll('.heat-totals .heat-total')[rowIndex],
  ]
}

/** An issue marked on the heatmap: cells "date|hour", outlined cells, night hour columns; label names it for screen readers. */
export interface HeatMark { cells: Set<string>; strong: Set<string>; columns: number[]; label: string }
/** The same on one day's 10-minute strip: slot indexes. */
export interface SlotMark { cells: Set<number>; strong: Set<number>; columns: number[]; label: string }

function markClass<K>(mark: { cells: Set<K>; strong: Set<K> } | null | undefined, key: K) {
  if (!mark) return ''
  return mark.strong.has(key) ? ' is-marked is-marked-strong' : mark.cells.has(key) ? ' is-marked' : ' is-unmarked'
}

export function HeatStrip({ quality, dates, dayHref, mark = null, dots, spans = [] }: { quality: CameraQuality | undefined; dates: string[]; dayHref: (date: string, hour?: number) => string; mark?: HeatMark | null; dots?: Map<string, string[]>; spans?: string[] }) {
  const cellText = (key: string) => dotsText([...(dots?.get(key) ?? []), ...spans])
  const navigate = useNavigate()
  const id = useId()
  const [active, setActive] = useState<{ row: number; col: number } | null>(null)
  const byMouse = useRef(false)
  const rows = dates.map((date) => ({ date, day: quality?.days.get(date), cells: hourCells(quality?.days.get(date)) }))
  const current = active ? rows[active.row] : null
  const detail = current && active ? hourTitle(current.date, current.cells[active.col]) + cellText(`${current.date}|${current.cells[active.col].hour}`) : 'Use the arrow keys or hover a cell for its detail; Enter or click opens that hour of the day.'
  const tip = useChartTipApi()
  useEffect(() => {
    const element = active ? document.getElementById(`${id}-${active.row}-${active.col}`) : null
    if (element && current && active) tip.show(hourTitle(current.date, current.cells[active.col]) + cellText(`${current.date}|${current.cells[active.col].hour}`), element)
    else tip.hide()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active?.row, active?.col])
  // Leaving the page (e.g. a cell click opens the day) must not leave the tooltip behind.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => () => tip.hide(), [])

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const position = active ?? { row: 0, col: 0 }
    const moves: Record<string, [number, number]> = { ArrowRight: [0, 1], ArrowLeft: [0, -1], ArrowDown: [1, 0], ArrowUp: [-1, 0] }
    if (moves[event.key]) {
      event.preventDefault()
      const [dr, dc] = active ? moves[event.key] : [0, 0]
      byMouse.current = false
      setActive({ row: clamp(position.row + dr, 0, rows.length - 1), col: clamp(position.col + dc, 0, HOURS.length - 1) })
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault()
      setActive({ row: position.row, col: event.key === 'Home' ? 0 : HOURS.length - 1 })
    } else if (event.key === 'Enter' && active) {
      event.preventDefault()
      const cell = document.getElementById(`${id}-${active.row}-${active.col}`)
      if (cell) markDrillOrigin(rowParts(cell, active.row))
      navigate(dayHref(rows[active.row].date, rows[active.row].cells[active.col].hour))
    }
  }

  return (
    <div className={`heat-strip${mark ? ' has-mark' : ''}`}>
      {spans.length ? (
        <div className="heat-row heat-span-row">
          <span className="heat-day" aria-hidden="true" />
          <div className="heat-span-cell"><IssueSpanFlags codes={spans} unit="hour" /></div>
          <span className="heat-total" aria-hidden="true" />
        </div>
      ) : null}
      <div className="heat-row heat-head" aria-hidden="true">
        <span className="heat-day">Day</span>
        <div className="heat-cells">
          {HOURS.map((hour) => <span key={hour} className={`heat-hour${mark?.columns.includes(hour) ? ' is-marked-col' : ''}`}>{String(hour).padStart(2, '0')}</span>)}
        </div>
        <span className="heat-total">Usable</span>
      </div>
      <div className="heat-body">
        <div className="heat-labels">
          {rows.map(({ date, day }) => (
            <Link key={date} to={dayHref(date)} onClick={(event) => markDrillOrigin(rowParts(event.currentTarget, dates.indexOf(date)))} className="heat-day heat-day-link" aria-label={`${dayText(date, true)}: ${day ? `${day.counts.ok} of ${day.planned} slots usable` : 'no slots'}. Open the day`}>
              {dayText(date, true)}
            </Link>
          ))}
        </div>
        <div
          className="heat-grid"
          role="grid"
          tabIndex={0}
          aria-label="Usable photos by day and hour. Arrow keys move, Enter opens that hour of the day."
          aria-activedescendant={active ? `${id}-${active.row}-${active.col}` : undefined}
          onKeyDown={onKeyDown}
          onFocus={() => { if (!active) setActive({ row: 0, col: 0 }) }}
          onMouseLeave={() => { if (byMouse.current) setActive(null) }}
          onBlur={() => setActive(null)}
        >
          {rows.map(({ date, cells }, rowIndex) => (
            <div key={date} className="heat-cells" role="row">
              {cells.map((cell, colIndex) => (
                <span
                  key={cell.hour}
                  id={`${id}-${rowIndex}-${colIndex}`}
                  role="gridcell"
                  aria-label={`${cell.usable > 0 && cell.usable < cell.planned ? `${cell.usable}/${cell.planned} ` : ''}${hourTitle(date, cell)}${cellText(`${date}|${cell.hour}`)}${mark?.cells.has(`${date}|${cell.hour}`) ? ` · marked: ${mark.label}` : ''}`}
                  className={`heat-cell cat-${cell.category}${active?.row === rowIndex && active.col === colIndex ? ' is-active' : ''}${markClass(mark, `${date}|${cell.hour}`)}`}
                  onMouseEnter={() => { byMouse.current = true; setActive({ row: rowIndex, col: colIndex }) }}
                  onClick={(event) => { tip.hide(); markDrillOrigin(rowParts(event.currentTarget, rowIndex)); navigate(dayHref(date, cell.hour)) }}
                >
                  {cell.usable > 0 && cell.usable < cell.planned ? <span className="heat-count" aria-hidden="true">{cell.usable}/{cell.planned}</span> : null}
                  <IssueDots codes={dots?.get(`${date}|${cell.hour}`)} />
                </span>
              ))}
            </div>
          ))}
        </div>
        <div className="heat-totals" aria-hidden="true">
          {rows.map(({ date, day }) => (
            <span key={date} className="heat-total num">{day && day.planned > 0 ? usableText((day.counts.ok / day.planned) * 100) : <NotAvailable />}</span>
          ))}
        </div>
      </div>
      <p className="cell-detail" aria-live="polite">{detail}</p>
    </div>
  )
}

function slotLabel(day: DayQuality, index: number, mark?: SlotMark | null, dots?: Map<number, string[]>, spans: string[] = []) {
  const slot = day.slots[index]
  const hour = String(HOURS[Math.floor(index / SLOTS_PER_HOUR)]).padStart(2, '0')
  const minute = (index % SLOTS_PER_HOUR) * 10
  const range = `${hour}:${String(minute).padStart(2, '0')}–${hour}:${String(minute + 9).padStart(2, '0')}`
  const photo = day.slots[index] && day.slots[index]?.status !== 'missing'
  const marked = `${dotsText(photo ? [...(dots?.get(index) ?? []), ...spans] : dots?.get(index))}${mark?.cells.has(index) ? ` · marked: ${mark.label}` : ''}`
  if (!slot) return `${range} · no planned slot`
  return `${range} · ${CATEGORY_LABELS[categoryOf(slot.status)]} · ${slot.status === 'missing' ? 'expected' : 'photo saved'} ${slot.ts.slice(11, 19)} (file-name time)${marked}`
}

/** One day's 10-minute buckets, including an optional final slot. One tab stop; arrows move. */
export function SlotStrip({ day, highlight, selected = null, onSelect, mark = null, dots, spans = [] }: { day: DayQuality; highlight?: [number, number]; selected?: number | null; onSelect?: (index: number) => void; mark?: SlotMark | null; dots?: Map<number, string[]>; spans?: string[] }) {
  const id = useId()
  const [active, setActive] = useState<number | null>(null)
  const captionIndex = active ?? selected
  const slotByMouse = useRef(false)
  const last = day.slots.length - 1
  const tip = useChartTipApi()
  useEffect(() => {
    const element = active != null ? document.getElementById(`${id}-${active}`) : null
    if (element && active != null) tip.show(slotLabel(day, active, mark, dots, spans), element)
    else tip.hide()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active])

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const steps: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: SLOTS_PER_HOUR, ArrowUp: -SLOTS_PER_HOUR }
    if (steps[event.key] != null) {
      event.preventDefault()
      slotByMouse.current = false
      const from = active ?? selected
      const target = from == null ? 0 : clamp(from + steps[event.key], 0, last)
      setActive(target)
      if (onSelect && day.slots[target]) onSelect(target)
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault()
      setActive(event.key === 'Home' ? 0 : last)
    } else if ((event.key === 'Enter' || event.key === ' ') && onSelect && active != null && day.slots[active]) {
      event.preventDefault()
      onSelect(active)
    }
  }

  return (
    <>
      <IssueSpanFlags codes={spans} unit="slot" />
      <div
        className={`slot-strip${onSelect ? ' is-pickable' : ''}${mark ? ' has-mark' : ''}`}
        role="listbox"
        tabIndex={0}
        aria-label={`10-minute slots on ${dayText(day.date)}. Arrow keys move between slots.`}
        aria-activedescendant={captionIndex != null ? `${id}-${captionIndex}` : undefined}
        onKeyDown={onKeyDown}
        onFocus={() => { if (active == null) setActive(selected ?? 0) }}
        onMouseLeave={() => { if (slotByMouse.current) setActive(null) }}
        onBlur={() => setActive(null)}
      >
        {HOURS.map((hour, hourIndex) => (
          <div key={hour} className={`slot-hour${highlight ? (hour >= highlight[0] && hour <= highlight[1] ? ' is-highlight' : mark ? '' : ' is-dim') : ''}`} role="presentation">
            <span className={`slot-hour-label${mark?.columns.includes(hour) ? ' is-marked-col' : ''}`} aria-hidden="true">{String(hour).padStart(2, '0')}</span>
            <div className="slot-hour-cells" role="presentation">
              {day.slots.slice(hourIndex * SLOTS_PER_HOUR, (hourIndex + 1) * SLOTS_PER_HOUR).map((slot, index) => {
                const slotIndex = hourIndex * SLOTS_PER_HOUR + index
                return (
                  <motion.span
                    key={`${day.date}-${slotIndex}`}
                    id={`${id}-${slotIndex}`}
                    role="option"
                    aria-selected={captionIndex === slotIndex}
                    aria-label={slotLabel(day, slotIndex, mark, dots, spans)}
                    className={`slot-cell cat-${categoryOf(slot?.status)}${active === slotIndex ? ' is-active' : ''}${selected === slotIndex ? ' is-selected' : ''}${markClass(mark, slotIndex)}`}
                    onMouseEnter={() => { slotByMouse.current = true; setActive(slotIndex) }}
                    onClick={onSelect && slot ? () => { setActive(slotIndex); onSelect(slotIndex) } : undefined}
                    initial={{ opacity: 0, scaleY: 0.4 }}
                    animate={{ opacity: 1, scaleY: 1 }}
                    transition={{ duration: 0.2, delay: slotIndex * 0.002 }}
                  >
                    <IssueDots codes={dots?.get(slotIndex)} />
                  </motion.span>
                )
              })}
            </div>
          </div>
        ))}
      </div>
      <p className="cell-detail" aria-live="polite">{captionIndex != null ? `${onSelect ? 'Photo below: ' : ''}${slotLabel(day, captionIndex, mark, dots, spans)}` : 'Use the arrow keys or hover a block for its status and file-name time.'}</p>
    </>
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

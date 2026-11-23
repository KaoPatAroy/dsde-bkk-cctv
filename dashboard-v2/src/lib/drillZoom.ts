// "The clicked day row expands into the day": when a heatmap row or cell opens the day page, a copy of the
// clicked row (its 16 hour cells, same colours) stays where it was, then each hour cell grows into that
// hour's block of the 10-minute strip, the hour numbers of the heatmap header fly to the strip's hour
// labels, and the row's band grows into the strip's card. The real strip
// fades in under it as the copy fades out. Skipped with prefers-reduced-motion.
import { useLayoutEffect } from 'react'
import { useReducedMotion } from 'motion/react'

interface CellShot {
  rect: DOMRect
  style: Partial<CSSStyleDeclaration>
  text: string
}

interface HourShot {
  rect: DOMRect
  text: string
  color: string
  fontSize: string
  fontWeight: string
}

interface Origin {
  band: DOMRect | null
  cells: CellShot[]
  hours: HourShot[]
  label: { rect: DOMRect; text: string } | null
  at: number
}

let origin: Origin | null = null

function union(rects: DOMRect[]): DOMRect | null {
  if (!rects.length) return null
  const left = Math.min(...rects.map((rect) => rect.left))
  const top = Math.min(...rects.map((rect) => rect.top))
  const right = Math.max(...rects.map((rect) => rect.right))
  const bottom = Math.max(...rects.map((rect) => rect.bottom))
  return new DOMRect(left, top, right - left, bottom - top)
}

/** Box of the text glyphs themselves (not the element), so a centred and a left-aligned number line up. */
function textRect(element: Element): DOMRect {
  const range = document.createRange()
  range.selectNodeContents(element)
  const rect = range.getBoundingClientRect()
  return rect.width ? rect : element.getBoundingClientRect()
}

const COPIED = ['backgroundColor', 'backgroundImage', 'backgroundSize', 'backgroundPosition', 'border', 'borderRadius', 'boxShadow', 'color', 'fontSize', 'fontWeight'] as const

/** Call just before navigating: the day row's parts (label, hour cells row, total). The hour cells are copied. */
export function markDrillOrigin(rowParts: Array<Element | null | undefined>): void {
  const parts = rowParts.filter((part): part is Element => part != null)
  const cellsRow = parts.find((part) => part.classList.contains('heat-cells'))
  const labelEl = parts.find((part) => part.classList.contains('heat-day'))
  const cells = cellsRow
    ? [...cellsRow.querySelectorAll<HTMLElement>('.heat-cell')].map((cell) => {
      const computed = getComputedStyle(cell)
      const style: Partial<CSSStyleDeclaration> = {}
      COPIED.forEach((key) => { (style as Record<string, string>)[key] = computed[key] as string })
      return { rect: cell.getBoundingClientRect(), style, text: cell.textContent ?? '' }
    })
    : []
  const head = cellsRow?.closest('.heat-strip')?.querySelectorAll<HTMLElement>('.heat-head .heat-hour') ?? []
  const hours = [...head].map((hour) => {
    const computed = getComputedStyle(hour)
    return { rect: textRect(hour), text: hour.textContent ?? '', color: computed.color, fontSize: computed.fontSize, fontWeight: computed.fontWeight }
  })
  origin = {
    band: union(parts.map((part) => part.getBoundingClientRect())),
    cells,
    hours,
    label: labelEl ? { rect: labelEl.getBoundingClientRect(), text: labelEl.textContent ?? '' } : null,
    at: performance.now(),
  }
}

const EASE = 'cubic-bezier(0.2, 0, 0, 1)'
const MORPH_MS = 560

const box = (r: DOMRect) => ({ left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` })

/** Rect of an element as it will be once its sliding drill pane has settled (the pane's own offset removed). */
function settledRect(element: Element): DOMRect {
  const rect = element.getBoundingClientRect()
  const pane = element.closest('.drill-pane')
  const matrix = pane ? new DOMMatrixReadOnly(getComputedStyle(pane).transform === 'none' ? undefined : getComputedStyle(pane).transform) : null
  return matrix ? new DOMRect(rect.left - matrix.m41, rect.top - matrix.m42, rect.width, rect.height) : rect
}

/** On the opened day page: morph the marked row into `stripSelector` (the 10-minute strip). */
export function useZoomFromOrigin(pageSelector: string, stripSelector: string, ready: boolean): void {
  const reduce = useReducedMotion()
  useLayoutEffect(() => {
    if (!ready) return
    // Read, not consumed yet: React StrictMode runs this effect twice in dev; the mark is cleared once the morph starts.
    const from = origin
    if (!from || !from.cells.length || performance.now() - from.at > 2500 || reduce) return
    const strip = document.querySelector<HTMLElement>(stripSelector)
    if (!strip) return

    // Before the first paint: the copy of the clicked row sits exactly where the row was; the real strip is hidden.
    const layer = document.createElement('div')
    layer.className = 'drill-morph'
    layer.setAttribute('aria-hidden', 'true')
    const band = document.createElement('div')
    band.className = 'drill-morph-band'
    Object.assign(band.style, box(from.band ?? from.cells[0].rect))
    layer.appendChild(band)
    let label: HTMLDivElement | null = null
    if (from.label) {
      label = document.createElement('div')
      label.className = 'drill-morph-label'
      label.textContent = from.label.text
      Object.assign(label.style, box(from.label.rect))
      layer.appendChild(label)
    }
    const blocks = from.cells.map((cell) => {
      const block = document.createElement('div')
      block.className = 'drill-morph-cell'
      Object.assign(block.style, cell.style, box(cell.rect))
      if (cell.text) {
        const text = document.createElement('span')
        text.textContent = cell.text
        block.appendChild(text)
      }
      layer.appendChild(block)
      return block
    })
    const numbers = from.hours.map((hour) => {
      const number = document.createElement('span')
      number.className = 'drill-morph-hour'
      number.textContent = hour.text
      Object.assign(number.style, { left: `${hour.rect.left}px`, top: `${hour.rect.top}px`, color: hour.color, fontSize: hour.fontSize, fontWeight: hour.fontWeight })
      layer.appendChild(number)
      return number
    })
    document.body.appendChild(layer)
    strip.classList.add('is-morphing')
    const page = document.querySelector<HTMLElement>(pageSelector)
    page?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 380, delay: 120, easing: 'ease-out', fill: 'backwards' })

    const animations: Animation[] = []
    let done = false
    const finish = () => {
      if (done) return
      done = true
      strip.classList.remove('is-morphing')
      layer.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, easing: 'ease-out' }).onfinish = () => layer.remove()
    }

    // Two frames: the scroll-to-top has run, so the strip's position is final.
    const raf = requestAnimationFrame(() => requestAnimationFrame(() => {
      origin = null
      const hours = [...strip.querySelectorAll<HTMLElement>('.slot-hour')]
      const card = strip.closest('.panel') ?? strip
      // The band fades as it lands, so it never hides the real card's title underneath.
      const cardRect = box(settledRect(card))
      animations.push(band.animate([
        { ...box(from.band ?? from.cells[0].rect), opacity: 1 },
        { ...cardRect, opacity: 1, offset: 0.75 },
        { ...cardRect, opacity: 0 },
      ], { duration: MORPH_MS, easing: EASE, fill: 'forwards' }))
      if (label) animations.push(label.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing: 'ease-out', fill: 'forwards' }))
      blocks.forEach((block, index) => {
        const hour = hours[index]
        const target = hour?.querySelector('.slot-hour-cells') ?? hour
        if (!target) return
        const dim = hour.classList.contains('is-dim')
        const lit = hour.classList.contains('is-highlight')
        const start = { ...box(from.cells[index].rect), filter: 'none' }
        const end = {
          ...box(settledRect(target)),
          filter: dim ? 'grayscale(0.7) brightness(1.3)' : 'none',
          boxShadow: lit ? '0 0 0 2px var(--accent)' : 'none',
        }
        animations.push(block.animate([start, end], { duration: MORPH_MS, delay: Math.abs(index - (from.cells.length - 1) / 2) * 6, easing: EASE, fill: 'forwards' }))
        const text = block.firstElementChild
        if (text) animations.push(text.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: 'forwards' }))
      })
      // The header's hour numbers fly down to the strip's hour labels (same number, new place and colour).
      numbers.forEach((number, index) => {
        const shot = from.hours[index]
        const targetLabel = hours[index]?.querySelector('.slot-hour-label')
        if (!targetLabel) return
        const to = settledRect(targetLabel)
        const glyphs = textRect(targetLabel)
        const computed = getComputedStyle(targetLabel)
        const delay = Math.abs(index - (numbers.length - 1) / 2) * 6
        animations.push(number.animate([
          { left: `${shot.rect.left}px`, top: `${shot.rect.top}px`, color: shot.color, fontSize: shot.fontSize, fontWeight: shot.fontWeight },
          { left: `${to.left + (glyphs.left - targetLabel.getBoundingClientRect().left)}px`, top: `${to.top + (glyphs.top - targetLabel.getBoundingClientRect().top)}px`, color: computed.color, fontSize: computed.fontSize, fontWeight: computed.fontWeight },
        ], { duration: MORPH_MS, delay, easing: EASE, fill: 'forwards' }))
      })
      Promise.all(animations.map((animation) => animation.finished)).then(finish, finish)
    }))
    // Safety net only (e.g. a background tab that never runs the animations).
    const safety = window.setTimeout(finish, MORPH_MS + 3000)
    return () => {
      cancelAnimationFrame(raf)
      window.clearTimeout(safety)
      animations.forEach((animation) => animation.cancel())
      strip.classList.remove('is-morphing')
      layer.remove()
    }
  }, [ready, pageSelector, stripSelector, reduce])
}

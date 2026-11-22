// "The row opens up into the day": when a heatmap row or cell opens the day page, the new page starts
// clipped to the clicked day row and expands to full size, then a ghost box carries the clicked cell to
// the hour it became (outlined in the 10-minute strip). Skipped with prefers-reduced-motion.
import { useLayoutEffect } from 'react'
import { useReducedMotion } from 'motion/react'

interface Origin {
  row: DOMRect | null
  cell: DOMRect | null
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

/** Call just before navigating: the day row's parts (label, cells, total) and, for a cell click, the cell. */
export function markDrillOrigin(rowParts: Array<Element | null | undefined>, cell?: Element | null): void {
  const row = union(rowParts.filter((part): part is Element => part != null).map((part) => part.getBoundingClientRect()))
  origin = { row, cell: cell ? cell.getBoundingClientRect() : null, at: performance.now() }
}

const EASE = 'cubic-bezier(0.2, 0, 0, 1)'

/** On the opened page: expand `pageSelector` from the marked row, then fly the cell to `targetSelector`. */
export function useZoomFromOrigin(pageSelector: string, targetSelector: string, ready: boolean): void {
  const reduce = useReducedMotion()
  useLayoutEffect(() => {
    if (!ready) return
    const from = origin
    origin = null
    if (!from || performance.now() - from.at > 2500 || reduce) return
    let ghost: HTMLDivElement | null = null
    const page = document.querySelector<HTMLElement>(pageSelector)
    // Start the expand before the first paint, so the new page appears as the clicked row and never flashes full.
    if (page && from.row) {
      const box = page.getBoundingClientRect()
      const inset = [from.row.top - box.top, box.right - from.row.right, box.bottom - from.row.bottom, from.row.left - box.left]
        .map((value) => `${Math.max(0, value)}px`).join(' ')
      page.animate(
        [{ clipPath: `inset(${inset} round 10px)`, opacity: 0.9 }, { clipPath: 'inset(0px 0px 0px 0px round 0px)', opacity: 1 }],
        { duration: 480, easing: EASE },
      )
    }
    // Two frames: the scroll-to-top has settled, so the target rect is final.
    const raf = requestAnimationFrame(() => requestAnimationFrame(() => {
      const target = document.querySelector(targetSelector)
      if (!target) return
      if (from.cell) {
        const to = target.getBoundingClientRect()
        ghost = document.createElement('div')
        ghost.className = 'drill-ghost'
        ghost.setAttribute('aria-hidden', 'true')
        document.body.appendChild(ghost)
        const rect = (r: DOMRect) => ({ left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` })
        const animation = ghost.animate(
          [{ ...rect(from.cell), opacity: 0.95 }, { ...rect(from.cell), opacity: 0.95, offset: 0.3 }, { ...rect(to), opacity: 0.9, offset: 0.85 }, { ...rect(to), opacity: 0 }],
          { duration: 900, easing: EASE, fill: 'forwards' },
        )
        animation.onfinish = () => ghost?.remove()
      }
      target.animate([{ boxShadow: '0 0 0 8px rgba(37, 99, 235, 0.25)' }, { boxShadow: '0 0 0 0 rgba(37, 99, 235, 0)' }], { duration: 700, delay: from.cell ? 760 : 420, easing: 'ease-out' })
    }))
    return () => { cancelAnimationFrame(raf); ghost?.remove() }
  }, [ready, pageSelector, targetSelector, reduce])
}

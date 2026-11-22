// "Zoom into the cell": when a heatmap cell (or day) opens the day page, a ghost box flies from the
// clicked cell to the part of the new page that shows it (the outlined hour in the 10-minute strip), so
// the day reads as the inside of what was clicked. Skipped with prefers-reduced-motion.
import { useLayoutEffect } from 'react'
import { useReducedMotion } from 'motion/react'

let origin: { rect: DOMRect; at: number } | null = null

/** Call on the clicked element just before navigating. */
export function markDrillOrigin(element: Element | null | undefined): void {
  origin = element ? { rect: element.getBoundingClientRect(), at: performance.now() } : null
}

/** On the opened page: fly a ghost from the marked element to `targetSelector` once `ready`. */
export function useZoomFromOrigin(targetSelector: string, ready: boolean): void {
  const reduce = useReducedMotion()
  useLayoutEffect(() => {
    if (!ready) return
    const from = origin
    origin = null
    if (!from || performance.now() - from.at > 2500 || reduce) return
    let ghost: HTMLDivElement | null = null
    // Two frames: the drill slide and the scroll-to-top have settled, so the target rect is final.
    const raf = requestAnimationFrame(() => requestAnimationFrame(() => {
      const target = document.querySelector(targetSelector)
      if (!target) return
      const to = target.getBoundingClientRect()
      ghost = document.createElement('div')
      ghost.className = 'drill-ghost'
      ghost.setAttribute('aria-hidden', 'true')
      document.body.appendChild(ghost)
      const box = (rect: DOMRect) => ({ left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` })
      const animation = ghost.animate(
        [{ ...box(from.rect), opacity: 0.95 }, { ...box(to), opacity: 0.9, offset: 0.75 }, { ...box(to), opacity: 0 }],
        { duration: 560, easing: 'cubic-bezier(0.2, 0, 0, 1)', fill: 'forwards' },
      )
      animation.onfinish = () => ghost?.remove()
      target.animate([{ boxShadow: '0 0 0 8px rgba(37, 99, 235, 0.25)' }, { boxShadow: '0 0 0 0 rgba(37, 99, 235, 0)' }], { duration: 700, delay: 420, easing: 'ease-out' })
    }))
    return () => { cancelAnimationFrame(raf); ghost?.remove() }
  }, [ready, targetSelector, reduce])
}

import { useEffect, useRef } from 'react'

const FOCUSABLE = 'button:not([disabled]), a[href], input, select, textarea, summary, [tabindex]:not([tabindex="-1"])'

/**
 * Small popover behaviour: on open, focus moves into the panel; Escape or a click outside closes it;
 * on close, focus returns to the trigger (unless the user clicked somewhere else).
 */
export function usePopover<TTrigger extends HTMLElement = HTMLButtonElement, TPanel extends HTMLElement = HTMLDivElement>(open: boolean, close: () => void) {
  const triggerRef = useRef<TTrigger>(null)
  const panelRef = useRef<TPanel>(null)
  const closeRef = useRef(close)
  closeRef.current = close

  useEffect(() => {
    if (!open) return
    const panel = panelRef.current
    const first = panel?.querySelector<HTMLElement>(FOCUSABLE)
    ;(first ?? panel)?.focus()

    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      closeRef.current()
    }
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node
      if (panelRef.current?.contains(target) || triggerRef.current?.contains(target)) return
      closeRef.current()
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onPointerDown)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('mousedown', onPointerDown)
      const active = document.activeElement
      if (!active || active === document.body || panel?.contains(active)) triggerRef.current?.focus()
    }
  }, [open])

  return { triggerRef, panelRef }
}

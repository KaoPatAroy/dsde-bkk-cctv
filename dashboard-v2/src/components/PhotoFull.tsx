import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Maximize2, X } from 'lucide-react'
import { useLocation } from 'react-router-dom'
import { PHOTO_FULL } from '../lib/wording'

/**
 * Full-screen photo, shared by the day viewer (video frames) and the hourly-photo fallback.
 *
 * Same pattern as the expanded map: the view fills the whole window, opening pushes one history entry (browser
 * Back closes it), Esc closes it, focus moves in and is trapped, then returns to the button. On top of that the
 * browser is asked for real full screen; when that is refused or unsupported the window-filling view stands alone.
 * Leaving the browser's full screen closes the view, and closing the view leaves the browser's full screen.
 */
export const PHOTO_FULL_BODY_CLASS = 'has-photo-full'

function isTyping(target: EventTarget | null) {
  return target instanceof HTMLElement && Boolean(target.closest('input:not([type="checkbox"]):not([type="radio"]), textarea, select, [contenteditable]'))
}

export function usePhotoFullscreen(rootRef: RefObject<HTMLElement | null>, onKey?: (event: KeyboardEvent) => void) {
  const [open, setOpen] = useState(false)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const openRef = useRef(false)
  openRef.current = open
  const pushed = useRef(false)
  const pushedLength = useRef(0)
  const native = useRef(false)
  const wasOpen = useRef(false)
  const keyRef = useRef(onKey)
  keyRef.current = onKey

  // The page's own URL can change while this is open (stepping rewrites ?slot= in place). Going back to the entry
  // pushed on open would bring the old URL back, so the URL the page had is put back and the router told.
  const hrefRef = useRef('')
  // Re-render on every router URL change (the page may rewrite ?slot= after its own render). A Back press shows
  // the old URL before our handler runs; that URL must not replace the one we keep.
  const location = useLocation()
  const acceptedKey = useRef<string | null>(null)
  const seenKeys = useRef(new Set<string>())
  useEffect(() => {
    if (!openRef.current) { seenKeys.current.clear(); acceptedKey.current = null; return }
    // Stepping always makes a new router entry; a key seen before means Back went to an older entry.
    if (seenKeys.current.has(location.key) && location.key !== acceptedKey.current) return
    seenKeys.current.add(location.key)
    acceptedKey.current = location.key
    hrefRef.current = window.location.href
  })
  const close = useCallback((viaHistory = false) => {
    setOpen(false)
    if (!pushed.current) return
    pushed.current = false
    const href = hrefRef.current
    const restore = () => {
      if (!href || window.location.href === href) return
      window.history.replaceState(window.history.state, '', href)
      window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }))
    }
    if (viaHistory) { restore(); return }
    // Only when our entry is still the newest one (the page may have pushed its own since).
    if (window.history.length === pushedLength.current) {
      window.addEventListener('popstate', restore, { once: true })
      window.history.back()
    }
  }, [])
  const closeRef = useRef(close)
  closeRef.current = close
  const openFull = useCallback(() => {
    if (openRef.current) return
    setOpen(true)
    window.history.pushState({ ...(window.history.state ?? {}), photoFull: true }, '')
    pushed.current = true
    pushedLength.current = window.history.length
  }, [])
  const toggle = useCallback(() => { if (openRef.current) closeRef.current(); else openFull() }, [openFull])

  // F opens and closes it, except while typing in a field or when the expanded map is open.
  useEffect(() => {
    const onF = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.repeat) return
      if (event.key !== 'f' && event.key !== 'F') return
      if (document.body.classList.contains('has-map-expanded') || isTyping(event.target)) return
      // Another photo view (or a dialog) already has the window: this one stays quiet.
      if (!openRef.current && document.body.classList.contains(PHOTO_FULL_BODY_CLASS)) return
      event.preventDefault()
      toggle()
    }
    window.addEventListener('keydown', onF)
    return () => window.removeEventListener('keydown', onF)
  }, [toggle])

  useEffect(() => {
    const root = rootRef.current
    if (!open) {
      if (wasOpen.current) {
        wasOpen.current = false
        // Closing (Esc, F, either button, Back) returns focus to the button that opened it.
        buttonRef.current?.focus({ preventScroll: true })
      }
      return
    }
    wasOpen.current = true
    document.body.classList.add(PHOTO_FULL_BODY_CLASS)
    root?.focus({ preventScroll: true })
    if (root && typeof root.requestFullscreen === 'function') {
      root.requestFullscreen().then(
        () => {
          if (!openRef.current) { void document.exitFullscreen?.().catch(() => undefined); return }
          native.current = true
        },
        () => undefined,
      )
    }
    const onKeyDown = (event: KeyboardEvent) => {
      const frame = rootRef.current
      if (event.key === 'Tab' && frame) {
        const items = Array.from(frame.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])'))
          .filter((item) => item.getClientRects().length > 0)
        if (items.length === 0) { event.preventDefault(); return }
        const active = document.activeElement
        if (!active || !frame.contains(active) || active === frame) { event.preventDefault(); items[event.shiftKey ? items.length - 1 : 0].focus() }
        else if (event.shiftKey && active === items[0]) { event.preventDefault(); items[items.length - 1].focus() }
        else if (!event.shiftKey && active === items[items.length - 1]) { event.preventDefault(); items[0].focus() }
        return
      }
      if (event.key === 'Escape') {
        // An open tip takes the first Esc.
        if ((event.target as HTMLElement | null)?.closest?.('.info-tip-btn[aria-expanded="true"]')) return
        event.preventDefault()
        closeRef.current()
        return
      }
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return
      keyRef.current?.(event)
    }
    const onPop = () => { if (pushed.current && openRef.current) closeRef.current(true) }
    const onFullscreen = () => { if (!document.fullscreenElement && native.current) { native.current = false; closeRef.current() } }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('popstate', onPop)
    document.addEventListener('fullscreenchange', onFullscreen)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('popstate', onPop)
      document.removeEventListener('fullscreenchange', onFullscreen)
      document.body.classList.remove(PHOTO_FULL_BODY_CLASS)
      if (native.current) {
        native.current = false
        if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined)
      }
    }
  }, [open, rootRef])

  // Leaving the page while it is open must not strand the history entry or the browser's full screen.
  useEffect(() => () => {
    document.body.classList.remove(PHOTO_FULL_BODY_CLASS)
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined)
  }, [])

  return { open, openFull, closeFull: close, buttonRef }
}

/** The photo itself is the full-screen button; a small corner icon shows on hover, on focus and on touch screens. */
export function FullscreenButton({ buttonRef, onOpen }: { buttonRef: RefObject<HTMLButtonElement | null>; onOpen: () => void }) {
  return (
    <button ref={buttonRef} type="button" className="photo-full-btn" onClick={(event) => { event.stopPropagation(); onOpen() }} aria-label={PHOTO_FULL.openLabel} aria-keyshortcuts="F" title={PHOTO_FULL.openTitle}>
      <span className="photo-full-icon"><Maximize2 size={16} aria-hidden="true" /></span>
    </button>
  )
}

/** The slim bar under the photo in full screen: facts on the left, controls on the right. */
export function FullBar({ facts, children, onClose, legend }: { facts: ReactNode; children?: ReactNode; onClose: () => void; legend?: ReactNode }) {
  return (
    <div className="photo-full-bar">
      {legend}
      <div className="photo-full-facts">{facts}</div>
      <div className="photo-full-controls" role="group" aria-label={PHOTO_FULL.controls}>
        {children}
        <button type="button" className="photo-full-ctl" onClick={onClose} aria-label={PHOTO_FULL.closeLabel} title={PHOTO_FULL.closeTitle}>
          <X size={16} aria-hidden="true" />{PHOTO_FULL.close} <kbd>Esc</kbd>
        </button>
      </div>
    </div>
  )
}

/** Colour key for the boxes drawn on the photo (same swatches as the day viewer's legend). */
export function BoxKey({ items }: { items: Array<{ label: string; color: string }> }) {
  return (
    <ul className="photo-full-key" aria-label={PHOTO_FULL.boxKey}>
      {items.map((item) => (
        <li key={item.label}><span className="snap-swatch" style={{ borderColor: item.color }} aria-hidden="true" />{item.label}</li>
      ))}
    </ul>
  )
}

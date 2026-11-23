// One shared hover/focus tooltip for every chart mark (no native title tooltips on marks).
import { createContext, useCallback, useContext, useEffect, useRef, useState, type FocusEvent, type MouseEvent, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'

interface TipState {
  text: string
  x: number
  y: number
}

interface TipApi {
  show: (text: string, element: Element) => void
  hide: () => void
}

const TipContext = createContext<TipApi>({ show: () => {}, hide: () => {} })

export function ChartTipProvider({ children }: { children: ReactNode }) {
  const [tip, setTip] = useState<TipState | null>(null)
  const source = useRef<Element | null>(null)
  const location = useLocation()
  const show = useCallback((text: string, element: Element) => {
    const rect = element.getBoundingClientRect()
    source.current = element
    setTip({ text, x: rect.left + rect.width / 2, y: rect.top })
  }, [])
  const hide = useCallback(() => { source.current = null; setTip(null) }, [])
  // Any navigation (route, sub-view, chart/table switch in the URL) hides it.
  useEffect(() => { hide() }, [location.pathname, location.search, hide])
  // A source mark that unmounts (e.g. chart swapped for its table) takes its tooltip with it.
  useEffect(() => {
    if (!tip) return
    const timer = window.setInterval(() => {
      if (source.current && !source.current.isConnected) hide()
    }, 250)
    return () => window.clearInterval(timer)
  }, [tip, hide])
  return (
    <TipContext.Provider value={{ show, hide }}>
      {children}
      {tip ? <div className="chart-tip" role="tooltip" style={{ left: tip.x, top: tip.y }}>{tip.text}</div> : null}
    </TipContext.Provider>
  )
}

/**
 * Props for a chart mark: hover and keyboard focus show the shared tooltip; the same text is the mark's
 * accessible name. `focusable` adds it to the tab order (use false inside roving-focus grids).
 */
export function useChartTip() {
  const { show, hide } = useContext(TipContext)
  return useCallback((text: string, focusable = true) => ({
    'aria-label': text,
    tabIndex: focusable ? 0 : -1,
    onMouseEnter: (event: MouseEvent<Element>) => show(text, event.currentTarget),
    onMouseLeave: hide,
    onFocus: (event: FocusEvent<Element>) => show(text, event.currentTarget),
    onBlur: hide,
  }), [show, hide])
}

/** Imperative access for roving grids (show the tip on the active cell). */
export function useChartTipApi() {
  return useContext(TipContext)
}

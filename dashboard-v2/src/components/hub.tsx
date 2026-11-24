// Hub primitives (pattern borrowed from the user's admin hub, not its code): one KPI tile, one panel
// header, an info tip, a details disclosure and the page header. Every page uses these.
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowRight, ChevronDown, Info } from 'lucide-react'
import { GLOSSARY } from '../lib/wording'

/**
 * Small "i" tip: opens on hover, focus and click. A click pins it open (a real mouse click comes after the
 * hover that already opened it, so a plain toggle would close it again); a second click, Escape or
 * leaving focus closes it. `children` adds visible text inside the button (e.g. "Terms").
 */
export function InfoTip({ text, label = 'More information', children }: { text: ReactNode; label?: string; children?: ReactNode }) {
  const id = useId()
  const [hover, setHover] = useState(false)
  const [focus, setFocus] = useState(false)
  const [pinned, setPinned] = useState(false)
  // The tip opens leftwards; near the left edge of the window it opens rightwards instead, so it stays on screen.
  const [start, setStart] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const place = () => { const box = button.current?.getBoundingClientRect(); if (box) setStart(box.right < 300) }
  const open = hover || focus || pinned
  const pop = useRef<HTMLSpanElement>(null)
  // Keep the pop inside the window and inside every ancestor that clips it (e.g. a scrolling side column):
  // shift it sideways, shrink it if the room is narrower than it, and flip it above when there is no room below.
  useLayoutEffect(() => {
    const node = pop.current
    if (!open || !node) return
    node.style.transform = ''
    node.style.top = ''
    node.style.bottom = ''
    node.style.maxWidth = ''
    node.style.maxHeight = ''
    node.style.overflowY = ''
    const margin = 8
    const bound = { left: margin, top: margin, right: window.innerWidth - margin, bottom: window.innerHeight - margin }
    for (let parent = node.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
      const style = getComputedStyle(parent)
      if (style.overflowX === 'visible' && style.overflowY === 'visible') continue
      const box = parent.getBoundingClientRect()
      if (style.overflowX !== 'visible') { bound.left = Math.max(bound.left, box.left + 4); bound.right = Math.min(bound.right, box.right - 4) }
      if (style.overflowY !== 'visible') { bound.top = Math.max(bound.top, box.top + 4); bound.bottom = Math.min(bound.bottom, box.bottom - 4) }
    }
    const room = bound.right - bound.left
    if (node.getBoundingClientRect().width > room) node.style.maxWidth = `${room}px`
    const rect = node.getBoundingClientRect()
    const dx = rect.left < bound.left ? bound.left - rect.left : rect.right > bound.right ? bound.right - rect.right : 0
    if (dx) node.style.transform = `translateX(${dx}px)`
    if (rect.bottom > bound.bottom && node.parentElement) {
      const anchor = node.parentElement.getBoundingClientRect()
      if (anchor.top - bound.top >= rect.height + 4) { node.style.top = 'auto'; node.style.bottom = '22px' }
      else { node.style.maxHeight = `${Math.max(120, bound.bottom - rect.top)}px`; node.style.overflowY = 'auto' }
    }
  }, [open, start])
  const close = () => { setHover(false); setFocus(false); setPinned(false) }
  // Escape closes an open tip first, however it was opened, before a full-screen view behind it sees the key.
  useEffect(() => {
    if (!open) return
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopImmediatePropagation()
      setHover(false); setFocus(false); setPinned(false)
    }
    window.addEventListener('keydown', onEscape, true)
    return () => window.removeEventListener('keydown', onEscape, true)
  }, [open])
  return (
    <span className="info-tip" onMouseEnter={() => { place(); setHover(true) }} onMouseLeave={() => setHover(false)}>
      <button
        ref={button}
        type="button"
        className={`info-tip-btn${children ? ' has-text' : ''}`}
        aria-label={label}
        aria-describedby={open ? id : undefined}
        aria-expanded={open}
        onClick={(event) => { event.preventDefault(); event.stopPropagation(); if (pinned) close(); else setPinned(true) }}
        onFocus={() => { place(); setFocus(true) }}
        onBlur={() => { setFocus(false); setPinned(false) }}
      >
        {children}
        <Info size={13} aria-hidden="true" />
      </button>
      {open ? <span ref={pop} role="tooltip" id={id} className={`info-tip-pop${start ? ' is-start' : ''}`}>{text}</span> : null}
    </span>
  )
}

/** The page's abbreviations and terms in one tip (expands BMA, OTP, MOT, LDD, pp, count ratio). */
export function GlossaryTip({ terms }: { terms: string[] }) {
  const known = terms.filter((term) => GLOSSARY[term])
  if (!known.length) return null
  return (
    <span className="glossary-tip">
      <InfoTip
        label={`Terms used on this page: ${known.join(', ')}`}
        text={<dl className="glossary-list">{known.map((term) => <div key={term}><dt>{term}</dt><dd>{GLOSSARY[term]}</dd></div>)}</dl>}
      >
        <span className="glossary-label">Terms</span>
      </InfoTip>
    </span>
  )
}

export interface KpiTileProps {
  label: ReactNode
  value: ReactNode
  /** One muted context line under the value. */
  meta?: ReactNode
  sub?: ReactNode
  /** Micro chart, top right (≈ 84 × 34). */
  spark?: ReactNode
  /** Whole tile opens this drill URL. */
  to?: string
  tone?: 'good' | 'warn' | 'bad'
  tip?: ReactNode
  /** Accessible name of the tip button (default "More information"). */
  tipLabel?: string
  /** Small chip in the label row (e.g. the AI tag). */
  flag?: ReactNode
  active?: boolean
  onClick?: () => void
  ariaLabel?: string
}

/** The one metric tile. With `to` (or `onClick`) the whole tile is the click target. */
export function KpiTile({ label, value, meta, sub, spark, to, tone, tip, tipLabel, flag, active, onClick, ariaLabel }: KpiTileProps) {
  const body = (
    <>
      <span className="kpi-label"><span className="kpi-name">{label}</span>{to || onClick ? <ArrowRight size={13} className="kpi-arrow" aria-hidden="true" /> : null}</span>
      <span className="kpi-value num">{value}</span>
      {/* One standard for every card: at most two short lines under the value; the full text is on hover. */}
      {meta ? <span className="kpi-meta" title={typeof meta === 'string' ? meta : undefined}>{meta}</span> : null}
      {sub ? <span className="kpi-sub" title={typeof sub === 'string' ? sub : undefined}>{sub}</span> : null}
    </>
  )
  const className = `kpi${spark ? ' has-spark' : ''}${tone ? ` is-${tone}` : ''}${to || onClick ? ' is-link' : ''}${active ? ' is-active' : ''}`
  return (
    <div className={className}>
      {/* The visible text is the accessible name; ariaLabel adds a hint on hover (title), never replaces it. */}
      {to ? <Link to={to} className="kpi-open" title={ariaLabel}>{body}</Link> : onClick ? (
        <button type="button" className="kpi-open" onClick={onClick} aria-pressed={active} title={ariaLabel}>{body}</button>
      ) : <div className="kpi-open">{body}</div>}
      {spark ? <span className="kpi-spark" aria-hidden="true">{spark}</span> : null}
      {flag || tip ? <span className="kpi-flag">{flag}{tip ? <InfoTip text={tip} label={tipLabel} /> : null}</span> : null}
    </div>
  )
}

export function KpiStrip({ children, cols }: { children: ReactNode; cols: 3 | 4 | 5 | 6 }) {
  return <div className={`kpis k${cols}`}>{children}</div>
}

/** One card-header pattern: title, muted sub-line, right-aligned tools; optional "→" drill link. */
export function Panel({ title, sub, tools, to, toLabel, children, className = '', bodyClassName = '', id }: { title: ReactNode; sub?: ReactNode; tools?: ReactNode; to?: string; toLabel?: string; children: ReactNode; className?: string; bodyClassName?: string; id?: string }) {
  return (
    <section className={`panel ${className}`} id={id}>
      <header className="panel-head">
        <div className="panel-titles">
          <h2 className="panel-title">{title}</h2>
          {sub ? <p className="panel-sub">{sub}</p> : null}
        </div>
        <div className="panel-tools">
          {tools}
          {to ? <Link to={to} className="panel-go" aria-label={toLabel ?? 'Open'}><ArrowRight size={15} aria-hidden="true" /></Link> : null}
        </div>
      </header>
      <div className={`panel-body ${bodyClassName}`}>{children}</div>
    </section>
  )
}

/** Page header: the page's question, ONE computed answer line, optional right-side chips. */
export function PageHeader({ title, answer, aside }: { title: ReactNode; answer?: ReactNode; aside?: ReactNode }) {
  return (
    <header className="page-head">
      <div className="page-head-text">
        <h1>{title}</h1>
        {answer ? <p className="page-answer">{answer}</p> : null}
      </div>
      {aside ? <div className="page-head-aside">{aside}</div> : null}
    </header>
  )
}

/** Sub-view in the URL (?view=): one job per view. Unknown values fall back to the first view. */
export function useSubView<T extends string>(ids: readonly T[]): [T, (id: T) => void] {
  const [params, setParams] = useSearchParams()
  const raw = params.get('view')
  const current = (ids as readonly string[]).includes(raw ?? '') ? (raw as T) : ids[0]
  const set = (id: T) => {
    const next = new URLSearchParams(params)
    if (id === ids[0]) next.delete('view')
    else next.set('view', id)
    setParams(next)
  }
  return [current, set]
}

export function SubNav<T extends string>({ views, current, onChange, label }: { views: ReadonlyArray<{ id: T; label: string }>; current: T; onChange: (id: T) => void; label: string }) {
  return (
    <div className="segmented subnav-seg" role="group" aria-label={label}>
      {views.map((view) => (
        <button key={view.id} type="button" aria-pressed={view.id === current} onClick={() => onChange(view.id)}>{view.label}</button>
      ))}
    </div>
  )
}

/** Chart ⇄ table toggle for a card's tools (every chart has a table twin). */
export function TableToggle({ table, onChange }: { table: boolean; onChange: (table: boolean) => void }) {
  return (
    <div className="segmented" role="group" aria-label="Show as">
      <button type="button" aria-pressed={!table} onClick={() => onChange(false)}>Chart</button>
      <button type="button" aria-pressed={table} onClick={() => onChange(true)}>Table</button>
    </div>
  )
}

/**
 * The one place for a card's fine print (definitions, footnotes, which photos and detector): folded under
 * a small "Notes" line at the card's foot, so the chart and its headline number carry the card.
 */
export function FoldNotes({ children, label = 'Notes and sources' }: { children: ReactNode; label?: string }) {
  return (
    <details className="fold-notes" onToggle={(event) => { if (event.currentTarget.open) event.currentTarget.scrollIntoView({ block: 'nearest' }) }}>
      <summary><ChevronDown size={13} aria-hidden="true" className="details-chevron" />{label}</summary>
      <div className="fold-notes-body">{children}</div>
    </details>
  )
}

/** Technical detail kept out of the way: closed by default. */
export function Details({ summary, children }: { summary: ReactNode; children: ReactNode }) {
  return (
    <details className="details">
      <summary><ChevronDown size={15} aria-hidden="true" className="details-chevron" />{summary}</summary>
      <div className="details-body">{children}</div>
    </details>
  )
}

import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { AnimatePresence, motion } from 'motion/react'
import { ChevronRight, CircleHelp, CornerLeftUp, Search, X } from 'lucide-react'
import { useAppData } from '../AppData'
import { useAtlas } from '../data/atlas'
import { normaliseCameraQuery } from '../data/cameras'
import { weekText } from '../lib/format'
import { AI_NOT_VALIDATED, CLOCK_NOTE, GLOSSARY, METRIC_CLAIM, MISSING_NOTE, queueTitle, RAIN_NOTE } from '../lib/wording'
import { cameraLabel, cameraPath, crumbsFor } from '../routes'

export function TopBar({ onHelp }: { onHelp: () => void }) {
  const { meta } = useAppData()
  const atlas = useAtlas()
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <Link to="/" className="brand" aria-label="Bangkok CCTV Check, overview">
          <span className="brand-mark" aria-hidden="true" />
          <span className="brand-name">Bangkok CCTV Check</span>
        </Link>
        {meta ? <span className="data-week" title="The one week of snapshots in this data">{weekText(meta.dateStart, meta.dateEnd)}</span> : null}
        <nav className="main-nav" aria-label="Sections">
          <NavLink to="/" end>Overview</NavLink>
          <NavLink to="/trust">Trust</NavLink>
          <NavLink to="/validation">Validation</NavLink>
          {atlas.status === 'ready' ? <NavLink to="/atlas">Atlas</NavLink> : null}
          <NavLink to="/pipeline" title="How the data flows">Pipeline</NavLink>
        </nav>
        <div className="topbar-right">
          {meta?.isMock ? <span className="tag tag-neutral">Mock data</span> : null}
          <CameraSearch />
          <button type="button" className="icon-button" onClick={onHelp} aria-label="How to read this dashboard">
            <CircleHelp size={18} aria-hidden="true" />
            <span>How to read</span>
          </button>
        </div>
      </div>
    </header>
  )
}

const MAX_SUGGESTIONS = 8

/**
 * Camera search with a live suggestion list (id, Thai name, district; up to 8). Digits match the camera
 * number from the start (leading zeros and "CAM-" stripped by normaliseCameraQuery); other text matches
 * the Thai name or district. Up/Down move, Enter opens the highlighted camera (or an exact number),
 * Escape closes the list.
 */
function CameraSearch() {
  const { cameras } = useAppData()
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)

  const suggestions = useMemo(() => {
    const text = query.trim()
    if (!text || !cameras) return []
    const id = normaliseCameraQuery(text)
    const list = id
      ? cameras.list.filter((camera) => camera.cameraId.startsWith(id)).sort((a, b) => (a.cameraId === id ? -1 : b.cameraId === id ? 1 : a.cameraId.length - b.cameraId.length || Number(a.cameraId) - Number(b.cameraId)))
      : cameras.list.filter((camera) => camera.nameTh.includes(text) || (camera.district ?? '').includes(text))
    return list.slice(0, MAX_SUGGESTIONS)
  }, [query, cameras])

  const searchLocation = useLocation()
  useEffect(() => { setQuery(''); setMessage(null); setOpen(false) }, [searchLocation.pathname])

  const go = (cameraId: string) => {
    if (!cameras) return
    setMessage(null)
    setQuery('')
    setOpen(false)
    setActive(-1)
    navigate(cameraPath(cameras, cameraId))
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!query.trim()) return
    if (!cameras) { setMessage('Camera list is still loading.'); return }
    if (open && active >= 0 && suggestions[active]) { go(suggestions[active].cameraId); return }
    const id = normaliseCameraQuery(query)
    if (id && cameras.byId.has(id)) { go(id); return }
    setMessage(id ? `No camera ${id} in this data (${cameras.list.length} cameras).` : suggestions.length ? null : 'No camera matches. Type a camera number, e.g. 150, or part of its Thai name.')
  }

  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (!suggestions.length) return
      event.preventDefault()
      setOpen(true)
      setActive((current) => (event.key === 'ArrowDown' ? Math.min(suggestions.length - 1, current + 1) : Math.max(-1, current - 1)))
    } else if (event.key === 'Escape') {
      setOpen(false)
      setActive(-1)
    }
  }

  const showList = open && suggestions.length > 0
  const noMatch = open && query.trim().length > 0 && Boolean(cameras) && suggestions.length === 0 && !message
  return (
    <form className="camera-search" onSubmit={submit} role="search">
      <Search size={15} aria-hidden="true" />
      <input
        value={query}
        onChange={(event) => { setQuery(event.target.value); setMessage(null); setOpen(true); setActive(-1) }}
        onKeyDown={onKeyDown}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        placeholder="No. or name"
        aria-label="Find a camera by number or Thai name"
        role="combobox"
        aria-expanded={showList}
        aria-controls="camera-suggest"
        aria-autocomplete="list"
        aria-activedescendant={showList && active >= 0 ? `camera-suggest-${active}` : undefined}
        aria-describedby={message ? 'camera-search-message' : undefined}
      />
      {showList ? (
        <ul id="camera-suggest" className="search-suggest" role="listbox" aria-label="Matching cameras">
          {suggestions.map((camera, index) => (
            <li
              key={camera.cameraId}
              id={`camera-suggest-${index}`}
              role="option"
              aria-selected={index === active}
              className={index === active ? 'is-active' : ''}
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setActive(index)}
              onClick={() => go(camera.cameraId)}
            >
              <span className="cam-id">{cameraLabel(camera.cameraId)}</span>
              <span className="thai search-name">{camera.nameTh}</span>
              <span className="thai search-district">{camera.district ?? 'District not available'}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {noMatch ? <p className="search-message" role="status">No camera matches “{query.trim()}”. Try a number such as 150, or part of the Thai name.</p> : null}
      {message ? <p id="camera-search-message" className="search-message" role="alert">{message}</p> : null}
    </form>
  )
}

export function Breadcrumb() {
  const location = useLocation()
  const atlas = useAtlas()
  const queueTitles = useMemo(() => new Map((atlas.data?.queues ?? []).map((queue) => [queue.id, queueTitle(queue)])), [atlas.data])
  const crumbs = crumbsFor(location.pathname, location.search, queueTitles)
  const up = crumbs.length > 1 ? crumbs[crumbs.length - 2] : location.pathname !== '/' ? { label: 'Overview', to: '/' } : null
  // Browser tab, history and shared links name the page: "CAM-395 · Trust · Bangkok CCTV Check".
  const title = [...crumbs].reverse().map((crumb) => crumb.label).join(' · ')
  useEffect(() => { document.title = title ? `${title} · Bangkok CCTV Check` : 'Bangkok CCTV Check' }, [title])
  return (
    <nav className="breadcrumb" aria-label="Breadcrumb">
      {up ? (
        <Link to={up.to} className="crumb-up" aria-label={`Up one level to ${up.label}`} title={`Up to ${up.label}`}>
          <CornerLeftUp size={15} aria-hidden="true" />
        </Link>
      ) : <span className="crumb-up crumb-up-disabled" aria-hidden="true"><CornerLeftUp size={15} /></span>}
      <ol>
        {crumbs.map((crumb, index) => {
          const last = index === crumbs.length - 1
          return (
            <li key={crumb.to + index}>
              {index > 0 ? <ChevronRight size={14} className="crumb-sep" aria-hidden="true" /> : null}
              {last ? <span aria-current="page" className="crumb-current">{crumb.label}</span> : <Link to={crumb.to}>{crumb.label}</Link>}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

export function HelpDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    // Remember what had focus, trap Tab inside the dialog, and give focus back on close.
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    closeRef.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { onClose(); return }
      if (event.key !== 'Tab' || !dialogRef.current) return
      const focusable = [...dialogRef.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])')]
      if (focusable.length === 0) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
      else if (!dialogRef.current.contains(document.activeElement)) { event.preventDefault(); first.focus() }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      opener?.focus()
    }
  }, [open, onClose])

  return (
    <AnimatePresence>
      {open ? (
        <motion.div className="dialog-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }} onClick={onClose}>
          <motion.div
            ref={dialogRef}
            className="dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="help-title"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            transition={{ duration: 0.2 }}
            onClick={(event) => event.stopPropagation()}
          >
            <header className="dialog-header">
              <h2 id="help-title">How to read</h2>
              <button ref={closeRef} type="button" className="icon-button" onClick={onClose} aria-label="Close"><X size={18} aria-hidden="true" /></button>
            </header>
            <dl className="help-list">
              <dt>Drill down</dt>
              <dd>Click a row, dot or tile to go one level deeper. The breadcrumb shows where you are; click any part of it (or the up arrow) to go back up. The address bar holds the view, so links can be shared.</dd>
              <dt>Usable photo</dt>
              <dd>A planned 10-minute snapshot slot that gave a photo passing the quality check (not missing, blank, frozen or broken). {MISSING_NOTE}</dd>
              <dt>Usable levels</dt>
              <dd>Green tick = 95% or more usable; grey triangle = 85–95%; red octagon = under 85%, check the camera. The level uses the shown, rounded value.</dd>
              <dt>AI numbers</dt>
              <dd>Pages with AI numbers show “{AI_NOT_VALIDATED}” once in their header; each card with AI numbers carries a small “AI” pill. No tested detector met the accuracy rule written down before the human check. AI shares mean: {METRIC_CLAIM}</dd>
              <dt>Ranges</dt>
              <dd>“95% range” is a camera-level bootstrap interval from the source file. n is the number of cameras (the unit of analysis) or slots, as labelled.</dd>
              <dt>Times</dt>
              <dd>Bangkok local time. {CLOCK_NOTE}</dd>
              <dt>Rain</dt>
              <dd>{RAIN_NOTE}</dd>
              <dt>Terms</dt>
              <dd>{Object.entries(GLOSSARY).map(([term, text]) => <span key={term} className="help-term"><strong>{term}</strong>: {text}. </span>)}</dd>
              <dt>Not available</dt>
              <dd>Missing values are shown as “Not available”, never as 0.</dd>
            </dl>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  )
}

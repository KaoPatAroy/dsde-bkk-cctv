import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import {
  BadgeCheck,
  CircleHelp,
  ClipboardList,
  Gauge,
  LayoutDashboard,
  Map,
  Radar,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react'
import { NavLink, useNavigate } from 'react-router-dom'
import { useAtlas } from '../hooks/useAtlas'
import { usePopover } from '../hooks/usePopover'
import { DataStatusBadge } from './DataStatusBadge'
import { METRIC_CLAIM } from './MetricClaim'

interface AppShellProps {
  children: ReactNode
  cameraCount: number
  dataStart?: string
  dataEnd?: string
  isMock?: boolean
}

export const BRAND_NAME = 'Bangkok CCTV Check'

// Story order: trust → validation → action, then the exploration pages.
const navigation = [
  { label: 'Overview', subtitle: 'Key numbers and evidence', icon: Gauge, to: '/', end: true },
  { label: 'Trust', subtitle: 'Are the photos usable?', icon: ShieldCheck, to: '/trust' },
  { label: 'Validation', subtitle: 'Can the AI count?', icon: BadgeCheck, to: '/validation' },
  { label: 'Atlas', subtitle: 'What to check next', icon: ClipboardList, to: '/atlas', needsAtlas: true },
  { label: 'Map', subtitle: 'Where the cameras are', icon: Map, to: '/map' },
  { label: 'Compare', subtitle: 'Exploratory · AI output', icon: LayoutDashboard, to: '/compare' },
]

export function AppShell({ children, cameraCount, dataStart, dataEnd, isMock = false }: AppShellProps) {
  const navigate = useNavigate()
  const { atlas, loading: atlasLoading } = useAtlas()
  const [searchQuery, setSearchQuery] = useState('')
  const [searchHint, setSearchHint] = useState<string | null>(null)
  const [helpOpen, setHelpOpen] = useState(false)
  // Phones: the search collapses to an icon that expands into the input.
  const [searchOpen, setSearchOpen] = useState(false)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const searchToggleRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (searchOpen) searchInputRef.current?.focus()
  }, [searchOpen])
  const showAtlas = atlasLoading || atlas != null
  const help = usePopover(helpOpen, () => setHelpOpen(false))

  const submitSearch = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape' && searchOpen) {
      setSearchOpen(false)
      searchToggleRef.current?.focus()
      return
    }
    if (event.key !== 'Enter') return
    const normalized = searchQuery.trim().replace(/^CAM-/i, '').replace(/^0+(?=\d)/, '')
    if (/^\d+$/.test(normalized)) {
      setSearchHint(null)
      navigate(`/camera/${normalized}`)
    } else {
      setSearchHint('Type a camera number, e.g. 915')
    }
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-brand">
          <span className="brand-mark"><Radar size={19} /></span>
          <div className="brand-copy"><strong>{BRAND_NAME}</strong><span>{dataStart && dataEnd ? `${dataStart} – ${dataEnd}` : 'One data week'}{cameraCount ? ` · ${cameraCount} cameras` : ''}</span></div>
        </div>

        <nav className="sidebar-nav" aria-label="Main navigation">
          <div className="sidebar-nav-group">
            {navigation.filter((item) => !item.needsAtlas || showAtlas).map(({ label, subtitle, icon: Icon, to, end }) => (
              <NavLink key={label} to={to} end={end} title={`${label} — ${subtitle}`} aria-label={`${label}: ${subtitle}`} className={({ isActive }) => `sidebar-link${isActive ? ' active' : ''}`}>
                <span className="sidebar-link-icon"><Icon size={16} /></span>
                <span className="sidebar-link-copy"><span>{label}</span><small>{subtitle}</small></span>
              </NavLink>
            ))}
          </div>
        </nav>
      </aside>

      <header className={`topbar${searchOpen ? ' search-open' : ''}`}>
        <div className="topbar-project">
          <span>Can Bangkok&apos;s free CCTV snapshots count who uses the streets?</span>
          <strong>{BRAND_NAME} · trust and validation</strong>
        </div>
        <div className="topbar-actions">
          {isMock && <DataStatusBadge status="mock" />}
          <button type="button" ref={searchToggleRef} className="top-search-toggle" aria-label={searchOpen ? 'Close camera search' : 'Search a camera by number'} aria-expanded={searchOpen} aria-controls="camera-search" onClick={() => setSearchOpen((open) => !open)}>{searchOpen ? <X size={17} /> : <Search size={17} />}</button>
          <label className="top-search" id="camera-search" title={searchHint ?? 'Open a camera by its number'}>
            <Search size={16} aria-hidden="true" />
            <input ref={searchInputRef} aria-label="Open camera by number" value={searchQuery} onChange={(event) => { setSearchQuery(event.target.value); setSearchHint(null) }} onKeyDown={submitSearch} placeholder={searchHint ?? 'Camera number…'} />
            <kbd>↵</kbd>
          </label>
          <button type="button" ref={help.triggerRef} className={helpOpen ? 'active' : ''} aria-label="Help" aria-expanded={helpOpen} onClick={() => setHelpOpen((open) => !open)}><CircleHelp size={17} /></button>
          {helpOpen && <div className="topbar-popover" role="dialog" aria-label="How to read this dashboard" ref={help.panelRef} tabIndex={-1}>
            <strong>How to read this dashboard</strong>
            <span>Pages follow one order: Trust (are the photos usable?), Validation (can the AI count?), Atlas (what to check next). Map and Compare show AI output and are exploratory.</span>
            <span>A usable photo passed the quality check. A missing photo is missing, not zero traffic. AI numbers: {METRIC_CLAIM}</span>
            <button type="button" onClick={() => setHelpOpen(false)}>Got it</button>
          </div>}
        </div>
      </header>

      <main className="content">{children}</main>
    </div>
  )
}

import { useState, type KeyboardEvent, type ReactNode } from 'react'
import {
  ArrowLeft,
  CircleHelp,
  CloudUpload,
  Database,
  LayoutDashboard,
  Map,
  Radar,
  Search,
  ShieldCheck,
  ClipboardCheck,
  BadgeCheck,
  SlidersHorizontal,
} from 'lucide-react'
import { NavLink, useNavigate } from 'react-router-dom'

interface AppShellProps {
  children: ReactNode
  cameraCount: number
  dataStart?: string
  dataEnd?: string
}

const navigation = [
  {
    label: 'Explore',
    items: [
      { label: 'Camera map', icon: Map, to: '/' },
      { label: 'Compare', icon: LayoutDashboard, to: '/compare' },
      { label: 'Validation', icon: BadgeCheck, to: '/validation' },
      { label: 'Trust', icon: ShieldCheck, to: '/trust' },
      { label: 'Survey next', icon: ClipboardCheck, to: '/survey' },
    ],
  },
  {
    label: 'Workspace',
    items: [
      { label: 'Data sources', icon: Database, to: '/data-sources' },
      { label: 'Storage', icon: CloudUpload, to: '/storage' },
    ],
  },
]

export function AppShell({ children, dataStart, dataEnd }: AppShellProps) {
  const navigate = useNavigate()
  const [searchQuery, setSearchQuery] = useState('')
  const [topbarPanel, setTopbarPanel] = useState<'filters' | 'help' | null>(null)

  const submitSearch = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return
    const normalized = searchQuery.trim().replace(/^CAM-/i, '')
    if (/^\d+$/.test(normalized)) navigate(`/camera/${normalized}`)
    else navigate('/')
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-brand">
          <span className="brand-mark"><Radar size={19} /></span>
          <div className="brand-copy"><strong>BKK VISION</strong><span>Vehicle mix</span></div>
        </div>

        <button type="button" className="back-link" onClick={() => navigate('/')}><ArrowLeft size={14} /><span>All projects</span></button>

        <div className="sidebar-project-card">
          <span className="project-monogram">BK</span>
          <div className="project-copy"><strong>Bangkok CCTV</strong><span>{dataStart && dataEnd ? `${dataStart} – ${dataEnd}` : 'Historical dataset'}</span></div>
        </div>

        <nav className="sidebar-nav" aria-label="Project navigation">
          {navigation.map((group) => (
            <div className="sidebar-nav-group" key={group.label}>
              <div className="sidebar-section-label">{group.label}</div>
              {group.items.map(({ label, icon: Icon, to }) => (
                <NavLink key={label} to={to} title={label} className={({ isActive }) => `sidebar-link${isActive ? ' active' : ''}`}>
                  <span className="sidebar-link-icon"><Icon size={16} /></span>
                  <span>{label}</span>
                </NavLink>
              ))}
            </div>
          ))}
        </nav>

      </aside>

      <header className="topbar">
        <div className="topbar-project">
          <span>Project</span>
          <strong>Bangkok CCTV Vehicle Mix</strong>
        </div>
        <div className="topbar-actions">
          <label className="top-search"><Search size={16} /><input value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} onKeyDown={submitSearch} placeholder="Search camera ID…" /><kbd>↵</kbd></label>
          <button type="button" className={topbarPanel === 'filters' ? 'active' : ''} aria-label="Filters" aria-expanded={topbarPanel === 'filters'} onClick={() => setTopbarPanel((panel) => panel === 'filters' ? null : 'filters')}><SlidersHorizontal size={16} /></button>
          <button type="button" className={topbarPanel === 'help' ? 'active' : ''} aria-label="Help" aria-expanded={topbarPanel === 'help'} onClick={() => setTopbarPanel((panel) => panel === 'help' ? null : 'help')}><CircleHelp size={17} /></button>
          <span className="avatar">B</span>
          {topbarPanel && <div className="topbar-popover">
            {topbarPanel === 'filters' && <><strong>Page filters</strong><span>Use the controls on the camera map or comparison page to narrow the historical data.</span><button type="button" onClick={() => { navigate('/compare'); setTopbarPanel(null) }}>Open comparisons</button></>}
            {topbarPanel === 'help' && <><strong>Workspace help</strong><span>Explore camera locations, compare visible detected vehicle shares, review trust-gate coverage, or plan the next manual count.</span><button type="button" onClick={() => setTopbarPanel(null)}>Got it</button></>}
          </div>}
        </div>
      </header>

      <main className="content">{children}</main>
    </div>
  )
}

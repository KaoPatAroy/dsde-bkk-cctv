import { useState, type KeyboardEvent, type ReactNode } from 'react'
import {
  ArrowLeft,
  Bell,
  CircleHelp,
  CloudUpload,
  Database,
  LayoutDashboard,
  Map,
  Radar,
  Search,
  SlidersHorizontal,
} from 'lucide-react'
import { NavLink, useNavigate } from 'react-router-dom'

interface AppShellProps {
  children: ReactNode
  cameraCount: number
}

const navigation = [
  {
    label: 'Explore',
    items: [
      { label: 'Camera map', icon: Map, to: '/' },
      { label: 'Dashboards', icon: LayoutDashboard, to: '/dashboards' },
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

export function AppShell({ children }: AppShellProps) {
  const navigate = useNavigate()
  const [searchQuery, setSearchQuery] = useState('')
  const [topbarPanel, setTopbarPanel] = useState<'filters' | 'help' | 'notifications' | null>(null)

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
          <div className="brand-copy"><strong>BKK VISION</strong><span>Traffic intelligence</span></div>
        </div>

        <button type="button" className="back-link" onClick={() => navigate('/')}><ArrowLeft size={14} /><span>All projects</span></button>

        <div className="sidebar-project-card">
          <span className="project-monogram">BK</span>
          <div className="project-copy"><strong>Bangkok CCTV</strong><span><i></i> Live workspace</span></div>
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
          <strong>Bangkok CCTV Traffic Insights</strong>
        </div>
        <div className="topbar-actions">
          <label className="top-search"><Search size={16} /><input value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} onKeyDown={submitSearch} placeholder="Search camera ID…" /><kbd>↵</kbd></label>
          <button type="button" className={topbarPanel === 'filters' ? 'active' : ''} aria-label="Filters" aria-expanded={topbarPanel === 'filters'} onClick={() => setTopbarPanel((panel) => panel === 'filters' ? null : 'filters')}><SlidersHorizontal size={16} /></button>
          <button type="button" className={topbarPanel === 'help' ? 'active' : ''} aria-label="Help" aria-expanded={topbarPanel === 'help'} onClick={() => setTopbarPanel((panel) => panel === 'help' ? null : 'help')}><CircleHelp size={17} /></button>
          <button type="button" className={topbarPanel === 'notifications' ? 'active' : ''} aria-label="Notifications" aria-expanded={topbarPanel === 'notifications'} onClick={() => setTopbarPanel((panel) => panel === 'notifications' ? null : 'notifications')}><Bell size={17} /></button>
          <span className="avatar">B</span>
          {topbarPanel && <div className="topbar-popover">
            {topbarPanel === 'filters' && <><strong>Camera filters</strong><span>Status and metric filters are available on the camera map.</span><button type="button" onClick={() => { navigate('/'); setTopbarPanel(null) }}>Open camera map</button></>}
            {topbarPanel === 'help' && <><strong>Workspace help</strong><span>Use the scene controls to inspect the frame, zoom, and move through hourly observations.</span><button type="button" onClick={() => setTopbarPanel(null)}>Got it</button></>}
            {topbarPanel === 'notifications' && <><strong>Notifications</strong><span>No new processing alerts.</span><button type="button" onClick={() => setTopbarPanel(null)}>Close</button></>}
          </div>}
        </div>
      </header>

      <main className="content">{children}</main>
    </div>
  )
}

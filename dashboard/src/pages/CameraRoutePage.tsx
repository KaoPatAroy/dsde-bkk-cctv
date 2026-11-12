import { useEffect, useMemo, useState } from 'react'
import {
  ArrowLeft,
  Camera,
  ChevronLeft,
  ChevronRight,
  CloudRain,
  Crosshair,
  Eye,
  EyeOff,
  Layers3,
  MapPin,
  Maximize2,
  MoreVertical,
  Pause,
  Play,
  RotateCcw,
  Settings2,
  TriangleAlert,
  ZoomIn,
} from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import { useCameraAnalytics } from '../hooks/useCameraAnalytics'
import { useCameras } from '../hooks/useCameras'

const streetTypeLabels = {
  'motorcycle-heavy': 'Motorcycle-heavy',
  'bus corridor': 'Bus corridor',
  'truck/van-heavy': 'Truck/van-heavy',
  unclassified: 'Not classified',
} as const

const qualityLabels = {
  ok: 'OK',
  missing: 'Missing',
  blank: 'Blank',
  frozen: 'Frozen',
  dark: 'Dark',
  blur: 'Blur',
  glare: 'Glare',
  corrupt: 'Corrupt',
}

function formatValue(value: number | null, suffix = '%') {
  return value == null ? 'No data' : `${value}${suffix}`
}

function Camera11MockOverlay() {
  return (
    <svg className="scene-zone-overlay" viewBox="0 0 352 288" preserveAspectRatio="xMidYMid meet" aria-label="Mock counting lines and traffic zones">
      <defs>
        <filter id="zone-glow"><feGaussianBlur stdDeviation="1.6" result="blur" /><feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
        <marker id="arrow-in" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M0,0 L7,3.5 L0,7 z" fill="#8be137" /></marker>
        <marker id="arrow-out" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M0,0 L7,3.5 L0,7 z" fill="#55c7ef" /></marker>
      </defs>
      <polygon className="zone-shape zone-in" points="103,49 207,49 224,286 7,286" />
      <polygon className="zone-shape zone-out" points="211,49 245,49 351,286 231,286" />
      <line className="count-line count-in" x1="35" y1="201" x2="220" y2="201" />
      <line className="count-line count-out" x1="239" y1="184" x2="337" y2="184" />
      <path className="direction-arrow direction-in" d="M138 221 C151 180 168 136 186 88" markerEnd="url(#arrow-in)" />
      <path className="direction-arrow direction-out" d="M284 104 C292 136 306 174 323 218" markerEnd="url(#arrow-out)" />
      <g className="zone-label label-in" transform="translate(104 187)"><rect width="31" height="14" rx="3" /><text x="15.5" y="10">IN 1</text></g>
      <g className="zone-label label-out" transform="translate(277 169)"><rect width="38" height="14" rx="3" /><text x="19" y="10">OUT 1</text></g>
      <g className="zone-label label-road" transform="translate(151 57)"><rect width="47" height="14" rx="3" /><text x="23.5" y="10">ROAD ZONE</text></g>
    </svg>
  )
}

export function CameraRoutePage() {
  const { cameraId } = useParams()
  const { cameras, meta, loading } = useCameras({ withRain: false })
  const { hourly, quality, loading: analyticsLoading, error: analyticsError } = useCameraAnalytics(cameraId)
  const [playing, setPlaying] = useState(false)
  const [showGrid, setShowGrid] = useState(true)
  const [showHud, setShowHud] = useState(true)
  const [sceneZoom, setSceneZoom] = useState(1)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false)
  const [inspectorCompact, setInspectorCompact] = useState(false)
  const [playbackIndex, setPlaybackIndex] = useState(0)
  const camera = cameras.find((item) => item.cameraId === cameraId)
  const hasCamera11Mock = camera?.cameraId === '11'

  const timelineRows = useMemo(() => {
    const sorted = [...hourly].sort((a, b) => `${a.date}-${String(a.hour).padStart(2, '0')}`.localeCompare(`${b.date}-${String(b.hour).padStart(2, '0')}`))
    return hasCamera11Mock ? sorted.filter((row) => row.date === '2026-08-31' && row.framesExpected > 0) : sorted
  }, [hourly, hasCamera11Mock])

  useEffect(() => {
    if (timelineRows.length) setPlaybackIndex(timelineRows.length - 1)
  }, [timelineRows.length])

  useEffect(() => {
    if (!playing || timelineRows.length < 2) return
    const timer = window.setInterval(() => {
      setPlaybackIndex((index) => index >= timelineRows.length - 1 ? 0 : index + 1)
    }, 900)
    return () => window.clearInterval(timer)
  }, [playing, timelineRows.length])

  useEffect(() => {
    if (!hasCamera11Mock) return
    for (let hour = 6; hour <= 20; hour += 1) {
      const preload = new Image()
      preload.src = `${import.meta.env.BASE_URL}mock/camera-11/${String(hour).padStart(2, '0')}.jpg`
    }
  }, [hasCamera11Mock])

  const hourlyProfile = useMemo(() => {
    return Array.from({ length: 16 }, (_, index) => index + 6).map((hour) => {
      const rows = hourly.filter((row) => row.hour === hour)
      const totals = rows.map((row) => [row.meanCar, row.meanMotorcycle, row.meanBus, row.meanTruck]
        .reduce<number>((sum, value) => sum + (value ?? 0), 0))
      return { hour, value: totals.length ? totals.reduce((sum, value) => sum + value, 0) / totals.length : 0 }
    })
  }, [hourly])

  const hourlyMax = Math.max(1, ...hourlyProfile.map((item) => item.value))
  const selectedPoint = timelineRows[playbackIndex]
  const mockSceneHour = selectedPoint && selectedPoint.hour >= 6 && selectedPoint.hour <= 20 ? String(selectedPoint.hour).padStart(2, '0') : '12'
  const sceneImage = hasCamera11Mock ? `${import.meta.env.BASE_URL}mock/camera-11/${mockSceneHour}.jpg` : camera?.thumb ? `${import.meta.env.BASE_URL}data/${camera.thumb}` : null
  const qualityDate = selectedPoint?.date ?? [...new Set(quality.map((item) => item.timestamp.slice(0, 10)))].sort().at(-1) ?? null
  const latestQuality = useMemo(() => qualityDate ? quality.filter((item) => item.timestamp.startsWith(qualityDate)) : [], [quality, qualityDate])
  const qualityCounts = useMemo(() => quality.reduce<Record<string, number>>((counts, item) => {
    counts[item.status] = (counts[item.status] ?? 0) + 1
    return counts
  }, {}), [quality])
  const dataBadge = meta?.isMock ? 'MOCK DATA' : meta?.provisional ? 'PROVISIONAL' : 'VERIFIED'
  const playbackProgress = timelineRows.length > 1 ? playbackIndex / (timelineRows.length - 1) * 100 : 0

  const movePlayback = (delta: number) => {
    setPlaying(false)
    setPlaybackIndex((index) => Math.min(Math.max(index + delta, 0), Math.max(timelineRows.length - 1, 0)))
  }

  const selectHour = (hour: number) => {
    let index = -1
    for (let cursor = timelineRows.length - 1; cursor >= 0; cursor -= 1) {
      if (timelineRows[cursor].hour === hour) {
        index = cursor
        break
      }
    }
    if (index >= 0) {
      setPlaying(false)
      setPlaybackIndex(index)
    }
  }

  const resetScene = () => {
    setSceneZoom(1)
    setShowGrid(true)
    setShowHud(true)
    setSettingsOpen(false)
  }

  return (
    <AppShell cameraCount={cameras.length}>
      <section className="camera-workspace">
        <header className="camera-workspace-header">
          <div className="camera-breadcrumb">
            <Link to="/"><ArrowLeft size={14} /> Camera map</Link>
            <ChevronRight size={12} />
            <span>CAM-{cameraId}</span>
          </div>
          <div className="camera-workspace-title">
            <div>
              <span>DATA SOURCE / CAMERA WORKSPACE</span>
              <h1>{camera?.location ?? 'Camera detail'}</h1>
            </div>
            {meta && <span className={`data-badge ${meta.isMock ? 'mock' : meta.provisional ? 'provisional' : 'verified'}`}>{dataBadge}</span>}
          </div>
          <div className="workspace-view-switch" aria-label="Camera workspace view">
            <button type="button" className="active"><Camera size={13} /> Scene</button>
            <Link to="/"><MapPin size={13} /> Map</Link>
          </div>
          <button type="button" className={`workspace-more${workspaceMenuOpen ? ' active' : ''}`} aria-label="More options" aria-expanded={workspaceMenuOpen} onClick={() => setWorkspaceMenuOpen((value) => !value)}><MoreVertical size={18} /></button>
          {workspaceMenuOpen && <div className="workspace-menu"><button type="button" onClick={resetScene}>Reset scene view</button><Link to="/">Open camera map</Link><button type="button" onClick={() => setWorkspaceMenuOpen(false)}>Close menu</button></div>}
        </header>

        {loading ? (
          <div className="workspace-loading">Loading camera workspace…</div>
        ) : !camera ? (
          <div className="workspace-loading">Camera not found.</div>
        ) : (
          <div className="camera-workspace-body">
            <main className="scene-column">
              <div className="camera-stage">
                <div className="scene-media" style={{ transform: `scale(${sceneZoom})` }}>
                  {sceneImage ? <img key={sceneImage} className="scene-image" src={sceneImage} alt={`Representative frame from camera ${camera.cameraId}`} /> : <div className="scene-no-image"><Camera size={34} /><span>Preview unavailable</span></div>}
                  {showGrid && hasCamera11Mock && <Camera11MockOverlay />}
                </div>
                <div className="scene-toolbar" aria-label="Scene tools">
                  <button type="button" className={showGrid ? 'active' : ''} aria-pressed={showGrid} title="Toggle reference grid" onClick={() => setShowGrid((value) => !value)}><Crosshair size={16} /></button>
                  <button type="button" className={showHud ? 'active' : ''} aria-pressed={showHud} title="Toggle scene HUD" onClick={() => setShowHud((value) => !value)}><Layers3 size={16} /></button>
                  <button type="button" title="Zoom in" onClick={() => setSceneZoom((value) => value >= 1.6 ? 1 : Math.round((value + 0.2) * 10) / 10)}><ZoomIn size={16} /></button>
                  <button type="button" title="Reset zoom" onClick={() => setSceneZoom(1)}><Maximize2 size={16} /></button>
                  <button type="button" className={settingsOpen ? 'active' : ''} aria-expanded={settingsOpen} title="Scene settings" onClick={() => setSettingsOpen((value) => !value)}><Settings2 size={16} /></button>
                </div>
                {showGrid && !hasCamera11Mock && <div className="scene-reference-grid" aria-hidden="true"><i></i><i></i><i></i></div>}
                {showHud && <><div className="scene-frame-meta"><span className="scene-live-dot"></span> {hasCamera11Mock ? 'TIME-LAPSE MOCK' : 'REPRESENTATIVE FRAME'} <b>CAM-{camera.cameraId}</b></div><div className="scene-capture-time"><span>{selectedPoint?.date ?? qualityDate ?? meta?.dateEnd}</span><strong>{selectedPoint ? `${String(selectedPoint.hour).padStart(2, '0')}:00` : '—'}</strong></div><div className="scene-compass">N<span></span></div></>}
                {settingsOpen && <div className="scene-settings-popover"><strong>Scene settings</strong><button type="button" onClick={() => setShowGrid((value) => !value)}><span>Reference grid</span><b>{showGrid ? 'ON' : 'OFF'}</b></button><button type="button" onClick={() => setShowHud((value) => !value)}><span>Scene HUD</span><b>{showHud ? 'ON' : 'OFF'}</b></button><button type="button" onClick={resetScene}><span>Reset scene</span><RotateCcw size={13} /></button></div>}
                <div className="scene-zoom-indicator">{Math.round(sceneZoom * 100)}%</div>
              </div>

              <section className="scene-timeline" aria-label="Camera timeline and distribution">
                <div className="playback-row">
                  <button type="button" aria-label="Previous time slot" disabled={!timelineRows.length || playbackIndex === 0} onClick={() => movePlayback(-1)}><ChevronLeft size={16} /></button>
                  <button type="button" className="play-control" aria-label={playing ? 'Pause' : 'Play'} onClick={() => setPlaying((value) => !value)}>{playing ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}</button>
                  <button type="button" aria-label="Next time slot" disabled={!timelineRows.length || playbackIndex === timelineRows.length - 1} onClick={() => movePlayback(1)}><ChevronRight size={16} /></button>
                  <button type="button" aria-label="Restart timeline" onClick={() => { setPlaying(false); setPlaybackIndex(0) }}><RotateCcw size={15} /></button>
                  <div className="playback-time"><strong>{selectedPoint ? `${String(selectedPoint.hour).padStart(2, '0')}:00:00` : '—'}</strong><span>{selectedPoint?.date ?? qualityDate ?? meta?.dateEnd}</span></div>
                  <div className="timeline-scale"><span style={{ width: `${playbackProgress}%` }}></span></div>
                  <small>{playbackIndex + 1}/{timelineRows.length || 0}</small>
                </div>

                <div className="quality-lane">
                  <div className="timeline-label"><strong>Frame quality</strong><span>{qualityDate ?? 'No date'}</span></div>
                  <div className="quality-track">
                    {analyticsLoading ? <span className="timeline-empty">Loading quality…</span> : latestQuality.length ? latestQuality.map((item) => <i key={item.timestamp} className={`quality-${item.status}`} title={`${item.timestamp} · ${qualityLabels[item.status]}`}></i>) : <span className="timeline-empty">No frame-quality records</span>}
                  </div>
                </div>

                <div className="hourly-lane">
                  <div className="timeline-label"><strong>Visible objects</strong><span>Weekly hourly mean</span></div>
                  <div className="hourly-bars">
                    {analyticsLoading ? <span className="timeline-empty">Loading hourly profile…</span> : hourlyProfile.map((item) => <button type="button" key={item.hour} className={`hourly-bar-column${selectedPoint?.hour === item.hour ? ' active' : ''}`} title={`${String(item.hour).padStart(2, '0')}:00 · ${item.value.toFixed(1)} visible vehicles`} onClick={() => selectHour(item.hour)}><i style={{ height: `${Math.max(4, item.value / hourlyMax * 100)}%` }}></i><span>{item.hour % 3 === 0 ? item.hour : ''}</span></button>)}
                  </div>
                </div>
              </section>
            </main>

            <aside className={`camera-inspector${inspectorCompact ? ' compact' : ''}`}>
              <div className="inspector-heading"><div><span>CAMERA SUMMARY</span><strong>CAM-{camera.cameraId}</strong></div><button type="button" className={inspectorCompact ? 'active' : ''} aria-label="Toggle compact summary" aria-pressed={inspectorCompact} onClick={() => setInspectorCompact((value) => !value)}><MoreVertical size={17} /></button></div>

              <div className="inspector-status-card">
                <div><span className={`status-dot ${camera.status}`}></span><strong>{camera.status === 'active' ? 'Analysis ready' : 'Needs review'}</strong></div>
                <small>{camera.framesOk.toLocaleString()} of {camera.imageCount.toLocaleString()} frames passed the trust gate</small>
                <div className="readiness-meter"><i style={{ width: `${camera.aiReadyPercentage}%` }}></i></div>
                <b>{camera.aiReadyPercentage}% AI-ready</b>
              </div>

              <section className="inspector-section vehicle-mix-section">
                <header><span>VISIBLE VEHICLE MIX</span><small>Provisional detector</small></header>
                <div className="vehicle-mix-bar">
                  {camera.carShare != null && <i className="mix-car" style={{ width: `${camera.carShare}%` }}></i>}
                  {camera.motorcycleShare != null && <i className="mix-motorcycle" style={{ width: `${camera.motorcycleShare}%` }}></i>}
                  {camera.busShare != null && <i className="mix-bus" style={{ width: `${camera.busShare}%` }}></i>}
                  {camera.truckShare != null && <i className="mix-truck" style={{ width: `${camera.truckShare}%` }}></i>}
                </div>
                <div className="vehicle-mix-list">
                  <span><i className="mix-car"></i>Cars <b>{formatValue(camera.carShare)}</b></span>
                  <span><i className="mix-motorcycle"></i>Motorcycles <b>{formatValue(camera.motorcycleShare)}</b></span>
                  <span><i className="mix-bus"></i>Buses <b>{formatValue(camera.busShare)}</b></span>
                  <span><i className="mix-truck"></i>Trucks/vans <b>{formatValue(camera.truckShare)}</b></span>
                </div>
              </section>

              <section className="inspector-section camera-context-section">
                <header><span>CAMERA CONTEXT</span></header>
                <dl className="camera-context-list">
                  <div><dt>Street type</dt><dd>{streetTypeLabels[camera.streetType]}</dd></div>
                  <div><dt>Road class</dt><dd>{camera.roadClass ?? 'No data'}</dd></div>
                  <div><dt>District</dt><dd>{camera.district ?? 'No data'}</dd></div>
                  <div><dt>Land use</dt><dd>{camera.landUse ?? 'No data'}</dd></div>
                  <div><dt>Coordinates</dt><dd>{camera.latitude.toFixed(4)}, {camera.longitude.toFixed(4)}</dd></div>
                </dl>
              </section>

              {hasCamera11Mock && <section className="inspector-section overlay-config-section">
                <header><span>LINES &amp; ZONES</span><small>MOCK GEOMETRY</small></header>
                <button type="button" className="overlay-visibility-control" aria-pressed={showGrid} onClick={() => setShowGrid((value) => !value)}>{showGrid ? <Eye size={14} /> : <EyeOff size={14} />}<span><b>CAM-11 road overlay</b><small>2 counting lines · 2 traffic zones</small></span><i className={showGrid ? 'on' : ''}></i></button>
                <div className="overlay-item-list"><span><i className="overlay-swatch in"></i>IN 1</span><span><i className="overlay-swatch out"></i>OUT 1</span><span><i className="overlay-swatch zone"></i>ROAD ZONE</span></div>
              </section>}

              <section className="inspector-section context-alerts">
                <div><CloudRain size={15} /><span><b>{camera.rainMm == null ? 'No rain data' : `${camera.rainMm} mm`}</b><small>{camera.nearestRainStation ?? 'Nearest rain station unavailable'}</small></span></div>
                <div><TriangleAlert size={15} /><span><b>{camera.crashes500m == null ? 'No crash data' : `${camera.crashes500m} crashes within 500 m`}</b><small>Historical MOT TRAMS 2025–26</small></span></div>
              </section>

              <div className="provisional-panel"><TriangleAlert size={14} /><p><strong>{dataBadge}</strong> Detector accuracy is not validated yet; motorcycles may be under-counted.</p></div>
              {analyticsError && <div className="inspector-error">{analyticsError}</div>}
              <div className="quality-summary">{Object.entries(qualityCounts).map(([status, count]) => <span key={status}><i className={`quality-${status}`}></i>{qualityLabels[status as keyof typeof qualityLabels]} <b>{count}</b></span>)}</div>
            </aside>
          </div>
        )}
      </section>
    </AppShell>
  )
}

import { useEffect, useMemo, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  ClipboardList,
  ChevronLeft,
  ChevronRight,
  CircleDot,
  CloudRain,
  Crosshair,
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
import { DataStatusBadge } from '../components/DataStatusBadge'
import { MetricClaim } from '../components/MetricClaim'
import { useAtlas } from '../hooks/useAtlas'
import { useCameraAnalytics } from '../hooks/useCameraAnalytics'
import { useCameraFrames } from '../hooks/useCameraFrames'
import { useCameras } from '../hooks/useCameras'
import { useDetectorValidation } from '../hooks/useDetectorValidation'
import { usePopover } from '../hooks/usePopover'
import { usableText } from '../lib/format'
import { READINESS_COLORS, READINESS_LABELS, readinessLevel, type StreetTypeDefinition } from '../types'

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

function displayStreetType(value: string | null, definitions: StreetTypeDefinition[]) {
  if (!value) return 'Not classified'
  return definitions.find((item) => item.streetType === value)?.streetType ?? value
}

export function CameraRoutePage() {
  const { cameraId } = useParams()
  const { cameras, meta, streetTypes, loading, error: cameraError } = useCameras({ withRain: false })
  const { hourly, quality, loading: analyticsLoading, error: analyticsError } = useCameraAnalytics(cameraId)
  const { frames, loading: framesLoading, error: framesError } = useCameraFrames(cameraId)
  const { atlas } = useAtlas()
  const { selected: detectorSelected } = useDetectorValidation()
  const aiValidated = detectorSelected === true
  const [playing, setPlaying] = useState(false)
  const [showGrid, setShowGrid] = useState(true)
  const [showHud, setShowHud] = useState(true)
  const [sceneZoom, setSceneZoom] = useState(1)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false)
  const [inspectorCompact, setInspectorCompact] = useState(false)
  const [playbackIndex, setPlaybackIndex] = useState(0)
  const workspaceMenu = usePopover(workspaceMenuOpen, () => setWorkspaceMenuOpen(false))
  const settingsMenu = usePopover(settingsOpen, () => setSettingsOpen(false))
  const camera = cameras.find((item) => item.cameraId === cameraId)

  useEffect(() => {
    setPlaying(false)
    const daytimeIndex = frames.findIndex((frame) => frame.hour === 10)
    setPlaybackIndex(daytimeIndex >= 0 ? daytimeIndex : 0)
  }, [cameraId, frames])

  useEffect(() => {
    if (!playing || frames.length < 2) return
    const timer = window.setInterval(() => {
      setPlaybackIndex((index) => index >= frames.length - 1 ? 0 : index + 1)
    }, 1200)
    return () => window.clearInterval(timer)
  }, [playing, frames.length])

  const hourlyProfile = useMemo(() => Array.from({ length: 16 }, (_, index) => index + 6).map((hour) => {
    const totals = hourly
      .filter((row) => row.hour === hour && row.framesOk > 0)
      .flatMap((row) => {
        const values = [row.meanCar, row.meanMotorcycle, row.meanBus, row.meanTruck]
        if (values.some((value) => value == null)) return []
        return [values.reduce<number>((sum, value) => sum + (value as number), 0)]
      })
    return { hour, value: totals.length ? totals.reduce((sum, value) => sum + value, 0) / totals.length : null }
  }), [hourly])

  const hourlyMax = Math.max(1, ...hourlyProfile.flatMap((item) => item.value == null ? [] : [item.value]))
  const selectedFrame = frames[playbackIndex]
  const sceneImage = selectedFrame?.path ? `${import.meta.env.BASE_URL}data/${selectedFrame.path}` : null
  const qualityDate = selectedFrame?.date ?? [...new Set(quality.map((item) => item.timestamp.slice(0, 10)))].sort().at(-1) ?? null
  const latestQuality = useMemo(() => qualityDate ? quality.filter((item) => item.timestamp.startsWith(qualityDate)) : [], [quality, qualityDate])
  const qualityCounts = useMemo(() => quality.reduce<Record<string, number>>((counts, item) => {
    counts[item.status] = (counts[item.status] ?? 0) + 1
    return counts
  }, {}), [quality])
  const rainSummary = useMemo(() => {
    const observed = hourly.filter((row) => row.isRain != null)
    return { rainy: observed.filter((row) => row.isRain).length, observed: observed.length }
  }, [hourly])
  const level = camera ? readinessLevel(camera.usablePercentage) : null
  const atlasEntries = useMemo(() => (atlas?.queues ?? []).flatMap((queue) => queue.items
    .filter((item) => item.kind === 'camera' && item.id === cameraId)
    .map((item) => ({ queue, item }))), [atlas, cameraId])
  const playbackProgress = frames.length > 1 ? playbackIndex / (frames.length - 1) * 100 : 0

  const movePlayback = (delta: number) => {
    setPlaying(false)
    setPlaybackIndex((index) => Math.min(Math.max(index + delta, 0), Math.max(frames.length - 1, 0)))
  }

  const selectHour = (hour: number) => {
    const index = frames.findIndex((frame) => frame.hour === hour)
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
    <AppShell cameraCount={cameras.length} dataStart={meta?.dateStart} dataEnd={meta?.dateEnd} isMock={meta?.isMock}>
      <section className="camera-workspace">
        <header className="camera-workspace-header">
          <div className="camera-breadcrumb">
            <Link to="/map"><ArrowLeft size={14} /> Map</Link>
            <ChevronRight size={12} />
            <span>CAM-{cameraId}</span>
          </div>
          <div className="camera-workspace-title">
            <div>
              <span>CAMERA DETAIL · CAM-{cameraId}</span>
              <h1>{camera?.location ?? 'Camera detail'}</h1>
              {camera && <p className="camera-headline">{usableText(camera.usablePercentage)} of planned photo slots gave a usable photo{level ? ` (${READINESS_LABELS[level]})` : ''}{atlasEntries.length ? ` · in the Atlas: ${atlasEntries.map(({ queue }) => queue.title).join(', ')}` : ''}.</p>}
            </div>
          </div>
          <div className="workspace-view-switch" aria-label="Camera detail view">
            <button type="button" className="active"><Camera size={13} /> Frame</button>
            <Link to="/map"><MapPin size={13} /> Map</Link>
          </div>
          <button type="button" ref={workspaceMenu.triggerRef} className={`workspace-more${workspaceMenuOpen ? ' active' : ''}`} aria-label="More options" aria-expanded={workspaceMenuOpen} onClick={() => setWorkspaceMenuOpen((value) => !value)}><MoreVertical size={18} /></button>
          {workspaceMenuOpen && <div className="workspace-menu" ref={workspaceMenu.panelRef} tabIndex={-1}><button type="button" onClick={resetScene}>Reset frame view</button><Link to="/map">Open camera map</Link><button type="button" onClick={() => setWorkspaceMenuOpen(false)}>Close menu</button></div>}
        </header>

        {loading ? (
          <div className="workspace-loading">Loading camera detail…</div>
        ) : cameraError ? (
          <div className="workspace-loading error">{cameraError}</div>
        ) : !camera ? (
          <div className="workspace-loading"><div className="empty-state"><Camera size={28} aria-hidden="true" /><h2>Camera {cameraId} not found</h2><p>There is no camera with this number in the {cameras.length} study cameras.</p><div className="empty-state-actions"><Link to="/map">Pick a camera on the map</Link><Link to="/">Go to Overview</Link></div></div></div>
        ) : (
          <div className="camera-workspace-body">
            <main className="scene-column">
              <div className="camera-stage">
                <div className="scene-media" style={{ transform: `scale(${sceneZoom})` }}>
                  {framesLoading ? <div className="scene-no-image"><span>Loading hourly photo…</span></div> : sceneImage ? <img key={sceneImage} className="scene-image" src={sceneImage} alt={`Camera ${camera.cameraId} at ${selectedFrame?.timestamp ?? `${selectedFrame?.hour}:00`}`} /> : <div className="scene-no-image"><Camera size={34} /><strong>{frames.length ? 'No usable photo this hour' : 'Hourly photos not available'}</strong><span>{frames.length ? 'This is missing data, not zero vehicles.' : 'No hourly photo rows were exported for this camera.'}</span></div>}
                </div>
                <div className="scene-toolbar" aria-label="Frame tools">
                  <button type="button" className={showGrid ? 'active' : ''} aria-pressed={showGrid} title="Toggle reference grid" onClick={() => setShowGrid((value) => !value)}><Crosshair size={16} /></button>
                  <button type="button" className={showHud ? 'active' : ''} aria-pressed={showHud} title="Toggle frame label" onClick={() => setShowHud((value) => !value)}><Layers3 size={16} /></button>
                  <button type="button" title="Zoom in" onClick={() => setSceneZoom((value) => value >= 1.6 ? 1 : Math.round((value + 0.2) * 10) / 10)}><ZoomIn size={16} /></button>
                  <button type="button" title="Reset zoom" onClick={() => setSceneZoom(1)}><Maximize2 size={16} /></button>
                  <button type="button" ref={settingsMenu.triggerRef} className={settingsOpen ? 'active' : ''} aria-expanded={settingsOpen} title="Frame settings" onClick={() => setSettingsOpen((value) => !value)}><Settings2 size={16} /></button>
                </div>
                {showGrid && <div className="scene-reference-grid" aria-hidden="true"><i></i><i></i><i></i></div>}
                {showHud && <><div className="scene-frame-meta">HOURLY PHOTO <b>CAM-{camera.cameraId}</b></div><div className="scene-compass">N<span></span></div></>}
                {settingsOpen && <div className="scene-settings-popover" ref={settingsMenu.panelRef} tabIndex={-1}><strong>Frame settings</strong><button type="button" onClick={() => setShowGrid((value) => !value)}><span>Reference grid</span><b>{showGrid ? 'ON' : 'OFF'}</b></button><button type="button" onClick={() => setShowHud((value) => !value)}><span>Frame label</span><b>{showHud ? 'ON' : 'OFF'}</b></button><button type="button" onClick={resetScene}><span>Reset frame</span><RotateCcw size={13} /></button></div>}
                <div className="scene-zoom-indicator">{Math.round(sceneZoom * 100)}%</div>
              </div>

              <div className="scene-frame-caption">
                <div><span>CAPTURE TIME</span><strong>{selectedFrame?.timestamp ? selectedFrame.timestamp.replace('T', ' ') : selectedFrame ? `${selectedFrame.date} ${String(selectedFrame.hour).padStart(2, '0')}:00 · no usable photo` : '—'}</strong></div>
                <div className="scene-detection-count"><span>{aiValidated ? 'AI OUTPUT' : 'AI OUTPUT — NOT VALIDATED'}</span><strong>{selectedFrame?.path ? `AI sees ${selectedFrame.aiVehicles ?? '—'} vehicles / ${selectedFrame.aiMotorcycles ?? '—'} motorcycles` : 'No detector count for this hour'}</strong></div>
                <div className="scene-jump-buttons" aria-label="Jump to time of day"><button type="button" onClick={() => selectHour(10)}>Day 10:00</button><button type="button" onClick={() => selectHour(20)}>Night 20:00</button></div>
              </div>

              <section className="scene-timeline" aria-label="Hourly observations and frame quality">
                <div className="playback-row">
                  <button type="button" aria-label="Previous hourly photo" disabled={!frames.length || playbackIndex === 0} onClick={() => movePlayback(-1)}><ChevronLeft size={16} /></button>
                  <button type="button" className="play-control" disabled={!frames.length} aria-label={playing ? 'Pause hourly photos' : 'Play hourly photos'} onClick={() => setPlaying((value) => !value)}>{playing ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}</button>
                  <button type="button" aria-label="Next hourly photo" disabled={!frames.length || playbackIndex === frames.length - 1} onClick={() => movePlayback(1)}><ChevronRight size={16} /></button>
                  <button type="button" aria-label="Restart hourly photos" disabled={!frames.length} onClick={() => { setPlaying(false); setPlaybackIndex(0) }}><RotateCcw size={15} /></button>
                  <div className="playback-time"><strong>{selectedFrame ? `${String(selectedFrame.hour).padStart(2, '0')}:00` : '—'}</strong><span>{selectedFrame?.date ?? qualityDate ?? meta?.dateEnd}</span></div>
                  <div className="timeline-scale"><span style={{ width: `${playbackProgress}%` }}></span></div>
                  <small>{frames.length ? playbackIndex + 1 : 0}/{frames.length}</small>
                </div>

                <div className="hourly-photo-strip" aria-label="Hourly photo strip">
                  {framesLoading ? <span className="timeline-empty">Loading hourly photos…</span> : frames.map((frame, index) => <button type="button" key={frame.hour} className={`${index === playbackIndex ? 'active' : ''}${frame.path ? '' : ' missing'}`} aria-label={`${String(frame.hour).padStart(2, '0')}:00${frame.path ? '' : ', no usable photo'}`} aria-pressed={index === playbackIndex} onClick={() => { setPlaying(false); setPlaybackIndex(index) }}><span>{String(frame.hour).padStart(2, '0')}</span><i></i></button>)}
                </div>

                <div className="quality-lane">
                  <div className="timeline-label"><strong>Frame quality</strong><span>{qualityDate ?? 'No date selected'}</span></div>
                  <div className="quality-track">
                    {analyticsLoading ? <span className="timeline-empty">Loading quality…</span> : latestQuality.length ? latestQuality.map((item) => <i key={item.timestamp} className={`quality-${item.status}`} title={`${item.timestamp} · ${qualityLabels[item.status]}`}></i>) : <span className="timeline-empty">No frame-quality records</span>}
                  </div>
                </div>

                <div className="hourly-lane">
                  <div className="timeline-label"><strong>AI detections</strong><span>Mean per usable photo by hour · not a traffic count</span></div>
                  <div className="hourly-bars">
                    {analyticsLoading ? <span className="timeline-empty">Loading hourly profile…</span> : hourlyProfile.map((item) => item.value == null
                      ? <div key={item.hour} className="hourly-bar-column no-data" title={`${String(item.hour).padStart(2, '0')}:00 · no usable frames`}><em></em><span>{item.hour % 3 === 0 ? item.hour : ''}</span></div>
                      : <button type="button" key={item.hour} className={`hourly-bar-column${selectedFrame?.hour === item.hour ? ' active' : ''}`} title={`${String(item.hour).padStart(2, '0')}:00 · ${item.value.toFixed(1)} AI detections per usable photo (AI output${aiValidated ? '' : ', not validated'})`} onClick={() => selectHour(item.hour)}><i style={{ height: `${item.value / hourlyMax * 100}%` }}></i><span>{item.hour % 3 === 0 ? item.hour : ''}</span></button>)}
                  </div>
                </div>
              </section>
            </main>

            <aside className={`camera-inspector${inspectorCompact ? ' compact' : ''}`}>
              <div className="inspector-heading"><div><span>CAMERA SUMMARY</span><strong>CAM-{camera.cameraId}</strong></div><button type="button" className={inspectorCompact ? 'active' : ''} aria-label="Toggle compact summary" aria-pressed={inspectorCompact} onClick={() => setInspectorCompact((value) => !value)}><MoreVertical size={17} /></button></div>

              <div className="inspector-status-card">
                <div><span className="status-dot" style={level ? { background: READINESS_COLORS[level] } : undefined}></span><strong>{level ? READINESS_LABELS[level] : 'No usable-photo data'}</strong></div>
                <small>Share of planned 10-minute slots that gave a usable photo (passed the quality check).</small>
                <div className="readiness-meter"><i style={{ width: `${camera.aiReadyPercentage}%` }}></i></div>
                <b>{usableText(camera.usablePercentage)} usable photos</b>
              </div>

              <section className="inspector-section vehicle-mix-section">
                <header><span>VISIBLE VEHICLE MIX</span><DataStatusBadge status="ai" validated={aiValidated} size="small" /></header>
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
                <MetricClaim />
              </section>

              <details className="inspector-section camera-context-section ux-details">
                <summary>Camera details</summary>
                <dl className="camera-context-list">
                  <div><dt>AI street type (not validated)</dt><dd>{displayStreetType(camera.streetType, streetTypes)}</dd></div>
                  <div><dt>Road class</dt><dd>{camera.roadClass ?? 'No data'}</dd></div>
                  <div><dt>District</dt><dd>{camera.district ?? 'No data'}</dd></div>
                  <div><dt>Land use</dt><dd>{camera.landUse ?? 'No data'}</dd></div>
                  <div><dt>Coordinates</dt><dd>{camera.latitude.toFixed(4)}, {camera.longitude.toFixed(4)}</dd></div>
                </dl>
              </details>

              <section className="inspector-section context-alerts">
                <div><CloudRain size={15} /><span><b>{rainSummary.observed ? `${rainSummary.rainy} rainy hours` : 'No rain data'}</b></span></div>
                <div><CircleDot size={15} /><span><b>{camera.crashes500m == null ? 'No crash-record data' : `${camera.crashes500m} records within 500 m`}</b></span></div>
              </section>

              {atlasEntries.length > 0 && <section className="inspector-section camera-atlas-section">
                <header><span>IN THE ATLAS</span><ClipboardList size={14} aria-hidden="true" /></header>
                {atlasEntries.map(({ queue, item }) => <Link key={queue.id} to={`/atlas?queue=${encodeURIComponent(queue.id)}&item=${encodeURIComponent(item.id)}`}><b>{queue.title}</b><span>{item.reasons.length} {item.reasons.length === 1 ? 'reason' : 'reasons'}</span><ArrowRight size={13} aria-hidden="true" /></Link>)}
              </section>}
              {!aiValidated && <Link className="provisional-panel" to="/validation"><TriangleAlert size={14} /><p><strong>AI output — not validated</strong>The detector has not passed the human-count check. See evidence.</p></Link>}
              {meta?.isMock && <div className="provisional-panel"><TriangleAlert size={14} /><p><strong>Mock data</strong>These values are generated for interface development.</p></div>}
              {analyticsError && <div className="inspector-error">{analyticsError}</div>}
              {framesError && <div className="inspector-error">{framesError}</div>}
              <div className="quality-summary">{Object.entries(qualityCounts).map(([status, count]) => <span key={status}><i className={`quality-${status}`}></i>{qualityLabels[status as keyof typeof qualityLabels]} <b>{count}</b></span>)}</div>
            </aside>
          </div>
        )}
      </section>
    </AppShell>
  )
}

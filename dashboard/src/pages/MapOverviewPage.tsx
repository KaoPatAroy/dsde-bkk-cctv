import { useMemo, useState } from 'react'
import { Camera, ChevronDown, CloudRain, Filter, Pause, Play, Search, TriangleAlert, X } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import { BangkokVectorMap, type BangkokMapMode, type CameraColorMode } from '../components/BangkokVectorMap'
import { useCameras } from '../hooks/useCameras'
import type { Camera as CameraRecord } from '../types'

const legends: Record<CameraColorMode, { label: string; items: Array<{ label: string; color: string }> }> = {
  status: {
    label: 'Camera status',
    items: [{ label: 'Active', color: '#8bd936' }, { label: 'Review', color: '#f1a93b' }],
  },
  streetType: {
    label: 'Street type',
    items: [{ label: 'Motorcycle-heavy', color: '#ff6b55' }, { label: 'Bus corridor', color: '#61c9f2' }, { label: 'Truck/van-heavy', color: '#f5c451' }],
  },
  aiReady: {
    label: 'AI readiness',
    items: [{ label: '<85%', color: '#ef6548' }, { label: '85–94%', color: '#f1b84b' }, { label: '95%+', color: '#8bd936' }],
  },
  motorcycle: {
    label: 'Visible motorcycle share',
    items: [{ label: '0–9%', color: '#57c7ef' }, { label: '10–24%', color: '#f5c451' }, { label: '25%+', color: '#ef6548' }, { label: 'No data', color: '#899795' }],
  },
}

const streetTypeLabels: Record<CameraRecord['streetType'], string> = {
  'motorcycle-heavy': 'Motorcycle-heavy',
  'bus corridor': 'Bus corridor',
  'truck/van-heavy': 'Truck/van-heavy',
  unclassified: 'Not classified',
}

export function MapOverviewPage() {
  const { cameras, meta, rainObservedAt, loading, error } = useCameras()
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<'all' | 'active' | 'review'>('all')
  const [selectedCamera, setSelectedCamera] = useState<CameraRecord | null>(null)
  const [mode, setMode] = useState<BangkokMapMode>('network')
  const [colorMode, setColorMode] = useState<CameraColorMode>('status')
  const [showRain, setShowRain] = useState(false)
  const [showAccidents, setShowAccidents] = useState(false)
  const [processing, setProcessing] = useState(true)
  const legend = legends[colorMode]

  const filteredCameras = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase('th')
    return cameras.filter((camera) => {
      const matchesStatus = status === 'all' || camera.status === status
      const matchesQuery = !normalized || [camera.cameraId, camera.location, camera.locationEn, camera.locationDetail]
        .join(' ')
        .toLocaleLowerCase('th')
        .includes(normalized)
      return matchesStatus && matchesQuery
    })
  }, [cameras, query, status])

  const rainCameraCount = filteredCameras.filter((camera) => camera.rainMm != null && camera.rainMm > 0).length
  const accidentCameraCount = filteredCameras.filter((camera) => camera.crashes500m != null && camera.crashes500m > 0).length
  const dataBadge = meta?.isMock ? 'MOCK DATA' : meta?.provisional ? 'PROVISIONAL' : 'VERIFIED'

  return (
    <AppShell cameraCount={cameras.length}>
      <section className="project-header">
        <div>
          <div className="project-title-row"><h1>Bangkok CCTV Traffic Insights</h1>{meta && <span className={`data-badge ${meta.isMock ? 'mock' : meta.provisional ? 'provisional' : 'verified'}`} title={meta.provisionalReason ?? undefined}>{dataBadge}</span>}</div>
          <p><span>Status: <b>Active</b></span><span>Coverage: Bangkok</span><span>Cameras: {cameras.length || '—'}</span>{meta && <span>Data week: {meta.dateStart} – {meta.dateEnd}</span>}{meta?.provisional && <span className="provisional-note">Detector not validated · motorcycles may be under-counted</span>}</p>
        </div>
        <button type="button" className="primary-action"><Camera size={17} /> {cameras.length || 100} cameras</button>
      </section>

      <section className="filter-bar" aria-label="Camera filters">
        <label className="select-control">
          <span className="sr-only">Camera status</span>
          <select value={status} onChange={(event) => setStatus(event.target.value as typeof status)}>
            <option value="all">All states</option>
            <option value="active">Active</option>
            <option value="review">Needs review</option>
          </select>
          <ChevronDown size={15} />
        </label>
        <label className="select-control color-mode-control">
          <span className="sr-only">Color markers by</span>
          <select value={colorMode} onChange={(event) => setColorMode(event.target.value as CameraColorMode)}>
            <option value="status">Color: Camera status</option>
            <option value="streetType">Color: Street type</option>
            <option value="aiReady">Color: AI readiness</option>
            <option value="motorcycle">Color: Motorcycle share</option>
          </select>
          <ChevronDown size={15} />
        </label>
        <label className="name-filter"><Search size={18} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Filter by camera ID or location..." /></label>
        <div className="filter-result"><Filter size={14} /> {filteredCameras.length} results</div>
      </section>

      <section className={`map-panel mode-${mode}`}>
        <div className="map-layer-tabs" aria-label="Map style">
          <button type="button" className={mode === 'network' ? 'active' : ''} onClick={() => setMode('network')}>Network</button>
          <button type="button" className={mode === 'coverage' ? 'active' : ''} onClick={() => setMode('coverage')}>Coverage</button>
          <button type="button" className={mode === 'districts' ? 'active' : ''} onClick={() => setMode('districts')}>Districts</button>
        </div>

        {loading && <div className="map-state">กำลังโหลดข้อมูลกล้อง 100 ตัว…</div>}
        {error && <div className="map-state error">{error}</div>}

        {!loading && !error && (
          <BangkokVectorMap
            cameras={filteredCameras}
            mode={mode}
            colorMode={colorMode}
            showRain={showRain}
            showAccidents={showAccidents}
            selectedCameraId={selectedCamera?.cameraId ?? null}
            onSelectCamera={setSelectedCamera}
          />
        )}

        <div className="map-signature"><strong>BKK VISION GRID</strong><span>Real export · {cameras.length || 0} CCTV nodes</span></div>
        <div className="map-overlay-controls" aria-label="Context layers">
          <button type="button" className={showRain ? 'active rain' : ''} aria-pressed={showRain} onClick={() => setShowRain((value) => !value)} title={rainObservedAt ? `Latest snapshot ${rainObservedAt}` : 'Rain snapshot unavailable'}><CloudRain size={15} /><span>Rain</span><small>{rainCameraCount || 'No data'}</small></button>
          <button type="button" className={showAccidents ? 'active accidents' : ''} aria-pressed={showAccidents} onClick={() => setShowAccidents((value) => !value)}><TriangleAlert size={15} /><span>Crashes nearby</span><small>{accidentCameraCount || 'No data'}</small></button>
        </div>
        {showRain && rainCameraCount === 0 && <div className="map-layer-empty"><CloudRain size={18} /><strong>No rain observations</strong><span>This layer has no records for the current filters.</span></div>}
        {showAccidents && accidentCameraCount === 0 && <div className="map-layer-empty"><TriangleAlert size={18} /><strong>No crash records</strong><span>This layer has no records for the current filters.</span></div>}
        <div className="map-legend">
          <strong>{legend.label}</strong>
          <div>{legend.items.map((item) => <span key={item.label}><i className="legend-dot" style={{ background: item.color }}></i>{item.label}</span>)}</div>
        </div>

        {selectedCamera && (
          <aside className="camera-card" aria-label={`Camera ${selectedCamera.cameraId}`}>
            <button type="button" className="close-card" aria-label="Close camera details" onClick={() => setSelectedCamera(null)}><X size={16} /></button>
            <div className="camera-card-kicker"><span className={`status-dot ${selectedCamera.status}`}></span>CAM-{selectedCamera.cameraId}</div>
            <h2>{selectedCamera.location}</h2>
            <p>{selectedCamera.locationDetail || selectedCamera.locationDetailEn}</p>
            <div className="camera-thumbnail real" role="img" aria-label={`CCTV preview for camera ${selectedCamera.cameraId}`}>
              {selectedCamera.thumb ? <img src={`${import.meta.env.BASE_URL}data/${selectedCamera.thumb}`} alt={`Representative frame from camera ${selectedCamera.cameraId}`} /> : <div className="thumbnail-empty"><Camera size={22} /><span>Preview unavailable</span></div>}
              <div className="camera-thumbnail-head"><span>CAM-{selectedCamera.cameraId}</span><b>{dataBadge}</b></div>
            </div>
            <dl>
              <div><dt>Street type</dt><dd>{streetTypeLabels[selectedCamera.streetType]}</dd></div>
              <div><dt>Road class / district</dt><dd>{selectedCamera.roadClass ?? '—'} · {selectedCamera.district ?? '—'}</dd></div>
              <div><dt>AI ready</dt><dd>{selectedCamera.aiReadyPercentage}% ({selectedCamera.framesOk}/{selectedCamera.imageCount})</dd></div>
              <div><dt>Visible motorcycle share</dt><dd>{selectedCamera.motorcycleShare == null ? 'No data' : `${selectedCamera.motorcycleShare}%`}</dd></div>
              <div><dt>Crashes within 500 m</dt><dd>{selectedCamera.crashes500m ?? '—'}</dd></div>
              <div><dt>Latest rain snapshot</dt><dd>{selectedCamera.rainMm == null ? 'No data' : `${selectedCamera.rainMm} mm`}</dd></div>
              <div><dt>Status</dt><dd>{selectedCamera.status === 'active' ? 'Active' : 'Needs review'}</dd></div>
            </dl>
            <button type="button" className="open-camera" onClick={() => navigate(`/camera/${selectedCamera.cameraId}`)}><Camera size={16} /> Open camera workspace</button>
          </aside>
        )}

        <button type="button" className={`processing-fab${processing ? '' : ' paused'}`} aria-label={processing ? 'Pause live processing' : 'Resume live processing'} onClick={() => setProcessing((value) => !value)}>
          {processing ? <Pause size={27} fill="currentColor" /> : <Play size={27} fill="currentColor" />}
          <span>{processing ? 'Live' : 'Paused'}</span>
        </button>
      </section>
    </AppShell>
  )
}

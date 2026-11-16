import { useMemo, useState } from 'react'
import { Camera, ChevronDown, CircleDot, CloudRain, Filter, Search, X } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import { BangkokVectorMap, type BangkokMapMode, type CameraColorMode } from '../components/BangkokVectorMap'
import { DetectorValidityBanner } from '../components/DetectorValidityBanner'
import { useCameras } from '../hooks/useCameras'
import { useCoveragePoints } from '../hooks/useCoveragePoints'
import { useDetectorValidation } from '../hooks/useDetectorValidation'
import { useFindings } from '../hooks/useFindings'
import {
  AI_READY_HIGH_THRESHOLD,
  AI_READY_REVIEW_THRESHOLD,
  type Camera as CameraRecord,
  type StreetTypeDefinition,
} from '../types'

const staticLegends: Record<Exclude<CameraColorMode, 'streetType'>, { label: string; items: Array<{ label: string; color: string }> }> = {
  status: {
    label: 'Expected-slot readiness',
    items: [{ label: `${AI_READY_HIGH_THRESHOLD}%+ ready`, color: '#8bd936' }, { label: `Below ${AI_READY_HIGH_THRESHOLD}%`, color: '#f1a93b' }],
  },
  aiReady: {
    label: 'Expected-slot readiness',
    items: [
      { label: `<${AI_READY_REVIEW_THRESHOLD}%`, color: '#ef6548' },
      { label: `${AI_READY_REVIEW_THRESHOLD}–${AI_READY_HIGH_THRESHOLD - 1}%`, color: '#f1b84b' },
      { label: `${AI_READY_HIGH_THRESHOLD}%+`, color: '#8bd936' },
    ],
  },
  motorcycle: {
    label: 'Visible motorcycle share',
    items: [{ label: '0–9%', color: '#57c7ef' }, { label: '10–24%', color: '#f5c451' }, { label: '25%+', color: '#ef6548' }, { label: 'No data', color: '#899795' }],
  },
}

function displayStreetType(value: string | null, definitions: StreetTypeDefinition[]) {
  if (!value) return 'Not classified'
  return definitions.find((item) => item.streetType === value)?.streetType ?? value
}

export function MapOverviewPage() {
  const { cameras, meta, streetTypes, loading, error } = useCameras()
  const { coverage, loading: coverageLoading } = useCoveragePoints()
  const { findings } = useFindings()
  const { selected: detectorSelected } = useDetectorValidation()
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<'all' | 'active' | 'review'>('all')
  const [selectedCamera, setSelectedCamera] = useState<CameraRecord | null>(null)
  const [mode, setMode] = useState<BangkokMapMode>('network')
  const [colorMode, setColorMode] = useState<CameraColorMode>('status')
  const [showRain, setShowRain] = useState(false)
  const [showAccidents, setShowAccidents] = useState(false)

  const legend = useMemo(() => colorMode === 'streetType'
    ? {
        label: 'Exploratory street type',
        items: [
          ...streetTypes.map((item) => ({ label: item.streetType, color: item.color, description: item.description })),
          { label: 'Not classified', color: '#899795', description: 'No street-type result.' },
        ],
      }
    : staticLegends[colorMode], [colorMode, streetTypes])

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

  const rainCameraCount = filteredCameras.filter((camera) => (camera.rainyHours ?? 0) > 0).length
  const coveredRecordCount = coverage?.records.filter((record) => record.covered500).length ?? 0
  const coverageCameraCount = coverage?.cameras.length ?? 0
  const studyCoverageCameraCount = coverage?.cameras.filter((camera) => camera.source === 'study').length ?? 0
  const studyOnlyShare = findings?.coverage?.studyOnly500?.share ?? null
  const detectorInvalid = detectorSelected === false
  const dataBadge = detectorInvalid ? 'NOT VALIDATED' : meta?.isMock ? 'MOCK DATA' : meta?.provisional ? 'PROVISIONAL' : 'VERIFIED'
  const dataBadgeClass = detectorInvalid ? 'invalid' : meta?.isMock ? 'mock' : meta?.provisional ? 'provisional' : 'verified'

  return (
    <AppShell cameraCount={cameras.length} dataStart={meta?.dateStart} dataEnd={meta?.dateEnd}>
      <section className="project-header">
        <div>
          <div className="project-title-row"><h1>Bangkok CCTV Vehicle Mix</h1>{meta && <span className={`data-badge ${dataBadgeClass}`} title={meta.provisionalReason ?? undefined}>{dataBadge}</span>}</div>
          <p><span>Cameras: <b>{cameras.length || '—'}</b></span>{meta && <span>Historical data week: {meta.dateStart} – {meta.dateEnd}</span>}{meta?.provisional && !detectorInvalid && <span className="provisional-note">Detector not validated · motorcycles may be under-counted</span>}</p>
        </div>
        <div className="primary-action" aria-label={`${cameras.length || 100} cameras`}><Camera size={17} /> {cameras.length || 100} cameras</div>
      </section>

      <DetectorValidityBanner visible={detectorInvalid} />

      <section className="filter-bar" aria-label="Camera filters">
        <label className="select-control">
          <span className="sr-only">Expected-slot readiness</span>
          <select value={status} onChange={(event) => setStatus(event.target.value as typeof status)}>
            <option value="all">All readiness levels</option>
            <option value="active">{AI_READY_HIGH_THRESHOLD}%+ AI-ready</option>
            <option value="review">Below {AI_READY_HIGH_THRESHOLD}%</option>
          </select>
          <ChevronDown size={15} />
        </label>
        <label className="select-control color-mode-control">
          <span className="sr-only">Color markers by</span>
          <select value={colorMode} onChange={(event) => setColorMode(event.target.value as CameraColorMode)}>
            <option value="status">Color: Expected-slot readiness</option>
            <option value="streetType">Color: Exploratory street type</option>
            <option value="aiReady">Color: AI-ready percentage</option>
            <option value="motorcycle">Color: Visible motorcycle share</option>
          </select>
          <ChevronDown size={15} />
        </label>
        <label className="name-filter"><Search size={18} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Filter by camera ID or location..." /></label>
        <div className="filter-result"><Filter size={14} /> {filteredCameras.length} results</div>
      </section>

      <section className={`map-panel mode-${mode}`}>
        <div className="map-layer-tabs" aria-label="Map style">
          <button type="button" className={mode === 'network' ? 'active' : ''} onClick={() => setMode('network')}>Road network</button>
          <button type="button" className={mode === 'coverage' ? 'active' : ''} onClick={() => setMode('coverage')}>Camera density</button>
          <button type="button" className={mode === 'districts' ? 'active' : ''} onClick={() => setMode('districts')}>Districts</button>
        </div>

        {loading && <div className="map-state">Loading camera locations…</div>}
        {error && <div className="map-state error">{error}</div>}

        {!loading && !error && (
          <BangkokVectorMap
            cameras={filteredCameras}
            mode={mode}
            colorMode={colorMode}
            showRain={showRain}
            showAccidents={showAccidents}
            coveragePoints={coverage}
            streetTypes={streetTypes}
            selectedCameraId={selectedCamera?.cameraId ?? null}
            onSelectCamera={setSelectedCamera}
          />
        )}

        <div className="map-signature"><strong>BKK VISION GRID</strong><span>Historical week · {cameras.length || 0} camera locations</span></div>
        <div className="map-overlay-controls" aria-label="Context layers">
          <button type="button" className={showRain ? 'active rain' : ''} aria-pressed={showRain} onClick={() => setShowRain((value) => !value)} title={meta ? `Rainy hours during ${meta.dateStart} – ${meta.dateEnd}` : 'Rain summary unavailable'}><CloudRain size={15} /><span>Rainy hours</span><small>{rainCameraCount}</small></button>
          <button type="button" className={showAccidents ? 'active accidents' : ''} aria-pressed={showAccidents} disabled={coverageLoading || !coverage} onClick={() => setShowAccidents((value) => !value)}><CircleDot size={15} /><span>Crash records</span><small>{coverage?.records.length.toLocaleString() ?? '—'}</small></button>
        </div>
        {showRain && rainCameraCount === 0 && <div className="map-layer-empty"><CloudRain size={18} /><strong>No rainy hours</strong><span>No hourly rows are marked as rain for the current cameras in this data week.</span></div>}
        {showRain && rainCameraCount > 0 && <div className="map-layer-caption">Rainy hourly observations during the displayed data week.</div>}
        {showAccidents && coverage && <div className="crash-coverage-map-caption"><strong>Crash-record coverage</strong><span>{(coveredRecordCount / Math.max(1, coverage.records.length) * 100).toFixed(1)}% of {coverage.records.length.toLocaleString()} records within 500 m of {coverageCameraCount} cameras (our {studyCoverageCameraCount} + BMA list); our {studyCoverageCameraCount} alone: {studyOnlyShare == null ? 'not available' : `${(studyOnlyShare * 100).toFixed(1)}%`}.</span><small>{coverage.claim}</small><div><b><i className="covered"></i>Camera within 500 m</b><b><i className="uncovered"></i>No camera within 500 m</b><b><i className="study"></i>Study camera</b><b><i className="registry"></i>BMA camera list</b></div></div>}
        {!showAccidents && <div className="map-legend">
          <strong>{legend.label}</strong>
          <div>{legend.items.map((item) => <span key={item.label} title={'description' in item && typeof item.description === 'string' ? item.description : undefined}><i className="legend-dot" style={{ background: item.color }}></i>{item.label}</span>)}</div>
        </div>}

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
              <div><dt>Exploratory street type</dt><dd>{displayStreetType(selectedCamera.streetType, streetTypes)}</dd></div>
              <div><dt>Road class / district</dt><dd>{selectedCamera.roadClass ?? '—'} · {selectedCamera.district ?? '—'}</dd></div>
              <div><dt>AI-ready slots</dt><dd>{selectedCamera.aiReadyPercentage}% of expected 10-min slots</dd></div>
              <div><dt>Visible motorcycle share</dt><dd>{selectedCamera.motorcycleShare == null ? 'No data' : `${selectedCamera.motorcycleShare}%`}</dd></div>
              <div><dt>Historical crash records</dt><dd>{selectedCamera.crashes500m == null ? 'No data' : `${selectedCamera.crashes500m} within 500 m`}</dd></div>
              <div><dt>Rainy hours in data week</dt><dd>{selectedCamera.rainyHours == null ? 'No data' : `${selectedCamera.rainyHours} of ${selectedCamera.rainHoursObserved}`}</dd></div>
              <div><dt>Data readiness</dt><dd>{selectedCamera.status === 'active' ? `${AI_READY_HIGH_THRESHOLD}%+ AI-ready` : `Below ${AI_READY_HIGH_THRESHOLD}%`}</dd></div>
            </dl>
            <p className="camera-card-disclaimer">Vehicle shares describe visible detected vehicles in usable frames. Historical crash counts are context only, not a risk measure.</p>
            <button type="button" className="open-camera" onClick={() => navigate(`/camera/${selectedCamera.cameraId}`)}><Camera size={16} /> Open camera detail</button>
          </aside>
        )}
      </section>
    </AppShell>
  )
}

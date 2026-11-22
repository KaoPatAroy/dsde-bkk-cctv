import { useEffect, useMemo, useState, type KeyboardEvent } from 'react'
import { Camera, ChevronDown, CircleDot, CloudRain, Filter, Layers, Search, X } from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { AiOutputBanner } from '../components/AiOutputBanner'
import { AppShell, BRAND_NAME } from '../components/AppShell'
import { BangkokVectorMap, type BangkokMapMode, type CameraColorMode } from '../components/BangkokVectorMap'
import { DataStatusBadge } from '../components/DataStatusBadge'
import { MetricClaim } from '../components/MetricClaim'
import { PageHeader } from '../components/PageHeader'
import { ReadinessLegend } from '../components/ReadinessLegend'
import { useCameras } from '../hooks/useCameras'
import { useCoveragePoints } from '../hooks/useCoveragePoints'
import { useDetectorValidation } from '../hooks/useDetectorValidation'
import { useFindings } from '../hooks/useFindings'
import { usePopover } from '../hooks/usePopover'
import { fractionToPercent, usableText } from '../lib/format'
import {
  AI_READY_HIGH_THRESHOLD,
  AI_READY_REVIEW_THRESHOLD,
  READINESS_LABELS,
  readinessLevel,
  type Camera as CameraRecord,
  type ReadinessLevel,
  type StreetTypeDefinition,
} from '../types'

type ReadinessFilter = 'all' | ReadinessLevel
type MapColorMode = Extract<CameraColorMode, 'aiReady' | 'streetType' | 'motorcycle'>

const motorcycleLegend = [{ label: '0–9%', color: '#57c7ef' }, { label: '10–24%', color: '#f5c451' }, { label: '25%+', color: '#ef6548' }, { label: 'No data', color: '#899795' }]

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
  const [params] = useSearchParams()
  const [query, setQuery] = useState('')
  const [readiness, setReadiness] = useState<ReadinessFilter>('all')
  const [selectedCamera, setSelectedCamera] = useState<CameraRecord | null>(null)
  const [mode, setMode] = useState<BangkokMapMode>('network')
  const [colorMode, setColorMode] = useState<MapColorMode>('aiReady')
  const [showRain, setShowRain] = useState(false)
  const [showAccidents, setShowAccidents] = useState(params.get('layer') === 'crashes')
  const [layersOpen, setLayersOpen] = useState(false)
  const layers = usePopover(layersOpen, () => setLayersOpen(false))

  const filteredCameras = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase('th')
    return cameras.filter((camera) => {
      const matchesReadiness = readiness === 'all' || readinessLevel(camera.usablePercentage) === readiness
      const matchesQuery = !normalized || [camera.cameraId, camera.location, camera.locationEn, camera.locationDetail]
        .join(' ')
        .toLocaleLowerCase('th')
        .includes(normalized)
      return matchesReadiness && matchesQuery
    })
  }, [cameras, query, readiness])

  const levelCounts = useMemo(() => cameras.reduce<Record<ReadinessLevel, number>>((counts, camera) => {
    const level = readinessLevel(camera.usablePercentage)
    if (level) counts[level] += 1
    return counts
  }, { high: 0, medium: 0, low: 0 }), [cameras])

  // A camera hidden by the filters cannot stay selected.
  useEffect(() => {
    if (selectedCamera && !filteredCameras.some((camera) => camera.cameraId === selectedCamera.cameraId)) setSelectedCamera(null)
  }, [filteredCameras, selectedCamera])

  // Enter opens the camera: exact number, or the only match.
  const openFromSearch = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return
    const typed = query.trim().replace(/^CAM-/i, '').replace(/^0+(?=\d)/, '')
    const exact = cameras.find((camera) => camera.cameraId === typed)
    const target = exact ?? (filteredCameras.length === 1 ? filteredCameras[0] : null)
    if (target) navigate(`/camera/${target.cameraId}`)
  }

  const rainCameraCount = filteredCameras.filter((camera) => (camera.rainyHours ?? 0) > 0).length
  const coverageCameraCount = coverage?.cameras.length ?? 0
  const studyCoverageCameraCount = coverage?.cameras.filter((camera) => camera.source === 'study').length ?? 0
  const unionShare = fractionToPercent(findings?.coverage?.union500?.share)
  const studyOnlyShare = fractionToPercent(findings?.coverage?.studyOnly500?.share)
  const aiValidated = detectorSelected === true
  const aiColour = colorMode !== 'aiReady'
  const activeLayers = Number(showRain) + Number(showAccidents) + Number(mode !== 'network')

  const headline = cameras.length
    ? `${cameras.length} cameras: ${levelCounts.high} gave a usable photo in ${AI_READY_HIGH_THRESHOLD}%+ of planned slots, ${levelCounts.medium} in ${AI_READY_REVIEW_THRESHOLD}–${AI_READY_HIGH_THRESHOLD}%, ${levelCounts.low} in under ${AI_READY_REVIEW_THRESHOLD}%.`
    : undefined

  return (
    <AppShell cameraCount={cameras.length} dataStart={meta?.dateStart} dataEnd={meta?.dateEnd} isMock={meta?.isMock}>
      <div className="map-page">
      <PageHeader
        title="Map"
        subtitle="Where the cameras are"
        badges={<><DataStatusBadge status="quality" />{aiColour && <DataStatusBadge status="ai" validated={aiValidated} />}</>}
        headline={headline}
        dateStart={meta?.dateStart}
        dateEnd={meta?.dateEnd}
      />

      {aiColour && <div className="map-banner-wrap"><AiOutputBanner visible={!aiValidated} /></div>}

      <section className="filter-bar" aria-label="Camera filters">
        <label className="name-filter"><Search size={18} aria-hidden="true" /><input aria-label="Filter by camera number or place; Enter opens the camera when one matches" value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={openFromSearch} placeholder="Camera number or place…" /></label>
        <label className="select-control">
          <span className="sr-only">Usable photos</span>
          <select value={readiness} onChange={(event) => setReadiness(event.target.value as ReadinessFilter)}>
            <option value="all">All cameras</option>
            <option value="high">{READINESS_LABELS.high} ({levelCounts.high})</option>
            <option value="medium">{READINESS_LABELS.medium} ({levelCounts.medium})</option>
            <option value="low">{READINESS_LABELS.low} ({levelCounts.low})</option>
          </select>
          <ChevronDown size={15} aria-hidden="true" />
        </label>
        <label className="select-control color-mode-control">
          <span className="sr-only">Colour the dots by</span>
          <select value={colorMode} onChange={(event) => setColorMode(event.target.value as MapColorMode)}>
            <option value="aiReady">Colour: usable photos</option>
            <option value="motorcycle">Colour: AI motorcycle share (not validated)</option>
            <option value="streetType">Colour: AI street type (not validated)</option>
          </select>
          <ChevronDown size={15} aria-hidden="true" />
        </label>
        <div className="more-layers">
          <button type="button" ref={layers.triggerRef} className={`more-layers-toggle${layersOpen ? ' open' : ''}`} aria-expanded={layersOpen} aria-controls="map-more-layers" onClick={() => setLayersOpen((open) => !open)}><Layers size={16} aria-hidden="true" />More layers{activeLayers ? <small>{activeLayers} on</small> : null}<ChevronDown size={14} aria-hidden="true" /></button>
          {layersOpen && <div className="more-layers-panel" id="map-more-layers" ref={layers.panelRef} tabIndex={-1}>
            <fieldset>
              <legend>Base map</legend>
              {([['network', 'Road network'], ['coverage', 'Camera density'], ['districts', 'Districts']] as Array<[BangkokMapMode, string]>).map(([value, label]) => <button type="button" key={value} aria-pressed={mode === value} className={mode === value ? 'active' : ''} onClick={() => setMode(value)}>{label}</button>)}
            </fieldset>
            <fieldset>
              <legend>Context</legend>
              <button type="button" aria-pressed={showRain} className={showRain ? 'active' : ''} onClick={() => setShowRain((value) => !value)} title={meta ? `Rainy hours during ${meta.dateStart} – ${meta.dateEnd}` : undefined}><CloudRain size={15} aria-hidden="true" />Rainy hours <small>{rainCameraCount} cameras</small></button>
              <button type="button" aria-pressed={showAccidents} className={showAccidents ? 'active' : ''} disabled={coverageLoading || !coverage} onClick={() => setShowAccidents((value) => !value)}><CircleDot size={15} aria-hidden="true" />Crash records <small>{coverage ? coverage.records.length.toLocaleString() : 'not available'}</small></button>
            </fieldset>
          </div>}
        </div>
        <details className="camera-list-fallback">
          <summary><Filter size={14} aria-hidden="true" /> {filteredCameras.length} shown · list</summary>
          {filteredCameras.length ? <ul aria-label="Cameras shown on the map">{filteredCameras.map((camera) => <li key={camera.cameraId}><Link to={`/camera/${camera.cameraId}`}><b>CAM-{camera.cameraId}</b><span lang="th">{camera.location}</span></Link></li>)}</ul> : <ul><li>No cameras match these filters.</li></ul>}
        </details>
      </section>

      <section className={`map-panel mode-${mode}`}>
        {loading && <div className="map-state">Loading camera locations…</div>}
        {error && <div className="map-state error">{error}</div>}
        {!loading && !error && cameras.length > 0 && filteredCameras.length === 0 && <div className="map-no-match" role="status"><strong>No cameras match</strong><span>Clear the search or choose another usable-photo level.</span></div>}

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

        <div className="map-signature"><strong>{BRAND_NAME}</strong><span>One data week · {cameras.length || 0} camera locations</span></div>
        {showRain && rainCameraCount === 0 && <div className="map-layer-empty"><CloudRain size={18} aria-hidden="true" /><strong>No rainy hours</strong><span>No hourly rows are marked as rain for the current cameras in this data week.</span></div>}
        {showRain && rainCameraCount > 0 && <div className="map-layer-caption">Rainy hours · {meta?.dateStart}–{meta?.dateEnd}</div>}
        {showAccidents && coverage && <div className="crash-coverage-map-caption">
          <strong>{unionShare ?? 'Not available'} of crash records within 500 m of {coverageCameraCount} cameras (our {studyCoverageCameraCount} + BMA list); our {studyCoverageCameraCount} alone {studyOnlyShare ?? 'not available'}</strong>
          <small>Counts of records, not risk.</small>
          <div><b><i className="covered"></i>Camera within 500 m</b><b><i className="uncovered"></i>No camera within 500 m</b><b><i className="study"></i>Study camera</b><b><i className="registry"></i>BMA list</b></div>
        </div>}
        {!showAccidents && <div className="map-legend">
          {colorMode === 'aiReady' && <><strong>Usable photos (share of planned slots)</strong><ReadinessLegend /></>}
          {colorMode === 'motorcycle' && <><strong>AI motorcycle share · not validated</strong><div>{motorcycleLegend.map((item) => <span key={item.label}><i className="legend-dot" style={{ background: item.color }}></i>{item.label}</span>)}</div></>}
          {colorMode === 'streetType' && <><strong>AI street type · not validated</strong><div>{[...streetTypes.map((item) => ({ label: item.streetType, color: item.color, description: item.description })), { label: 'Not classified', color: '#899795', description: 'No street-type result.' }].map((item) => <span key={item.label} title={item.description}><i className="legend-dot" style={{ background: item.color }}></i>{item.label}</span>)}</div></>}
        </div>}

        {selectedCamera && (
          <aside className="camera-card" aria-label={`Camera ${selectedCamera.cameraId}`}>
            <button type="button" className="close-card" aria-label="Close camera details" onClick={() => setSelectedCamera(null)}><X size={16} /></button>
            <div className="camera-card-kicker">CAM-{selectedCamera.cameraId}</div>
            <h2>{selectedCamera.location}</h2>
            <div className="camera-thumbnail real" role="img" aria-label={`CCTV preview for camera ${selectedCamera.cameraId}`}>
              {selectedCamera.thumb ? <img src={`${import.meta.env.BASE_URL}data/${selectedCamera.thumb}`} alt={`Representative frame from camera ${selectedCamera.cameraId}`} /> : <div className="thumbnail-empty"><Camera size={22} /><span>Preview unavailable</span></div>}
              <div className="camera-thumbnail-head"><span>CAM-{selectedCamera.cameraId}</span></div>
            </div>
            <dl>
              <div><dt>Usable photos</dt><dd>{usableText(selectedCamera.usablePercentage)} of planned 10-min slots</dd></div>
              <div><dt>District</dt><dd>{selectedCamera.district ?? 'No data'}</dd></div>
              <div><dt>AI motorcycle share <DataStatusBadge status="ai" validated={aiValidated} size="small" /></dt><dd>{selectedCamera.motorcycleShare == null ? 'No data' : `${selectedCamera.motorcycleShare}%`}</dd></div>
              <div><dt>AI street type <DataStatusBadge status="ai" validated={aiValidated} size="small" /></dt><dd>{displayStreetType(selectedCamera.streetType, streetTypes)}</dd></div>
            </dl>
            <details className="ux-details camera-card-notes"><summary>More details</summary><dl><div><dt>Road class</dt><dd>{selectedCamera.roadClass ?? 'No data'}</dd></div><div><dt>Crash records within 500 m</dt><dd>{selectedCamera.crashes500m == null ? 'No data' : `${selectedCamera.crashes500m} (counts, not risk)`}</dd></div><div><dt>Rainy hours</dt><dd>{selectedCamera.rainyHours == null ? 'No data' : `${selectedCamera.rainyHours} of ${selectedCamera.rainHoursObserved}`}</dd></div></dl></details>
            <MetricClaim className="camera-card-disclaimer" />
            <button type="button" className="open-camera" onClick={() => navigate(`/camera/${selectedCamera.cameraId}`)}><Camera size={16} /> Open camera detail</button>
          </aside>
        )}
      </section>
      </div>
    </AppShell>
  )
}

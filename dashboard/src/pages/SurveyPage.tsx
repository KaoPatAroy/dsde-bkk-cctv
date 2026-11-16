import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, CalendarDays, Camera, CheckCircle2, ClipboardCheck, Download, Eye, MapPinned, Search } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import { BangkokVectorMap } from '../components/BangkokVectorMap'
import { DetectorValidityBanner } from '../components/DetectorValidityBanner'
import { useCameras } from '../hooks/useCameras'
import { useDetectorValidation } from '../hooks/useDetectorValidation'
import { type SurveyConfidence, type SurveyPriority, useSurveyPriorities } from '../hooks/useSurveyPriorities'
import type { Camera as CameraRecord } from '../types'

type ConfidenceFilter = 'all' | SurveyConfidence

function csvCell(value: string | number) {
  const source = String(value)
  const text = /^[=+\-@]/.test(source) ? `'${source}` : source
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

function downloadSurveyCsv(priorities: SurveyPriority[], camerasById: Map<string, CameraRecord>) {
  const header = ['rank', 'camera_id', 'location_display_th', 'location_source_th', 'location_en', 'district', 'score', 'confidence', 'reasons']
  const rows = priorities.map((priority) => {
    const camera = camerasById.get(priority.cameraId)
    return [
      priority.rank,
      priority.cameraId,
      camera?.location ?? '',
      camera?.locationSource ?? '',
      camera?.locationEn ?? '',
      camera?.district ?? '',
      priority.score.toFixed(3),
      priority.confidence,
      priority.reasons.join(' | '),
    ].map(csvCell).join(',')
  })
  const blob = new Blob([`\uFEFF${[header.join(','), ...rows].join('\n')}`], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = 'bangkok-cctv-survey-priority.csv'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
}

function confidenceLabel(confidence: SurveyConfidence) {
  if (confidence === 'high') return 'High confidence'
  if (confidence === 'medium') return 'Medium confidence'
  return 'Low confidence'
}

function dateSpanDays(start: string | undefined, end: string | undefined) {
  if (!start || !end) return 0
  const startTime = Date.parse(`${start}T00:00:00Z`)
  const endTime = Date.parse(`${end}T00:00:00Z`)
  return Number.isFinite(startTime) && Number.isFinite(endTime) ? Math.max(0, Math.round((endTime - startTime) / 86_400_000) + 1) : 0
}

export function SurveyPage() {
  const navigate = useNavigate()
  const { cameras, meta, streetTypes, loading: camerasLoading, error: camerasError } = useCameras({ withRain: false })
  const { selected: detectorSelected } = useDetectorValidation()
  const { priorities, loading: prioritiesLoading, error: prioritiesError } = useSurveyPriorities()
  const [query, setQuery] = useState('')
  const [confidence, setConfidence] = useState<ConfidenceFilter>('all')
  const [selectedCameraId, setSelectedCameraId] = useState<string | null>(null)
  const [mapFocusRequest, setMapFocusRequest] = useState(0)

  const camerasById = useMemo(() => new Map(cameras.map((camera) => [camera.cameraId, camera])), [cameras])
  const priorityCameras = useMemo(() => priorities.map((priority) => camerasById.get(priority.cameraId)).filter((camera): camera is CameraRecord => Boolean(camera)), [camerasById, priorities])
  const selectedPriority = priorities.find((priority) => priority.cameraId === selectedCameraId) ?? null
  const selectedCamera = selectedCameraId ? camerasById.get(selectedCameraId) ?? null : null

  useEffect(() => {
    if (!selectedCameraId && priorities.length) setSelectedCameraId(priorities[0].cameraId)
  }, [priorities, selectedCameraId])

  const filteredPriorities = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase('th')
    return priorities.filter((priority) => {
      if (confidence !== 'all' && priority.confidence !== confidence) return false
      const camera = camerasById.get(priority.cameraId)
      return !normalized || [priority.cameraId, camera?.location, camera?.locationEn, camera?.district, ...priority.reasons]
        .filter(Boolean)
        .join(' ')
        .toLocaleLowerCase('th')
        .includes(normalized)
    })
  }, [camerasById, confidence, priorities, query])

  const confidenceCounts = useMemo(() => priorities.reduce<Record<SurveyConfidence, number>>((counts, priority) => {
    if (priority.confidence in counts) counts[priority.confidence] += 1
    return counts
  }, { high: 0, medium: 0, low: 0 }), [priorities])

  const loading = camerasLoading || prioritiesLoading
  const error = camerasError ?? prioritiesError
  const detectorInvalid = detectorSelected === false
  const dataBadge = detectorInvalid ? 'NOT VALIDATED' : meta?.isMock ? 'MOCK DATA' : meta?.provisional ? 'PROVISIONAL' : 'VERIFIED'
  const dataBadgeClass = detectorInvalid ? 'invalid' : meta?.isMock ? 'mock' : meta?.provisional ? 'provisional' : 'verified'
  const dataDays = dateSpanDays(meta?.dateStart, meta?.dateEnd)

  const selectAndFocusCamera = (cameraId: string) => {
    setSelectedCameraId(cameraId)
    setMapFocusRequest((request) => request + 1)
  }

  return (
    <AppShell cameraCount={cameras.length} dataStart={meta?.dateStart} dataEnd={meta?.dateEnd}>
      <section className="compare-page survey-page">
        <header className="compare-header survey-header">
          <div>
            <div className="project-title-row"><h1>Survey next</h1>{meta && <span className={`data-badge ${dataBadgeClass}`}>{dataBadge}</span>}</div>
          </div>
          <div className="compare-period survey-period"><CalendarDays size={17} /><span>Historical data week</span><strong>{meta ? `${meta.dateStart} – ${meta.dateEnd}` : '—'}</strong></div>
        </header>

        <DetectorValidityBanner visible={detectorInvalid} />

        {loading ? <div className="compare-state survey-state">Loading survey priorities…</div> : error ? <div className="compare-state survey-state error">{error}</div> : priorities.length === 0 ? <div className="survey-empty-state"><ClipboardCheck size={28} /><h2>Survey priorities are not available yet</h2><p>The page will populate when <code>survey_priority.json</code> contains ranked sites.</p></div> : <>
          <section className="survey-toolbar" aria-label="Survey priority controls">
            <label className="survey-search"><Search size={17} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search camera, district, or reason…" /></label>
            <div className="survey-confidence-filter"><span>Confidence</span><div>{(['all', 'high', 'medium', 'low'] as ConfidenceFilter[]).map((value) => <button type="button" key={value} className={confidence === value ? 'active' : ''} onClick={() => setConfidence(value)}>{value === 'all' ? `All ${priorities.length}` : `${value[0].toUpperCase()}${value.slice(1)} ${confidenceCounts[value]}`}</button>)}</div></div>
            <button type="button" className="survey-download" onClick={() => downloadSurveyCsv(priorities, camerasById)}><Download size={17} /><span>Download all {priorities.length}</span></button>
          </section>

          <section className="survey-workspace goodvision-widget">
            <header className="widget-chrome"><div><ClipboardCheck size={18} /><strong>Manual count priorities</strong></div><span>{priorities.length} SUGGESTED SITES</span></header>
            <div className="survey-workspace-grid">
              <div className="survey-ranking-panel">
                <div className="survey-ranking-heading"><div><span>RANKED LIST</span><h2>Where to verify next</h2></div><b>{filteredPriorities.length} shown</b></div>
                <div className="survey-priority-list">
                  {filteredPriorities.map((priority) => {
                    const camera = camerasById.get(priority.cameraId)
                    const selected = priority.cameraId === selectedCameraId
                    return <button type="button" className={`survey-priority-row${selected ? ' selected' : ''}`} key={priority.cameraId} onClick={() => selectAndFocusCamera(priority.cameraId)} aria-pressed={selected}>
                      <span className="survey-rank">#{priority.rank}</span>
                      <span className="survey-site-copy"><strong>CAM-{priority.cameraId}</strong><b lang={camera?.location ? 'th' : undefined} title={camera ? `${camera.locationSource} · ${camera.locationEn}` : undefined}>{camera?.location ?? 'Camera location unavailable'}</b><small><span lang={camera?.district ? 'th' : undefined}>{camera?.district ?? 'District unavailable'}</span> · score {priority.score.toFixed(3)}</small></span>
                      <span className={`survey-confidence ${priority.confidence}`}>{confidenceLabel(priority.confidence)}</span>
                    </button>
                  })}
                  {filteredPriorities.length === 0 && <div className="survey-no-matches"><Search size={19} /><strong>No matching sites</strong><span>Clear the search or choose another confidence level.</span></div>}
                </div>
              </div>

              <div className="survey-map-panel">
                <div className="survey-map-heading"><div><span>MAP HIGHLIGHT</span><h2 lang={selectedCamera ? 'th' : undefined}>{selectedCamera ? `CAM-${selectedCamera.cameraId} · ${selectedCamera.location}` : 'Select a site'}</h2></div><MapPinned size={19} /></div>
                <div className="survey-map-frame">
                  <BangkokVectorMap cameras={priorityCameras} mode="network" colorMode="status" showRain={false} showAccidents={false} streetTypes={streetTypes} selectedCameraId={selectedCameraId} onSelectCamera={(camera) => selectAndFocusCamera(camera.cameraId)} focusOnSelection focusRequest={mapFocusRequest} />
                  <div className="survey-map-key"><i></i><span>Suggested manual-count sites</span></div>
                </div>
                {selectedPriority && selectedCamera && <div className="survey-selected-detail">
                  <div className="survey-selected-title"><div><span>PRIORITY #{selectedPriority.rank}</span><h3>CAM-{selectedCamera.cameraId}</h3><p lang="th">{selectedCamera.location}</p></div><span className={`survey-confidence ${selectedPriority.confidence}`}>{confidenceLabel(selectedPriority.confidence)}</span></div>
                  <ul>{selectedPriority.reasons.map((reason) => <li key={reason}><CheckCircle2 size={14} />{reason}</li>)}</ul>
                  <div className="survey-selected-actions"><span><Eye size={14} />Visible motorcycle share · all hours {selectedCamera.motorcycleShare == null ? 'No data' : `${selectedCamera.motorcycleShare}%`}</span><button type="button" onClick={() => navigate(`/camera/${selectedCamera.cameraId}`)}><Camera size={15} />Open camera detail</button></div>
                </div>}
              </div>
            </div>
          </section>

          <section className="survey-limitations goodvision-widget">
            <header className="widget-chrome"><div><AlertTriangle size={18} /><strong>Limitations</strong></div><span>READ BEFORE USE</span></header>
            <div className="survey-limitations-grid">
              <article><span>01</span><div><h3>Visible share is not traffic flow</h3><p>Values describe the share of visible detected vehicles in usable frames. They are not vehicles per hour or total road volume.</p></div></article>
              <article><span>02</span><div><h3>No crash-risk claim</h3><p>Nearby historical crash records are context only. They are not exposure-adjusted rates and do not measure camera-site risk.</p></div></article>
              <article><span>03</span><div><h3>One historical data week</h3><p>The dashboard covers {dataDays || '—'} days and {cameras.length || '—'} Bangkok cameras. It does not establish citywide or long-term trends.</p></div></article>
              <article><span>04</span><div><h3>Rain is an association</h3><p>Rain comparisons describe an association in this week, not a causal effect.</p></div></article>
            </div>
          </section>
        </>}
      </section>
    </AppShell>
  )
}

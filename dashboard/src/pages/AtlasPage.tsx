import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { ArrowRight, ClipboardList, Download, Info, ListOrdered, MapPin } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import { BangkokVectorMap } from '../components/BangkokVectorMap'
import { DataStatusBadge } from '../components/DataStatusBadge'
import { PageHeader } from '../components/PageHeader'
import { type AtlasItem, type AtlasQueue, type AtlasReason, useAtlas } from '../hooks/useAtlas'
import { useCameras } from '../hooks/useCameras'
import { downloadCsv } from '../lib/format'
import type { Camera } from '../types'

// One table of short labels for reason codes. Unknown codes are shown as the code itself.
const reasonLabels: Record<string, string> = {
  frozen: 'Frozen image',
  clock_setting: 'Clock setting',
  camera_specific_loss: 'Camera-specific loss',
  night_visibility: 'Dark night view (screening)',
  usable_share: 'Usable photos',
  no_otp_sensor: 'No OTP sensor nearby',
  primary_road: 'Primary road',
  uncovered_records: 'Records > 500 m from cameras',
  district_total_records: 'District record total',
}

const queueNouns: Record<string, [string, string]> = {
  check_camera: ['camera to check', 'cameras to check'],
  count_by_hand: ['camera to count by hand', 'cameras to count by hand'],
  data_gap: ['district with a data gap', 'districts with a data gap'],
}

function reasonLabel(code: string) {
  return reasonLabels[code] ?? code
}

function reasonTooltip(reason: AtlasReason) {
  return `${reason.text} · source: ${reason.source}`
}

function queueCountText(queue: AtlasQueue) {
  const nouns = queueNouns[queue.id]
  const n = queue.items.length
  return nouns ? `${n} ${n === 1 ? nouns[0] : nouns[1]}` : `${n} ${queue.title}`
}

function downloadQueue(queue: AtlasQueue) {
  downloadCsv(
    `atlas-${queue.id}.csv`,
    ['id', 'name', 'kind', 'lat', 'lon', 'reason_codes', 'reason_texts'],
    queue.items.map((item) => [
      item.id,
      item.name,
      item.kind,
      item.latitude,
      item.longitude,
      item.reasons.map((reason) => reason.code).join(' | '),
      item.reasons.map((reason) => reason.text).join(' | '),
    ]),
  )
}

/** Map dot for a camera item: the camera record when known, else a minimal record from the item's lat/lon. */
function itemCamera(item: AtlasItem, known: Camera | undefined): Camera | null {
  if (item.kind !== 'camera') return null
  if (known) return known
  if (item.latitude == null || item.longitude == null) return null
  return {
    cameraId: item.id, location: item.name, locationSource: item.name, locationDetail: '', locationEn: '', locationDetailEn: '',
    latitude: item.latitude, longitude: item.longitude, ipAddress: '—', imageCount: 0, status: 'review', streetType: null,
    aiReadyPercentage: 0, carShare: null, motorcycleShare: null, busShare: null, truckShare: null, personMean: null,
    roadClass: null, landUse: null, district: null, framesOk: 0, mainFailReason: null, crashes500m: null, rainyHours: null,
    rainHoursObserved: 0, nearestRainStation: null, rainStationDistM: null, thumb: null,
  }
}

function ReasonChip({ reason }: { reason: AtlasReason }) {
  const tooltip = reasonTooltip(reason)
  return <span className="reason-chip" title={tooltip} aria-label={`${reasonLabel(reason.code)}: ${tooltip}`}>{reasonLabel(reason.code)}</span>
}

export function AtlasPage() {
  const { cameras, meta } = useCameras({ withRain: false })
  const { atlas, loading, absent } = useAtlas()
  const [params, setParams] = useSearchParams()
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const [focusRequest, setFocusRequest] = useState(0)
  const rowRefs = useRef(new Map<string, HTMLButtonElement>())

  const queues = useMemo(() => atlas?.queues ?? [], [atlas])
  const activeQueue = queues.find((queue) => queue.id === params.get('queue')) ?? queues[0] ?? null
  const selectedId = params.get('item')
  const selectedItem = activeQueue?.items.find((item) => item.id === selectedId) ?? null
  const camerasById = useMemo(() => new Map(cameras.map((camera) => [camera.cameraId, camera])), [cameras])
  const mapCameras = useMemo(() => (activeQueue?.items ?? [])
    .map((item) => itemCamera(item, camerasById.get(item.id)))
    .filter((camera): camera is Camera => camera != null), [activeQueue, camerasById])
  const hasMap = mapCameras.length > 0
  const outsideSchedule = activeQueue?.outsideScheduleShare ?? null

  const selectQueue = (queueId: string) => {
    setHoveredId(null)
    setParams({ queue: queueId })
  }

  const selectItem = (itemId: string) => {
    if (!activeQueue) return
    setParams({ queue: activeQueue.id, item: itemId }, { replace: true })
    setFocusRequest((request) => request + 1)
  }

  const onTabKey = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
    event.preventDefault()
    const next = queues[(index + (event.key === 'ArrowRight' ? 1 : -1) + queues.length) % queues.length]
    selectQueue(next.id)
    document.getElementById(`atlas-tab-${next.id}`)?.focus()
  }

  useEffect(() => {
    if (!selectedId) return
    rowRefs.current.get(selectedId)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [selectedId])

  const headline = queues.length ? `${queues.map(queueCountText).join(' · ')}.` : undefined

  return (
    <AppShell cameraCount={cameras.length} dataStart={meta?.dateStart} dataEnd={meta?.dateEnd} isMock={meta?.isMock}>
      <section className="page atlas-page">
        <PageHeader
          title="Atlas"
          subtitle="What to check, count or audit next"
          badges={atlas ? <DataStatusBadge status="exploratory" /> : undefined}
          headline={headline}
          dateStart={meta?.dateStart}
          dateEnd={meta?.dateEnd}
        />

        {loading ? <div className="page-state">Loading the Atlas…</div> : absent || !atlas || !activeQueue ? (
          <div className="empty-state">
            <ClipboardList size={30} aria-hidden="true" />
            <h2>The Atlas has not been computed</h2>
            <p>No work lists are available for this data yet.</p>
            <div className="empty-state-actions"><Link to="/">Go to Overview</Link><Link to="/trust">See photo trust</Link></div>
          </div>
        ) : <>
          <div className="atlas-tabs" role="tablist" aria-label="Work lists">
            {queues.map((queue, index) => {
              const active = queue.id === activeQueue.id
              return <button type="button" role="tab" id={`atlas-tab-${queue.id}`} key={queue.id} aria-selected={active} aria-controls="atlas-panel" tabIndex={active ? 0 : -1} className={active ? 'active' : ''} onClick={() => selectQueue(queue.id)} onKeyDown={(event) => onTabKey(event, index)}>
                <strong>{queue.title}</strong><span>{queue.items.length} {queue.items[0]?.kind === 'district' ? (queue.items.length === 1 ? 'district' : 'districts') : (queue.items.length === 1 ? 'camera' : 'cameras')}</span>
              </button>
            })}
          </div>

          <div className="atlas-layout" id="atlas-panel" role="tabpanel" aria-labelledby={`atlas-tab-${activeQueue.id}`}>
            <section className="atlas-list-panel">
              <header className="atlas-queue-header">
                <h2>{activeQueue.title}</h2>
                <p className="atlas-queue-user">For: {activeQueue.user}</p>
                <p className="atlas-queue-summary">{activeQueue.summary}</p>
              </header>

              {outsideSchedule && <p className="atlas-queue-stat"><Info size={15} aria-hidden="true" />{outsideSchedule.text}</p>}

              <div className="atlas-list-tools">
                <span><ListOrdered size={14} aria-hidden="true" />Order: most reasons first (from the file)</span>
                <button type="button" className="atlas-download" onClick={() => downloadQueue(activeQueue)}><Download size={15} aria-hidden="true" />Download CSV ({activeQueue.items.length} rows)</button>
              </div>

              <ol className="atlas-list">
                {activeQueue.items.map((item) => {
                  const selected = item.id === selectedItem?.id
                  const hovered = item.id === hoveredId
                  return <li key={`${item.kind}:${item.id}`} className={`atlas-row${selected ? ' selected' : ''}${hovered ? ' hovered' : ''}`} onMouseEnter={() => setHoveredId(item.id)} onMouseLeave={() => setHoveredId((current) => current === item.id ? null : current)}>
                    <button type="button" className="atlas-row-main" aria-pressed={selected} ref={(node) => { if (node) rowRefs.current.set(item.id, node); else rowRefs.current.delete(item.id) }} onClick={() => selectItem(item.id)} onFocus={() => setHoveredId(item.id)} onBlur={() => setHoveredId((current) => current === item.id ? null : current)}>
                      <span className="atlas-row-title">
                        {item.kind === 'camera' ? <strong>CAM-{item.id}</strong> : <MapPin size={14} aria-hidden="true" />}
                        <span lang="th">{item.name}</span>
                        {item.surveyRank != null && <small className="atlas-survey-rank">Survey rank #{item.surveyRank}{item.surveyRankLabel ? <b>{item.surveyRankLabel.replaceAll('_', ' ')}</b> : null}</small>}
                      </span>
                      <span className="atlas-chips">{item.reasons.map((reason, index) => <ReasonChip key={`${reason.code}-${index}`} reason={reason} />)}</span>
                    </button>
                    {selected && <div className="atlas-row-detail">
                      <ul>{item.reasons.map((reason, index) => <li key={`${reason.code}-${index}`}><b>{reasonLabel(reason.code)}</b> {reason.text} <small>source: {reason.source}</small></li>)}</ul>
                      {item.kind === 'camera' && <Link className="atlas-open-camera" to={`/camera/${encodeURIComponent(item.id)}`}>Open camera <ArrowRight size={14} aria-hidden="true" /></Link>}
                    </div>}
                  </li>
                })}
              </ol>
            </section>

            <aside className="atlas-side">
              {hasMap ? <div className="atlas-map">
                <BangkokVectorMap
                  cameras={mapCameras}
                  mode="network"
                  colorMode="neutral"
                  showRain={false}
                  showAccidents={false}
                  streetTypes={[]}
                  selectedCameraId={selectedItem?.kind === 'camera' ? selectedItem.id : null}
                  highlightCameraId={hoveredId}
                  onSelectCamera={(camera) => selectItem(camera.cameraId)}
                  focusOnSelection
                  focusRequest={focusRequest}
                />
                <p className="atlas-map-key"><i aria-hidden="true" />{mapCameras.length} cameras in this list · ring = selected or hovered</p>
              </div> : <p className="atlas-map-note"><MapPin size={15} aria-hidden="true" />This list is of districts; it is shown as a list only.</p>}

              <section className="atlas-caveats" aria-label="Caveats">
                <h3>Caveats</h3>
                <ul>{atlas.caveats.map((caveat) => <li key={caveat}>{caveat}</li>)}</ul>
              </section>
            </aside>
          </div>
        </>}
      </section>
    </AppShell>
  )
}

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { ArrowRight, ClipboardList, Download, Info, ListOrdered, MapPin } from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import { BangkokVectorMap } from '../components/BangkokVectorMap'
import { DataStatusBadge } from '../components/DataStatusBadge'
import { PageHeader } from '../components/PageHeader'
import { type AtlasQueue, type AtlasReason, useAtlas } from '../hooks/useAtlas'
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

function ReasonChip({ reason }: { reason: AtlasReason }) {
  const tooltip = reasonTooltip(reason)
  // Mouse: title tooltip. Keyboard / screen reader: the full text is in the row's accessible name,
  // and the selected row lists every reason text with its source.
  return <span className="reason-chip" title={tooltip} aria-label={`${reasonLabel(reason.code)}: ${tooltip}`}>{reasonLabel(reason.code)}</span>
}

export function AtlasPage() {
  const { cameras, meta, loading: camerasLoading, error: camerasError } = useCameras({ withRain: false })
  const { atlas, loading, absent } = useAtlas()
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const [focusRequest, setFocusRequest] = useState(0)
  const rowRefs = useRef(new Map<string, HTMLButtonElement>())

  const queues = useMemo(() => atlas?.queues ?? [], [atlas])
  const activeQueue = queues.find((queue) => queue.id === params.get('queue')) ?? queues[0] ?? null
  const selectedId = params.get('item')
  const selectedItem = activeQueue?.items.find((item) => item.id === selectedId) ?? null
  const camerasById = useMemo(() => new Map(cameras.map((camera) => [camera.cameraId, camera])), [cameras])
  const cameraItems = useMemo(() => (activeQueue?.items ?? []).filter((item) => item.kind === 'camera'), [activeQueue])
  const mapCameras = useMemo(() => cameraItems
    .map((item) => camerasById.get(item.id))
    .filter((camera): camera is Camera => camera != null), [cameraItems, camerasById])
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

  // Roving tabindex over the rows: one Tab stop; Up/Down move the selection; Enter on a
  // selected camera row opens the camera.
  const onRowKey = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (!activeQueue) return
    const items = activeQueue.items
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Home' || event.key === 'End') {
      event.preventDefault()
      const nextIndex = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : Math.min(items.length - 1, Math.max(0, index + (event.key === 'ArrowDown' ? 1 : -1)))
      const next = items[nextIndex]
      selectItem(next.id)
      rowRefs.current.get(next.id)?.focus()
      return
    }
    const item = items[index]
    if (event.key === 'Enter' && item.id === selectedItem?.id && item.kind === 'camera' && camerasById.has(item.id)) {
      event.preventDefault()
      navigate(`/camera/${encodeURIComponent(item.id)}`)
    }
  }

  const onTabKey = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
    event.preventDefault()
    const next = queues[(index + (event.key === 'ArrowRight' ? 1 : -1) + queues.length) % queues.length]
    selectQueue(next.id)
    document.getElementById(`atlas-tab-${next.id}`)?.focus()
  }

  // Runs again once the data has loaded, so a shared ?item= link scrolls to its row.
  useEffect(() => {
    if (!selectedId || loading) return
    rowRefs.current.get(selectedId)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [selectedId, loading, activeQueue])

  let mapMessage: string | null = null
  if (!hasMap) {
    const districtQueue = activeQueue?.id === 'data_gap' || activeQueue?.items[0]?.kind === 'district'
    if (districtQueue) mapMessage = 'This list is of districts; it is shown as a list only.'
    else if (!cameraItems.length) mapMessage = 'No cameras in this list, so there is nothing to map.'
    else if (camerasLoading) mapMessage = 'Loading camera locations…'
    else if (camerasError) mapMessage = 'Camera locations could not be loaded, so the map is not shown. The list is complete.'
    else mapMessage = 'None of these cameras has a known location, so the map is not shown. The list is complete.'
  }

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

              {activeQueue.items.length ? <p className="atlas-row-hint">Select a row to read each reason in full, with its source. Keys: ↑ ↓ move, Enter on a selected camera opens it.</p> : <p className="atlas-empty">This list has no items for this data week.</p>}

              <ol className="atlas-list">
                {activeQueue.items.map((item, index) => {
                  const selected = item.id === selectedItem?.id
                  const tabStop = selectedItem ? selected : index === 0
                  const hovered = item.id === hoveredId
                  return <li key={`${item.kind}:${item.id}`} className={`atlas-row${selected ? ' selected' : ''}${hovered ? ' hovered' : ''}`} onMouseEnter={() => setHoveredId(item.id)} onMouseLeave={() => setHoveredId((current) => current === item.id ? null : current)}>
                    <button type="button" className="atlas-row-main" aria-pressed={selected} tabIndex={tabStop ? 0 : -1} onKeyDown={(event) => onRowKey(event, index)} ref={(node) => { if (node) rowRefs.current.set(item.id, node); else rowRefs.current.delete(item.id) }} onClick={() => selectItem(item.id)} onFocus={() => setHoveredId(item.id)} onBlur={() => setHoveredId((current) => current === item.id ? null : current)}>
                      <span className="atlas-row-title">
                        {item.kind === 'camera' ? <strong>CAM-{item.id}</strong> : <MapPin size={14} aria-hidden="true" />}
                        <span lang="th">{item.name}</span>
                        {item.surveyRank != null && <small className="atlas-survey-rank">Survey rank #{item.surveyRank}{item.surveyRankLabel ? <b>{item.surveyRankLabel.replaceAll('_', ' ')}</b> : null} <DataStatusBadge status="ai" size="small" /></small>}
                      </span>
                      <span className="atlas-chips">{item.reasons.map((reason, index) => <ReasonChip key={`${reason.code}-${index}`} reason={reason} />)}</span>
                    </button>
                    {selected && <div className="atlas-row-detail">
                      <ul>{item.reasons.map((reason, index) => <li key={`${reason.code}-${index}`}><b>{reasonLabel(reason.code)}</b> {reason.text} <small>source: {reason.source}</small></li>)}</ul>
                      {item.kind === 'camera' && camerasById.has(item.id) && <Link className="atlas-open-camera" to={`/camera/${encodeURIComponent(item.id)}`}>Open camera <ArrowRight size={14} aria-hidden="true" /></Link>}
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
                <p className="atlas-map-key"><i aria-hidden="true" />{mapCameras.length === cameraItems.length ? `${mapCameras.length} cameras in this list` : `${mapCameras.length} of ${cameraItems.length} cameras have a known location`} · ring = selected or hovered</p>
              </div> : <p className="atlas-map-note"><MapPin size={15} aria-hidden="true" />{mapMessage}</p>}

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

// Evidence-Gap Atlas (#82). One screen: header + one answer line, three queue tiles that switch the queue,
// then a split pane: compact list (one line per item, reason filter, keyboard nav) and, on the right, the
// map, the selected item's full reasons, and the caveats. URL: ?queue=&item=. Reason texts are verbatim.
import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowRight, ChevronRight, Download, Info } from 'lucide-react'
import { useAppData } from '../AppData'
import { useAtlas, useCoverage, type AtlasItem, type AtlasQueue } from '../data/atlas'
import { useFindings } from '../data/findings'
import { cameraSetText, downloadCsv, fractionToPercent, intText } from '../lib/format'
import { CRASH_NOTE, QUEUE_NOUNS, queueCountText, queueTitle, queueTotal, REASON_COLORS, REASON_LABELS, SOURCE_LABELS } from '../lib/wording'
import { atlasPath, cameraLabel, cameraPath, trustPath } from '../routes'
import { CAMERA_ISSUE_CODES, PLAIN_REASON } from '../data/cameraIssues'
import { MapView, type MapArea, type MapPoint, type MapRecord } from '../components/MapView'
import { cameraPoint, districtPoint, otherBmaCameraPoint, OPEN_CAMERA } from '../components/mapPoints'
import { useCameraDirections } from '../data/directions'
import { insideShape, useDistrictShapes } from '../data/districts'
import { GlossaryTip, InfoTip, KpiTile, PageHeader, Panel } from '../components/hub'
import { AiTag, Card, ExploratoryBadge, GoogleMapsLink, LoadingBlock, ReasonChip } from '../components/ui'
import { NotFoundPage } from './NotFoundPage'

const MAX_CHIPS = 2

/** One-word reason names for the queue tiles' count line. */
const REASON_SHORT: Record<string, string> = {
  clock_setting: 'Clock', night_visibility: 'Dark night',
  usable_share: 'Usable', no_otp_sensor: 'No OTP or BMA count within 150 m',
  uncovered_records: 'Uncovered', district_total_records: 'Total',
}

function reasonLabel(code: string) {
  return REASON_LABELS[code] ?? code
}

/** A list card's title with its arrow: the last word and the arrow never break apart. */
const titleHead = (title: string) => (title.includes(' ') ? `${title.slice(0, title.lastIndexOf(' '))} ` : '')
const titleTail = (title: string) => title.slice(title.lastIndexOf(' ') + 1)

function itemTitle(item: AtlasItem) {
  return item.kind === 'camera' ? cameraLabel(item.id) : item.name
}

/** One compact line for a district row: "582 of 912 records" (both values from the item's reasons). */
function districtLine(item: AtlasItem) {
  const uncovered = item.reasons.find((reason) => reason.code === 'uncovered_records')?.value
  const total = item.reasons.find((reason) => reason.code === 'district_total_records')?.value
  if (uncovered == null) return item.name
  return total != null ? `${uncovered} of ${total} records` : `${uncovered} records`
}

/** "Survey ranks (queue 2)" → "Survey ranks (No traffic count nearby)": queue numbers read as queue names. */
function caveatText(caveat: string, queues: AtlasQueue[]) {
  return caveat.replace(/\(queue (\d+)\)/gi, (match, n: string) => {
    const queue = queues[Number(n) - 1]
    return queue ? `(${queueTitle(queue)})` : match
  })
}

/** How each list is ordered (atlas.py), said above the list so "1" has a meaning. */
const ORDER_RULES: Record<string, string> = {
  check_camera: 'Most reasons first, then camera number',
  data_gap: 'Most crash records far from cameras first',
}

/** One line under the expanded map's panel title: what the list is for and how it is sorted. */
const PANEL_PURPOSE: Record<string, string> = {
  check_camera: 'Cameras to check · most reasons first',
  data_gap: 'Districts to cover · most crash records far from cameras first',
}

/** "Showing 20 of 66" for a capped list (atlas.json summary), else "20 cameras". */
function shownText(queue: AtlasQueue) {
  const total = queueTotal(queue)
  return total != null ? `Showing ${queue.items.length} of ${total}` : `${queue.items.length} cameras`
}

/** The no-traffic-count list says what is missing and that these places need a traffic study (numbers from atlas.json). */
function trafficGapLine(queue: AtlasQueue) {
  return {
    lead: 'These places need a traffic study.',
    meaning: 'Good photos (90%+ usable), but no OTP 2022 or BMA 2026 traffic count within 150 m.',
    shown: `${shownText(queue)}, main roads first`,
  }
}

/** The expanded map's line for a list (the map adds the number of places on the map). */
function panelPurpose(queue: AtlasQueue) {
  if (queue.id !== 'count_by_hand') return PANEL_PURPOSE[queue.id] ?? ORDER_RULES[queue.id] ?? 'In work order'
  return `These places need a traffic study: good photos, no OTP or BMA count within 150 m · ${shownText(queue)}, main roads first`
}

/**
 * Site wording for two file texts that say "hand count" / "hand-counted": the owner wants this list framed as
 * places that need a traffic study, not a manual count. Shown without the "Measured" tip (the file's text is
 * still in the CSV). Null: show the file's text (or PLAIN_REASON with its tip).
 */
function ownWording(reason: AtlasItem['reasons'][number]): string | null {
  if (reason.code === 'usable_share' && typeof reason.value === 'number') {
    return `${fractionToPercent(reason.value)} of slots gave a usable photo, so a traffic study here can be checked against the photos.`
  }
  const check = reason.code === 'primary_road' ? reason.text.match(/found only (\d+) of (\d+) hand-counted motorcycles/) : null
  if (check) return `On a ${reason.value} road, so listed first. In the people check on these roads, the AI found ${check[1]} of the ${check[2]} motorcycles people marked in the photos. The AI failed the pre-set accuracy rule, so this is not validated (exploratory lead).`
  // Same words as the chip; distances and the BMA junction name come from the file's text.
  const near = reason.code === 'no_otp_sensor' ? reason.text.match(/OTP 2022 sensor nearest (\d+) m; BMA 2026 intersection count nearest (\d+) m(?: \((.+)\))?/) : null
  if (near) return `No OTP 2022 or BMA 2026 count within 150 m. Nearest OTP sensor: ${intText(Number(near[1]))} m. Nearest BMA count: ${intText(Number(near[2]))} m${near[3] ? ` (${near[3]})` : ''}.`
  return null
}

/** Context-only reason codes: shown as a sentence in the detail, never as a pill or filter. */
const NO_PILL = new Set(['district_total_records'])
const pills = (item: AtlasItem) => item.reasons.filter((reason) => !NO_PILL.has(reason.code))

function reasonFrequency(queue: AtlasQueue) {
  const counts = new Map<string, number>()
  queue.items.forEach((item) => item.reasons.forEach((reason) => { if (!NO_PILL.has(reason.code)) counts.set(reason.code, (counts.get(reason.code) ?? 0) + 1) }))
  return [...counts].sort((a, b) => b[1] - a[1]).map(([code, n], index) => ({ code, n, className: `rc-${Math.min(index, 3)}` }))
}

function downloadQueue(queue: AtlasQueue, items: AtlasItem[] = queue.items) {
  downloadCsv(
    `atlas-${queue.id}.csv`,
    ['queue', 'position', 'id', 'name', 'kind', 'lat', 'lon', 'reason_codes', 'reason_texts', 'reason_sources', 'survey_rank', 'survey_rank_label'],
    items.map((item) => [
      queue.id, queue.items.indexOf(item) + 1, item.id, item.name, item.kind, item.latitude, item.longitude,
      item.reasons.map((reason) => reason.code).join(' | '),
      item.reasons.map((reason) => reason.text).join(' | '),
      item.reasons.map((reason) => reason.source).join(' | '),
      item.surveyRank, item.surveyRankLabel,
    ]),
  )
}

export function AtlasPage() {
  const atlas = useAtlas()
  const coverage = useCoverage()
  const directions = useCameraDirections()
  const shapes = useDistrictShapes()
  const englishName = (thai: string) => String(shapes?.get(thai)?.properties?.name_en ?? '').replace(/ District$/, '')
  const findings = useFindings()
  const cameraSet = cameraSetText(findings.data?.coverage?.nCamerasUnion, findings.data?.coverage?.nCamerasStudy) ?? 'our study cameras + BMA list'
  const { cameras } = useAppData()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const [hovered, setHovered] = useState<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const detailRef = useRef<HTMLDivElement>(null)

  const queues = atlas.data?.queues ?? []
  const queueParam = params.get('queue')
  const queue = queues.find((candidate) => candidate.id === queueParam) ?? queues[0] ?? null
  const itemId = params.get('item')
  const selected = queue?.items.find((item) => item.id === itemId) ?? null
  const frequency = useMemo(() => (queue ? reasonFrequency(queue) : []), [queue])
  // Reason filter lives in the URL (?reason=); a code this queue does not use is ignored.
  const reasonParam = params.get('reason')
  const reasonFilter = reasonParam && frequency.some((part) => part.code === reasonParam) ? reasonParam : null
  const setReasonFilter = (code: string | null) => {
    const next = new URLSearchParams(params)
    if (code) next.set('reason', code)
    else next.delete('reason')
    if (code && selected && !selected.reasons.some((reason) => reason.code === code)) next.delete('item')
    setParams(next, { replace: true })
  }
  // Some reason is not shared by every item: only then do the filter chips and per-row chips say anything.
  const narrows = frequency.some((part) => part.n < (queue?.items.length ?? 0))
  const visible = useMemo(() => (queue ? queue.items.filter((item) => !reasonFilter || item.reasons.some((reason) => reason.code === reasonFilter)) : []), [queue, reasonFilter])

  // Map dots follow the one map standard (components/mapPoints): cameras by usable level, districts in blue.
  const itemPoints: MapPoint[] = useMemo(() => {
    return visible.flatMap((item): MapPoint[] => {
      const reasons = pills(item).map((reason) => REASON_SHORT[reason.code] ?? reasonLabel(reason.code)).join(', ')
      if (item.kind === 'camera') {
        const camera = cameras?.byId.get(item.id)
        if (camera) return [cameraPoint(camera, directions, { note: `On this list: ${reasons}`, action: 'Show its reasons' })]
        if (item.latitude == null || item.longitude == null) return []
        return [{ id: item.id, latitude: item.latitude, longitude: item.longitude, tone: 'neutral', label: `${itemTitle(item)} · ${item.name} · ${reasons}` }]
      }
      // Districts are shown as their blue area (see `areas`), not as a dot; without an outline, a dot at the
      // centre of its crash records so the district is still on the map.
      if (shapes?.get(item.name)) return []
      const centre = coverage.data?.markers.get(item.id) ?? null
      return centre ? [districtPoint(item.id, item.name, centre, 'Crash records far from cameras', 'Show its reasons')] : []
    })
  }, [visible, coverage.data, shapes, cameras, directions])

  // Crash map: the 278 cameras behind the 500 m circles are points too. Our cameras (usable-level colours)
  // open in Trust; the other BMA-list cameras have no photos in this project, so they only say what they are.
  const cameraPoints: MapPoint[] = useMemo(() => {
    if (queue?.id !== 'data_gap' || !coverage.data) return []
    const study = cameras?.list ?? []
    let registryN = 0
    return coverage.data.cameras.map((camera): MapPoint => {
      if (camera.source === 'study') {
        const match = study.reduce<{ camera: (typeof study)[number]; d: number } | null>((best, candidate) => {
          const d = Math.hypot((candidate.latitude - camera.latitude) * 111320, (candidate.longitude - camera.longitude) * 108000)
          return !best || d < best.d ? { camera: candidate, d } : best
        }, null)
        if (match && match.d < 60) return cameraPoint(match.camera, directions, { idPrefix: 'cam:', group: 'study', action: OPEN_CAMERA, note: 'One of our 100 cameras: crash records inside its 500 m circle count as near a camera.' })
      }
      registryN += 1
      return otherBmaCameraPoint(`bma:${registryN}`, camera.latitude, camera.longitude, 'bma')
    })
  }, [queue, coverage.data, cameras, directions])
  const points = useMemo(() => [...itemPoints, ...cameraPoints], [itemPoints, cameraPoints])
  // Crash map: frame the listed districts' areas, not every camera behind the circles.
  const focusIds = useMemo(() => (cameraPoints.length ? itemPoints.map((point) => point.id) : []), [itemPoints, cameraPoints.length])
  const onMapSelect = (id: string) => {
    if (id.startsWith('cam:')) { if (cameras) navigate(cameraPath(cameras, id.slice(4))) }
    else if (!id.startsWith('bma:')) select(id)
  }

  // Far-from-camera list: every crash record (red = more than 500 m from any of the 278 cameras) and the
  // cameras' 500 m circles, so the uncovered area is visible. The open or hovered district is in full colour.
  const crashLayer = queue?.id === 'data_gap' && coverage.data ? coverage.data : null
  const focusDistrict = queue?.items.find((item) => item.id === (hovered ?? selected?.id))?.name ?? null
  const records: MapRecord[] | undefined = useMemo(() => crashLayer?.records.map((record) => ({
    latitude: record.latitude, longitude: record.longitude, covered: record.covered, group: record.covered ? 'near' : undefined,
    focus: focusDistrict ? record.district === focusDistrict : !record.covered,
  })), [crashLayer, focusDistrict])

  // District list: every listed district is a blue area (stronger when selected, strongest under the pointer).
  const areas: MapArea[] = useMemo(() => {
    if (!shapes || !queue) return []
    return visible.flatMap((item): MapArea[] => {
      const shape = item.kind === 'district' ? shapes.get(item.name) : undefined
      if (!shape) return []
      const uncovered = item.reasons.find((reason) => reason.code === 'uncovered_records')?.value
      const kind: MapArea['kind'] = item.id === hovered ? 'hover' : item.id === selected?.id ? 'current' : 'listed'
      return [{ shape, kind, id: item.id, action: 'Show its reasons', label: `${item.name}${englishName(item.name) ? ` (${englishName(item.name)})` : ''}${uncovered != null ? ` · ${uncovered} records > 500 m from a camera` : ''}` }]
    })
  }, [shapes, queue, visible, selected, hovered])

  // An opened row brings its details into view inside the scrolling list (no hunting below the fold).
  useEffect(() => {
    if (!selected) return
    const timer = window.setTimeout(() => {
      const list = listRef.current
      const row = document.getElementById(`atlas-row-${selected.id}`)
      const detail = detailRef.current
      if (!list || !row || !detail) return
      const box = list.getBoundingClientRect()
      const top = row.getBoundingClientRect().top
      const bottom = detail.getBoundingClientRect().bottom
      // Keep the row and its details together: scroll only as far as needed, never past the row's own line.
      if (bottom > box.bottom) list.scrollBy({ top: Math.min(bottom - box.bottom + 8, top - box.top), behavior: 'smooth' })
      else if (top < box.top) list.scrollBy({ top: top - box.top, behavior: 'smooth' })
    }, 60)
    return () => window.clearTimeout(timer)
  }, [selected])

  const focusAreas = queue?.id === 'data_gap' && areas.length > 0

  const select = (id: string | null) => {
    const next = new URLSearchParams(params)
    if (queue) next.set('queue', queue.id)
    if (!reasonFilter) next.delete('reason')
    if (id) next.set('item', id)
    else next.delete('item')
    setParams(next, { replace: true })
  }

  useEffect(() => {
    if (!selected) return
    document.getElementById(`atlas-row-${selected.id}`)?.scrollIntoView({ block: 'nearest' })
  }, [selected])

  if (atlas.status === 'loading') return <LoadingBlock height={480} />
  if (atlas.status === 'absent' || !queue || !atlas.data) {
    return (
      <Card className="not-found">
        <Info size={24} aria-hidden="true" />
        <h1>Atlas not computed</h1>
        <p>The work-queue file (atlas.json) is not available in this data.</p>
        <p><Link to="/">Back to the overview</Link></p>
      </Card>
    )
  }

  if ((queueParam != null && queueParam !== queue.id) || (itemId != null && !selected)) {
    return <NotFoundPage message="This Atlas list or item is not in this data." back={{ label: 'Back to Atlas', to: atlasPath() }} />
  }
  if (reasonParam && !reasonFilter) {
    return <Navigate to={atlasPath(queue.id, selected?.id)} replace />
  }
  // An item the active reason filter hides is dropped, so list and detail always agree.
  if (selected && reasonFilter && !selected.reasons.some((reason) => reason.code === reasonFilter)) {
    return <Navigate to={`${atlasPath(queue.id)}&reason=${encodeURIComponent(reasonFilter)}`} replace />
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (visible.length === 0) return
    const index = selected ? visible.indexOf(selected) : -1
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const nextIndex = event.key === 'ArrowDown' ? Math.min(visible.length - 1, index + 1) : Math.max(0, index < 0 ? 0 : index - 1)
      select(visible[nextIndex].id)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (!selected) select(visible[0].id)
      else detailRef.current?.focus()
    } else if (event.key === 'Escape') {
      select(null)
    }
  }

  const stat = queue.id === 'data_gap' ? queue.outsideScheduleShare : null
  const otherLists = (item: AtlasItem) => (item.kind === 'camera' ? queues.filter((other) => other.id !== queue.id && other.items.some((entry) => entry.id === item.id)) : [])

  // The reasons of one item (district cameras, reason list, survey rank): shown under the opened row and,
  // when the map is expanded, inside the map's side panel (same content, one source).
  const reasonsBody = (item: AtlasItem) => (
    <>
    {item.kind === 'district' ? (() => {
      const shape = shapes?.get(item.name)
      if (!shape || !cameras) return null
      const ours = cameras.list.filter((camera) => insideShape(shape, camera.latitude, camera.longitude))
      const others = (coverage.data?.cameras ?? []).filter((camera) => camera.source !== 'study' && insideShape(shape, camera.latitude, camera.longitude)).length
      return (
        <p className="district-cams">
          <strong>Cameras inside:</strong>{' '}
          {ours.length ? ours.map((camera) => <Link key={camera.cameraId} className="chip chip-link" to={cameraPath(cameras, camera.cameraId)}>{cameraLabel(camera.cameraId)}</Link>) : <span className="muted">none of our 100</span>}
          <span className="muted"> · {others} other BMA camera{others === 1 ? '' : 's'} (no photos in this project)</span>
        </p>
      )
    })() : null}
    <ul className="reason-detail">
      {item.reasons.map((reason) => (
        <li key={reason.code}>
          {NO_PILL.has(reason.code) ? <span className="reason-plain">{reasonLabel(reason.code)}</span> : <ReasonChip code={reason.code} label={reasonLabel(reason.code)} />}
          <span className="reason-text">{ownWording(reason) ?? PLAIN_REASON[reason.code] ?? reason.text}{!ownWording(reason) && PLAIN_REASON[reason.code] ? <> <InfoTip label="Measured (Atlas wording)" text={reason.text} /></> : null}{reason.code === 'camera_specific_loss' ? <span className="muted"> Network-wide outage here means a 10-minute window in which at least 20% of cameras lost their photos (the pipeline&apos;s rule).</span> : null}</span>
          <span className="reason-source" title={`Analysis code ${reason.source}`}>Source: {SOURCE_LABELS[reason.source] ?? reason.source}</span>
          {queue.id === 'check_camera' && item.kind === 'camera' && CAMERA_ISSUE_CODES.has(reason.code) && cameras?.byId.has(item.id) ? <Link className="reason-go" to={`${cameraPath(cameras, item.id)}?issue=${reason.code}`}>Where it shows: {reasonLabel(reason.code)} <ArrowRight size={13} aria-hidden="true" /></Link> : null}
        </li>
      ))}
    </ul>
    {item.surveyRank != null ? <p className="survey-detail">Survey rank {item.surveyRank} (not validated; context only, not a reason for the listing) <AiTag compact /></p> : null}
    {item.kind === 'district' ? <p className="muted detail-note">{CRASH_NOTE}</p> : null}
    </>
  )

  return (
    <div className="fit-page">
      <div className="fit-head">
        <PageHeader
          title="What should be checked next?"
          answer={`${queues.map((candidate) => queueCountText(candidate.id, candidate.items.length, candidate.title, queueTotal(candidate))).join(' · ')}. Pick a list, then an item to see why it is listed.`}
          aside={<><GlossaryTip terms={['BMA', 'OTP', 'MOT']} /><ExploratoryBadge />{queue.items.some((item) => item.surveyRank != null) ? <AiTag /> : null}</>}
        />
        <div className={`atlas-qcards${stat?.value != null ? ' has-stat' : ''}`} role="group" aria-label="Lists">
          {queues.map((candidate) => {
            const parts = reasonFrequency(candidate).filter((part) => candidate.id !== 'count_by_hand' || part.code !== 'primary_road')
            const every = parts.length > 0 && parts.every((part) => part.n === candidate.items.length)
            const total = queueTotal(candidate)
            // A capped list's card says how many qualify, so the big number is not read as the whole gap.
            const noun = total != null ? `cameras shown, of ${total} with good photos and no count nearby` : QUEUE_NOUNS[candidate.id]?.[candidate.items.length === 1 ? 0 : 1] ?? ''
            const active = candidate.id === queue.id
            return (
              <div key={candidate.id} className={`atlas-qcard${active ? ' is-active' : ''}`}>
                <button type="button" className="atlas-qcard-open" aria-pressed={active} onClick={() => navigate(atlasPath(candidate.id))}>
                  <span className="atlas-qcard-count num">{candidate.items.length}</span>
                  <span className="atlas-qcard-body">
                    <span className="atlas-qcard-title">{titleHead(queueTitle(candidate))}<span className="atlas-qcard-tail">{titleTail(queueTitle(candidate))}<ArrowRight size={13} aria-hidden="true" /></span></span>
                    <span className="atlas-qcard-for">{noun ? `${noun} · ` : ''}for {candidate.user}</span>
                    {!every && parts.length > 1 ? (
                      <span className="atlas-qcard-bar" aria-hidden="true">
                        {parts.map((part) => <span key={part.code} className={part.code === 'frozen' ? 'cat-frozen' : ''} style={{ flexGrow: part.n, background: part.code === 'frozen' ? undefined : REASON_COLORS[part.code] ?? 'var(--neutral)' }} />)}
                      </span>
                    ) : null}
                    <span className="atlas-qcard-chips">
                      {every ? <span className="atlas-qcard-every">{candidate.id === 'count_by_hand' ? 'Both required:' : parts.length === 1 ? 'Each one:' : `Each one meets all ${parts.length}:`}</span> : null}
                      {parts.map((part) => <ReasonChip key={part.code} code={part.code} label={every ? (REASON_SHORT[part.code] ?? reasonLabel(part.code)) : `${REASON_SHORT[part.code] ?? reasonLabel(part.code)} ${part.n}`} />)}
                    </span>
                  </span>
                </button>
                <span className="atlas-qcard-tip"><InfoTip text={candidate.summary} /></span>
              </div>
            )
          })}
          {stat?.value != null ? (
            <KpiTile
              label="Outside planned snapshot hours"
              value={fractionToPercent(stat.value)}
              meta={`near ${stat.nCameras ?? '…'} study cameras`}
              tip={stat.text ?? "Share of crash records near study cameras outside the planned snapshot schedule."}
            />
          ) : null}
        </div>
      </div>

      <div className="fit-split atlas-split">
        <div className="fit-left">
          <Panel
            className="pane-card"
            title={`${queueTitle(queue)} (${visible.length}${reasonFilter ? ` of ${queue.items.length}` : ''})`}
            sub={queue.id === 'data_gap'
              ? (
                <span className="queue-sub">
                  {`Most crash records beyond 500 m · ${cameraSet}`}
                  <InfoTip label="About this list" text={`Districts ranked by MOT crash records (2025-26) more than 500 m from the nearest mapped camera. Coverage uses ${cameraSet}. A listed district's study cameras can still give usable photos.`} />
                </span>
              )
              : queue.id === 'count_by_hand'
                ? (
                  <span className="queue-sub-gap">
                    <strong className="queue-sub-lead">{trafficGapLine(queue).lead}</strong> {trafficGapLine(queue).meaning}
                    <br />
                    {`${trafficGapLine(queue).shown} · click a row for its reasons`}
                  </span>
                )
                : `${ORDER_RULES[queue.id] ?? 'In work order'} · click a row for its reasons`}
            tools={<button type="button" className="button-ghost" onClick={() => downloadQueue(queue, visible)} title={`Download the ${visible.length} rows shown as a CSV file`}><Download size={14} aria-hidden="true" /> CSV ({visible.length})</button>}
          >
            {/* The reason filter only shows when some chip narrows the list (not every item has every reason). */}
            {narrows ? (
              <div className="filter-row" role="group" aria-label="Filter by reason">
                <button type="button" className="filter-chip" aria-pressed={!reasonFilter} onClick={() => setReasonFilter(null)}>All <span className="num">{queue.items.length}</span></button>
                {frequency.map((part) => (
                  <button key={part.code} type="button" className="filter-chip" aria-pressed={reasonFilter === part.code} onClick={() => setReasonFilter(reasonFilter === part.code ? null : part.code)}>
                    <span className={`reason-dot${part.code === 'frozen' ? ' cat-frozen' : ''}`} style={{ '--rc': REASON_COLORS[part.code] ?? 'var(--neutral)' } as CSSProperties} aria-hidden="true" />{reasonLabel(part.code)} <span className="num">{part.n}</span>
                  </button>
                ))}
              </div>
            ) : null}
            <div className={`atlas-table-head${narrows ? '' : ' no-chips'}`} aria-hidden="true">
              <span>#</span><span>{queue.items[0]?.kind === 'district' ? 'District' : 'Camera'}</span><span>{queue.items[0]?.kind === 'district' ? 'Crash records outside coverage' : 'Name'}</span>{narrows ? <span>Reasons</span> : null}<span />
            </div>
            <div
              ref={listRef}
              className="pane-scroll atlas-rows"
              role="listbox"
              tabIndex={0}
              aria-label={`${queueTitle(queue)}: Up and Down move, Enter opens`}
              aria-activedescendant={selected && visible.includes(selected) ? `atlas-row-${selected.id}` : undefined}
              onKeyDown={onKeyDown}
              onMouseLeave={() => setHovered(null)}
            >
              {visible.map((item) => {
                const position = queue.items.indexOf(item) + 1
                const isSelected = item.id === selected?.id
                return (
                  <Fragment key={item.id}>
                  <div
                    id={`atlas-row-${item.id}`}
                    role="option"
                    aria-selected={isSelected}
                    className={`atlas-row${narrows ? '' : ' no-chips'}${isSelected ? ' is-selected' : ''}${hovered === item.id ? ' is-hovered' : ''}`}
                    onMouseEnter={() => setHovered(item.id)}
                    onClick={() => { select(isSelected ? null : item.id); listRef.current?.focus({ preventScroll: true }) }}
                  >
                    <span className="atlas-pos num">{position}</span>
                    <span className="atlas-id">{itemTitle(item)}{item.kind === 'district' && englishName(item.name) ? <span className="atlas-en">{englishName(item.name)}</span> : null}</span>
                    <span className="atlas-name" title={item.name}><span className="atlas-name-text thai">{item.kind === 'camera' ? item.name : districtLine(item)}</span>{otherLists(item).map((other) => <span key={other.id} className="chip also-badge" title={`Also on the list ${queueTitle(other)}`}>also: {queueTitle(other)}</span>)}</span>
                    {narrows ? (
                      <span className="atlas-chips">
                        {pills(item).slice(0, MAX_CHIPS).map((reason) => <ReasonChip key={reason.code} code={reason.code} label={REASON_SHORT[reason.code] ?? reasonLabel(reason.code)} title={reasonLabel(reason.code)} />)}
                        {pills(item).length > MAX_CHIPS ? <span className="chip chip-count" title={pills(item).slice(MAX_CHIPS).map((reason) => reasonLabel(reason.code)).join(', ')} aria-label={`Also: ${pills(item).slice(MAX_CHIPS).map((reason) => reasonLabel(reason.code)).join(', ')}`}>+{pills(item).length - MAX_CHIPS}</span> : null}
                      </span>
                    ) : null}
                    <ChevronRight size={15} className="atlas-chevron" aria-hidden="true" />
                  </div>
                  {isSelected ? (
                    <div
                      ref={detailRef}
                      className="atlas-row-detail"
                      tabIndex={-1}
                      role="region"
                      aria-label={`${itemTitle(item)}: reasons`}
                      onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); listRef.current?.focus() } }}
                    >
                      <header className="panel-head">
                        <div className="panel-titles">
                          <h3 className="detail-title">{itemTitle(item)} <span className="thai muted">{item.kind === 'camera' ? item.name : ''}</span></h3>
                          <p className="panel-sub">Position {queue.items.indexOf(item) + 1} of {queue.items.length} in this queue · {item.reasons.length} reason{item.reasons.length === 1 ? '' : 's'}</p>
                        </div>
                        {item.kind === 'camera' && cameras?.byId.has(item.id) ? (
                          <span className="detail-go detail-actions">{item.latitude != null && item.longitude != null ? <GoogleMapsLink latitude={item.latitude} longitude={item.longitude} compact /> : null}<Link className="explore-link" to={cameraPath(cameras, item.id)}>{OPEN_CAMERA} <ArrowRight size={14} aria-hidden="true" /></Link></span>
                        ) : null}
                        {item.kind === 'district' && cameras?.byDistrict.has(item.id) ? (
                          <Link className="explore-link detail-go" to={trustPath(item.id)}>Open the district ({cameras.byDistrict.get(item.id)?.length} of our cameras) <ArrowRight size={14} aria-hidden="true" /></Link>
                        ) : null}
                      </header>
                      {reasonsBody(item)}
                    </div>
                  ) : null}
                  </Fragment>
                )
              })}
            </div>
          </Panel>
        </div>

        <aside className="fit-right atlas-right" aria-label="Map and caveats">
          <Panel
            className="atlas-map"
            title="Map"
            sub={queue.id === 'data_gap' ? `MOT crash records, 2025–26 · coverage by ${cameraSet}` : reasonFilter ? `${points.length} cameras with ${reasonLabel(reasonFilter).toLowerCase()}` : `${points.length} cameras in this list`}
          >
            <MapView
              points={points}
              selectedId={selected?.id ?? null}
              hoveredId={hovered}
              focusIds={focusIds}
              focusAreas={focusAreas}
              areas={areas}
              records={records}
              rings={crashLayer?.cameras.map((camera) => ({ ...camera, group: camera.source === 'study' ? 'study' : 'bma' }))}
              groups={crashLayer ? [
                { id: 'study', label: 'Our 100 cameras', tone: 'neutral' },
                { id: 'bma', label: 'Other BMA cameras', tone: 'muted', defaultOn: false },
                { id: 'near', label: 'Crashes within 500 m', tone: 'muted', defaultOn: false, filled: true },
              ] : undefined}
              arrowsDefault={false}
              keyLabels={crashLayer ? { muted: 'Other BMA camera (not in our 100)' } : undefined}
              ringMeters={crashLayer?.coverM}
              ringCentres={false}
              onHover={setHovered}
              onSelect={onMapSelect}
              maxSelectZoom={queue.id === 'data_gap' ? 10.5 : undefined}
              ariaLabel={`Map of the ${queueTitle(queue)} queue`}
              panelTitle={queueTitle(queue)}
              panelPurpose={queue.id === 'data_gap' ? `${ORDER_RULES.data_gap} · coverage by ${cameraSet}` : panelPurpose(queue)}
              renderDetail={(id) => { const item = queue.items.find((entry) => entry.id === id); return item ? reasonsBody(item) : null }}
              onClear={() => select(null)}
              height="100%"
            />
          </Panel>
          {/* Folded by default: one line until opened, so it never takes the space of the list or the map. */}
          <details className="panel caveats-fold">
            <summary>
              <ChevronRight size={14} className="caveats-chevron" aria-hidden="true" />
              <span className="caveats-title">Caveats</span>
              <span className="caveats-count num">{atlas.data.caveats.length}</span>
              <span className="caveats-hint muted">exploratory · counts, not risk · AI not validated</span>
            </summary>
            <div className="caveats-body">
              <ul>{atlas.data.caveats.map((caveat) => <li key={caveat}>{caveatText(caveat, queues)}</li>)}</ul>
              <p className="muted caveat-note">Reading note (this site): items are listed from non-detector facts. Where a reason says how many motorcycles marked by people the AI found, that is the people-vs-AI check result, not traffic data. On the list "No traffic count nearby", the reasons are shown in this site's words; the file's own text is in the CSV. Survey ranks are context only. Caveats are from atlas.json, word for word, except that queue numbers are shown as queue names.</p>
            </div>
          </details>
        </aside>
      </div>
    </div>
  )
}

// Evidence-Gap Atlas (#82): three work queues built from non-detector facts. List primary, synced map
// secondary; URL state ?queue=&item=; Up/Down/Enter on the list. Reason texts are shown verbatim.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { motion } from 'motion/react'
import { ArrowRight, Download, Info } from 'lucide-react'
import { useAppData } from '../AppData'
import { useAtlas, useDistrictMarkers, type AtlasItem, type AtlasQueue } from '../data/atlas'
import { downloadCsv } from '../lib/format'
import { AI_NOT_VALIDATED, CRASH_NOTE, queueCountText, REASON_LABELS } from '../lib/wording'
import { atlasPath, cameraLabel, cameraPath } from '../routes'
import { MapView, type MapPoint } from '../components/MapView'
import { AiTag, Card, LoadingBlock, PageTitle } from '../components/ui'

function reasonLabel(code: string) {
  return REASON_LABELS[code] ?? code
}

function downloadQueue(queue: AtlasQueue) {
  downloadCsv(
    `atlas-${queue.id}.csv`,
    ['queue', 'position', 'id', 'name', 'kind', 'lat', 'lon', 'reason_codes', 'reason_texts', 'reason_sources', 'survey_rank', 'survey_rank_label'],
    queue.items.map((item, index) => [
      queue.id,
      index + 1,
      item.id,
      item.name,
      item.kind,
      item.latitude,
      item.longitude,
      item.reasons.map((reason) => reason.code).join(' | '),
      item.reasons.map((reason) => reason.text).join(' | '),
      item.reasons.map((reason) => reason.source).join(' | '),
      item.surveyRank,
      item.surveyRankLabel,
    ]),
  )
}

/** survey_rank_label "NOT_VALIDATED" → the plain tag text. */
function surveyLabelText(label: string | null) {
  if (label === 'NOT_VALIDATED' || label == null) return AI_NOT_VALIDATED
  return label
}

function itemTitle(item: AtlasItem) {
  return item.kind === 'camera' ? cameraLabel(item.id) : item.name
}

export function AtlasPage() {
  const atlas = useAtlas()
  const markers = useDistrictMarkers()
  const { cameras } = useAppData()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const [hovered, setHovered] = useState<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const queues = atlas.data?.queues ?? []
  const queue = queues.find((candidate) => candidate.id === params.get('queue')) ?? queues[0] ?? null
  const itemId = params.get('item')
  const selected = queue?.items.find((item) => item.id === itemId) ?? null

  const points: MapPoint[] = useMemo(() => {
    if (!queue) return []
    return queue.items.flatMap((item): MapPoint[] => {
      if (item.latitude != null && item.longitude != null) {
        return [{ id: item.id, latitude: item.latitude, longitude: item.longitude, tone: 'accent', label: `${itemTitle(item)} · ${item.name} · ${item.reasons.map((reason) => reasonLabel(reason.code)).join(', ')}` }]
      }
      const marker = item.kind === 'district' ? markers.data?.get(item.id) : undefined
      return marker ? [{ id: item.id, latitude: marker.latitude, longitude: marker.longitude, tone: 'accent', label: `${item.name} · approximate district marker (centre of its crash records)` }] : []
    })
  }, [queue, markers.data])

  const select = (id: string | null, replace = false) => {
    const next = new URLSearchParams(params)
    if (queue) next.set('queue', queue.id)
    if (id) next.set('item', id)
    else next.delete('item')
    setParams(next, { replace })
  }

  // Keep the selected row in view when the selection changes (keyboard, map click, deep link).
  useEffect(() => {
    if (!selected) return
    const element = document.getElementById(`atlas-item-${selected.id}`)
    element?.scrollIntoView({ block: 'nearest' })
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

  // Unknown queue or item in the URL → canonical URL (default queue, bad item dropped).
  const queueParam = params.get('queue')
  if ((queueParam && queueParam !== queue.id) || (itemId && !selected)) {
    return <Navigate to={atlasPath(queue.id, selected?.id)} replace />
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = queue.items
    if (items.length === 0) return
    const index = selected ? items.indexOf(selected) : -1
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const nextIndex = event.key === 'ArrowDown' ? Math.min(items.length - 1, index + 1) : Math.max(0, index < 0 ? 0 : index - 1)
      select(items[nextIndex].id, true)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      // Camera → open it in Trust. District (no deeper level) → select it so its reasons show.
      if (!selected) select(items[0].id, true)
      else if (selected.kind === 'camera' && cameras?.byId.has(selected.id)) navigate(cameraPath(cameras, selected.id))
      else document.getElementById(`atlas-detail-${selected.id}`)?.focus()
    } else if (event.key === 'Escape') {
      select(null, true)
    }
  }

  // The data-gap summary already contains the outside-schedule sentence verbatim; show it once.
  const stat = queue.id === 'data_gap' && queue.outsideScheduleShare && !queue.summary.includes(queue.outsideScheduleShare.text) ? queue.outsideScheduleShare : null

  return (
    <div className="stack">
      <PageTitle
        title="What should be checked next?"
        sentence={queues.map((candidate) => queueCountText(candidate.id, candidate.items.length, candidate.title)).join(' · ')}
      />

      <nav className="tabs" aria-label="Work queues">
        {queues.map((candidate) => (
          <Link key={candidate.id} to={atlasPath(candidate.id)} className={candidate.id === queue.id ? 'is-active' : ''} aria-current={candidate.id === queue.id ? 'page' : undefined}>
            {candidate.title} <span className="tab-count num">{candidate.items.length}</span>
          </Link>
        ))}
      </nav>

      <div className="split split-atlas">
        <div className="split-main">
          <Card>
            <header className="card-header">
              <div>
                <h2 className="card-title">{queue.title}</h2>
                <p className="card-sub">For: {queue.user}</p>
              </div>
              <div className="card-aside">
                <button type="button" className="button-ghost" onClick={() => downloadQueue(queue)}>
                  <Download size={15} aria-hidden="true" /> Download CSV
                </button>
              </div>
            </header>
            <p className="queue-summary">{queue.summary}</p>
            {stat ? <p className="queue-stat"><Info size={14} aria-hidden="true" /> {stat.text}</p> : null}

            <div
              ref={listRef}
              className="atlas-list"
              role="listbox"
              tabIndex={0}
              aria-label={`${queue.title}: use Up and Down to move, Enter to open the camera`}
              aria-activedescendant={selected ? `atlas-item-${selected.id}` : undefined}
              onKeyDown={onKeyDown}
              onMouseLeave={() => setHovered(null)}
            >
              {queue.items.map((item, index) => {
                const isSelected = item.id === selected?.id
                return (
                  <div
                    key={item.id}
                    id={`atlas-item-${item.id}`}
                    role="option"
                    aria-selected={isSelected}
                    className={`atlas-item${isSelected ? ' is-selected' : ''}${hovered === item.id ? ' is-hovered' : ''}`}
                    onMouseEnter={() => setHovered(item.id)}
                    onClick={() => { select(isSelected ? null : item.id, true); listRef.current?.focus({ preventScroll: true }) }}
                  >
                    <div className="atlas-item-row">
                      <span className="atlas-pos num">{index + 1}</span>
                      <span className="atlas-name">
                        <span className="atlas-id">{itemTitle(item)}</span>
                        {item.kind === 'camera' ? <span className="thai atlas-thai">{item.name}</span> : null}
                      </span>
                      <span className="chips">
                        {item.reasons.map((reason) => (
                          <span key={reason.code} className="chip" title={`${reason.text} · source: ${reason.source}`}>{reasonLabel(reason.code)}</span>
                        ))}
                      </span>
                      {item.surveyRank != null ? <span className="survey-rank" title={`Survey rank from an AI-based list: ${surveyLabelText(item.surveyRankLabel)}`}>survey rank {item.surveyRank} <AiTag compact /></span> : null}
                    </div>
                    {isSelected ? (
                      <motion.div
                        id={`atlas-detail-${item.id}`}
                        tabIndex={-1}
                        role="region"
                        aria-label={`${itemTitle(item)}: reasons`}
                        className="atlas-detail"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        transition={{ duration: 0.2 }}
                        // Keys and clicks inside the detail stay here: the list must not change selection or
                        // lose focus. Escape / Up / Down hand focus back to the list on this row.
                        onClick={(event) => event.stopPropagation()}
                        onKeyDown={(event) => {
                          event.stopPropagation()
                          if (event.key === 'Escape' || event.key === 'ArrowUp' || event.key === 'ArrowDown') {
                            event.preventDefault()
                            listRef.current?.focus({ preventScroll: true })
                          }
                        }}
                      >
                        <ul className="reason-detail">
                          {item.reasons.map((reason) => (
                            <li key={reason.code}>
                              <span className="chip">{reasonLabel(reason.code)}</span>
                              <span className="reason-text">{reason.text}</span>
                              <span className="reason-source">Source: {reason.source}</span>
                            </li>
                          ))}
                        </ul>
                        {item.kind === 'camera' && cameras?.byId.has(item.id) ? (
                          <Link className="explore-link" to={cameraPath(cameras, item.id)} onClick={(event) => event.stopPropagation()}>
                            Open {cameraLabel(item.id)} in Trust <ArrowRight size={15} aria-hidden="true" />
                          </Link>
                        ) : null}
                        {item.kind === 'district' ? <p className="muted">{CRASH_NOTE}</p> : null}
                      </motion.div>
                    ) : null}
                  </div>
                )
              })}
            </div>
          </Card>
        </div>

        <aside className="split-side" aria-label="Queue map and caveats">
          <div className="sticky-side">
            <MapView
              points={points}
              selectedId={selected?.id ?? null}
              hoveredId={hovered}
              focusIds={[]}
              onHover={setHovered}
              onSelect={(id) => select(id, true)}
              ariaLabel={`Map of the ${queue.title} queue`}
              height={360}
            />
            {queue.id === 'data_gap' ? <p className="map-note">District markers are approximate: the centre of each district's crash records.</p> : null}
            <Card className="caveats">
              <h2 className="card-title">Caveats</h2>
              <ul>
                {atlas.data.caveats.map((caveat) => <li key={caveat}>{caveat}</li>)}
              </ul>
            </Card>
          </div>
        </aside>
      </div>
    </div>
  )
}

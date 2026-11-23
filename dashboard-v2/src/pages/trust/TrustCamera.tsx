import { useMemo, useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { cameraIssues } from '../../data/cameraIssues'
import { COUNT_CLASSES, COUNT_NEAR_M, useTrafficCounts, type CountClass } from '../../data/trafficCounts'
import { trafficText } from '../../data/cameras'
import { Link } from 'react-router-dom'
import type { Camera } from '../../data/cameras'
import type { Resource } from '../../data/client'
import { useAtlas } from '../../data/atlas'
import { useCameraFrames } from '../../data/exploratory'
import { useFindings } from '../../data/findings'
import { categoryOf, type QualityIndex } from '../../data/quality'
import { lostMetaText, lostStatusCounts } from '../../data/derived'
import { dayText, intText, usableText } from '../../lib/format'
import { READINESS_LABELS, readinessLevel } from '../../lib/readiness'
import { CLOCK_NOTE, queueTitle, REASON_LABELS, roadClassLabel, SOURCE_LABELS } from '../../lib/wording'
import { atlasPath, cameraLabel, trustPath } from '../../routes'
import { CategoryLegend, HeatStrip, type HeatMark } from '../../components/quality'
import { hourLostNotes, PhotoStrip } from '../../components/PhotoStrip'
import { KpiStrip, KpiTile, PageHeader, Panel } from '../../components/hub'
import { MiniStack } from '../../components/micro'
import { AbsentBlock, AiTag, GoogleMapsLink, LoadingBlock, NotAvailable, ReasonChip } from '../../components/ui'

export function useCameraFacts(camera: Camera) {
  const findings = useFindings()
  const atlas = useAtlas()
  const health = findings.data?.cameraHealth?.find((row) => row.cameraId === camera.cameraId) ?? null
  const atlasHits = (atlas.data?.queues ?? []).flatMap((queue) => {
    const item = queue.items.find((candidate) => candidate.kind === 'camera' && candidate.id === camera.cameraId)
    return item ? [{ queue, item }] : []
  })
  const clock = Boolean(health?.reasons.some((reason) => /clock/i.test(reason)) || atlasHits.some(({ item }) => item.reasons.some((reason) => reason.code === 'clock_setting')))
  return { health, atlasHits, clock }
}

export function TrustCameraHeader({ camera, quality }: { camera: Camera; quality: Resource<QualityIndex> }) {
  const stats = quality.data?.byCamera.get(camera.cameraId)
  const level = readinessLevel(camera.usablePercentage)
  const lost = stats ? lostStatusCounts(stats.counts) : []
  const { health, atlasHits, clock } = useCameraFacts(camera)
  return (
    <div className="fit-head">
      <PageHeader
        title={<><span className="cam-id-lg">{cameraLabel(camera.cameraId)}</span> <span className="thai">{camera.nameTh}</span></>}
        answer={stats ? `${usableText(camera.usablePercentage)} of ${intText(stats.planned)} planned slots gave a usable photo.` : `${usableText(camera.usablePercentage)} of planned slots gave a usable photo.`}
        aside={<><p className="meta-line"><span className="thai">{camera.district ?? 'District not available'}</span> · {roadClassLabel(camera.roadClass)}</p>{trafficText(camera) || (camera.detailTh ?? '').startsWith('รถ') ? <p className="meta-line traffic-line" title="The camera list's own text, as given (the Thai is cut short in the source). It describes the traffic, not where the lens points."><strong>Traffic:</strong> {camera.detailTh ? <span className="thai">{camera.detailTh}</span> : null}{camera.detailTh && camera.detailEn ? ' · ' : null}{camera.detailEn}</p> : null}<span className="head-actions"><GoogleMapsLink latitude={camera.latitude} longitude={camera.longitude} /><AiTag /></span></>}
      />
      <KpiStrip cols={4}>
        <KpiTile label="Usable slots" value={usableText(camera.usablePercentage)} meta={level ? READINESS_LABELS[level] : undefined} tone={level === 'low' ? 'bad' : level === 'medium' ? 'warn' : undefined} />
        <KpiTile
          label="Lost slots"
          value={stats ? intText(stats.planned - stats.counts.ok) : '…'}
          meta={stats ? lostMetaText(lost) : undefined}
          spark={lost.length ? <MiniStack height={12} parts={lost.map((item) => ({ key: item.status, value: item.n, className: `cat-${categoryOf(item.status)}` }))} /> : null}
        />
        <KpiTile
          label="Camera health (whole week)"
          value={health ? `${health.reasons.length} note${health.reasons.length === 1 ? '' : 's'}` : 'No notes'}
          meta={clock ? 'clock setting differs' : health?.reasons[0] ?? undefined}
          tip={health?.reasons.length ? `Whole week: ${health.reasons.join(' · ')}` : undefined}
        />
        <KpiTile
          label="Atlas"
          value={atlasHits.length ? <span className="kpi-links">{atlasHits.map(({ queue }, index) => <span key={queue.id}>{index > 0 ? ', ' : ''}<Link to={atlasPath(queue.id, camera.cameraId)} className="kpi-num-link">{queueTitle(queue)}</Link></span>)}</span> : 'Not listed'}
          meta={atlasHits.length ? atlasHits.map(({ item }) => item.reasons.map((reason) => REASON_LABELS[reason.code] ?? reason.code).join(', ')).join(' · ') : undefined}
        />
      </KpiStrip>
    </div>
  )
}

export function TrustCameraPane({ camera, quality }: { camera: Camera; quality: Resource<QualityIndex> }) {
  const frames = useCameraFrames()
  const stats = quality.data?.byCamera.get(camera.cameraId)
  const allFrames = frames.data?.get(camera.cameraId) ?? []
  const photoDays = [...new Set(allFrames.map((frame) => frame.date))].sort()
  const [pickedDay, setPickedDay] = useState<string | null>(null)
  // Default day: 28 Aug (full coverage, no outage) when present, else the first day with photos.
  const photoDate = pickedDay && photoDays.includes(pickedDay) ? pickedDay : (photoDays.includes('2026-08-28') ? '2026-08-28' : photoDays[0] ?? null)
  const cameraFrames = allFrames.filter((frame) => frame.date === photoDate)
  const district = camera.district ?? 'District not available'
  const { health, clock, atlasHits } = useCameraFacts(camera)
  const issues = useMemo(() => cameraIssues(camera.cameraId, atlasHits, quality.data ?? null), [camera.cameraId, atlasHits, quality.data])
  const [shown, setShown] = useState<string | null>(null)
  const shownIssue = issues.find((issue) => issue.code === shown) ?? null
  const mark: HeatMark | null = shownIssue && (shownIssue.cells.size || shownIssue.columns.length)
    ? { cells: shownIssue.cells, strong: shownIssue.strong, columns: shownIssue.columns, label: `${REASON_LABELS[shownIssue.code] ?? shownIssue.code}: ${shownIssue.evidence}` }
    : null
  const otherLists = atlasHits.filter(({ queue }) => queue.id !== 'check_camera')
  return (
    <div className="pane-scroll pane-stack">
      {issues.length ? (
        <Panel title={`Issues to check (${issues.length})`} sub="From the Atlas list “Check this camera”: what was measured, where it shows in the heatmap below, and a photo of it.">
          <ul className="issue-list">
            {issues.map((issue) => (
              <li key={issue.code} className={`issue-row${shown === issue.code ? ' is-shown' : ''}`}>
                <ReasonChip code={issue.code} label={REASON_LABELS[issue.code] ?? issue.code} />
                <div className="issue-body">
                  <p className="issue-text">{issue.text}</p>
                  {issue.evidence ? <p className="issue-evidence">{issue.evidence}</p> : null}
                  <div className="issue-actions">
                    {issue.cells.size || issue.columns.length ? (
                      <button type="button" className="button-ghost issue-show" aria-pressed={shown === issue.code} onClick={() => setShown(shown === issue.code ? null : issue.code)}>
                        {shown === issue.code ? 'Hide in heatmap' : 'Show in heatmap'}
                      </button>
                    ) : null}
                    {issue.photo ? <Link className="explore-link" to={`${trustPath(district, camera.cameraId, issue.photo.date)}?hour=${issue.photo.hour}`}>See a photo ({issue.photo.date.slice(8)} Aug {String(issue.photo.hour).padStart(2, '0')}:00) <ArrowRight size={14} aria-hidden="true" /></Link> : null}
                    <span className="reason-source">Source: {SOURCE_LABELS[issue.source] ?? issue.source}</span>
                  </div>
                </div>
              </li>
            ))}
          </ul>
          {otherLists.length ? <p className="panel-foot">Also on {otherLists.map(({ queue }) => queueTitle(queue)).join(', ')} (not a camera fault).</p> : null}
        </Panel>
      ) : null}
      <Panel title="Usable photos by day and hour" sub="Each cell is one hour; a number shows usable/planned when only some slots were lost. Enter or click opens a day.">
        {quality.status === 'loading' ? <LoadingBlock height={240} label="Loading slot data…" /> : null}
        {quality.status === 'absent' ? <AbsentBlock what="Slot quality" /> : null}
        {quality.data ? (
          <>
            <HeatStrip quality={stats} dates={quality.data.dates} mark={mark} dayHref={(date, hour) => trustPath(district, camera.cameraId, date) + (hour != null ? `?hour=${hour}` : '')} />
            <CategoryLegend />
          </>
        ) : null}
        {health?.reasons.length || clock ? (
          <p className="panel-foot">{health?.reasons.length ? `Camera health, whole week: ${health.reasons.join(' · ')}` : ''}{clock ? `${health?.reasons.length ? ' · ' : ''}${CLOCK_NOTE}` : ''}</p>
        ) : null}
      </Panel>
      <TrafficCountsPanel camera={camera} />
      <Panel
        title={photoDate ? `Hourly photos, ${dayText(photoDate, true)}` : 'Hourly photos'}
        sub={photoDays.length > 1 ? "Pick a day, then an hour: the usable frame closest to half past each hour, with the AI's boxes drawn." : photoDate ? `Example photos are shown for ${dayText(photoDate)} only (the one day exported to this site), with the AI's boxes drawn.` : undefined}
        tools={photoDays.length > 1 ? (
          <div className="segmented photo-days" role="group" aria-label="Day of the photos">
            {photoDays.map((day) => (
              <button key={day} type="button" aria-pressed={day === photoDate} onClick={() => setPickedDay(day)}>{dayText(day, true)}</button>
            ))}
          </div>
        ) : undefined}
      >
        {frames.status === 'loading' ? <LoadingBlock height={200} label="Loading photos…" /> : null}
        {frames.status === 'absent' ? <AbsentBlock what="Hourly photos" /> : null}
        {frames.status === 'ready' && cameraFrames.length === 0 ? <NotAvailable /> : null}
        {cameraFrames.length > 0 ? <PhotoStrip key={photoDate ?? 'none'} frames={cameraFrames} hourNotes={hourLostNotes(photoDate ? quality.data?.byCamera.get(camera.cameraId)?.days.get(photoDate) : undefined)} /> : null}
      </Panel>
    </div>
  )
}

const COUNT_LABELS: Record<CountClass, string> = { car: 'Car', van: 'Van', bus: 'Bus', minibus: 'Minibus', truck: 'Truck', three_wheeler: '3-wheeler' }

function countDates(first: string | null, last: string | null, nDays: number | null) {
  if (!first) return ''
  const range = last && last !== first ? `${dayText(first)}–${dayText(last)} 2026` : `${dayText(first)} 2026`
  return `counted on ${nDays ?? 1} day${nDays === 1 ? '' : 's'}, ${range}`
}

/** Real traffic counts near the camera from two outside sources; neither is the photo week. */
function TrafficCountsPanel({ camera }: { camera: Camera }) {
  const counts = useTrafficCounts()
  const row = counts.data?.get(camera.cameraId)
  if (!row) return null
  const otpNear = row.otp.distM != null && row.otp.distM <= COUNT_NEAR_M
  const bmaNear = row.bma.distM != null && row.bma.distM <= COUNT_NEAR_M
  const shares = COUNT_CLASSES.map((cls) => ({ cls, value: row.bma.shares[cls] ?? 0 })).filter((part) => part.value > 0)
  return (
    <Panel title="Traffic counts nearby" sub="Real counts by other teams near this camera, for context. Neither is the photo week (25–31 Aug 2026).">
      <ul className="tc-list">
        <li className={otpNear ? 'is-near' : ''}>
          <span className="tc-source">OTP sensor 2022</span>
          <span className="tc-where" title={row.otp.name ?? undefined}>{row.otp.name ?? 'Not available'}</span>
          <span className={`tc-dist num${otpNear ? ' is-near' : ''}`}>{row.otp.distM != null ? `${intText(row.otp.distM)} m` : '—'}</span>
          <span className="tc-when muted">hourly, 5–11 Sep 2022</span>
        </li>
        <li className={bmaNear ? 'is-near' : ''}>
          <span className="tc-source">BMA count 2026</span>
          <span className="tc-where thai" title={row.bma.roads ? `${row.bma.crossroads} (${row.bma.roads})` : undefined}>{row.bma.crossroads ?? 'Not available'}</span>
          <span className={`tc-dist num${bmaNear ? ' is-near' : ''}`}>{row.bma.distM != null ? `${intText(row.bma.distM)} m` : '—'}</span>
          <span className="tc-when muted">{countDates(row.bma.firstDate, row.bma.lastDate, row.bma.nDays)}</span>
        </li>
      </ul>
      {bmaNear && shares.length ? (
        <div className="tc-mix">
          <p className="tc-mix-title">Vehicle mix in the BMA count at {row.bma.crossroads} <span className="muted">(no motorcycle class in this count)</span></p>
          <div className="tc-bar" role="img" aria-label={shares.map((part) => `${COUNT_LABELS[part.cls]} ${Math.round(part.value * 100)}%`).join(', ')}>
            {shares.map((part) => <span key={part.cls} className={`tc-seg tc-${part.cls}`} style={{ flexGrow: part.value }} title={`${COUNT_LABELS[part.cls]} ${Math.round(part.value * 100)}%`} />)}
          </div>
          <ul className="tc-legend">
            {shares.map((part) => <li key={part.cls}><span className={`tc-swatch tc-${part.cls}`} aria-hidden="true" />{COUNT_LABELS[part.cls]} <span className="num">{Math.round(part.value * 100)}%</span></li>)}
          </ul>
        </div>
      ) : (
        <p className="muted tc-note">{otpNear || bmaNear ? '' : `No count within ${COUNT_NEAR_M} m, so neither describes this camera's own road. `}A count within {COUNT_NEAR_M} m is treated as the same road.</p>
      )}
    </Panel>
  )
}

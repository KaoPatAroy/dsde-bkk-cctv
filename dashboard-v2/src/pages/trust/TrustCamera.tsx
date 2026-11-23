import { useState } from 'react'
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
import { CLOCK_NOTE, queueTitle, REASON_LABELS, roadClassLabel } from '../../lib/wording'
import { atlasPath, cameraLabel, trustPath } from '../../routes'
import { CategoryLegend, HeatStrip } from '../../components/quality'
import { PhotoStrip } from '../../components/PhotoStrip'
import { KpiStrip, KpiTile, PageHeader, Panel } from '../../components/hub'
import { MiniStack } from '../../components/micro'
import { AbsentBlock, AiTag, GoogleMapsLink, LoadingBlock, NotAvailable } from '../../components/ui'

function useCameraFacts(camera: Camera) {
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
  const { health, clock } = useCameraFacts(camera)
  return (
    <div className="pane-scroll pane-stack">
      <Panel title="Usable photos by day and hour" sub="Each cell is one hour; a number shows usable/planned when only some slots were lost. Enter or click opens a day.">
        {quality.status === 'loading' ? <LoadingBlock height={240} label="Loading slot data…" /> : null}
        {quality.status === 'absent' ? <AbsentBlock what="Slot quality" /> : null}
        {quality.data ? (
          <>
            <HeatStrip quality={stats} dates={quality.data.dates} dayHref={(date, hour) => trustPath(district, camera.cameraId, date) + (hour != null ? `?hour=${hour}` : '')} />
            <CategoryLegend />
          </>
        ) : null}
        {health?.reasons.length || clock ? (
          <p className="panel-foot">{health?.reasons.length ? `Camera health, whole week: ${health.reasons.join(' · ')}` : ''}{clock ? `${health?.reasons.length ? ' · ' : ''}${CLOCK_NOTE}` : ''}</p>
        ) : null}
      </Panel>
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
        {cameraFrames.length > 0 ? <PhotoStrip key={photoDate ?? 'none'} frames={cameraFrames} /> : null}
      </Panel>
    </div>
  )
}

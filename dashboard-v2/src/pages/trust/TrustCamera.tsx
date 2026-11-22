import { Link } from 'react-router-dom'
import { ClipboardList } from 'lucide-react'
import type { Camera } from '../../data/cameras'
import type { Resource } from '../../data/client'
import { useAtlas } from '../../data/atlas'
import { useCameraFrames } from '../../data/exploratory'
import { useFindings } from '../../data/findings'
import type { QualityIndex } from '../../data/quality'
import { dayText, intText, usableText } from '../../lib/format'
import { READINESS_LABELS, readinessLevel } from '../../lib/readiness'
import { CLOCK_NOTE, MISSING_NOTE, REASON_LABELS, roadClassLabel } from '../../lib/wording'
import { atlasPath, cameraLabel, trustPath } from '../../routes'
import { CategoryLegend, HeatStrip, LossList } from '../../components/quality'
import { PhotoStrip } from '../../components/PhotoStrip'
import { AbsentBlock, Card, CardHeader, CountUp, LoadingBlock, Note, PageTitle, ReadinessIcon } from '../../components/ui'

export function TrustCamera({ camera, quality }: { camera: Camera; quality: Resource<QualityIndex> }) {
  const findings = useFindings()
  const frames = useCameraFrames()
  const atlas = useAtlas()
  const stats = quality.data?.byCamera.get(camera.cameraId)
  const health = findings.data?.cameraHealth.find((row) => row.cameraId === camera.cameraId) ?? null
  const cameraFrames = frames.data?.get(camera.cameraId) ?? []
  const photoDate = cameraFrames[0]?.date ?? null
  const level = readinessLevel(camera.usablePercentage)
  const district = camera.district ?? 'District not available'
  const atlasHits = (atlas.data?.queues ?? []).flatMap((queue) => {
    const item = queue.items.find((candidate) => candidate.kind === 'camera' && candidate.id === camera.cameraId)
    return item ? [{ queue, item }] : []
  })
  const clockMentioned = Boolean(health?.reasons.some((reason) => /clock/i.test(reason)) || atlasHits.some(({ item }) => item.reasons.some((reason) => reason.code === 'clock_setting')))

  return (
    <div className="stack">
      <PageTitle
        title={<><span className="cam-id-lg">{cameraLabel(camera.cameraId)}</span> <span className="thai">{camera.nameTh}</span></>}
        sentence={stats
          ? `${usableText(camera.usablePercentage)} of ${intText(stats.planned)} planned slots gave a usable photo (${intText(stats.counts.ok)} slots).`
          : `${usableText(camera.usablePercentage)} of planned slots gave a usable photo.`}
        aside={<p className="meta-line"><span className="thai">{district}</span> · {roadClassLabel(camera.roadClass)}{camera.nameEn ? ` · ${camera.nameEn}` : ''}</p>}
      />

      <div className="grid-2-1">
        <Card>
          <CardHeader title="Usable photos by day and hour" sub="Each cell is one hour (up to 6 planned slots), shaded by its main status; a number shows usable/planned when only some slots were lost. Click a day for its 10-minute slots." />
          {quality.status === 'loading' ? <LoadingBlock height={260} label="Loading slot data…" /> : null}
          {quality.status === 'absent' ? <AbsentBlock what="Slot quality" /> : null}
          {quality.data ? (
            <>
              <HeatStrip quality={stats} dates={quality.data.dates} dayHref={(date) => trustPath(district, camera.cameraId, date)} />
              <CategoryLegend />
            </>
          ) : null}
        </Card>
        <Card>
          <CardHeader title="Usable share" />
          <div className="big-number big-number-sm"><CountUp id={`cam-${camera.cameraId}`} value={camera.usablePercentage} suffix="%" /></div>
          {level ? <p className={`level-line level-${level}`}><ReadinessIcon level={level} /> {READINESS_LABELS[level]}</p> : null}
          <h3 className="mini-title">Why slots were lost</h3>
          {stats ? <LossList counts={stats.counts} planned={stats.planned} /> : <p className="muted">Not available</p>}
          {health && health.reasons.length > 0 ? (
            <>
              <h3 className="mini-title">Camera health notes</h3>
              <ul className="reason-list">{health.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>
            </>
          ) : null}
          {clockMentioned ? <Note>{CLOCK_NOTE}</Note> : null}
          <Note>{MISSING_NOTE}</Note>
        </Card>
      </div>

      {atlasHits.length > 0 ? (
        <Card className="atlas-callout">
          <ClipboardList size={18} aria-hidden="true" />
          <div>
            {atlasHits.map(({ queue, item }) => (
              <p key={queue.id}>
                In the atlas queue <Link to={atlasPath(queue.id, item.id)}>{queue.title}</Link>: {item.reasons.map((reason) => REASON_LABELS[reason.code] ?? reason.code).join(', ')}.
              </p>
            ))}
          </div>
        </Card>
      ) : null}

      <Card>
        <CardHeader
          title={photoDate ? `Hourly photos, ${dayText(photoDate, true)}` : 'Hourly photos'}
          sub={photoDate ? `Photos exist only for ${dayText(photoDate)}: the usable frame closest to half past each hour, with the AI's boxes drawn.` : undefined}
        />
        {frames.status === 'loading' ? <LoadingBlock height={240} label="Loading photos…" /> : null}
        {frames.status === 'absent' ? <AbsentBlock what="Hourly photos" /> : null}
        {frames.status === 'ready' && cameraFrames.length === 0 ? <p className="muted">Not available for this camera.</p> : null}
        {cameraFrames.length > 0 ? <PhotoStrip frames={cameraFrames} /> : null}
      </Card>
    </div>
  )
}

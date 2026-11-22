import { Link } from 'react-router-dom'
import type { Camera } from '../../data/cameras'
import type { Resource } from '../../data/client'
import type { QualityIndex } from '../../data/quality'
import { intText, usableText } from '../../lib/format'
import { cameraLabel, trustPath } from '../../routes'
import { Track, TrackHeader } from '../../components/charts'
import { CATEGORY_LABELS, lossCounts } from '../../components/quality'
import { Card, CardHeader, PageTitle, UsableValue } from '../../components/ui'

const DOMAIN: [number, number] = [0, 100]
const TICKS = [0, 25, 50, 75, 100]

export function TrustDistrict({ district, cameras, quality, onHoverCamera, hoveredCamera }: { district: string; cameras: Camera[]; quality: Resource<QualityIndex>; onHoverCamera: (id: string | null) => void; hoveredCamera: string | null }) {
  let planned = 0
  let ok = 0
  cameras.forEach((camera) => {
    const stats = quality.data?.byCamera.get(camera.cameraId)
    planned += stats?.planned ?? 0
    ok += stats?.counts.ok ?? 0
  })
  const pooled = planned > 0 ? (ok / planned) * 100 : null
  const sorted = [...cameras].sort((a, b) => a.usablePercentage - b.usablePercentage)
  const lowest = sorted[0]

  return (
    <div className="stack">
      <PageTitle
        title={<span className="thai">{district}</span>}
        sentence={quality.data
          ? `${usableText(pooled)} of ${intText(planned)} planned slots usable across ${cameras.length} camera${cameras.length === 1 ? '' : 's'}; lowest ${cameraLabel(lowest.cameraId)} at ${usableText(lowest.usablePercentage)}.`
          : `${cameras.length} camera${cameras.length === 1 ? '' : 's'}; lowest ${cameraLabel(lowest.cameraId)} at ${usableText(lowest.usablePercentage)}.`}
      />
      <Card>
        <CardHeader title="Cameras in this district" sub="Usable share of each camera's planned slots, lowest first. Main loss = most common reason a slot was lost." />
        <div className="track-list" onMouseLeave={() => onHoverCamera(null)}>
          <TrackHeader label="Camera" domain={DOMAIN} ticks={TICKS} format={(value) => `${value}%`} valueLabel="Usable" />
          {sorted.map((camera) => {
            const stats = quality.data?.byCamera.get(camera.cameraId)
            const mainLoss = stats ? lossCounts(stats.counts)[0] : undefined
            return (
              <Link
                key={camera.cameraId}
                to={trustPath(district, camera.cameraId)}
                className={`track-row track-link${hoveredCamera === camera.cameraId ? ' is-hovered' : ''}`}
                onMouseEnter={() => onHoverCamera(camera.cameraId)}
                onFocus={() => onHoverCamera(camera.cameraId)}
                onBlur={() => onHoverCamera(null)}
              >
                <span className="track-label">
                  <span className="cam-id">{cameraLabel(camera.cameraId)}</span>
                  <span className="thai track-sub" title={camera.nameTh}>{camera.nameTh}</span>
                  {mainLoss ? <span className="track-n">Main loss: {CATEGORY_LABELS[mainLoss.category].toLowerCase()} ({mainLoss.n})</span> : null}
                </span>
                <Track domain={DOMAIN} ticks={TICKS} marks={[{ key: 'usable', value: camera.usablePercentage, className: 'mark-accent' }]} />
                <span className="track-value"><UsableValue percentage={camera.usablePercentage} /></span>
              </Link>
            )
          })}
        </div>
      </Card>
    </div>
  )
}

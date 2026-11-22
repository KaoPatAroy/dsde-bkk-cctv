import type { Camera } from '../../data/cameras'
import type { Resource } from '../../data/client'
import type { QualityIndex } from '../../data/quality'
import { categoryOf } from '../../data/quality'
import { lostStatusCounts } from '../../data/derived'
import { intText, usableText } from '../../lib/format'
import { readinessLevel } from '../../lib/readiness'
import { cameraLabel, trustPath } from '../../routes'
import { KpiStrip, KpiTile, PageHeader, Panel } from '../../components/hub'
import { MiniStack } from '../../components/micro'
import { emptyCounts } from '../../data/quality'
import { CameraTable } from './tables'

function districtStats(cameras: Camera[], quality: QualityIndex | null) {
  let planned = 0
  const counts = emptyCounts()
  cameras.forEach((camera) => {
    const stats = quality?.byCamera.get(camera.cameraId)
    if (!stats) return
    planned += stats.planned
    Object.entries(stats.counts).forEach(([status, n]) => { counts[status as keyof typeof counts] += n })
  })
  return { planned, counts, pooled: planned > 0 ? (counts.ok / planned) * 100 : null }
}

export function TrustDistrictHeader({ district, cameras, quality }: { district: string; cameras: Camera[]; quality: Resource<QualityIndex> }) {
  const { planned, counts, pooled } = districtStats(cameras, quality.data)
  const sorted = [...cameras].sort((a, b) => a.usablePercentage - b.usablePercentage)
  const lowest = sorted[0]
  const lost = lostStatusCounts(counts)
  const under = cameras.filter((camera) => readinessLevel(camera.usablePercentage) === 'low').length
  return (
    <div className="fit-head">
      <PageHeader
        title={<span className="thai">{district}</span>}
        answer={quality.data
          ? `${usableText(pooled)} of ${intText(planned)} planned slots usable across ${cameras.length} camera${cameras.length === 1 ? '' : 's'}.`
          : `${cameras.length} camera${cameras.length === 1 ? '' : 's'}.`}
      />
      <KpiStrip cols={4}>
        <KpiTile label="Usable slots" value={quality.data ? usableText(pooled) : '…'} meta={quality.data ? `${intText(counts.ok)} of ${intText(planned)}` : undefined} tip="Combined over all planned 10-minute slots of this district's cameras." />
        <KpiTile label="Cameras" value={cameras.length} meta={under ? `${under} under 85% usable` : 'none under 85%'} tone={under ? 'bad' : undefined} />
        <KpiTile label="Lowest camera" value={cameraLabel(lowest.cameraId)} meta={`${usableText(lowest.usablePercentage)} usable`} to={trustPath(district, lowest.cameraId)} />
        <KpiTile
          label="Lost slots"
          value={quality.data ? intText(planned - counts.ok) : '…'}
          meta={lost.slice(0, 3).map((item) => `${item.n} ${item.status}`).join(' · ') || undefined}
          spark={lost.length ? <MiniStack height={12} parts={lost.map((item) => ({ key: item.status, value: item.n, className: `cat-${categoryOf(item.status)}` }))} /> : null}
        />
      </KpiStrip>
    </div>
  )
}

export function TrustDistrictPane({ cameras, quality, onHoverCamera, hoveredCamera }: { cameras: Camera[]; quality: Resource<QualityIndex>; onHoverCamera: (id: string | null) => void; hoveredCamera: string | null }) {
  const sorted = [...cameras].sort((a, b) => a.usablePercentage - b.usablePercentage)
  return (
    <Panel className="pane-card" title={`Cameras (${cameras.length})`} sub="Lowest usable first. Click a row to open the camera.">
      <div className="pane-scroll">
        <CameraTable cameras={sorted} quality={quality.data} hovered={hoveredCamera} onHover={onHoverCamera} showDistrict={false} />
      </div>
    </Panel>
  )
}

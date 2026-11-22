import { useMemo, useState } from 'react'
import { Info } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { CameraIndex } from '../../data/cameras'
import type { Resource } from '../../data/client'
import { useFindings } from '../../data/findings'
import type { QualityIndex } from '../../data/quality'
import { intText, usableText } from '../../lib/format'
import { readinessLevel } from '../../lib/readiness'
import { MISSING_NOTE } from '../../lib/wording'
import { trustPath } from '../../routes'
import { Track, TrackHeader } from '../../components/charts'
import { LossList } from '../../components/quality'
import { AbsentBlock, Card, CardHeader, CountUp, LoadingBlock, Note, PageTitle, ReadinessIcon, Stat, UsableValue } from '../../components/ui'

type SortKey = 'usable' | 'name' | 'cameras'
const DOMAIN: [number, number] = [0, 100]
const TICKS = [0, 25, 50, 75, 100]

export interface DistrictRow {
  district: string
  nCameras: number
  planned: number
  usable: number
  usablePercentage: number | null
  cameraRange: [number, number]
}

export function TrustCity({ cameras, quality, onHoverDistrict, hoveredDistrict }: { cameras: CameraIndex; quality: Resource<QualityIndex>; onHoverDistrict: (district: string | null) => void; hoveredDistrict: string | null }) {
  const findings = useFindings()
  const [sort, setSort] = useState<SortKey>('usable')
  const usable = findings.data?.usable ?? null
  // Data-driven: cameras whose health notes report a clock offset.
  const clockCameras = (findings.data?.cameraHealth ?? []).filter((row) => row.reasons.some((reason) => /clock off/i.test(reason))).length
  const levels = useMemo(() => {
    const counts = { high: 0, medium: 0, low: 0 }
    cameras.list.forEach((camera) => { const level = readinessLevel(camera.usablePercentage); if (level) counts[level] += 1 })
    return counts
  }, [cameras])

  const rows: DistrictRow[] = useMemo(() => {
    if (!quality.data) return []
    return [...cameras.byDistrict].map(([district, list]) => {
      let planned = 0
      let ok = 0
      list.forEach((camera) => {
        const stats = quality.data.byCamera.get(camera.cameraId)
        planned += stats?.planned ?? 0
        ok += stats?.counts.ok ?? 0
      })
      const values = list.map((camera) => camera.usablePercentage)
      return {
        district,
        nCameras: list.length,
        planned,
        usable: ok,
        usablePercentage: planned > 0 ? (ok / planned) * 100 : null,
        cameraRange: [Math.min(...values), Math.max(...values)] as [number, number],
      }
    })
  }, [cameras, quality.data])

  const sorted = useMemo(() => [...rows].sort((a, b) => {
    if (sort === 'name') return a.district.localeCompare(b.district, 'th')
    if (sort === 'cameras') return b.nCameras - a.nCameras || a.district.localeCompare(b.district, 'th')
    return (a.usablePercentage ?? -1) - (b.usablePercentage ?? -1)
  }), [rows, sort])

  return (
    <div className="stack">
      <PageTitle
        title="Are the photos usable?"
        sentence={`Share of planned photo slots that gave a usable photo, ${cameras.list.length} cameras. A photo slot is one planned 10-minute snapshot.`}
      />

      <Card>
        <div className="stat-row">
          <Stat label="Usable photo slots, all cameras" value={usable ? <span className="stat-big"><CountUp id="trust-usable" value={usable.usablePercentage} suffix="%" /></span> : 'Not available'} sub={usable ? `${intText(usable.nUsable)} of ${intText(usable.nSlots)} slots` : undefined} />
          <Stat label={<><ReadinessIcon level="high" size={13} /> 95%+ usable</>} value={<span className="num">{levels.high}</span>} sub="cameras" />
          <Stat label={<><ReadinessIcon level="medium" size={13} /> 85–95%</>} value={<span className="num">{levels.medium}</span>} sub="cameras" />
          <Stat label={<><ReadinessIcon level="low" size={13} /> Under 85%</>} value={<span className="num">{levels.low}</span>} sub="cameras · check camera" />
        </div>
        {clockCameras > 0 ? (
          <p className="trust-context note"><Info size={14} aria-hidden="true" /><span>{clockCameras} camera{clockCameras === 1 ? '' : 's'}: camera clock setting differs from the file-name time (the reference); see the camera pages.</span></p>
        ) : null}
      </Card>

      <Card>
        <CardHeader
          title="Usable share by district"
          sub="Dot = usable share combined over all the district's planned photo slots; bar = range of its cameras. n = cameras."
          aside={(
            <div className="segmented" role="group" aria-label="Sort districts">
              {(['usable', 'name', 'cameras'] as SortKey[]).map((key) => (
                <button key={key} type="button" aria-pressed={sort === key} onClick={() => setSort(key)}>
                  {key === 'usable' ? 'Lowest first' : key === 'name' ? 'Name' : 'Most cameras'}
                </button>
              ))}
            </div>
          )}
        />
        {quality.status === 'loading' ? <LoadingBlock height={400} label="Loading slot data…" /> : null}
        {quality.status === 'absent' ? <AbsentBlock what="Slot quality" /> : null}
        {quality.data ? (
          <div className="track-list" onMouseLeave={() => onHoverDistrict(null)}>
            <TrackHeader label="District" domain={DOMAIN} ticks={TICKS} format={(value) => `${value}%`} valueLabel="Usable" />
            {sorted.map((row) => (
              <Link
                key={row.district}
                to={trustPath(row.district)}
                className={`track-row track-link${hoveredDistrict === row.district ? ' is-hovered' : ''}`}
                onMouseEnter={() => onHoverDistrict(row.district)}
                onFocus={() => onHoverDistrict(row.district)}
                onBlur={() => onHoverDistrict(null)}
                aria-label={`${row.district}: ${usableText(row.usablePercentage)} usable, ${row.nCameras} cameras`}
              >
                <span className="track-label">
                  <span className="thai">{row.district}</span>
                  <span className="track-n">n = {row.nCameras}</span>
                </span>
                <Track domain={DOMAIN} ticks={TICKS} marks={row.usablePercentage == null ? [] : [{ key: 'usable', value: row.usablePercentage, range: row.cameraRange, className: 'mark-accent' }]} />
                <span className="track-value"><UsableValue percentage={row.usablePercentage} /></span>
              </Link>
            ))}
          </div>
        ) : null}
      </Card>

      {quality.data ? (
        <Card>
          <CardHeader title="Why photo slots were lost" sub={`All cameras, ${intText(quality.data.planned)} planned photo slots.`} />
          <LossList counts={quality.data.totals} planned={quality.data.planned} />
          <Note>{MISSING_NOTE}</Note>
        </Card>
      ) : null}
    </div>
  )
}

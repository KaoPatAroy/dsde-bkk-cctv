// Compact Trust tables: one 34 px line per row, sticky header, rows open the next level (click or Enter)
// and hover-sync with the map.
import { useNavigate } from 'react-router-dom'
import type { KeyboardEvent } from 'react'
import type { Camera } from '../../data/cameras'
import type { QualityIndex } from '../../data/quality'
import { usableText } from '../../lib/format'
import { cameraLabel, trustPath } from '../../routes'
import { CATEGORY_SHORT, lossCounts } from '../../components/quality'
import { UsableValue } from '../../components/ui'
import { NO_DISTRICT } from '../../data/cameras'

export function MiniTrack({ value, range }: { value: number | null; range?: [number, number] }) {
  return (
    <div className="tbl-mini-track" aria-hidden="true">
      <span className="tmt-base" />
      {range ? <span className="tmt-range" style={{ left: `${range[0]}%`, width: `${Math.max(0.5, range[1] - range[0])}%` }} /> : null}
      {value != null ? <span className="tmt-dot" style={{ left: `${Math.max(0, Math.min(100, value))}%` }} /> : null}
    </div>
  )
}

function rowKeys(open: () => void) {
  return (event: KeyboardEvent<HTMLTableRowElement>) => {
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); open() }
  }
}

export interface DistrictRow {
  district: string
  nCameras: number
  planned: number
  usable: number
  usablePercentage: number | null
  cameraRange: [number, number]
}

export function DistrictTable({ rows, hovered, onHover }: { rows: DistrictRow[]; hovered: string | null; onHover: (district: string | null) => void }) {
  const navigate = useNavigate()
  return (
    <table className="tbl">
      <thead>
        <tr><th scope="col">District</th><th scope="col" className="t-num">Cameras</th><th scope="col" className="t-track">Usable (dot) · camera range (bar), 0–100%</th><th scope="col" className="t-num">Usable</th></tr>
      </thead>
      <tbody onMouseLeave={() => onHover(null)}>
        {rows.map((row) => {
          const open = () => navigate(trustPath(row.district))
          return (
            <tr
              key={row.district}
              tabIndex={0}
              className={hovered === row.district ? 'is-hovered' : ''}
              onClick={open}
              onKeyDown={rowKeys(open)}
              onMouseEnter={() => onHover(row.district)}
              onFocus={() => onHover(row.district)}
              aria-label={`${row.district}: ${usableText(row.usablePercentage)} usable, ${row.nCameras} cameras. Open`}
            >
              <th scope="row" className="thai">{row.district}</th>
              <td className="t-num">{row.nCameras}</td>
              <td className="t-track"><MiniTrack value={row.usablePercentage} range={row.cameraRange} /></td>
              <td className="t-num"><UsableValue percentage={row.usablePercentage} /></td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

export function CameraTable({ cameras, quality, hovered, onHover, showDistrict, day }: { cameras: Camera[]; quality: QualityIndex | null; hovered: string | null; onHover: (id: string | null) => void; showDistrict: boolean; day?: string | null }) {
  const navigate = useNavigate()
  return (
    <table className="tbl">
      <thead>
        <tr>
          <th scope="col">Camera</th>
          <th scope="col" className="t-ellipsis">Name</th>
          {showDistrict ? <th scope="col">District</th> : null}
          <th scope="col" className="t-track">{day ? 'Usable that day' : 'Usable'}, 0–100%</th>
          <th scope="col" className="t-num">{day ? 'Day' : 'Week'}</th>
          <th scope="col">Main loss</th>
        </tr>
      </thead>
      <tbody onMouseLeave={() => onHover(null)}>
        {cameras.map((camera) => {
          const stats = quality?.byCamera.get(camera.cameraId)
          const dayStats = day ? stats?.days.get(day) : undefined
          const counts = day ? dayStats?.counts : stats?.counts
          const value = day ? (dayStats && dayStats.planned ? (dayStats.counts.ok / dayStats.planned) * 100 : null) : camera.usablePercentage
          const mainLoss = counts ? lossCounts(counts)[0] : undefined
          const open = () => navigate(trustPath(camera.district ?? NO_DISTRICT, camera.cameraId, day ?? undefined))
          return (
            <tr
              key={camera.cameraId}
              tabIndex={0}
              className={hovered === camera.cameraId ? 'is-hovered' : ''}
              onClick={open}
              onKeyDown={rowKeys(open)}
              onMouseEnter={() => onHover(camera.cameraId)}
              onFocus={() => onHover(camera.cameraId)}
              aria-label={`${cameraLabel(camera.cameraId)} ${camera.nameTh}: ${usableText(value)} usable. Open`}
            >
              <th scope="row" className="cam-id">{cameraLabel(camera.cameraId)}</th>
              <td className="t-ellipsis thai" title={camera.nameTh}>{camera.nameTh}</td>
              {showDistrict ? <td className="thai t-muted">{camera.district ?? NO_DISTRICT}</td> : null}
              <td className="t-track"><MiniTrack value={value} /></td>
              <td className="t-num"><UsableValue percentage={value} /></td>
              <td className="t-muted">{mainLoss ? `${mainLoss.n} ${CATEGORY_SHORT[mainLoss.category]}` : '—'}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

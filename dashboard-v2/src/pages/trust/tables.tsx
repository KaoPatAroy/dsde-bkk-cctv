// Compact Trust tables: 40 px rows, 34 px sticky header, sortable column headers (aria-sort, URL
// ?sort=&dir=), one "Usable" column (bar + value). Rows open the next level and hover-sync with the map.
import { useNavigate, useSearchParams } from 'react-router-dom'
import type { KeyboardEvent, ReactNode } from 'react'
import { ArrowDown, ArrowUp } from 'lucide-react'
import type { Camera } from '../../data/cameras'
import type { QualityIndex, SlotCategory } from '../../data/quality'
import { hourParam, usableText } from '../../lib/format'
import { windowStats } from '../../data/derived'
import { cameraLabel, trustPath } from '../../routes'
import { CATEGORY_SHORT, lossCounts } from '../../components/quality'
import { UsableValue } from '../../components/ui'
import { NO_DISTRICT } from '../../data/cameras'

export type SortDir = 'asc' | 'desc'

/** Table sort in the URL. Unknown keys fall back to the default. */
export function useTableSort<K extends string>(keys: readonly K[], fallback: K, fallbackDir: SortDir = 'asc') {
  const [params, setParams] = useSearchParams()
  const raw = params.get('sort')
  const key = (keys as readonly string[]).includes(raw ?? '') ? (raw as K) : fallback
  const dir: SortDir = params.get('dir') === 'desc' ? 'desc' : params.get('dir') === 'asc' ? 'asc' : (key === fallback ? fallbackDir : 'asc')
  const onSort = (next: K) => {
    const p = new URLSearchParams(params)
    const nextDir: SortDir = next === key ? (dir === 'asc' ? 'desc' : 'asc') : 'asc'
    p.set('sort', next)
    p.set('dir', nextDir)
    setParams(p, { replace: true })
  }
  return { key, dir, onSort }
}

function SortTh<K extends string>({ id, label, sort, className = '' }: { id: K; label: ReactNode; sort: { key: K; dir: SortDir; onSort: (key: K) => void }; className?: string }) {
  const active = sort.key === id
  return (
    <th scope="col" className={className} aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" className={`sort-btn${active ? ' is-active' : ''}`} onClick={() => sort.onSort(id)}>
        {label}
        {active ? (sort.dir === 'asc' ? <ArrowUp size={12} aria-hidden="true" /> : <ArrowDown size={12} aria-hidden="true" />) : null}
      </button>
    </th>
  )
}

export function MiniTrack({ value, range }: { value: number | null; range?: [number, number] }) {
  return (
    <div className="tbl-mini-track" aria-hidden="true">
      <span className="tmt-base" />
      {range ? <span className="tmt-range" style={{ left: `${range[0]}%`, width: `${Math.max(0.5, range[1] - range[0])}%` }} /> : null}
      {value != null ? <span className="tmt-dot" style={{ left: `${Math.max(0, Math.min(100, value))}%` }} /> : null}
    </div>
  )
}

function UsableCell({ value, range, slots }: { value: number | null; range?: [number, number]; slots?: string | null }) {
  return (
    <div className="usable-cell">
      <MiniTrack value={value} range={range} />
      {slots ? <span className="num usable-slots">{slots}</span> : <UsableValue percentage={value} />}
    </div>
  )
}

/** Main loss with the same swatch as the slot strip and heatmap, so the type reads at a glance. */
function LossPill({ category, n }: { category: SlotCategory; n: number }) {
  return (
    <span className="loss-pill">
      <span className={`cat-swatch cat-${category}`} aria-hidden="true" />
      <span className="num">{n}</span> {CATEGORY_SHORT[category]}
    </span>
  )
}

function rowKeys(open: () => void) {
  return (event: KeyboardEvent<HTMLTableRowElement>) => {
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); open() }
  }
}

function compare(a: number | string | null, b: number | string | null, dir: SortDir) {
  const sign = dir === 'asc' ? 1 : -1
  if (a == null && b == null) return 0
  if (a == null) return 1
  if (b == null) return -1
  if (typeof a === 'string' && typeof b === 'string') return a.localeCompare(b, 'th', { numeric: true }) * sign
  return ((a as number) - (b as number)) * sign
}

export interface DistrictRow {
  district: string
  nCameras: number
  planned: number
  usable: number
  usablePercentage: number | null
  cameraRange: [number, number]
}

export const DISTRICT_SORTS = ['usable', 'name', 'cameras'] as const
export type DistrictSort = (typeof DISTRICT_SORTS)[number]

export function DistrictTable({ rows, hovered, onHover }: { rows: DistrictRow[]; hovered: string | null; onHover: (district: string | null) => void }) {
  const navigate = useNavigate()
  const sort = useTableSort<DistrictSort>(DISTRICT_SORTS, 'usable')
  const sorted = [...rows].sort((a, b) => {
    if (sort.key === 'name') return compare(a.district, b.district, sort.dir)
    if (sort.key === 'cameras') return compare(a.nCameras, b.nCameras, sort.dir)
    return compare(a.usablePercentage, b.usablePercentage, sort.dir)
  })
  return (
    <table className="tbl">
      <thead>
        <tr>
          <SortTh id="name" label="District" sort={sort} />
          <SortTh id="cameras" label="Cameras" sort={sort} className="t-num" />
          <SortTh id="usable" label="Usable (dot), lowest to highest camera (bar)" sort={sort} className="t-usable" />
        </tr>
      </thead>
      <tbody onMouseLeave={() => onHover(null)}>
        {sorted.map((row) => {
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
              <td className="t-usable"><UsableCell value={row.usablePercentage} range={row.cameraRange} /></td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

export const CAMERA_SORTS = ['usable', 'camera', 'name', 'district', 'loss'] as const
export type CameraSort = (typeof CAMERA_SORTS)[number]

export function CameraTable({ cameras, quality, hovered, onHover, showDistrict, day, hour, hourEnd }: { cameras: Camera[]; quality: QualityIndex | null; hovered: string | null; onHover: (id: string | null) => void; showDistrict: boolean; day?: string | null; hour?: number | null; hourEnd?: number | null }) {
  const navigate = useNavigate()
  const sort = useTableSort<CameraSort>(CAMERA_SORTS, 'usable')
  const rows = cameras.map((camera) => {
    const win = windowStats(quality?.byCamera.get(camera.cameraId), day, hour, hourEnd)
    const value = day ? win?.pct ?? null : camera.usablePercentage
    const mainLoss = win ? lossCounts(win.counts)[0] : undefined
    return { camera, value, mainLoss, slots: day && hour != null && win ? `${win.ok} of ${win.planned}` : null }
  }).sort((a, b) => {
    if (sort.key === 'camera') return compare(Number(a.camera.cameraId), Number(b.camera.cameraId), sort.dir)
    if (sort.key === 'name') return compare(a.camera.nameTh, b.camera.nameTh, sort.dir)
    if (sort.key === 'district') return compare(a.camera.district, b.camera.district, sort.dir)
    if (sort.key === 'loss') return compare(a.mainLoss?.n ?? null, b.mainLoss?.n ?? null, sort.dir)
    return compare(a.value, b.value, sort.dir)
  })
  return (
    <table className="tbl">
      <thead>
        <tr>
          <SortTh id="camera" label="Camera" sort={sort} />
          <SortTh id="name" label="Name" sort={sort} className="t-ellipsis" />
          {showDistrict ? <SortTh id="district" label="District" sort={sort} className="col-district" /> : null}
          <SortTh id="usable" label={hour != null ? (hourEnd != null && hourEnd !== hour ? 'Usable those hours' : 'Usable that hour') : day ? 'Usable that day' : 'Usable'} sort={sort} className="t-usable" />
          <SortTh id="loss" label="Main loss" sort={sort} />
        </tr>
      </thead>
      <tbody onMouseLeave={() => onHover(null)}>
        {rows.map(({ camera, value, mainLoss, slots }) => {
          const open = () => navigate(trustPath(camera.district ?? NO_DISTRICT, camera.cameraId, day ?? undefined) + (day && hour != null ? `?hour=${hourParam(hour, hourEnd)}` : ''))
          return (
            <tr
              key={camera.cameraId}
              tabIndex={0}
              className={hovered === camera.cameraId ? 'is-hovered' : ''}
              onClick={open}
              onKeyDown={rowKeys(open)}
              onMouseEnter={() => onHover(camera.cameraId)}
              onFocus={() => onHover(camera.cameraId)}
              aria-label={`${cameraLabel(camera.cameraId)} ${camera.nameTh}: ${usableText(value)} usable${slots ? ` (${slots} slots)` : ''}. Open`}
            >
              <th scope="row" className="cam-id">{cameraLabel(camera.cameraId)}</th>
              <td className="t-ellipsis thai" title={camera.nameTh}>{camera.nameTh}</td>
              {showDistrict ? <td className="thai t-muted col-district">{camera.district ?? NO_DISTRICT}</td> : null}
              <td className="t-usable" title={slots ? `${slots} slots usable` : undefined}><UsableCell value={value} slots={slots ? `${slots} slots` : null} /></td>
              <td className="t-muted">{mainLoss ? <LossPill category={mainLoss.category} n={mainLoss.n} /> : '—'}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

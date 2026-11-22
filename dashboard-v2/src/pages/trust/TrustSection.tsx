// Trust drill: City → District → Camera → Day. One persistent map on the right; the left pane slides
// on drill in/out. URL: /trust/:district/:cameraId/:date.
import { useEffect, useMemo, useState } from 'react'
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { useAppData } from '../../AppData'
import { NO_DISTRICT, normaliseCameraQuery } from '../../data/cameras'
import { useQuality } from '../../data/quality'
import { readinessLevel, READINESS_LABELS } from '../../lib/readiness'
import { usableText } from '../../lib/format'
import { cameraLabel, pathParts, trustPath } from '../../routes'
import { DrillTransition } from '../../components/DrillTransition'
import { MapView, type MapPoint } from '../../components/MapView'
import { LoadingBlock, ReadinessLegend } from '../../components/ui'
import { TrustCityHeader, TrustCityPane } from './TrustCity'
import { TrustDistrictHeader, TrustDistrictPane } from './TrustDistrict'
import { TrustCameraHeader, TrustCameraPane } from './TrustCamera'
import { TrustDayHeader, TrustDayPane } from './TrustDay'
import { Panel } from '../../components/hub'
import { NotFoundPage } from '../NotFoundPage'

export function TrustSection() {
  const location = useLocation()
  const navigate = useNavigate()
  const { cameras, camerasStatus } = useAppData()
  const quality = useQuality()
  const [hoveredCamera, setHoveredCamera] = useState<string | null>(null)
  const [hoveredDistrict, setHoveredDistrict] = useState<string | null>(null)
  const [searchParams] = useSearchParams()
  const levelParam = searchParams.get('level')
  const levelFilter = levelParam === 'low' || levelParam === 'medium' || levelParam === 'high' ? levelParam : null

  // A drill step unmounts the hovered row without a mouseleave: clear hover and start at the top.
  useEffect(() => {
    setHoveredCamera(null)
    setHoveredDistrict(null)
    window.scrollTo({ top: 0 })
  }, [location.pathname])

  const parts = pathParts(location.pathname).slice(1)
  const [district, rawCameraId, date] = parts
  // Accept "CAM-150" / "0150" in the URL; the canonical form is the bare number.
  const cameraId = rawCameraId ? normaliseCameraQuery(rawCameraId) ?? rawCameraId : undefined
  const camera = cameraId ? cameras?.byId.get(cameraId) ?? null : null
  const districtCameras = district ? cameras?.byDistrict.get(district) ?? null : null

  const points: MapPoint[] = useMemo(() => (cameras?.list ?? []).map((item) => {
    const level = readinessLevel(item.usablePercentage)
    const dimmed = (hoveredDistrict != null && (item.district ?? NO_DISTRICT) !== hoveredDistrict) || (levelFilter != null && level !== levelFilter)
    return {
      id: item.cameraId,
      latitude: item.latitude,
      longitude: item.longitude,
      tone: dimmed ? 'muted' : level ?? 'neutral',
      label: `${cameraLabel(item.cameraId)} · ${item.nameTh} · ${usableText(item.usablePercentage)} usable${level ? ` (${READINESS_LABELS[level]})` : ''}`,
    }
  }), [cameras, hoveredDistrict, levelFilter])

  if (camerasStatus === 'loading') return <LoadingBlock height={480} />
  if (!cameras) return <NotFoundPage message="Camera list not available." />

  // Unknown district / camera → friendly not found; camera under the wrong district → canonical URL.
  if (cameraId && !camera) return <NotFoundPage message={`${cameraLabel(cameraId)} is not in this data (${cameras.list.length} cameras).`} />
  if (camera && ((camera.district ?? NO_DISTRICT) !== district || rawCameraId !== camera.cameraId)) return <Navigate to={trustPath(camera.district ?? NO_DISTRICT, camera.cameraId, date)} replace />
  if (district && !districtCameras) return <NotFoundPage message={`No district “${district}” in this data.`} />
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return <NotFoundPage message={`“${date}” is not a date in this data.`} />

  const depth = parts.length
  const focusIds = camera ? [camera.cameraId] : districtCameras ? districtCameras.map((item) => item.cameraId) : []

  let header
  let pane
  if (camera && date) {
    header = <TrustDayHeader camera={camera} date={date} quality={quality} />
    pane = <TrustDayPane camera={camera} date={date} quality={quality} />
  } else if (camera) {
    header = <TrustCameraHeader camera={camera} quality={quality} />
    pane = <TrustCameraPane camera={camera} quality={quality} />
  } else if (district && districtCameras) {
    header = <TrustDistrictHeader district={district} cameras={districtCameras} quality={quality} />
    pane = <TrustDistrictPane cameras={districtCameras} quality={quality} onHoverCamera={setHoveredCamera} hoveredCamera={hoveredCamera} />
  } else {
    header = <TrustCityHeader cameras={cameras} quality={quality} />
    pane = <TrustCityPane cameras={cameras} quality={quality} onHoverDistrict={setHoveredDistrict} hoveredDistrict={hoveredDistrict} onHoverCamera={setHoveredCamera} hoveredCamera={hoveredCamera} />
  }

  // Viewport-fit at >= 1024 px: header + KPI strip, then a split pane filling the rest of the height. The
  // list scrolls inside its own card; the map card keeps the full remaining height. Day level is full width.
  return (
    <div className="fit-page">
      <DrillTransition routeKey={location.pathname} depth={depth}>{header}</DrillTransition>
      <div className={`fit-split${date ? ' is-wide' : ''}`}>
        <div className="fit-left">
          <DrillTransition routeKey={location.pathname} depth={depth}>{pane}</DrillTransition>
        </div>
        <aside className="fit-right" aria-label="Camera map">
          <Panel className="fit-map pane-card" title="Map" sub={camera ? cameraLabel(camera.cameraId) : district ?? `All ${cameras.list.length} cameras`} tools={<ReadinessLegend compact />}>
            <MapView
              points={points}
              focusIds={focusIds}
              selectedId={camera?.cameraId ?? null}
              hoveredId={hoveredCamera}
              onHover={setHoveredCamera}
              onSelect={(id) => navigate(trustPath(cameras.byId.get(id)?.district ?? NO_DISTRICT, id))}
              ariaLabel="Map of study cameras coloured by usable-photo level"
              height="100%"
            />
          </Panel>
        </aside>
      </div>
    </div>
  )
}

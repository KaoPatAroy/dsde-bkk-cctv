// Trust drill: City → District → Camera → Day. One persistent map on the right; the left pane slides
// on drill in/out. URL: /trust/:district/:cameraId/:date.
import { useEffect, useMemo, useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useAppData } from '../../AppData'
import { NO_DISTRICT, normaliseCameraQuery } from '../../data/cameras'
import { useQuality } from '../../data/quality'
import { readinessLevel, READINESS_LABELS } from '../../lib/readiness'
import { usableText } from '../../lib/format'
import { cameraLabel, pathParts, trustPath } from '../../routes'
import { DrillTransition } from '../../components/DrillTransition'
import { MapView, type MapPoint } from '../../components/MapView'
import { LoadingBlock, ReadinessLegend } from '../../components/ui'
import { TrustCity } from './TrustCity'
import { TrustDistrict } from './TrustDistrict'
import { TrustCamera } from './TrustCamera'
import { TrustDay } from './TrustDay'
import { NotFoundPage } from '../NotFoundPage'

export function TrustSection() {
  const location = useLocation()
  const navigate = useNavigate()
  const { cameras, camerasStatus } = useAppData()
  const quality = useQuality()
  const [hoveredCamera, setHoveredCamera] = useState<string | null>(null)
  const [hoveredDistrict, setHoveredDistrict] = useState<string | null>(null)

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
    const dimmed = hoveredDistrict != null && (item.district ?? NO_DISTRICT) !== hoveredDistrict
    return {
      id: item.cameraId,
      latitude: item.latitude,
      longitude: item.longitude,
      tone: dimmed ? 'muted' : level ?? 'neutral',
      label: `${cameraLabel(item.cameraId)} · ${item.nameTh} · ${usableText(item.usablePercentage)} usable${level ? ` (${READINESS_LABELS[level]})` : ''}`,
    }
  }), [cameras, hoveredDistrict])

  if (camerasStatus === 'loading') return <LoadingBlock height={480} />
  if (!cameras) return <NotFoundPage message="Camera list not available." />

  // Unknown district / camera → friendly not found; camera under the wrong district → canonical URL.
  if (cameraId && !camera) return <NotFoundPage message={`${cameraLabel(cameraId)} is not in this data (100 cameras).`} />
  if (camera && ((camera.district ?? NO_DISTRICT) !== district || rawCameraId !== camera.cameraId)) return <Navigate to={trustPath(camera.district ?? NO_DISTRICT, camera.cameraId, date)} replace />
  if (district && !districtCameras) return <NotFoundPage message={`No district “${district}” in this data.`} />
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return <NotFoundPage message={`“${date}” is not a date in this data.`} />

  const depth = parts.length
  const focusIds = camera ? [camera.cameraId] : districtCameras ? districtCameras.map((item) => item.cameraId) : []

  let pane
  if (camera && date) pane = <TrustDay camera={camera} date={date} quality={quality} />
  else if (camera) pane = <TrustCamera camera={camera} quality={quality} />
  else if (district && districtCameras) pane = <TrustDistrict district={district} cameras={districtCameras} quality={quality} onHoverCamera={setHoveredCamera} hoveredCamera={hoveredCamera} />
  else pane = <TrustCity cameras={cameras} quality={quality} onHoverDistrict={setHoveredDistrict} hoveredDistrict={hoveredDistrict} />

  return (
    <div className="split">
      <div className="split-main">
        <DrillTransition routeKey={location.pathname} depth={depth}>{pane}</DrillTransition>
      </div>
      <aside className="split-side" aria-label="Camera map">
        <div className="sticky-side">
          <MapView
            points={points}
            focusIds={focusIds}
            selectedId={camera?.cameraId ?? null}
            hoveredId={hoveredCamera}
            onHover={setHoveredCamera}
            onSelect={(id) => navigate(trustPath(cameras.byId.get(id)?.district ?? NO_DISTRICT, id))}
            ariaLabel="Map of study cameras coloured by usable-photo level"
            height="calc(100vh - 210px)"
          />
          <ReadinessLegend />
        </div>
      </aside>
    </div>
  )
}

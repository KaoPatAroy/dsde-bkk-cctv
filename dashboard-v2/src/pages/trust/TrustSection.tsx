// Trust drill: City → District → Camera → Day. One persistent map on the right; the left pane slides
// on drill in/out. URL: /trust/:district/:cameraId/:date.
import { useEffect, useMemo, useState } from 'react'
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { useAppData } from '../../AppData'
import { NO_DISTRICT, normaliseCameraQuery, trafficText } from '../../data/cameras'
import { NO_ARROW_TEXT, useCameraDirections } from '../../data/directions'
import { useQuality } from '../../data/quality'
import { readinessLevel, READINESS_LABELS } from '../../lib/readiness'
import { hourParam, usableText, windowText } from '../../lib/format'
import { windowStats } from '../../data/derived'
import { cameraLabel, pathParts, trustPath } from '../../routes'
import { DrillTransition } from '../../components/DrillTransition'
import { MapView, type MapArea, type MapPoint } from '../../components/MapView'
import { useDistrictShapes } from '../../data/districts'
import { LoadingBlock, ReadinessLegend } from '../../components/ui'
import { readWindow, TrustCityHeader, TrustCityPane } from './TrustCity'
import { TrustDistrictHeader, TrustDistrictPane } from './TrustDistrict'
import { TrustCameraHeader, TrustCameraPane } from './TrustCamera'
import { TrustDayHeader, TrustDayPane } from './TrustDay'
import { Panel } from '../../components/hub'
import { NotFoundPage } from '../NotFoundPage'

/** Short level names for the map sub ("4 of 100 cameras · under 85%"). */
const LEVEL_SHORT: Record<'high' | 'medium' | 'low', string> = { high: '95%+ usable', medium: '85–95% usable', low: 'under 85%' }

/** Map key in hour view (see the points note): same dot colours, slot words instead of percentages. */
function HourLegend() {
  return (
    <ul className="legend legend-compact" aria-label="Slots usable in this hour">
      <li><span className="legend-dot level-bg-high" aria-hidden="true" />All usable</li>
      <li><span className="legend-dot level-bg-medium" aria-hidden="true" />Some lost</li>
      <li><span className="legend-dot level-bg-low" aria-hidden="true" />None usable</li>
    </ul>
  )
}

export function TrustSection() {
  const location = useLocation()
  const navigate = useNavigate()
  const { cameras, camerasStatus } = useAppData()
  const quality = useQuality()
  const shapes = useDistrictShapes()
  const directions = useCameraDirections()
  const [hoveredCamera, setHoveredCamera] = useState<string | null>(null)
  const [hoveredDistrict, setHoveredDistrict] = useState<string | null>(null)
  const [searchParams] = useSearchParams()
  const levelParam = searchParams.get('level')
  const levelFilter = levelParam === 'low' || levelParam === 'medium' || levelParam === 'high' ? levelParam : null
  const parts0 = pathParts(location.pathname).slice(1)
  // City level with ?day= (and ?hour=): the map colours each camera by that window, like the list.
  const slotWindow = parts0.length === 0 ? readWindow(searchParams) : { day: null, hour: null, hourEnd: null }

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
    const weekLevel = readinessLevel(item.usablePercentage)
    const stats = slotWindow.day ? windowStats(quality.data?.byCamera.get(item.cameraId), slotWindow.day, slotWindow.hour, slotWindow.hourEnd) : null
    const value = slotWindow.day ? stats?.pct ?? null : item.usablePercentage
    // One hour holds only 6 slots, so the 95/85 levels would turn one lost slot into "under 85%":
    // in hour view the dot says all usable / some lost / none usable instead.
    const hourView = slotWindow.hour != null
    const level = hourView ? (stats?.planned ? (stats.ok === stats.planned ? 'high' : stats.ok === 0 ? 'low' : 'medium') : null) : readinessLevel(value)
    const dimmed = (hoveredDistrict != null && (item.district ?? NO_DISTRICT) !== hoveredDistrict) || (levelFilter != null && weekLevel !== levelFilter)
    const scope = slotWindow.day ? ` on ${windowText(slotWindow.day, slotWindow.hour, slotWindow.hourEnd)}${stats && slotWindow.hour != null ? ` (${stats.ok} of ${stats.planned} slots)` : ''}` : ''
    return {
      id: item.cameraId,
      latitude: item.latitude,
      longitude: item.longitude,
      tone: dimmed ? 'muted' : level ?? 'neutral',
      bearing: directions?.get(item.cameraId)?.bearing ?? undefined,
      card: {
        id: cameraLabel(item.cameraId),
        name: item.nameTh,
        status: {
          value: hourView && stats ? `${stats.ok} of ${stats.planned} slots usable` : `${usableText(value)} usable`,
          detail: level && !hourView ? `in the ${READINESS_LABELS[level].replace(' usable', '')} group` : undefined,
          tone: level ?? 'neutral',
        },
        scope: slotWindow.day ? `On ${windowText(slotWindow.day, slotWindow.hour, slotWindow.hourEnd)}` : 'Whole data week',
        traffic: trafficText(item) ?? undefined,
        arrow: (() => {
          const direction = directions?.get(item.cameraId)
          if (!direction) return undefined
          return direction.bearing != null
            ? { on: true, text: 'Arrow: approx. traffic direction, not the lens view' }
            : { on: false, text: `No arrow: ${NO_ARROW_TEXT[direction.reason ?? 'not_on_osm']}` }
        })(),
      },
      label: `${cameraLabel(item.cameraId)} · ${item.nameTh} · ${usableText(value)} usable${scope}${level && !hourView ? ` (${READINESS_LABELS[level]})` : ''}${trafficText(item) ? ` · Traffic: ${trafficText(item)}` : ''}`,
    }
  }), [cameras, hoveredDistrict, levelFilter, slotWindow.day, slotWindow.hour, slotWindow.hourEnd, quality.data, directions])

  // District outline: the row under the pointer at city level; the open district below it.
  const areas: MapArea[] = useMemo(() => {
    const shape = shapes?.get(district ?? hoveredDistrict ?? '')
    return shape ? [{ shape, kind: district ? 'current' : 'hover' }] : []
  }, [shapes, district, hoveredDistrict])

  if (camerasStatus === 'loading') return <LoadingBlock height={480} />
  if (!cameras) return <NotFoundPage message="Camera list not available." />

  // Unknown district / camera → friendly not found; camera under the wrong district → canonical URL.
  if (cameraId && !camera) return <NotFoundPage message={`${cameraLabel(cameraId)} is not in this data (${cameras.list.length} cameras).`} />
  if (camera && ((camera.district ?? NO_DISTRICT) !== district || rawCameraId !== camera.cameraId)) return <Navigate to={trustPath(camera.district ?? NO_DISTRICT, camera.cameraId, date) + location.search} replace />
  if (district && !districtCameras) return <NotFoundPage message={`No district “${district}” in this data.`} />
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return <NotFoundPage message={`“${date}” is not a date in this data.`} />

  const depth = parts.length
  // City map sub: what the list next to it shows (level filter and/or day window), out of all cameras.
  const shownCount = levelFilter ? cameras.list.filter((item) => readinessLevel(item.usablePercentage) === levelFilter).length : cameras.list.length
  const citySub = [
    levelFilter ? `${shownCount} of ${cameras.list.length} cameras · ${LEVEL_SHORT[levelFilter]}${slotWindow.day ? ' over the week' : ''}` : slotWindow.day ? `${cameras.list.length} cameras` : `All ${cameras.list.length} cameras`,
    slotWindow.day ? windowText(slotWindow.day, slotWindow.hour, slotWindow.hourEnd) : null,
  ].filter(Boolean).join(' · ')
  const focusIds = camera ? [camera.cameraId] : districtCameras ? districtCameras.map((item) => item.cameraId) : []

  let header
  let pane
  if (camera && date) {
    const dayHours = readWindow(new URLSearchParams({ day: date, hour: searchParams.get('hour') ?? '' }))
    header = <TrustDayHeader camera={camera} date={date} quality={quality} hour={dayHours.hour} hourEnd={dayHours.hourEnd} />
    pane = <TrustDayPane camera={camera} date={date} quality={quality} hour={dayHours.hour} hourEnd={dayHours.hourEnd} />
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
          <Panel className="fit-map pane-card" title="Map" sub={camera ? cameraLabel(camera.cameraId) : district ?? citySub} tools={slotWindow.hour != null ? <HourLegend /> : <ReadinessLegend compact />}>
            <MapView
              points={points}
              focusIds={focusIds}
              areas={areas}
              arrowsDefault={depth > 0}
              arrowNote={camera && directions?.get(camera.cameraId)?.bearing == null && directions?.get(camera.cameraId)?.reason
                ? `${cameraLabel(camera.cameraId)}: no arrow, ${NO_ARROW_TEXT[directions.get(camera.cameraId)!.reason!]}`
                : undefined}
              selectedId={camera?.cameraId ?? null}
              hoveredId={hoveredCamera}
              onHover={setHoveredCamera}
              onSelect={(id) => navigate(trustPath(cameras.byId.get(id)?.district ?? NO_DISTRICT, id, slotWindow.day ?? undefined) + (slotWindow.day && slotWindow.hour != null ? `?hour=${hourParam(slotWindow.hour, slotWindow.hourEnd)}` : ''))}
              ariaLabel="Map of study cameras coloured by usable-photo level"
              height="100%"
            />
          </Panel>
        </aside>
      </div>
    </div>
  )
}

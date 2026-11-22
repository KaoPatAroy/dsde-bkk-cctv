// Light basemap (OpenFreeMap positron, no API key) with camera dots. Falls back to a plain background
// with dots when the style cannot be loaded. Selection flies to the point; focus changes fit the bounds.
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AttributionControl,
  LngLatBounds,
  Map as MaplibreMap,
  NavigationControl,
  Popup,
  setWorkerUrl,
  type ErrorEvent,
  type ExpressionSpecification,
  type GeoJSONSource,
  type MapLayerMouseEvent,
  type StyleSpecification,
} from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import type { Feature, FeatureCollection, MultiPolygon, Point, Polygon } from 'geojson'
import { useReducedMotion } from 'motion/react'

setWorkerUrl(workerUrl)

export type MapTone = 'high' | 'medium' | 'low' | 'neutral' | 'accent' | 'muted'

export interface MapPoint {
  id: string
  latitude: number
  longitude: number
  tone: MapTone
  /** Plain text for the hover label (includes the status text, so colour is never the only cue). */
  label: string
}

/** Map tones read the :root tokens (MapLibre needs concrete colours). Medium is neutral grey, never amber. */
const TONE_TOKENS: Record<MapTone, string> = {
  high: '--ok',
  medium: '--neutral',
  low: '--bad',
  neutral: '--slate-600',
  accent: '--accent',
  muted: '--text-4',
}

function token(name: string): string {
  if (typeof document === 'undefined') return '#6b7280'
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#6b7280'
}

export const TONE_COLORS: Record<MapTone, string> = new Proxy({} as Record<MapTone, string>, {
  get: (_target, key: string) => token(TONE_TOKENS[key as MapTone] ?? '--neutral'),
  ownKeys: () => Object.keys(TONE_TOKENS),
  getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),
})

const STYLE_URL = 'https://tiles.openfreemap.org/styles/positron'
const ATTRIBUTION = '<a href="https://openfreemap.org" target="_blank" rel="noreferrer">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/" target="_blank" rel="noreferrer">OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>'
const BANGKOK: [number, number] = [100.54, 13.76]

let stylePromise: Promise<StyleSpecification> | null = null
function loadStyle(): Promise<StyleSpecification> {
  if (!stylePromise) {
    const controller = new AbortController()
    const timer = window.setTimeout(() => controller.abort(), 15000)
    stylePromise = fetch(STYLE_URL, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error(`style ${response.status}`)
        return response.json() as Promise<StyleSpecification>
      })
      .finally(() => window.clearTimeout(timer))
      .catch((error: unknown) => {
        stylePromise = null
        throw error
      })
  }
  return stylePromise
}

interface MapViewProps {
  points: MapPoint[]
  selectedId?: string | null
  hoveredId?: string | null
  /** Ids to frame; the map fits these whenever the set changes. Empty = all points. */
  focusIds?: string[]
  onSelect?: (id: string) => void
  onHover?: (id: string | null) => void
  /** Highest zoom a selection flies to (e.g. district markers stay at district level). */
  maxSelectZoom?: number
  /** Outlines drawn under the dots: 'hover' = the row under the pointer (strong), 'current' = the open district (light). */
  areas?: MapArea[]
  ariaLabel: string
  height?: number | string
}

export interface MapArea {
  shape: Feature<Polygon | MultiPolygon>
  kind: 'hover' | 'current'
}

function areasGeoJson(areas: MapArea[] | undefined): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: (areas ?? []).map((area) => ({ ...area.shape, properties: { kind: area.kind } })),
  }
}

function toGeoJson(points: MapPoint[]): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: points.map((point, index) => ({
      type: 'Feature',
      id: index,
      properties: { pid: point.id, tone: point.tone, label: point.label },
      geometry: { type: 'Point', coordinates: [point.longitude, point.latitude] },
    })),
  }
}

export function MapView(props: MapViewProps) {
  const [mode, setMode] = useState<'loading' | 'map' | 'fallback'>('loading')
  const [style, setStyle] = useState<StyleSpecification | null>(null)
  // The plain dots show from the first frame and fade out once the real map has rendered once.
  const [ready, setReady] = useState(false)
  // Once the style has loaded the map is healthy: drop the 'Loading map…' label, keep the dots until tiles render.
  const [styleReady, setStyleReady] = useState(false)

  useEffect(() => {
    let cancelled = false
    loadStyle()
      .then((loaded) => { if (!cancelled) { setStyle(loaded); setMode('map') } })
      .catch(() => { if (!cancelled) setMode('fallback') })
    return () => { cancelled = true }
  }, [])

  return (
    <div className="map-frame" style={{ height: props.height ?? 420 }} role="region" aria-label={props.ariaLabel}>
      {mode === 'map' && style ? <MaplibreCanvas {...props} style={style} onFail={() => setMode('fallback')} onReady={() => setReady(true)} onStyleReady={() => setStyleReady(true)} /> : null}
      {mode === 'fallback' ? <FallbackDots {...props} note="Basemap unavailable: dots show positions only, without streets or place names." /> : null}
      {mode !== 'fallback' ? (
        <div className={`map-dots-overlay${ready ? ' is-ready' : ''}`} aria-hidden={ready}>
          <FallbackDots {...props} note={styleReady || ready ? '' : 'Loading map…'} />
        </div>
      ) : null}
    </div>
  )
}

function MaplibreCanvas({ points, selectedId, hoveredId, focusIds, onSelect, onHover, maxSelectZoom, areas, style, onFail, onReady, onStyleReady }: MapViewProps & { style: StyleSpecification; onFail: () => void; onReady: () => void; onStyleReady: () => void }) {
  const container = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MaplibreMap | null>(null)
  const [loaded, setLoaded] = useState(false)
  const reduce = useReducedMotion()
  const callbacks = useRef({ onSelect, onHover, onReady, onStyleReady })
  callbacks.current = { onSelect, onHover, onReady, onStyleReady }
  const indexById = useMemo(() => new Map(points.map((point, index) => [point.id, index])), [points])
  const indexRef = useRef(indexById)
  indexRef.current = indexById

  useEffect(() => {
    if (!container.current) return
    let map: MaplibreMap
    try {
      map = new MaplibreMap({
        container: container.current,
        // Each map gets its own copy: MapLibre may mutate the style object it is given.
        style: structuredClone(style),
        center: BANGKOK,
        zoom: 10.5,
        attributionControl: false,
        cooperativeGestures: false,
        dragRotate: false,
        pitchWithRotate: false,
      })
    } catch (error) {
      // No WebGL (or too many live contexts): plain dots instead of an empty frame.
      console.warn('Map could not start, using plain background', error)
      onFail()
      return
    }
    // The positron style carries its own attribution; add ours only if it ever stops doing so.
    const styleHasAttribution = Object.values(style.sources ?? {}).some((source) => 'attribution' in source || ('url' in source && String(source.url).includes('openfreemap')))
    map.addControl(new AttributionControl({ compact: false, customAttribution: styleHasAttribution ? undefined : ATTRIBUTION }), 'bottom-right')
    map.addControl(new NavigationControl({ showCompass: false }), 'top-right')
    map.touchZoomRotate.disableRotation()
    mapRef.current = map
    let didLoad = false
    let tileLoaded = false
    let tileErrors = 0
    let failed = false
    const fail = (reason: string, detail?: unknown) => {
      if (failed) return
      failed = true
      console.warn(`Map unavailable (${reason}); showing mapped points only`, detail ?? '')
      onFail()
    }
    const popup = new Popup({ closeButton: false, closeOnClick: false, offset: 10, className: 'map-popup' })

    // Keep the canvas sized to its box (sticky side panels, layout shifts, window resizes).
    const resizeObserver = new ResizeObserver(() => map.resize())
    resizeObserver.observe(container.current)

    // Slow tiles with a healthy style never trigger the fallback. Only a style that has not loaded after
    // 15 s of the page being visible does (time while hidden is not counted).
    let visibleWait = 0
    let lastTick = performance.now()
    const watchdog = window.setInterval(() => {
      const now = performance.now()
      if (document.visibilityState === 'visible') visibleWait += now - lastTick
      lastTick = now
      if (didLoad) window.clearInterval(watchdog)
      else if (visibleWait >= 15000) fail('style not loaded after 15 s')
    }, 500)
    const onVisibility = () => { lastTick = performance.now() }
    document.addEventListener('visibilitychange', onVisibility)

    // A lost WebGL context leaves a blank canvas without an error event.
    map.on('webglcontextlost', () => fail('WebGL context lost'))

    map.on('data', (event) => {
      if (event.dataType === 'source' && 'tile' in event && event.tile) tileLoaded = true
    })
    map.once('idle', () => { tileLoaded = true })

    map.on('error', (event: ErrorEvent) => {
      // Error events only: a failed style, or tiles that keep failing before any has arrived.
      tileErrors += 1
      if (!didLoad && !map.isStyleLoaded()) fail('style error', event.error?.message)
      else if (!tileLoaded && tileErrors >= 3) fail('tile errors', event.error?.message)
    })

    // style.load fires once the style is parsed, before every tile has arrived, so the camera dots
    // appear immediately instead of waiting for a fully rendered basemap.
    // 'load' = style and first complete render: hand over from the plain dots to the real map.
    map.once('load', () => { if (!failed) callbacks.current.onReady?.() })

    map.once('style.load', () => {
      didLoad = true
      callbacks.current.onStyleReady?.()
      map.resize()
      // District outlines sit under the dots, so a highlighted area never hides a camera.
      map.addSource('areas', { type: 'geojson', data: areasGeoJson([]) })
      map.addLayer({
        id: 'areas-fill',
        type: 'fill',
        source: 'areas',
        paint: { 'fill-color': token('--accent'), 'fill-opacity': ['match', ['get', 'kind'], 'hover', 0.14, 0.05] },
      })
      map.addLayer({
        id: 'areas-line',
        type: 'line',
        source: 'areas',
        paint: { 'line-color': token('--accent'), 'line-width': ['match', ['get', 'kind'], 'hover', 2, 1.25], 'line-opacity': ['match', ['get', 'kind'], 'hover', 0.9, 0.55] },
      })
      map.addSource('points', { type: 'geojson', data: toGeoJson([]) })
      map.addLayer({
        id: 'points-halo',
        type: 'circle',
        source: 'points',
        paint: {
          'circle-radius': ['case', ['boolean', ['feature-state', 'selected'], false], 13, ['boolean', ['feature-state', 'hover'], false], 10, 0],
          'circle-color': token('--accent'),
          'circle-opacity': 0.18,
          'circle-radius-transition': { duration: reduce ? 0 : 200 },
        },
      })
      map.addLayer({
        id: 'points',
        type: 'circle',
        source: 'points',
        paint: {
          'circle-radius': ['case', ['boolean', ['feature-state', 'selected'], false], 7.5, ['boolean', ['feature-state', 'hover'], false], 7, 5],
          'circle-color': ['match', ['get', 'tone'], ...(Object.keys(TONE_TOKENS) as MapTone[]).flatMap((tone) => [tone, TONE_COLORS[tone]]), token('--neutral')] as unknown as ExpressionSpecification,
          'circle-stroke-color': ['case', ['boolean', ['feature-state', 'selected'], false], token('--text'), token('--card')],
          'circle-stroke-width': ['case', ['boolean', ['feature-state', 'selected'], false], 2.5, 1.5],
          'circle-radius-transition': { duration: reduce ? 0 : 200 },
        },
      })
      map.on('mousemove', 'points', (event: MapLayerMouseEvent) => {
        const feature = event.features?.[0]
        if (!feature) return
        map.getCanvas().style.cursor = 'pointer'
        callbacks.current.onHover?.(String(feature.properties?.pid))
        popup.setLngLat((feature.geometry as Point).coordinates as [number, number]).setText(String(feature.properties?.label ?? '')).addTo(map)
      })
      map.on('mouseleave', 'points', () => {
        map.getCanvas().style.cursor = ''
        callbacks.current.onHover?.(null)
        popup.remove()
      })
      map.on('click', 'points', (event: MapLayerMouseEvent) => {
        const feature = event.features?.[0]
        if (feature) callbacks.current.onSelect?.(String(feature.properties?.pid))
      })
      setLoaded(true)
    })

    return () => {
      window.clearInterval(watchdog)
      document.removeEventListener('visibilitychange', onVisibility)
      resizeObserver.disconnect()
      popup.remove()
      map.remove()
      mapRef.current = null
    }
    // Map is created once; props are applied by the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Data
  useEffect(() => {
    const map = mapRef.current
    if (!map || !loaded) return
    ;(map.getSource('points') as GeoJSONSource | undefined)?.setData(toGeoJson(points))
  }, [points, loaded])

  // District outlines
  useEffect(() => {
    const map = mapRef.current
    if (!map || !loaded) return
    ;(map.getSource('areas') as GeoJSONSource | undefined)?.setData(areasGeoJson(areas))
  }, [areas, loaded])

  // Feature state: selected + hovered
  useEffect(() => {
    const map = mapRef.current
    if (!map || !loaded) return
    map.removeFeatureState({ source: 'points' })
    const selectedIndex = selectedId != null ? indexById.get(selectedId) : undefined
    const hoveredIndex = hoveredId != null ? indexById.get(hoveredId) : undefined
    if (selectedIndex != null) map.setFeatureState({ source: 'points', id: selectedIndex }, { selected: true })
    if (hoveredIndex != null) map.setFeatureState({ source: 'points', id: hoveredIndex }, { hover: true })
  }, [selectedId, hoveredId, indexById, loaded, points])

  // Framing: fit the focus set when it changes; fly to the selection when it changes.
  const focusKey = (focusIds ?? []).join('|') + `#${points.length}`
  useEffect(() => {
    const map = mapRef.current
    if (!map || !loaded) return
    const focus = (focusIds && focusIds.length > 0 ? points.filter((point) => focusIds.includes(point.id)) : points)
      .filter((point) => Number.isFinite(point.latitude) && Number.isFinite(point.longitude))
    if (focus.length === 0) return
    map.resize()
    const duration = reduce ? 0 : 700
    if (focus.length === 1) {
      map.flyTo({ center: [focus[0].longitude, focus[0].latitude], zoom: Math.min(14.5, maxSelectZoom ?? 14.5), duration, essential: true })
      return
    }
    const bounds = new LngLatBounds()
    focus.forEach((point) => bounds.extend([point.longitude, point.latitude]))
    const { clientWidth, clientHeight } = map.getContainer()
    const padding = Math.max(0, Math.min(48, Math.floor(Math.min(clientWidth, clientHeight) / 4)))
    // A tiny or still-sizing container makes fitBounds hit maxZoom; never frame closer than a selection may fly.
    map.fitBounds(bounds, { padding, maxZoom: Math.min(14.5, maxSelectZoom ?? 14.5), duration })
    if (!Number.isFinite(map.getZoom())) map.jumpTo({ center: BANGKOK, zoom: 10.5 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusKey, loaded])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !loaded || !selectedId) return
    const point = points.find((candidate) => candidate.id === selectedId)
    if (!point) return
    const inView = map.getBounds().contains([point.longitude, point.latitude])
    const target = Math.min(maxSelectZoom ?? 13.5, Math.max(map.getZoom(), 13.5))
    // Already framed: in view and close enough. With a maxSelectZoom cap, closer than the cap also re-flies (out to it).
    const tooClose = maxSelectZoom != null && map.getZoom() > maxSelectZoom + 0.05
    if (inView && map.getZoom() >= Math.min(12, target) && !tooClose) return
    map.flyTo({ center: [point.longitude, point.latitude], zoom: target, duration: reduce ? 0 : 700, essential: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, loaded])

  return (
    <>
      <div ref={container} className="map-canvas" />
    </>
  )
}

/** No tiles: plain background, dots placed by an equirectangular projection of the points' bounds. */
function FallbackDots({ points, selectedId, hoveredId, focusIds, onSelect, onHover, areas, note }: MapViewProps & { note: string }) {
  if (points.length === 0) {
    return <div className="map-fallback"><p className="map-fallback-note map-fallback-empty" role="status">{note === 'Loading map…' ? note : 'Basemap unavailable, and no locations to show yet.'}</p></div>
  }
  const focus = focusIds && focusIds.length > 0 ? points.filter((point) => focusIds.includes(point.id)) : points
  const frame = focus.length > 0 ? focus : points
  const lats = frame.map((point) => point.latitude)
  const lons = frame.map((point) => point.longitude)
  const pad = 0.004
  const minLat = Math.min(...lats) - pad
  const maxLat = Math.max(...lats) + pad
  const minLon = Math.min(...lons) - pad
  const maxLon = Math.max(...lons) + pad
  const x = (lon: number) => ((lon - minLon) / (maxLon - minLon || 1)) * 100
  const y = (lat: number) => (1 - (lat - minLat) / (maxLat - minLat || 1)) * 100
  return (
    <div className="map-fallback">
      <svg viewBox="-4 -4 108 108" preserveAspectRatio="xMidYMid meet" className="map-fallback-svg">
        {(areas ?? []).map((area) => {
          const polygons = area.shape.geometry.type === 'Polygon' ? [area.shape.geometry.coordinates] : area.shape.geometry.coordinates
          const d = polygons.flatMap((rings) => rings.map((ring) => `M${ring.map(([lon, lat]) => `${x(lon).toFixed(2)},${y(lat).toFixed(2)}`).join('L')}Z`)).join('')
          const strong = area.kind === 'hover'
          return <path key={`${area.kind}-${String(area.shape.properties?.name ?? '')}`} d={d} fill={token('--accent')} fillOpacity={strong ? 0.14 : 0.05} fillRule="evenodd" stroke={token('--accent')} strokeOpacity={strong ? 0.9 : 0.55} strokeWidth={strong ? 0.5 : 0.35} pointerEvents="none" />
        })}
        {points.map((point) => {
          const active = point.id === selectedId || point.id === hoveredId
          return (
            <circle
              key={point.id}
              cx={x(point.longitude)}
              cy={y(point.latitude)}
              r={active ? 1.8 : 1.2}
              fill={TONE_COLORS[point.tone]}
              stroke={point.id === selectedId ? token('--text') : token('--card')}
              strokeWidth={0.4}
              onMouseEnter={() => onHover?.(point.id)}
              onMouseLeave={() => onHover?.(null)}
              onClick={() => onSelect?.(point.id)}
              style={{ cursor: 'pointer' }}
            >
              <title>{point.label}</title>
            </circle>
          )
        })}
      </svg>
      {note ? <p className="map-fallback-note" role="status">{note}</p> : null}
    </div>
  )
}

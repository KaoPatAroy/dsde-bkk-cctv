// Light basemap (OpenFreeMap positron, no API key) with camera dots. Falls back to a plain background
// with dots when the style cannot be loaded. Selection flies to the point; focus changes fit the bounds.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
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
import { ChevronRight, ChevronUp, List as ListIcon, Maximize2, Minimize2, Search, X } from 'lucide-react'
import { GoogleMapsLink } from './ui'
import { MAP_KEY_LABELS } from './mapPoints'

setWorkerUrl(workerUrl)

export type MapTone = 'high' | 'medium' | 'low' | 'neutral' | 'accent' | 'muted'

export interface MapPoint {
  id: string
  latitude: number
  longitude: number
  tone: MapTone
  /** Plain text for the hover label (includes the status text, so colour is never the only cue). */
  label: string
  /** Approximate road direction in degrees (0 = north): drawn as a small arrow beside the dot. */
  bearing?: number
  /** Structured hover card; without it the hover shows `label` as plain text. */
  card?: MapCard
  /** Optional layer the viewer can show or hide (see MapViewProps.groups). */
  group?: string
}

/** Hover card, most important first: who (id + name), status, the window it refers to, then the camera's note. */
export interface MapCard {
  id: string
  name: string
  status?: { value: string; detail?: string; tone: MapTone }
  scope?: string
  /** Extra line, e.g. why the place is on a list. */
  note?: string
  traffic?: string
  arrow?: { on: boolean; text: string }
  /** What a click does (bottom of the card). */
  clickHint?: string
  /** Label of the card's action button (e.g. "Open in Trust"); the button calls the page's onSelect. */
  action?: string
}

function cardElement(card: MapCard): HTMLElement {
  const make = (tag: string, className: string, text?: string) => {
    const element = document.createElement(tag)
    element.className = className
    if (text != null) element.textContent = text
    return element
  }
  const root = make('div', 'map-card')
  const head = make('div', 'mc-head')
  head.append(make('span', 'mc-id', card.id), make('span', 'mc-name thai', card.name))
  root.append(head)
  if (card.status) {
    const status = make('div', 'mc-status')
    const dot = make('span', 'mc-dot')
    dot.style.background = TONE_COLORS[card.status.tone]
    status.append(dot, make('strong', 'mc-value', card.status.value))
    if (card.status.detail) status.append(make('span', 'mc-detail', card.status.detail))
    root.append(status)
  }
  if (card.scope) root.append(make('div', 'mc-scope', card.scope))
  if (card.note) root.append(make('div', 'mc-note', card.note))
  if (card.traffic || card.arrow) {
    const section = make('div', 'mc-section')
    section.append(make('div', 'mc-label', 'Traffic (camera note)'))
    section.append(make('div', 'mc-text', card.traffic ?? 'No direction in the note'))
    if (card.arrow) section.append(make('div', `mc-arrow${card.arrow.on ? '' : ' is-off'}`, card.arrow.text))
    root.append(section)
  }
  root.append(make('div', 'mc-click', card.action ? `Click for details · then “${card.action}”` : 'Click for details'))
  return root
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

/**
 * Seamless maps between pages (one map feel across the site): the next page's map starts where the last one
 * looked, its box slides from the old box's place, and once any map has loaded there is no "loading" overlay.
 * Each page then glides to its own default framing.
 */
const mapMemory: { center?: [number, number]; zoom?: number; rect?: DOMRect; at: number; everLoaded: boolean } = { at: 0, everLoaded: false }
/** The last healthy map, kept alive (tiles, WebGL context, layers) between pages and moved into the next box. */
let mapPool: { map: MaplibreMap; shell: HTMLDivElement } | null = null

interface MapViewProps {
  points: MapPoint[]
  selectedId?: string | null
  hoveredId?: string | null
  /** Ids to frame; the map fits these whenever the set changes. Empty = all points. */
  focusIds?: string[]
  /** Frame the listed areas instead of the points (e.g. the districts on a list). */
  focusAreas?: boolean
  onSelect?: (id: string) => void
  onHover?: (id: string | null) => void
  /** Highest zoom a selection flies to (e.g. district markers stay at district level). */
  maxSelectZoom?: number
  /** Outlines drawn under the dots: 'hover' = the row under the pointer (strong), 'current' = the open district (light). */
  areas?: MapArea[]
  /** Small dots under everything: crash records (red = farther than the cover distance, grey = covered). */
  records?: MapRecord[]
  /** Circles of `ringMeters` around these points (camera coverage), drawn under the records. */
  rings?: Array<{ latitude: number; longitude: number; group?: string }>
  ringMeters?: number
  /** Draw a plain dot at each circle's centre (off when the page shows those cameras as points). */
  ringCentres?: boolean
  /** Whether traffic arrows start on (default true). A change resets the viewer's own toggle. */
  arrowsDefault?: boolean
  /** One line under the arrow toggle, e.g. why the open camera has no arrow. */
  arrowNote?: string
  ariaLabel: string
  height?: number | string
  /** Internal: zoom to a picked place (point: fly in; area: fit its outline). */
  focusRequest?: { id: string; seq: number } | null
  /** Title of the side panel shown when the map is expanded (default: "On this map"). */
  panelTitle?: string
  /** Map key drawn inside the map (bottom-left), so it never squeezes the card header; also shown expanded. */
  legend?: ReactNode
  /** Layers the viewer can switch on and off (chips on the map; points and circles with that `group`). */
  groups?: Array<{ id: string; label: string; tone: MapTone; defaultOn?: boolean }>
  /** Key text overrides per tone (default MAP_KEY_LABELS); the key itself is drawn from what is on the map. */
  keyLabels?: Partial<Record<MapTone, string>>
}

export interface MapRecord {
  latitude: number
  longitude: number
  /** Optional layer (see MapViewProps.groups). */
  group?: string
  covered: boolean
  /** In the district being looked at (full colour); others are faded. */
  focus: boolean
}

function recordsGeoJson(records: MapRecord[] | undefined): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: (records ?? []).map((record) => ({
      type: 'Feature', properties: { covered: record.covered, focus: record.focus },
      geometry: { type: 'Point', coordinates: [record.longitude, record.latitude] },
    })),
  }
}

/** A circle of `meters` around each point, as polygons (64 corners; fine at city scale). */
function ringsGeoJson(rings: Array<{ latitude: number; longitude: number }> | undefined, meters: number): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: (rings ?? []).map((ring) => {
      const dLat = meters / 111320
      const dLon = meters / (111320 * Math.cos((ring.latitude * Math.PI) / 180))
      const coords = Array.from({ length: 65 }, (_, i) => {
        const a = (i / 64) * Math.PI * 2
        return [ring.longitude + dLon * Math.cos(a), ring.latitude + dLat * Math.sin(a)]
      })
      return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [coords] } }
    }),
  }
}

export interface MapArea {
  shape: Feature<Polygon | MultiPolygon>
  /** listed = on the page's list (light), current = selected, hover = under the pointer (strongest). */
  kind: 'hover' | 'current' | 'listed'
  /** With an id the area is interactive: hover shows `label`, a click selects it (onHover / onSelect). */
  id?: string
  label?: string
  /** Label of the action button when this area is picked (calls onSelect). */
  action?: string
}

/** Is a point inside an area (outer rings; even-odd)? Used to list a district's cameras. */
function insideArea(area: MapArea, latitude: number, longitude: number): boolean {
  const geometry = area.shape.geometry
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates
  return polygons.some((polygon) => {
    const ring = polygon[0]
    let inside = false
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
      const [xi, yi] = ring[i]
      const [xj, yj] = ring[j]
      if ((yi > latitude) !== (yj > latitude) && longitude < ((xj - xi) * (latitude - yi)) / (yj - yi) + xi) inside = !inside
    }
    return inside
  })
}

function areaCorners(area: MapArea): Array<[number, number]> {
  const geometry = area.shape.geometry
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates
  return polygons.flatMap((polygon) => polygon[0].map(([x, y]) => [x, y] as [number, number]))
}

function areaCentre(area: MapArea): { latitude: number; longitude: number } {
  const coords: number[][] = []
  const geometry = area.shape.geometry
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates
  polygons.forEach((polygon) => polygon[0].forEach((point) => coords.push(point)))
  const xs = coords.map((point) => point[0])
  const ys = coords.map((point) => point[1])
  return { longitude: (Math.min(...xs) + Math.max(...xs)) / 2, latitude: (Math.min(...ys) + Math.max(...ys)) / 2 }
}

function areasGeoJson(areas: MapArea[] | undefined): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: (areas ?? []).map((area) => ({ ...area.shape, properties: { kind: area.kind, aid: area.id ?? null, label: area.label ?? '' } })),
  }
}

function toGeoJson(points: MapPoint[]): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: points.map((point, index) => ({
      type: 'Feature',
      id: index,
      properties: { pid: point.id, tone: point.tone, label: point.label, bearing: point.bearing ?? null },
      geometry: { type: 'Point', coordinates: [point.longitude, point.latitude] },
    })),
  }
}

/** Up-pointing arrow (rotated per camera on the map): dark fill with a white edge so it reads on any basemap. */
function arrowImage(): { width: number; height: number; data: Uint8Array } | null {
  if (typeof document === 'undefined') return null
  const size = 40
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.beginPath()
  ctx.moveTo(20, 4)
  ctx.lineTo(33, 30)
  ctx.lineTo(20, 23)
  ctx.lineTo(7, 30)
  ctx.closePath()
  ctx.lineJoin = 'round'
  ctx.lineWidth = 5
  ctx.strokeStyle = '#ffffff'
  ctx.stroke()
  ctx.fillStyle = token('--text') || '#111827'
  ctx.fill()
  return { width: size, height: size, data: new Uint8Array(ctx.getImageData(0, 0, size, size).data.buffer) }
}

export function MapView(props: MapViewProps) {
  // The viewer's toggle wins until the default changes (e.g. city view off, drilled-in views on).
  // One rule for every map: arrows start off; a page turns them on only when drilled into one place.
  const arrowsDefault = props.arrowsDefault ?? false
  const [arrowChoice, setArrowChoice] = useState<{ base: boolean; on: boolean } | null>(null)
  const showArrows = arrowChoice && arrowChoice.base === arrowsDefault ? arrowChoice.on : arrowsDefault
  const setShowArrows = (on: boolean) => setArrowChoice({ base: arrowsDefault, on })
  // One rule on every map: a click (dot, area or side-panel row) picks the place, zooms to it and shows its
  // card; the page's action (open the camera, show its reasons) runs only from the card's button.
  const [picked, setPicked] = useState<string | null>(null)
  const [focusSeq, setFocusSeq] = useState(0)
  const pick = (id: string | null) => { setPicked(id); if (id) setFocusSeq((n) => n + 1) }
  // The page's own selection (a list row, a drill) replaces a map pick.
  useEffect(() => { setPicked(null) }, [props.selectedId])
  // Layer chips: the page sets what each map shows by default (its purpose); the viewer's own clicks win.
  const [groupChoice, setGroupChoice] = useState<Record<string, boolean>>({})
  const hiddenGroups = useMemo(() => new Set((props.groups ?? []).filter((group) => !(groupChoice[group.id] ?? group.defaultOn ?? true)).map((group) => group.id)), [props.groups, groupChoice])
  const toggleGroup = (id: string) => setGroupChoice((current) => ({ ...current, [id]: hiddenGroups.has(id) }))
  const visiblePoints = useMemo(() => (hiddenGroups.size ? props.points.filter((point) => !point.group || !hiddenGroups.has(point.group)) : props.points), [props.points, hiddenGroups])
  const visibleRings = useMemo(() => (hiddenGroups.size && props.rings ? props.rings.filter((ring) => !ring.group || !hiddenGroups.has(ring.group)) : props.rings), [props.rings, hiddenGroups])
  const visibleRecords = useMemo(() => (hiddenGroups.size && props.records ? props.records.filter((record) => !record.group || !hiddenGroups.has(record.group)) : props.records), [props.records, hiddenGroups])
  const pickedArea = picked ? (props.areas ?? []).find((area) => area.id === picked) : undefined
  const visibleAreas = pickedArea ? (props.areas ?? []).map((area) => (area.id === picked && area.kind !== 'hover' ? { ...area, kind: 'current' as const } : area)) : props.areas
  const filtered = { ...props, points: visiblePoints, rings: visibleRings, records: visibleRecords, areas: visibleAreas }
  const hasArrows = props.points.some((point) => point.bearing != null)
  const shown = hasArrows && !showArrows ? { ...filtered, points: visiblePoints.map((point) => ({ ...point, bearing: undefined })) } : filtered
  const [mode, setMode] = useState<'loading' | 'map' | 'fallback'>('loading')
  const [style, setStyle] = useState<StyleSpecification | null>(null)
  // The plain dots show from the first frame and fade out once the real map has rendered once.
  const [ready, setReady] = useState(mapMemory.everLoaded)
  // Once the style has loaded the map is healthy: drop the 'Loading map…' label, keep the dots until tiles render.
  const [styleReady, setStyleReady] = useState(false)

  // Expand = the same map over the whole window (Esc or the button closes it); the canvas follows its box.
  const [expanded, setExpanded] = useState(false)
  const frameRef = useRef<HTMLDivElement>(null)
  const toolbarRef = useRef<HTMLDivElement>(null)
  const [barOn, setBarOn] = useState(false)
  const fromRect = useRef<DOMRect | null>(null)
  const [placeholder, setPlaceholder] = useState<number | null>(null)
  const reduceMotion = useReducedMotion()
  useLayoutEffect(() => {
    const frame = frameRef.current
    const from = mapMemory.rect
    if (frame && from && performance.now() - mapMemory.at < 1500 && !reduceMotion) {
      const to = frame.getBoundingClientRect()
      if (to.width && to.height && (Math.abs(from.left - to.left) > 2 || Math.abs(from.top - to.top) > 2 || Math.abs(from.width - to.width) > 2 || Math.abs(from.height - to.height) > 2)) {
        frame.animate(
          [
            { transformOrigin: 'top left', transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})` },
            { transformOrigin: 'top left', transform: 'none' },
          ],
          { duration: 420, easing: 'cubic-bezier(0.2, 0, 0, 1)' },
        )
      }
    }
    mapMemory.rect = undefined
    return () => {
      const rect = frameRef.current?.getBoundingClientRect()
      if (rect && rect.width) { mapMemory.rect = rect; mapMemory.at = performance.now() }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const toggleExpand = () => {
    const element = frameRef.current
    if (!element) return
    fromRect.current = element.getBoundingClientRect()
    setPlaceholder(expanded ? null : fromRect.current.height)
    setExpanded(!expanded)
  }
  // The map grows out of its card (and shrinks back into it): animate from the old box to the new one.
  useLayoutEffect(() => {
    const element = frameRef.current
    const from = fromRect.current
    fromRect.current = null
    if (!element || !from || reduceMotion) return
    const to = element.getBoundingClientRect()
    if (!to.width || !to.height) return
    element.animate(
      [
        { transformOrigin: 'top left', transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})` },
        { transformOrigin: 'top left', transform: 'none' },
      ],
      { duration: 340, easing: 'cubic-bezier(0.2, 0, 0, 1)' },
    )
  }, [expanded, reduceMotion])
  useEffect(() => {
    if (!expanded) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      const element = frameRef.current
      if (element) fromRect.current = element.getBoundingClientRect()
      setPlaceholder(null)
      setExpanded(false)
    }
    window.addEventListener('keydown', onKey)
    document.body.classList.add('has-map-expanded')
    return () => { window.removeEventListener('keydown', onKey); document.body.classList.remove('has-map-expanded') }
  }, [expanded])

  // The chip toolbar is a solid strip along the top edge; the basemap starts below it (--tb-h), so chips never cover place names.
  const hasToolbar = Boolean(props.groups?.length || hasArrows)
  useLayoutEffect(() => {
    const frame = frameRef.current
    const bar = toolbarRef.current
    if (!frame) return
    if (!bar) { frame.style.removeProperty('--tb-h'); setBarOn(false); return }
    const sync = () => frame.style.setProperty('--tb-h', `${bar.offsetHeight}px`)
    sync()
    // The strip appearing (e.g. arrows load after the first frame) shrinks the basemap: frame the places again, once.
    setBarOn(true)
    const observer = new ResizeObserver(() => requestAnimationFrame(sync))
    observer.observe(bar)
    return () => { observer.disconnect(); frame.style.removeProperty('--tb-h') }
  }, [hasToolbar])

  useEffect(() => {
    let cancelled = false
    loadStyle()
      .then((loaded) => { if (!cancelled) { setStyle(loaded); setMode('map') } })
      .catch(() => { if (!cancelled) setMode('fallback') })
    return () => { cancelled = true }
  }, [])

  return (
    <>
    {placeholder != null ? <div className="map-placeholder" style={{ height: placeholder }} aria-hidden="true" /> : null}
    <div ref={frameRef} className={`map-frame${expanded ? ' is-expanded' : ''}`} style={{ height: expanded ? undefined : props.height ?? 420 }} role={expanded ? 'dialog' : 'region'} aria-modal={expanded || undefined} aria-label={expanded ? `${props.ariaLabel} (full screen, Esc closes)` : props.ariaLabel}>
      {expanded ? <MapSidePanel {...shown} picked={picked} onPick={pick} /> : null}
      {!expanded && picked ? <PlaceCard place={placeById(picked, shown.points, props.areas)} onAction={props.onSelect} onClose={() => pick(null)} floating /> : null}
      <button type="button" className="map-expand" onClick={toggleExpand} aria-pressed={expanded} title={expanded ? 'Back to the page (Esc)' : 'Show the map full screen'}>
        {expanded ? <Minimize2 size={15} aria-hidden="true" /> : <Maximize2 size={15} aria-hidden="true" />}
        <span>{expanded ? 'Close (Esc)' : 'Expand'}</span>
      </button>
      {mode === 'map' && style ? <MaplibreCanvas {...shown} selectedId={picked ?? shown.selectedId} onSelect={(id) => pick(id)} focusRequest={picked ? { id: picked, seq: focusSeq } : null} style={style} onFail={() => setMode('fallback')} onReady={() => setReady(true)} onStyleReady={() => setStyleReady(true)} barOn={barOn} /> : null}
      {mode === 'fallback' ? <FallbackDots {...shown} note="Basemap unavailable: dots show positions only, without streets or place names." /> : null}
      {mode !== 'fallback' ? (
        <div className={`map-dots-overlay${ready ? ' is-ready' : ''}`} aria-hidden={ready}>
          <FallbackDots {...shown} note={styleReady || ready ? '' : 'Loading map…'} />
        </div>
      ) : null}
      {hasToolbar ? (
        <div className="map-toolbar" ref={toolbarRef}>
          <div className="map-groups" role="group" aria-label="Show on the map">
            {(props.groups ?? []).map((group) => {
              const n = props.points.filter((point) => point.group === group.id).length || (props.records ?? []).filter((record) => record.group === group.id).length
              const on = !hiddenGroups.has(group.id)
              return (
                <button key={group.id} type="button" className="map-group-chip" aria-pressed={on} onClick={() => toggleGroup(group.id)} title={on ? `Hide ${group.label}` : `Show ${group.label}`}>
                  <span className="map-group-dot" style={{ background: on ? TONE_COLORS[group.tone] : 'transparent', borderColor: TONE_COLORS[group.tone] }} aria-hidden="true" />
                  {group.label} <span className="num">{n}</span>
                </button>
              )
            })}
            {hasArrows ? (
              <button
                type="button"
                className="map-arrow-toggle"
                aria-pressed={showArrows}
                onClick={() => setShowArrows(!showArrows)}
                title="Approximate road direction from the camera's location note and places matched on OpenStreetMap. An arrow appears when both places can be located."
              >
                <span className="map-arrow-glyph" aria-hidden="true">➤</span>
                Road direction (approx.) {showArrows ? 'on' : 'off'}
              </button>
            ) : null}
          </div>
          {hasArrows && props.arrowNote && showArrows ? <p className="map-arrow-note">{props.arrowNote}</p> : null}
        </div>
      ) : null}
      <MapKey points={shown.points} selectedId={props.selectedId} records={shown.records} rings={shown.rings} areas={props.areas} arrows={hasArrows && showArrows} labels={props.keyLabels} groups={props.groups} extra={props.legend} />
    </div>
    </>
  )
}

const KEY_ORDER: MapTone[] = ['high', 'medium', 'low', 'neutral', 'accent', 'muted']

/**
 * The map key, built from what is on the map (one standard for every map): the dot tones present, the
 * selected ring, crash records, coverage circles and arrows. Folds to one line with the Key button.
 */
function MapKey({ points, selectedId, records, rings, areas, arrows, labels, groups, extra }: {
  points: MapPoint[]; selectedId?: string | null; records?: MapRecord[]; rings?: Array<{ latitude: number; longitude: number }>; areas?: MapArea[]
  arrows: boolean; labels?: Partial<Record<MapTone, string>>; groups?: Array<{ id: string; label: string; tone: MapTone }>; extra?: ReactNode
}) {
  // One standard for every map: the key starts open (it is what explains the dot colours) and can be folded.
  const [open, setOpen] = useState(true)
  const tones = new Set(points.map((point) => point.tone))
  const label = (tone: MapTone) => labels?.[tone] ?? groups?.find((group) => group.tone === tone && tone === 'muted')?.label ?? MAP_KEY_LABELS[tone]
  const items: Array<{ key: string; dot: ReactNode; text: string }> = []
  KEY_ORDER.filter((tone) => tones.has(tone)).forEach((tone) => items.push({ key: tone, dot: <span className="mk-dot" style={{ background: TONE_COLORS[tone] }} />, text: label(tone) }))
  if (selectedId && points.some((point) => point.id === selectedId)) items.push({ key: 'selected', dot: <span className="mk-dot mk-selected" />, text: 'Selected' })
  if (areas?.some((area) => area.kind === 'listed')) items.push({ key: 'area', dot: <span className="mk-dot mk-area" />, text: 'District on this list (click to open)' })
  if (records?.some((record) => !record.covered)) items.push({ key: 'far', dot: <span className="mk-dot mk-small" style={{ background: TONE_COLORS.low }} />, text: 'Crash record > 500 m from a camera' })
  if (records?.some((record) => record.covered)) items.push({ key: 'near', dot: <span className="mk-dot mk-small mk-near" />, text: 'Crash record within 500 m' })
  if (rings?.length) items.push({ key: 'ring', dot: <span className="mk-dot mk-ring" />, text: '500 m around a camera' })
  if (arrows) items.push({ key: 'arrow', dot: <span className="mk-arrow" aria-hidden="true">➤</span>, text: 'Road direction (approx.)' })
  if (!items.length && !extra) return null
  return (
    <div className={`map-key${open ? '' : ' is-folded'}`}>
      <button type="button" className="map-key-toggle" aria-expanded={open} onClick={() => setOpen(!open)} title={open ? 'Hide the key' : 'Show the key'}>
        <ListIcon size={13} aria-hidden="true" />Key<ChevronUp size={13} className="map-key-chevron" aria-hidden="true" />
      </button>
      {open ? (
        <ul className="map-key-items" aria-label="Map key">
          {items.map((item) => <li key={item.key}>{item.dot}{item.text}</li>)}
        </ul>
      ) : null}
      {open && extra ? <div className="map-key-extra">{extra}</div> : null}
    </div>
  )
}

interface Place { id: string; latitude: number; longitude: number; tone: MapTone; card?: MapCard; label: string; action?: string }

/** A point or an interactive area, as one "place" for the card. */
function placeById(id: string, points: MapPoint[], areas: MapArea[] | undefined): Place | null {
  const point = points.find((candidate) => candidate.id === id)
  if (point) return { ...point, action: point.card?.action }
  const area = (areas ?? []).find((candidate) => candidate.id === id)
  if (area) return { id, ...areaCentre(area), tone: 'accent', label: area.label ?? id, action: area.action }
  return null
}

/** The picked place: who it is, its status, and its actions (the page's action only runs from here). */
function PlaceCard({ place, onAction, onClose, floating = false }: { place: Place | null; onAction?: (id: string) => void; onClose?: () => void; floating?: boolean }) {
  if (!place) return null
  const card = place.card
  return (
    <div className={`place-card${floating ? ' is-floating' : ''}`} role="region" aria-label="Selected place">
      <div className="place-card-head">
        <span className="map-side-kicker">Selected</span>
        {onClose ? <button type="button" className="place-card-close" onClick={onClose} aria-label="Close"><X size={14} aria-hidden="true" /></button> : null}
      </div>
      <strong className="place-card-title">{card?.id ?? place.label.split(' · ')[0]}</strong>
      {card?.name ? <span className="map-side-name">{card.name}</span> : null}
      {card?.status ? <span className="map-side-status"><span className="map-side-dot" style={{ background: TONE_COLORS[card.status.tone] }} />{card.status.value}{card.status.detail ? <span className="muted"> · {card.status.detail}</span> : null}</span> : null}
      {card?.scope ? <span className="muted map-side-small">{card.scope}</span> : null}
      {card?.note ? <span className="map-side-small">{card.note}</span> : null}
      {card?.traffic ? <span className="map-side-small">Traffic: {card.traffic}</span> : null}
      {!card ? <span className="map-side-small">{place.label.split(' · ').slice(1).join(' · ')}</span> : null}
      <div className="place-card-actions">
        {place.action && onAction ? <button type="button" className="button-primary place-card-action" onClick={() => onAction(place.id)}>{place.action}</button> : null}
        <GoogleMapsLink latitude={place.latitude} longitude={place.longitude} compact />
      </div>
    </div>
  )
}

/** Side panel of the expanded map (Google-Maps style): the selected place, a search box and every place listed. */
function MapSidePanel({ points: mapPoints, areas, selectedId, hoveredId, onSelect, onHover, panelTitle, groups, picked, onPick }: MapViewProps & { picked: string | null; onPick: (id: string | null) => void }) {
  const [query, setQuery] = useState('')
  // Interactive areas (e.g. listed districts) are places too.
  const seen = new Set<string>()
  const areaPlaces: MapPoint[] = (areas ?? []).filter((area) => area.id && !seen.has(area.id) && seen.add(area.id)).map((area) => ({
    id: area.id!, ...areaCentre(area), tone: 'accent', group: '__areas', label: area.label ?? area.id!,
  }))
  const points = [...areaPlaces, ...mapPoints]
  // Every place on the map: areas first, then ungrouped points, then each layer in its chip order.
  const order = (point: MapPoint) => (point.group === '__areas' ? -1 : point.group ? 1 + (groups?.findIndex((group) => group.id === point.group) ?? 0) : 0)
  const inFocus = [...points].sort((a, b) => order(a) - order(b))
  const needle = query.trim().toLowerCase()
  const shown = needle ? inFocus.filter((point) => `${point.card?.id ?? ''} ${point.card?.name ?? ''} ${point.label}`.toLowerCase().includes(needle)) : inFocus
  const selectedId2 = picked ?? selectedId ?? null
  const selected = selectedId2 ? placeById(selectedId2, mapPoints, areas) : null
  const openArea = picked ? (areas ?? []).find((area) => area.id === picked) : undefined
  const inside = openArea ? mapPoints.filter((point) => insideArea(openArea, point.latitude, point.longitude)) : []
  return (
    <aside className="map-side" aria-label="Places on this map">
      <div className="map-side-head">
        <h2>{panelTitle ?? 'On this map'}</h2>
        <span className="muted num">{inFocus.length} place{inFocus.length === 1 ? '' : 's'}</span>
      </div>
      <label className="map-side-search">
        <Search size={14} aria-hidden="true" />
        <input type="text" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find by number or name" aria-label="Find a place on this map" />
        {query ? <button type="button" onClick={() => setQuery('')} aria-label="Clear"><X size={13} aria-hidden="true" /></button> : null}
      </label>
      {selected ? <PlaceCard place={selected} onAction={onSelect} onClose={picked ? () => onPick(null) : undefined} /> : null}
      <ul className="map-side-list">
        {shown.map((point, index) => (
          <li key={point.id}>
            {point.group && point.group !== shown[index - 1]?.group ? <span className="map-side-group">{point.group === '__areas' ? 'Districts on this list' : groups?.find((group) => group.id === point.group)?.label ?? point.group}</span> : null}
            <button
              type="button"
              className={`map-side-row${point.id === selectedId2 ? ' is-selected' : ''}${point.id === hoveredId ? ' is-hovered' : ''}`}
              aria-expanded={point.group === '__areas' ? point.id === picked : undefined}
              onMouseEnter={() => onHover?.(point.id)}
              onMouseLeave={() => onHover?.(null)}
              onClick={() => onPick(point.id === picked && point.group === '__areas' ? null : point.id)}
            >
              <span className="map-side-dot" style={{ background: TONE_COLORS[point.tone] }} aria-hidden="true" />
              <span className="map-side-row-main">
                <strong>{point.card?.id ?? point.label.split(' · ')[0]}</strong>
                <span className="map-side-row-sub">{point.card ? [point.card.name, point.card.status?.value].filter(Boolean).join(' · ') : point.label.split(' · ').slice(1).join(' · ')}</span>
              </span>
              {point.group === '__areas' ? <ChevronRight size={14} className="map-side-chevron" aria-hidden="true" /> : null}
            </button>
            {point.group === '__areas' && point.id === picked ? (
              <ul className="map-side-inside" aria-label={`Cameras inside ${point.label.split(' · ')[0]}`}>
                {inside.length === 0 ? <li className="muted map-side-empty">No camera shown inside this district (turn on more layers above the map).</li> : null}
                {inside.map((camera) => (
                  <li key={camera.id}>
                    <button type="button" className={`map-side-row is-nested${camera.id === hoveredId ? ' is-hovered' : ''}`} onMouseEnter={() => onHover?.(camera.id)} onMouseLeave={() => onHover?.(null)} onClick={() => onPick(camera.id)}>
                      <span className="map-side-dot" style={{ background: TONE_COLORS[camera.tone] }} aria-hidden="true" />
                      <span className="map-side-row-main">
                        <strong>{camera.card?.id ?? camera.label.split(' · ')[0]}</strong>
                        <span className="map-side-row-sub">{camera.card ? [camera.card.name, camera.card.status?.value].filter(Boolean).join(' · ') : camera.label}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </li>
        ))}
        {shown.length === 0 ? <li className="muted map-side-empty">Nothing matches “{query}”.</li> : null}
      </ul>
    </aside>
  )
}

function MaplibreCanvas({ points, selectedId, hoveredId, focusIds, focusAreas, focusRequest, onSelect, onHover, maxSelectZoom, areas, records, rings, ringMeters = 500, ringCentres = true, style, onFail, onReady, onStyleReady, barOn }: MapViewProps & { style: StyleSpecification; onFail: () => void; onReady: () => void; onStyleReady: () => void; barOn: boolean }) {
  const container = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MaplibreMap | null>(null)
  const [loaded, setLoaded] = useState(false)
  const reduce = useReducedMotion()
  const callbacks = useRef({ onSelect, onHover, onReady, onStyleReady })
  callbacks.current = { onSelect, onHover, onReady, onStyleReady }
  const indexById = useMemo(() => new Map(points.map((point, index) => [point.id, index])), [points])
  const pointsRef = useRef(points)
  pointsRef.current = points
  const indexRef = useRef(indexById)
  indexRef.current = indexById

  useEffect(() => {
    const host = container.current
    if (!host) return
    let map: MaplibreMap
    let shell: HTMLDivElement
    // Reuse the map the last page set aside: no new canvas, no tile reload, no blank second.
    const pooled = mapPool
    const reused = Boolean(pooled)
    if (pooled) {
      mapPool = null
      map = pooled.map
      shell = pooled.shell
      host.appendChild(shell)
    } else {
      shell = document.createElement('div')
      shell.className = 'map-shell'
      host.appendChild(shell)
    }
    try {
      if (!reused) map = new MaplibreMap({
        container: shell,
        // Each map gets its own copy: MapLibre may mutate the style object it is given.
        style: structuredClone(style),
        center: mapMemory.center ?? BANGKOK,
        zoom: mapMemory.zoom ?? 10.5,
        attributionControl: false,
        cooperativeGestures: false,
        dragRotate: false,
        pitchWithRotate: false,
      })
    } catch (error) {
      // No WebGL (or too many live contexts): plain dots instead of an empty frame.
      console.warn('Map could not start, using plain background', error)
      shell.remove()
      onFail()
      return
    }
    map = map!
    if (!reused) {
      // The positron style carries its own attribution; add ours only if it ever stops doing so.
      const styleHasAttribution = Object.values(style.sources ?? {}).some((source) => 'attribution' in source || ('url' in source && String(source.url).includes('openfreemap')))
      map.addControl(new AttributionControl({ compact: false, customAttribution: styleHasAttribution ? undefined : ATTRIBUTION }), 'bottom-right')
      map.addControl(new NavigationControl({ showCompass: false }), 'top-right')
      map.touchZoomRotate.disableRotation()
    }
    mapRef.current = map
    // Dev/test only: lets the e2e tests read the view (e.g. hover must never move the map).
    if (import.meta.env.DEV) (host as HTMLDivElement & { __map?: MaplibreMap }).__map = map
    let didLoad = reused
    let tileLoaded = false
    let tileErrors = 0
    let failed = false
    const fail = (reason: string, detail?: unknown) => {
      if (failed) return
      failed = true
      console.warn(`Map unavailable (${reason}); showing mapped points only`, detail ?? '')
      onFail()
    }
    // Hover card: opens on the side of the point with more room (above/below, and left/right near an edge),
    // and its height is capped to that room, so it is never cut by the map frame.
    let popup = new Popup({ closeButton: false, closeOnClick: false, offset: 10, className: 'map-popup' })
    let popupAnchor = ''
    const showCard = (lngLat: [number, number] | { lng: number; lat: number }, content: HTMLElement | string) => {
      const point = map.project(lngLat as [number, number])
      const { clientWidth: width, clientHeight: height } = map.getContainer()
      const below = height - point.y
      const vertical = point.y > below ? 'bottom' : 'top'
      const horizontal = point.x < 150 ? '-left' : width - point.x < 150 ? '-right' : ''
      const anchor = `${vertical}${horizontal}`
      if (anchor !== popupAnchor) {
        popup.remove()
        popup = new Popup({ closeButton: false, closeOnClick: false, offset: 10, className: 'map-popup', anchor: anchor as 'top' })
        popupAnchor = anchor
      }
      const room = Math.max(90, (vertical === 'bottom' ? point.y : below) - 28)
      popup.setLngLat(lngLat as [number, number])
      if (typeof content === 'string') popup.setText(content)
      else { content.style.maxHeight = `${room}px`; content.style.overflowY = 'auto'; popup.setDOMContent(content) }
      popup.addTo(map)
    }

    // Keep the canvas sized to its box (sticky side panels, layout shifts, window resizes).
    const resizeObserver = new ResizeObserver(() => map.resize())
    resizeObserver.observe(host)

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
    const onContextLost = () => fail('WebGL context lost')
    const onData = (event: { dataType?: string; tile?: unknown }) => {
      if (event.dataType === 'source' && 'tile' in event && event.tile) tileLoaded = true
    }
    const onError = (event: ErrorEvent) => {
      // Error events only: a failed style, or tiles that keep failing before any has arrived.
      tileErrors += 1
      if (!didLoad && !map.isStyleLoaded()) fail('style error', event.error?.message)
      else if (!tileLoaded && tileErrors >= 3) fail('tile errors', event.error?.message)
    }
    map.on('webglcontextlost', onContextLost)
    map.on('data', onData as never)
    map.on('error', onError)
    if (reused) tileLoaded = true
    else map.once('idle', () => { tileLoaded = true })

    // style.load fires once the style is parsed, before every tile has arrived, so the camera dots
    // appear immediately instead of waiting for a fully rendered basemap.
    // 'load' = style and first complete render: hand over from the plain dots to the real map.
    if (!reused) map.once('load', () => { if (!failed) { mapMemory.everLoaded = true; callbacks.current.onReady?.() } })
    const onMoveEnd = () => {
      const centre = map.getCenter()
      mapMemory.center = [centre.lng, centre.lat]
      mapMemory.zoom = map.getZoom()
    }
    map.on('moveend', onMoveEnd)

    // Layers are added once per map; a reused map already has them.
    const addLayers = () => {
      // Camera coverage circles and crash records sit under the outlines and dots.
      map.addSource('rings', { type: 'geojson', data: ringsGeoJson([], 500) })
      map.addLayer({ id: 'rings-fill', type: 'fill', source: 'rings', paint: { 'fill-color': token('--ok'), 'fill-opacity': 0.07 } })
      map.addLayer({ id: 'rings-line', type: 'line', source: 'rings', paint: { 'line-color': token('--ok'), 'line-width': 0.8, 'line-opacity': 0.45 } })
      map.addSource('ring-centres', { type: 'geojson', data: recordsGeoJson([]) })
      map.addLayer({
        id: 'ring-centres',
        type: 'circle',
        source: 'ring-centres',
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 2, 14, 4.5],
          'circle-color': token('--ok'),
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 9, 0.5, 14, 1.5],
        },
      })
      map.addSource('records', { type: 'geojson', data: recordsGeoJson([]) })
      map.addLayer({
        id: 'records-dots',
        type: 'circle',
        source: 'records',
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, ['case', ['get', 'covered'], 1.4, 2], 14, ['case', ['get', 'covered'], 3, 4.5]],
          'circle-color': ['case', ['get', 'covered'], token('--slate-400'), token('--bad')],
          'circle-opacity': ['case', ['get', 'focus'], 0.85, 0.22],
        },
      })
      // District outlines sit under the dots, so a highlighted area never hides a camera.
      map.addSource('areas', { type: 'geojson', data: areasGeoJson([]) })
      map.addLayer({
        id: 'areas-fill',
        type: 'fill',
        source: 'areas',
        paint: { 'fill-color': token('--accent'), 'fill-opacity': ['match', ['get', 'kind'], 'hover', 0.14, 'current', 0.07, 'listed', 0.05, 0.04] },
      })
      map.addLayer({
        id: 'areas-line',
        type: 'line',
        source: 'areas',
        paint: { 'line-color': token('--accent'), 'line-width': ['match', ['get', 'kind'], 'hover', 2.4, 'current', 2.4, 1.25], 'line-opacity': ['match', ['get', 'kind'], 'hover', 0.95, 'current', 0.9, 0.6] },
      })
      map.addSource('points', { type: 'geojson', data: toGeoJson([]) })
      const arrow = arrowImage()
      if (arrow && !map.hasImage('traffic-arrow')) map.addImage('traffic-arrow', arrow, { pixelRatio: 2 })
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
      // Traffic arrow just outside the dot, pointing the way traffic goes (offset follows the rotation).
      map.addLayer({
        id: 'points-arrow',
        type: 'symbol',
        source: 'points',
        filter: ['!=', ['get', 'bearing'], null],
        layout: {
          'icon-image': 'traffic-arrow',
          'icon-rotate': ['get', 'bearing'],
          'icon-rotation-alignment': 'map',
          'icon-offset': [0, -20],
          'icon-size': ['interpolate', ['linear'], ['zoom'], 10, 0.8, 14, 1.15],
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
        },
        paint: { 'icon-opacity': ['match', ['get', 'tone'], 'muted', 0.25, 0.9] },
      })
    }

    // Hover / click handlers belong to this page; a reused map drops them when the page goes.
    const onPointMove = (event: MapLayerMouseEvent) => {
        const feature = event.features?.[0]
        if (!feature) return
        map.getCanvas().style.cursor = 'pointer'
        callbacks.current.onHover?.(String(feature.properties?.pid))
        const card = pointsRef.current.find((point) => point.id === String(feature.properties?.pid))?.card
        showCard((feature.geometry as Point).coordinates as [number, number], card ? cardElement(card) : String(feature.properties?.label ?? ''))
    }
    const onLeave = () => {
      map.getCanvas().style.cursor = ''
      callbacks.current.onHover?.(null)
      popup.remove()
    }
    const onPointClick = (event: MapLayerMouseEvent) => {
      const feature = event.features?.[0]
      if (feature) callbacks.current.onSelect?.(String(feature.properties?.pid))
    }
    // Areas with an id (e.g. listed districts) are interactive too, under the dots.
    const overPoint = (event: MapLayerMouseEvent) => map.queryRenderedFeatures(event.point, { layers: ['points'] }).length > 0
    const onAreaMove = (event: MapLayerMouseEvent) => {
      const feature = event.features?.find((item) => item.properties?.aid)
      if (!feature || overPoint(event)) return
      map.getCanvas().style.cursor = 'pointer'
      callbacks.current.onHover?.(String(feature.properties?.aid))
      showCard(event.lngLat, String(feature.properties?.label ?? ''))
    }
    const onAreaClick = (event: MapLayerMouseEvent) => {
      const feature = event.features?.find((item) => item.properties?.aid)
      if (feature && !overPoint(event)) callbacks.current.onSelect?.(String(feature.properties?.aid))
    }
    const bind = () => {
      map.on('mousemove', 'points', onPointMove)
      map.on('mouseleave', 'points', onLeave)
      map.on('click', 'points', onPointClick)
      map.on('mousemove', 'areas-fill', onAreaMove)
      map.on('mouseleave', 'areas-fill', onLeave)
      map.on('click', 'areas-fill', onAreaClick)
    }

    if (reused) {
      // Same canvas, same tiles: clear the last page's highlight, size to the new box, go.
      try { map.removeFeatureState({ source: 'points' }) } catch { /* no states yet */ }
      map.resize()
      bind()
      callbacks.current.onStyleReady?.()
      callbacks.current.onReady?.()
      setLoaded(true)
    } else {
      map.once('style.load', () => {
        didLoad = true
        callbacks.current.onStyleReady?.()
        map.resize()
        addLayers()
        bind()
        setLoaded(true)
      })
    }

    return () => {
      window.clearInterval(watchdog)
      document.removeEventListener('visibilitychange', onVisibility)
      resizeObserver.disconnect()
      popup.remove()
      map.off('mousemove', 'points', onPointMove)
      map.off('mouseleave', 'points', onLeave)
      map.off('click', 'points', onPointClick)
      map.off('mousemove', 'areas-fill', onAreaMove)
      map.off('mouseleave', 'areas-fill', onLeave)
      map.off('click', 'areas-fill', onAreaClick)
      map.off('webglcontextlost', onContextLost)
      map.off('data', onData as never)
      map.off('error', onError)
      map.off('moveend', onMoveEnd)
      mapRef.current = null
      if (import.meta.env.DEV) delete (host as HTMLDivElement & { __map?: MaplibreMap }).__map
      // A healthy map is set aside for the next page instead of being destroyed.
      if (!failed && didLoad) {
        if (mapPool) mapPool.map.remove()
        shell.remove()
        mapPool = { map, shell }
      } else {
        map.remove()
        shell.remove()
      }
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

  // Crash records + coverage circles
  useEffect(() => {
    const map = mapRef.current
    if (!map || !loaded) return
    ;(map.getSource('records') as GeoJSONSource | undefined)?.setData(recordsGeoJson(records))
  }, [records, loaded])
  useEffect(() => {
    const map = mapRef.current
    if (!map || !loaded) return
    ;(map.getSource('rings') as GeoJSONSource | undefined)?.setData(ringsGeoJson(rings, ringMeters))
    ;(map.getSource('ring-centres') as GeoJSONSource | undefined)?.setData(recordsGeoJson(ringCentres ? (rings ?? []).map((ring) => ({ ...ring, covered: true, focus: true })) : []))
  }, [rings, ringMeters, ringCentres, loaded])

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
    if (map.getLayer('points-arrow')) {
      map.setPaintProperty('points-arrow', 'icon-opacity', selectedId != null
        ? ['case', ['==', ['get', 'pid'], selectedId], 1, 0.2]
        : ['match', ['get', 'tone'], 'muted', 0.25, 0.9])
    }
  }, [selectedId, hoveredId, indexById, loaded, points])

  // Framing: fit the focus set when it changes; fly to the selection when it changes.
  // Framing depends only on WHICH places are framed, never on hover or selection styling, so hovering a
  // dot or an area never moves the map.
  const listedAreas = (areas ?? []).filter((area) => area.id)
  // The point count only matters when the map frames "all points" (no focus ids, no framed areas); a layer
  // chip that shows or hides points must not re-frame a map that frames its listed places.
  const framesAll = !focusAreas && !(focusIds && focusIds.length)
  const focusKey = (focusIds ?? []).join('|') + (framesAll ? `#${points.length}` : '') + (focusAreas ? `#a${[...new Set(listedAreas.map((area) => area.id))].sort().join('|')}` : '')
  useEffect(() => {
    const map = mapRef.current
    if (!map || !loaded) return
    const areaCorners = focusAreas ? listedAreas.flatMap((area) => {
      const geometry = area.shape.geometry
      const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates
      return polygons.flatMap((polygon) => polygon[0].map(([longitude, latitude]) => ({ latitude, longitude })))
    }) : []
    const focus = (areaCorners.length ? areaCorners : focusIds && focusIds.length > 0 ? points.filter((point) => focusIds.includes(point.id)) : points)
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
    // The key (open by default) sits along the bottom edge: leave room so no dot is framed underneath it.
    // Measure the key itself (it wraps taller on a narrow map) and never reserve more than 45% of the map.
    const keyHeight = container.current?.parentElement?.querySelector<HTMLElement>('.map-key')?.offsetHeight ?? 0
    const keyRoom = keyHeight > 0 ? keyHeight + 26 + 10 : 0
    const bottom = Math.min(Math.max(clientHeight > 320 ? padding + 56 : padding, keyRoom), Math.floor(clientHeight * 0.45))
    map.fitBounds(bounds, { padding: { top: padding, left: padding, right: padding, bottom }, maxZoom: Math.min(14.5, maxSelectZoom ?? 14.5), duration })
    if (!Number.isFinite(map.getZoom())) map.jumpTo({ center: BANGKOK, zoom: 10.5 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusKey, loaded, barOn])

  // A picked place always gets framed: a camera is flown in close, an area is fitted to its outline.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !loaded || !focusRequest) return
    const duration = reduce ? 0 : 700
    const point = points.find((candidate) => candidate.id === focusRequest.id)
    if (point) {
      map.flyTo({ center: [point.longitude, point.latitude], zoom: Math.max(map.getZoom(), Math.min(15.5, maxSelectZoom != null && point.tone === 'accent' ? maxSelectZoom : 15.5)), duration, essential: true })
      return
    }
    const area = (areas ?? []).find((candidate) => candidate.id === focusRequest.id)
    if (!area) return
    const bounds = new LngLatBounds()
    areaCorners(area).forEach((corner) => bounds.extend(corner))
    map.fitBounds(bounds, { padding: 60, maxZoom: 15, duration })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRequest?.seq, loaded])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !loaded || !selectedId || focusRequest) return
    const point = points.find((candidate) => candidate.id === selectedId)
    // The page selected an area (e.g. a district row): fit its outline, the same as picking it on the map.
    const selectedArea = point ? undefined : (areas ?? []).find((candidate) => candidate.id === selectedId)
    if (selectedArea) {
      const bounds = new LngLatBounds()
      areaCorners(selectedArea).forEach((corner) => bounds.extend(corner))
      map.fitBounds(bounds, { padding: 60, maxZoom: 15, duration: reduce ? 0 : 700 })
      return
    }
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
          if (point.bearing == null) return null
          const rad = (point.bearing * Math.PI) / 180
          const [dx, dy] = [Math.sin(rad), -Math.cos(rad)]
          const cx = x(point.longitude)
          const cy = y(point.latitude)
          const tip = [cx + dx * 4.2, cy + dy * 4.2]
          const base = [cx + dx * 2.2, cy + dy * 2.2]
          const side = [-dy * 0.9, dx * 0.9]
          return (
            <polygon
              key={`arrow-${point.id}`}
              points={`${tip[0]},${tip[1]} ${base[0] + side[0]},${base[1] + side[1]} ${base[0] - side[0]},${base[1] - side[1]}`}
              fill={token('--text')}
              opacity={selectedId != null ? (point.id === selectedId ? 1 : 0.2) : point.tone === 'muted' ? 0.25 : 0.85}
              pointerEvents="none"
            />
          )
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

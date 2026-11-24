// The one map standard: every map builds its dots here, so a camera looks and behaves the same everywhere.
//   Camera  = colour by usable level (green / grey / red), traffic arrow when known, the same hover card.
//   District = blue (never a camera).  Other BMA camera (not in our 100) = faint grey.  Faded = outside a filter.
// MapView draws the key from these tones automatically (see MAP_KEY_LABELS), so a new map needs no own legend.
import type { Camera } from '../data/cameras'
import { trafficText } from '../data/cameras'
import type { CameraDirection } from '../data/directions'
import { NO_ARROW_TEXT } from '../data/directions'
import { READINESS_LABELS, readinessLevel, type ReadinessLevel } from '../lib/readiness'
import { usableText } from '../lib/format'
import { cameraLabel } from '../routes'
import type { MapPoint, MapTone } from './MapView'

/** Short level words for cards (the week levels). */
const LEVEL_GROUP: Record<ReadinessLevel, string> = { high: '95%+ level', medium: '85–95% level', low: 'under 85% level' }

/** The one label for opening a camera's own page, on every map and list. */
export const OPEN_CAMERA = 'Open camera page'

export interface CameraPointOptions {
  /** Usable % for the window shown (default: the whole data week). */
  value?: number | null
  /** Level override (e.g. an hour view uses all usable / some lost / none usable). */
  level?: ReadinessLevel | null
  /** Status text override (default "85.2% usable"). */
  statusValue?: string
  /** Line under the status (default "in the 85–95% group"). */
  statusDetail?: string
  /** Window the status refers to (default "Whole data week"). */
  scope?: string
  /** Faded: outside the page's current filter. */
  dimmed?: boolean
  /** Extra line in the card, e.g. why the camera is on an Atlas list. */
  note?: string
  /** Label of the card's action button (e.g. "Open in Trust"); a click on the dot only selects and zooms. */
  action?: string
  /** Point id prefix when cameras share a map with other kinds of points. */
  idPrefix?: string
  group?: string
}

export function cameraPoint(camera: Camera, directions: Map<string, CameraDirection> | null | undefined, options: CameraPointOptions = {}): MapPoint {
  const value = options.value === undefined ? camera.usablePercentage : options.value
  const level = options.level === undefined ? readinessLevel(value) : options.level
  const direction = directions?.get(camera.cameraId)
  const traffic = trafficText(camera) ?? undefined
  const statusValue = options.statusValue ?? `${usableText(value)} usable`
  return {
    id: `${options.idPrefix ?? ''}${camera.cameraId}`,
    latitude: camera.latitude,
    longitude: camera.longitude,
    tone: options.dimmed ? 'muted' : level ?? 'neutral',
    bearing: direction?.bearing ?? undefined,
    group: options.group,
    card: {
      id: cameraLabel(camera.cameraId),
      name: camera.nameTh,
      status: { value: statusValue, detail: options.statusDetail ?? (level ? LEVEL_GROUP[level] : undefined), tone: level ?? 'neutral' },
      scope: options.scope ?? 'Whole data week',
      note: options.note,
      traffic,
      arrow: direction
        ? direction.bearing != null
          ? { on: true, text: 'Road direction (approx.) from the camera note and OpenStreetMap' }
          : { on: false, text: `No arrow: ${NO_ARROW_TEXT[direction.reason ?? 'not_on_osm']}` }
        : undefined,
      action: options.action,
    },
    label: `${cameraLabel(camera.cameraId)} · ${camera.nameTh} · ${statusValue}${options.scope ? ` · ${options.scope}` : ''}${level ? ` (${READINESS_LABELS[level]})` : ''}${options.note ? ` · ${options.note}` : ''}${traffic ? ` · Camera note: ${traffic}` : ''}`,
  }
}

/** A district marker (blue): the district's centre, never a camera. */
export function districtPoint(id: string, name: string, centre: { latitude: number; longitude: number }, detail: string, action?: string): MapPoint {
  return {
    id, latitude: centre.latitude, longitude: centre.longitude, tone: 'accent',
    label: `${name} · ${detail} · district centre (not a camera)`,
    card: { id: name, name: 'District (centre, not a camera)', status: { value: detail, tone: 'accent' }, action },
  }
}

/** A camera from the BMA list that is not one of our 100 (no photos in this project). */
export function otherBmaCameraPoint(id: string, latitude: number, longitude: number, group?: string): MapPoint {
  return {
    id, latitude, longitude, tone: 'muted', group,
    label: 'BMA camera list · not one of our 100 (no photos in this project)',
    card: { id: 'BMA camera', name: 'From the BMA camera list', status: { value: 'Not in our 100', detail: 'no photos in this project', tone: 'muted' } },
  }
}

/** Key text per tone (MapView shows only the tones on the map). Pages may override (e.g. an hour view). */
export const MAP_KEY_LABELS: Record<MapTone, string> = {
  high: 'Camera, 95%+ usable',
  medium: 'Camera, 85–95% usable',
  low: 'Camera, under 85% usable',
  neutral: 'Camera, no data',
  accent: 'District (centre, not a camera)',
  muted: 'Other camera (faded or not in our 100)',
}

/** Hour views: a level per hour of 6 slots instead of the 95/85 week levels. */
export const HOUR_KEY_LABELS: Partial<Record<MapTone, string>> = {
  high: 'All slots usable',
  medium: 'Some slots lost',
  low: 'No slot usable',
}

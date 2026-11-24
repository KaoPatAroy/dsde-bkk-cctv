// One hierarchical drill-down model; the URL holds the state. Build every link with these helpers.
import type { CameraIndex } from './data/cameras'
import { NO_DISTRICT } from './data/cameras'
import { dayText, isCalendarDate } from './lib/format'
import { BAND_LABELS } from './lib/wording'

export const EXPLORATORY_TABS = {
  'street-types': 'Street types',
  rain: 'Rain hours',
  'road-class': 'Compare by road class',
} as const
export type ExploratoryTab = keyof typeof EXPLORATORY_TABS

const enc = encodeURIComponent

export function trustPath(district?: string | null, cameraId?: string, date?: string): string {
  if (!district) return '/trust'
  let path = `/trust/${enc(district)}`
  if (cameraId) path += `/${enc(cameraId)}`
  if (cameraId && date) path += `/${date}`
  return path
}

export function cameraPath(cameras: CameraIndex | null, cameraId: string, date?: string): string {
  const camera = cameras?.byId.get(cameraId)
  return trustPath(camera?.district ?? NO_DISTRICT, cameraId, date)
}

export function validationPath(band?: string, road = false): string {
  if (!band) return '/validation'
  return `/validation/band/${band}${road ? '/road' : ''}`
}

export function exploratoryPath(tab: ExploratoryTab = 'street-types'): string {
  return `/validation/exploratory/${tab}`
}

export function atlasPath(queue?: string, item?: string): string {
  const params = new URLSearchParams()
  if (queue) params.set('queue', queue)
  if (item) params.set('item', item)
  const query = params.toString()
  return query ? `/atlas?${query}` : '/atlas'
}

/** Pipeline node id → title, filled by pages/pipeline/model.ts (kept here to avoid an import cycle). */
export const PIPELINE_TITLES = new Map<string, string>()

export interface Crumb {
  label: string
  to: string
}

/** "150" or "CAM-150" → "CAM-150". */
export function cameraLabel(cameraId: string): string {
  return `CAM-${cameraId.replace(/^cam[-\s]?/i, '')}`
}

/** decodeURIComponent that never throws on a malformed URL (returns the raw text instead). */
export function safeDecode(part: string): string {
  try {
    return decodeURIComponent(part)
  } catch {
    return part
  }
}

/** URL path → decoded segments, safely. */
export function pathParts(pathname: string): string[] {
  return pathname.split('/').filter(Boolean).map(safeDecode)
}

/** Breadcrumb from the URL alone (plus camera names), so it is identical on reload and back/forward. */
export function crumbsFor(pathname: string, search: string, queueTitles: Map<string, string>): Crumb[] {
  const parts = pathParts(pathname)
  const [section, ...rest] = parts
  if (!section) return [{ label: 'Overview', to: '/' }]
  if (section === 'trust') {
    const crumbs: Crumb[] = [{ label: 'Trust', to: '/trust' }]
    const [district, cameraId, date] = rest
    if (district) crumbs.push({ label: district, to: trustPath(district) })
    if (district && cameraId) crumbs.push({ label: cameraLabel(cameraId), to: trustPath(district, cameraId) })
    if (district && cameraId && date && isCalendarDate(date)) crumbs.push({ label: dayText(date), to: trustPath(district, cameraId, date) })
    return crumbs
  }
  if (section === 'validation') {
    const crumbs: Crumb[] = [{ label: 'Validation', to: '/validation' }]
    const [kind, value, deeper] = rest
    if (kind === 'band' && value) {
      crumbs.push({ label: BAND_LABELS[value] ?? value, to: validationPath(value) })
      if (deeper === 'road') crumbs.push({ label: 'By road and rain', to: validationPath(value, true) })
    }
    if (kind === 'exploratory') {
      crumbs.push({ label: 'Exploratory', to: exploratoryPath() })
      const tab = (value ?? 'street-types') as ExploratoryTab
      if (EXPLORATORY_TABS[tab]) crumbs.push({ label: EXPLORATORY_TABS[tab], to: exploratoryPath(tab) })
    }
    return crumbs
  }
  if (section === 'atlas') {
    const params = new URLSearchParams(search)
    const queue = params.get('queue')
    const item = params.get('item')
    const crumbs: Crumb[] = [{ label: 'Atlas', to: '/atlas' }]
    // Unknown queues are redirected by the page; never echo them in the breadcrumb.
    if (!queue || !queueTitles.has(queue)) return crumbs
    crumbs.push({ label: queueTitles.get(queue) ?? queue, to: atlasPath(queue) })
    if (item) crumbs.push({ label: /^\d+$/.test(item) ? cameraLabel(item) : item, to: atlasPath(queue, item) })
    return crumbs
  }
  if (section === 'pipeline') {
    const crumbs: Crumb[] = [{ label: 'Pipeline', to: '/pipeline' }]
    const [node] = rest
    if (node) crumbs.push({ label: PIPELINE_TITLES.get(node) ?? node, to: `/pipeline/${node}` })
    return crumbs
  }
  return [{ label: 'Not found', to: pathname }]
}

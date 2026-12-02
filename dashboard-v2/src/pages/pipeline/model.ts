// Pipeline diagram model. Stage names follow pipeline/flows.py (ingest → quality → detect →
// active_detector/frame_counts → scrapers → enrich → aggregate → analysis → export) and the medallion
// folders in docs/ARCHITECTURE.md; source facts follow docs/DATA_SOURCES.md and
// pipeline/sources/README.md. Numbers are NOT stored here: the page computes them from the JSON.
import { atlasPath, exploratoryPath, PIPELINE_TITLES, validationPath } from '../../routes'

export type Lane = 'pipeline' | 'check' | 'source' | 'output'
export type Layer = 'raw' | 'bronze' | 'silver' | 'gold' | 'files'

export interface PipeNode {
  id: string
  lane: Lane
  title: string
  /** Short layer tag shown on the box (raw / bronze / silver / gold / contract). */
  tag?: string
  /** Medallion layer the step writes to: colours the box (tint, top edge, tag); the tag text says it too. */
  layer?: Layer
  x: number
  y: number
  /** What it does, 1–2 lines. */
  does: string
  inputs: string[]
  outputs: string[]
  /** Scrapers: where the data comes from and how. */
  sourceUrl?: string
  how?: string
  limit?: string
  /** Detail shows AI shares: add the AI tag + claim line. */
  ai?: boolean
  go?: { label: string; to: string }
  /** Extra nodes lit up with this one (the path to the outputs it feeds). */
  links: string[]
  /** Abbreviations on the box, expanded in its detail (keys of GLOSSARY). */
  terms?: string[]
  /** Short name on the "Data from" line of the dashboard views (outside sources only). */
  short?: string
}

/**
 * Which dashboard view shows data from which outside source (checked against the v2 pages, 25 Nov 2026):
 * rain -> Trust (usable photos in rain, rain line beside the hour photo), Validation by rain; OSM road class -> Trust camera page, Validation by road class,
 * Atlas "primary road" reason; MOT -> Overview coverage, Atlas crash-record districts;
 * OTP 2022 + BMA counts 2026 -> Trust camera page "Traffic counts nearby", Atlas "no traffic count" reason; registry -> Overview 278-camera coverage, Atlas; districts -> Trust
 * districts and outlines, Overview district column, Atlas. LDD land use is used in the analysis only.
 */
export const SOURCE_VIEWS: Record<string, string[]> = {
  src_rain: ['trust', 'validation'],
  src_osm: ['trust', 'validation', 'atlas'],
  src_ldd: [],
  src_mot: ['overview', 'atlas'],
  src_otp: ['trust', 'atlas'],
  src_bma_counts: ['trust', 'atlas'],
  src_registry: ['overview', 'atlas'],
  src_districts: ['trust', 'overview', 'atlas'],
}

// 7 columns of 150 px boxes with 36 px gaps, then the dashboard-view column after a ~115 px gap so the
// five Export -> view arrows have room to fan out.
// Dashboard-view boxes are wider (outW) so their "Built by / Data from" lines wrap to two lines, never cut.
export const CANVAS = { width: 1600, height: 620, boxW: 150, boxH: 64, outW: 196 }
const COL = 186
const colX = (index: number) => 10 + index * COL
/** 8 outside sources share the width before the dashboard-view column (168 px apart, 18 px gaps). */
const srcX = (index: number) => 10 + index * 168

export const OUT_X = 1390
const outY = (index: number) => 50 + index * 121

export const NODES: PipeNode[] = [
  { id: 'images', lane: 'pipeline', layer: 'raw', title: 'CCTV snapshots', tag: 'input', x: colX(0), y: 78, does: 'BMA CCTV still images, one about every 10 minutes per camera, 06–21 h.', inputs: ['cctv_images/ (read-only)'], outputs: ['file list → ingest'], go: { label: 'Go to the result: the cameras in Trust', to: '/trust' }, links: ['ingest'], terms: ['BMA'] },
  { id: 'ingest', lane: 'pipeline', layer: 'bronze', title: 'Ingest + inventory', tag: 'raw → bronze', x: colX(1), y: 78, does: 'Reads camera and time from each file name, finds the real file type, and lists every expected 10-minute slot (missing ones included).', inputs: ['CCTV image files'], outputs: ['bronze inventory'], go: { label: 'Go to the result: planned slots per camera and day (Trust)', to: '/trust' }, links: ['images', 'quality', 'trust'] },
  { id: 'quality', lane: 'pipeline', layer: 'bronze', title: 'Repair + quality gate', tag: 'bronze', x: colX(2), y: 78, does: 'Repairs files without overwriting raw data and labels every slot: usable, missing, blank, frozen, corrupt or blur. Only usable frames go on.', inputs: ['bronze inventory'], outputs: ['frame_quality.json', 'cameras.json (usable share)'], go: { label: 'Go to the result: Trust', to: '/trust' }, links: ['ingest', 'detect', 'export', 'trust'] },
  { id: 'detect', lane: 'pipeline', layer: 'silver', title: 'Detect', tag: 'silver', x: colX(3), y: 78, does: 'A pre-trained detector draws boxes around cars, motorcycles, buses, trucks and people on usable frames; the active detector setting feeds the counts.', inputs: ['usable frames'], outputs: ['detections → frame counts', 'camera_frames.json (boxes on photos)'], go: { label: 'Go to the result: AI vs people by vehicle type', to: `${validationPath()}?view=classes` }, links: ['quality', 'aggregate', 'validate', 'validation'] },
  { id: 'enrich', lane: 'pipeline', layer: 'gold', title: 'Enrich', tag: 'silver → gold', x: colX(4), y: 78, does: 'Joins the scraped context onto every study camera: road, land use, nearest rain gauge, crash records within 500 m, OTP match.', inputs: ['scraped tables (silver)'], outputs: ['camera_context', 'camera_hourly_rain'], go: { label: 'Go to the result: usable photos in rain (Trust)', to: '/trust' }, links: ['aggregate', 'export'], terms: ['OTP'] },
  { id: 'aggregate', lane: 'pipeline', layer: 'gold', title: 'Aggregate + analysis', tag: 'gold', x: colX(5), y: 78, does: 'Turns counts into hourly shares per camera and runs the analysis (street types, rain, count-next list). Detector output, not validated.', inputs: ['frame counts', 'camera context'], outputs: ['camera_hourly_mix', 'street types, rain, survey list'], go: { label: 'Go to the result: street types (exploratory)', to: exploratoryPath() }, ai: true, links: ['detect', 'enrich', 'export', 'exploratory'] },
  { id: 'export', lane: 'pipeline', layer: 'files', title: 'Export', tag: 'output files', x: colX(6), y: 78, does: 'Writes the files the dashboard reads, then checks the files match the agreed format.', inputs: ['gold tables', 'findings'], outputs: ['dashboard/public/data/*.json'], go: { label: 'Go to the result: Overview', to: '/' }, links: ['overview', 'trust', 'validation', 'atlas', 'exploratory'] },

  { id: 'labels', lane: 'check', title: 'Human labels', tag: 'check', x: colX(2), y: 220, does: 'A person counted vehicles on frames blind (an AI labeller was tested too and not accepted).', inputs: ['sampled usable frames'], outputs: ['reference counts'], go: { label: 'Go to the result: the answer (people vs AI)', to: validationPath() }, links: ['validate', 'validation'] },
  { id: 'validate', lane: 'check', title: 'Validation', tag: 'check', x: colX(3), y: 220, does: 'Compares every detector with the human counts under a pass rule written down before the check.', inputs: ['detections', 'human labels'], outputs: ['model_eval.json', 'findings.json (rq1)'], go: { label: 'Go to the result: the answer and the pass rule', to: validationPath() }, links: ['detect', 'labels', 'export', 'validation'] },

  { id: 'src_rain', lane: 'source', short: 'Rain', title: 'BMA rain gauges', x: srcX(0), y: 404, does: 'Rain every 5 minutes per gauge for the data week; gauge locations from each station page.', inputs: [], outputs: ['bma_rain_5min / hourly / stations'], sourceUrl: 'https://weather.bangkok.go.th/rain/RainHistory', how: 'Submits the site’s history search form, one station-day per request; the page shows Buddhist-era years.', limit: 'Rain is from the nearest gauge, not measured at the camera.', go: { label: 'Go to the result: usable photos in rain (Trust)', to: '/trust' }, links: ['enrich', 'aggregate', 'export', 'trust', 'validation'], terms: ['BMA'] },
  { id: 'src_osm', lane: 'source', short: 'OSM', title: 'OpenStreetMap roads', x: srcX(1), y: 404, does: 'Road name, road class, lanes and nearby stops around each camera.', inputs: [], outputs: ['osm_camera'], sourceUrl: 'https://overpass-api.de/api/interpreter', how: 'One Overpass query around each camera.', limit: 'Describes the area today, not exactly August 2026.', go: { label: 'Go to the result: where the AI misses', to: validationPath('day', true) }, links: ['enrich', 'aggregate', 'export', 'validation'] },
  { id: 'src_ldd', lane: 'source', short: 'LDD', title: 'LDD land use', x: srcX(2), y: 404, does: 'Land-use type at the camera and the mix within 200 m.', inputs: [], outputs: ['ldd_landuse'], sourceUrl: 'https://mapportal.ldd.go.th/arcgis/rest/services/Hosted/BKK_gdb/FeatureServer/0/query', how: 'ArcGIS REST API: the Bangkok layer once, then a 200 m circle per camera.', limit: 'A stated limit: most study cameras sit in commercial areas, so the set does not represent residential Bangkok.', links: ['enrich', 'aggregate', 'export'], terms: ['LDD'] },
  { id: 'src_mot', lane: 'source', short: 'MOT', title: 'MOT road crashes', x: srcX(3), y: 404, does: 'Crash records 2025–26 with location, time and vehicles involved.', inputs: [], outputs: ['mot_trams'], sourceUrl: 'https://datagov.mot.go.th/api/3/action/package_show?id=roadaccident', how: 'Open-data API → yearly CSV files.', limit: 'Crash records are counts, not risk; no rates are computed from them.', go: { label: 'Go to the result: crash records far from any camera (Atlas)', to: atlasPath('data_gap') }, links: ['enrich', 'aggregate', 'export', 'atlas', 'overview'], terms: ['MOT'] },
  { id: 'src_otp', lane: 'source', short: 'OTP', title: 'OTP CCTV 2022', x: srcX(4), y: 404, does: 'OTP’s own hourly CCTV measurements from a 2022 study week.', inputs: [], outputs: ['otp_traffic', 'otp_traffic_cameras'], sourceUrl: 'https://data.go.th/api/3/action/package_show?id=otp_66_05', how: 'Open-data API → CSV.', limit: 'From 2022: context and a weak benchmark, not ground truth for 2026.', go: { label: 'Go to the result: cameras with no traffic count nearby', to: atlasPath('count_by_hand') }, links: ['enrich', 'aggregate', 'export', 'atlas'], terms: ['OTP'] },
  { id: 'src_registry', lane: 'source', short: 'Registry', title: 'BMA CCTV registry', x: srcX(5), y: 404, does: 'The BMA list of cameras with district and coordinates.', inputs: [], outputs: ['bma_cctv_registry'], sourceUrl: 'https://data.go.th/api/3/action/package_show?id=bma-cctv', how: 'Open-data API → CSV.', limit: 'Used for coverage and representativeness only.', go: { label: 'Go to the result: coverage on Overview', to: '/' }, links: ['enrich', 'aggregate', 'export', 'overview', 'atlas'], terms: ['BMA'] },
  { id: 'src_districts', lane: 'source', short: 'Districts', title: 'District boundaries', x: srcX(6), y: 404, does: 'Outline and name of each Bangkok district (khet).', inputs: [], outputs: ['bma_districts'], sourceUrl: 'https://overpass-api.de/api/interpreter', how: 'One Overpass query for the district outlines; not an official BMA file.', limit: 'OpenStreetMap outlines.', go: { label: 'Go to the result: districts in Trust', to: '/trust' }, links: ['enrich', 'aggregate', 'export', 'trust', 'overview', 'atlas'] },
  { id: 'src_bma_counts', lane: 'source', short: 'BMA counts', title: 'BMA traffic counts 2026', x: srcX(7), y: 404, does: 'BMA intersection counts, Jan–Jul 2026: cars, vans, buses, minibuses, trucks and three-wheelers in three daytime bands (no motorcycle class).', inputs: [], outputs: ['bma_traffic_counts', 'bma_traffic_points'], sourceUrl: 'https://data.bangkok.go.th/dataset/traffic_volume2569', how: 'Open-data API (CKAN datastore), one request per month.', limit: 'Not the photo week (Aug 2026 not released); 145 intersections, mostly one count day each; no motorcycles.', go: { label: 'Go to the result: cameras with no traffic count nearby', to: atlasPath('count_by_hand') }, links: ['enrich', 'export', 'trust', 'atlas'], terms: ['BMA'] },

  { id: 'overview', lane: 'output', title: 'Overview', x: OUT_X, y: outY(0), does: 'The quick-view hub: headline numbers and what needs attention.', inputs: ['findings.json', 'frame_quality.json', 'atlas.json', 'cameras.json'], outputs: [], go: { label: 'Open Overview', to: '/' }, links: ['export'] },
  { id: 'trust', lane: 'output', title: 'Trust', x: OUT_X, y: outY(1), does: 'Are the photos usable? City → district → camera → day.', inputs: ['frame_quality.json', 'cameras.json', 'camera_frames.json', 'camera_hourly_mix.json (rain)', 'findings.json (photos in rain)'], outputs: [], go: { label: 'Open Trust', to: '/trust' }, links: ['export', 'quality'] },
  { id: 'validation', lane: 'output', title: 'Validation', x: OUT_X, y: outY(2), does: 'Can the AI count? People vs AI and the pre-set rule.', inputs: ['findings.json (rq1)', 'model_eval.json'], outputs: [], go: { label: 'Open Validation', to: validationPath() }, links: ['export', 'validate'] },
  { id: 'atlas', lane: 'output', title: 'Atlas', x: OUT_X, y: outY(3), does: 'What to check, where no OTP 2022 or BMA 2026 traffic count is within 150 m (places that need a traffic study), and which districts have crash records far from cameras. Items are listed from non-detector facts; a people-vs-AI check result quoted in a reason is a validation result, and survey ranks are context only.', inputs: ['atlas.json', 'coverage_points.json'], outputs: [], go: { label: 'Open Atlas', to: '/atlas' }, links: ['export'] },
  { id: 'exploratory', lane: 'output', title: 'Exploratory', x: OUT_X, y: outY(4), does: 'Street types: AI output, not validated.', inputs: ['street_types.json'], outputs: [], go: { label: 'Open Exploratory', to: exploratoryPath() }, links: ['export', 'aggregate'] },
]

export const EDGES: Array<[string, string]> = [
  ['images', 'ingest'], ['ingest', 'quality'], ['quality', 'detect'], ['detect', 'aggregate'], ['enrich', 'aggregate'], ['aggregate', 'export'],
  ['quality', 'export'],
  ['detect', 'validate'], ['labels', 'validate'], ['validate', 'export'],
  ['src_rain', 'enrich'], ['src_osm', 'enrich'], ['src_ldd', 'enrich'], ['src_mot', 'enrich'], ['src_otp', 'enrich'], ['src_registry', 'enrich'], ['src_districts', 'enrich'], ['src_bma_counts', 'enrich'],
  ['export', 'overview'], ['export', 'trust'], ['export', 'validation'], ['export', 'atlas'], ['export', 'exploratory'],
]

export const NODE_BY_ID = new Map(NODES.map((node) => [node.id, node]))
NODES.forEach((node) => PIPELINE_TITLES.set(node.id, node.title))

// Enrich's input count follows the source list above (no hard-coded "7").
export const SOURCE_COUNT = NODES.filter((node) => node.lane === 'source').length
NODE_BY_ID.get('enrich')!.inputs = [`${SOURCE_COUNT} scraped tables (silver)`]

// Hover/selection lights a source's views and a view's sources (the dashed "used in" lines follow the same map).
for (const [sourceId, views] of Object.entries(SOURCE_VIEWS)) {
  const source = NODE_BY_ID.get(sourceId)!
  source.links = [...new Set([...source.links.filter((id) => NODE_BY_ID.get(id)?.lane !== 'output'), ...views])]
  for (const viewId of views) {
    const view = NODE_BY_ID.get(viewId)!
    view.links = [...new Set([...view.links, sourceId])]
  }
}

/** Outside sources whose data a dashboard view shows. */
export function viewSources(viewId: string): PipeNode[] {
  return Object.entries(SOURCE_VIEWS).filter(([, views]) => views.includes(viewId)).map(([id]) => NODE_BY_ID.get(id)!)
}

// "How the data flows": the pipeline from the CCTV images through the medallion stages to the dashboard
// views, with the outside sources feeding Enrich. Every box opens a detail panel (/pipeline/:node) with
// what it does, its files, key numbers read from the JSON, the source link for scrapers, and a link to
// the dashboard view that shows its result.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useReducedMotion } from 'motion/react'
import { ArrowRight, ExternalLink, X } from 'lucide-react'
import { median } from 'd3-array'
import { useAppData } from '../../AppData'
import { useAtlas } from '../../data/atlas'
import { useFindings } from '../../data/findings'
import { useQuality } from '../../data/quality'
import { parsePassRule } from '../../data/modelEval'
import { dayText, fractionToPercent, intText, usableText } from '../../lib/format'
import { GLOSSARY, queueTitle, roadClassLabel } from '../../lib/wording'
import { cameraSetText } from '../../lib/format'
import { pathParts } from '../../routes'
import { PageHeader, Panel } from '../../components/hub'
import { AiTag, evalDetectorText, MetricClaim } from '../../components/ui'
import { NotFoundPage } from '../NotFoundPage'
import { CANVAS, EDGES, NODE_BY_ID, NODES, OUT_X, SOURCE_VIEWS, viewSources, type PipeNode } from './model'
import { COUNT_NEAR_M, useTrafficCounts } from '../../data/trafficCounts'

type Numbers = Array<[string, ReactNode]>

function useNodeNumbers(): Map<string, { short: string; numbers: Numbers }> {
  const { meta, cameras, modelEval } = useAppData()
  const findings = useFindings()
  const quality = useQuality()
  const atlas = useAtlas()
  const counts = useTrafficCounts()
  return useMemo(() => {
    const out = new Map<string, { short: string; numbers: Numbers }>()
    const list = cameras?.list ?? []
    const usable = findings.data?.usable
    const totals = quality.data?.totals
    const verdict = findings.data?.verdict
    const coverage = findings.data?.coverage
    const queue = (id: string) => atlas.data?.queues.find((item) => item.id === id)
    const set = (id: string, short: string, numbers: Numbers) => out.set(id, { short, numbers })

    set('images', list.length ? `${list.length} cameras` : '…', [
      ['Cameras', intText(list.length || null)],
      ['Data week', meta ? `${dayText(meta.dateStart)} – ${dayText(meta.dateEnd)} ${meta.dateStart.slice(0, 4)}` : '…'],
      ['Planned 10-minute slots', intText(usable?.nSlots ?? null)],
    ])
    set('ingest', usable ? `${intText(usable.nSlots)} slots` : '…', [
      ['Planned slots', intText(usable?.nSlots ?? null)],
      ['Missing (no file)', intText(totals?.missing ?? null)],
    ])
    set('quality', usable ? `${usableText(usable.usablePercentage)} usable` : '…', [
      ['Usable', `${intText(usable?.nUsable ?? null)} (${usableText(usable?.usablePercentage ?? null)})`],
      ['Missing', intText(totals?.missing ?? null)], ['Frozen', intText(totals?.frozen ?? null)], ['Blank', intText(totals?.blank ?? null)],
      ['Corrupt', intText(totals?.corrupt ?? null)], ['Blur', intText(totals?.blur ?? null)],
    ])
    set('detect', meta?.detectorName ?? '…', [
      ['Detector behind the site’s AI shares and photo boxes', meta?.detectorName ?? 'Not available'],
      ['Detector in the per-class tables (Validation)', evalDetectorText(modelEval?.config, verdict?.detectorsTested, modelEval?.selectionBasis, verdict?.detectorsPassing) ?? 'Not available'],
      ['Usable frames counted', intText(usable?.nUsable ?? null)],
    ])
    const withRoad = list.filter((camera) => camera.roadClass).length
    const withRain = list.filter((camera) => camera.nearestRainStation).length
    set('enrich', `${list.length || '…'} cameras`, [
      ['Cameras with a road class', intText(withRoad || null)],
      ['Cameras with a nearest rain gauge', intText(withRain || null)],
      ['Cameras with land use', intText(list.filter((camera) => camera.landUse).length || null)],
    ])
    set('aggregate', 'per camera × hour', [
      ['Cameras with an AI share (not validated)', intText(list.filter((camera) => camera.shareMotorcycle != null).length || null)],
    ])
    set('export', meta ? `format ${meta.contractVersion}` : '…', [
      ['Data format version', meta?.contractVersion ?? '…'], ['Generated', meta?.generatedAt.replace('T', ' ') ?? '…'], ['Mock data', meta ? (meta.isMock ? 'yes' : 'no') : '…'],
    ])
    set('labels', modelEval?.framesLabelled != null ? `${modelEval.framesLabelled} frames` : '…', [
      ['Human-labelled frames', intText(modelEval?.framesLabelled ?? null)],
      ['AI labeller accepted', verdict ? (verdict.aiLabellerAccepted ? 'yes' : 'no') : '…'],
    ])
    const rule = parsePassRule(modelEval?.rule ?? null)
    set('validate', verdict ? `${verdict.detectorsPassing} of ${verdict.detectorsTested} pass` : '…', [
      ['Detectors passing the pre-set rule', verdict ? `${verdict.detectorsPassing} of ${verdict.detectorsTested}` : '…'],
      ['Rule (day frames)', rule ? `share within ${rule.maxShareGapPoints} points, count error ≤ ${rule.maxCountErrorPercent}%` : modelEval?.rule ?? '…'],
    ])

    const distances = list.map((camera) => camera.rainStationDistM).filter((value): value is number => value != null)
    const rainUsable = findings.data?.rainUsable
    set('src_rain', withRain ? `${withRain} cameras matched` : '…', [
      ['Cameras with a nearest gauge', intText(withRain || null)],
      ['Median camera-to-gauge distance', distances.length ? `${Math.round(median(distances) ?? 0)} m` : 'Not available'],
      ['Cameras in the rain vs dry usable-photo comparison', intText(rainUsable?.nCameras ?? null)],
    ])
    const roadCounts = new Map<string, number>()
    list.forEach((camera) => { if (camera.roadClass) roadCounts.set(camera.roadClass, (roadCounts.get(camera.roadClass) ?? 0) + 1) })
    set('src_osm', withRoad ? `${withRoad} cameras` : '…', [
      ...[...roadCounts].sort((a, b) => b[1] - a[1]).map(([road, n]): [string, ReactNode] => [roadClassLabel(road), intText(n)]),
    ])
    const landUse = list.filter((camera) => camera.landUse)
    const commercial = landUse.filter((camera) => /commercial/i.test(camera.landUse ?? '')).length
    set('src_ldd', landUse.length ? `${fractionToPercent(commercial / landUse.length)} commercial` : '…', [
      ['Cameras with land use', intText(landUse.length || null)],
      ['In commercial land use', landUse.length ? `${commercial} (${fractionToPercent(commercial / landUse.length)})` : 'Not available'],
    ])
    set('src_mot', coverage?.nRecords != null ? `${intText(coverage.nRecords)} records` : '…', [
      ['Crash records (MOT 2025–26)', intText(coverage?.nRecords ?? null)],
      ['Within 500 m of the 278-camera set', fractionToPercent(coverage?.union500?.share ?? null) ?? 'Not available'],
      ['Within 500 m of our 100 alone', fractionToPercent(coverage?.studyOnly500?.share ?? null) ?? 'Not available'],
      ['Districts with crash records far from any camera (Atlas)', intText(queue('data_gap')?.items.length ?? null)],
    ])
    const countByHand = queue('count_by_hand')
    const qualify = countByHand?.summary.match(/of (\d+) that qualify, cap (\d+)/)
    // Cameras with a real traffic count within 150 m (same rule as the Atlas list "No traffic count nearby").
    const rows = counts.data ? [...counts.data.values()] : []
    const otpNear = rows.filter((row) => row.otp.distM != null && row.otp.distM <= COUNT_NEAR_M).length
    const bmaNear = rows.filter((row) => row.bma.distM != null && row.bma.distM <= COUNT_NEAR_M).length
    const eitherNear = rows.filter((row) => (row.otp.distM ?? Infinity) <= COUNT_NEAR_M || (row.bma.distM ?? Infinity) <= COUNT_NEAR_M).length
    set('src_otp', counts.data ? `near ${otpNear} cameras` : '…', [
      ['Study cameras with an OTP sensor within 150 m', counts.data ? intText(otpNear) : 'Not available'],
      ['…with an OTP or BMA count within 150 m', counts.data ? intText(eitherNear) : 'Not available'],
      ['Atlas: no traffic count nearby', countByHand ? `${countByHand.items.length}${qualify ? ` of ${qualify[1]}` : ''} shown` : 'Not available'],
    ])
    set('src_bma_counts', counts.data ? `near ${bmaNear} cameras` : '…', [
      ['Study cameras with a BMA 2026 count within 150 m', counts.data ? intText(bmaNear) : 'Not available'],
      ['Counted months', 'Jan–Jul 2026 (no August yet)'],
      ['Motorcycles', 'Not counted in this source'],
    ])
    set('src_registry', coverage?.nCamerasUnion != null ? `${coverage.nCamerasUnion} cameras` : '…', [
      ['Camera set for coverage', cameraSetText(coverage?.nCamerasUnion, coverage?.nCamerasStudy) ?? 'Not available'],
    ])
    set('src_districts', cameras ? `${cameras.byDistrict.size} districts used` : '…', [
      ['Districts with study cameras', intText(cameras?.byDistrict.size ?? null)],
      ['Districts with crash records far from any camera (Atlas)', intText(queue('data_gap')?.items.length ?? null)],
    ])

    set('overview', 'hub', [])
    set('trust', usable ? `${usableText(usable.usablePercentage)} usable` : '…', [['Usable slots', usableText(usable?.usablePercentage ?? null)]])
    set('validation', verdict ? `${verdict.detectorsPassing} of ${verdict.detectorsTested} pass` : '…', [['Detectors passing', verdict ? `${verdict.detectorsPassing} of ${verdict.detectorsTested}` : '…']])
    set('atlas', atlas.data ? atlas.data.queues.map((item) => item.items.length).join(' · ') : '…', (atlas.data?.queues ?? []).map((item): [string, ReactNode] => [queueTitle(item), intText(item.items.length)]))
    set('exploratory', 'AI output', [])
    return out
  }, [meta, cameras, modelEval, findings.data, quality.data, atlas.data, counts.data])
}

const { boxW } = CANVAS
/** Horizontal bus the outside sources share on their way up into Enrich (below the accuracy row). */
const BUS_Y = 346

/** Box heights are measured after render (boxes grow with their text); edges use them. */
type Heights = Map<string, number>

function edgePath(from: PipeNode, to: PipeNode, heights: Heights): string {
  const boxH = Math.max(heights.get(from.id) ?? CANVAS.boxH, 1)
  const toH = Math.max(heights.get(to.id) ?? CANVAS.boxH, 1)
  const dx = to.x - from.x
  const dy = to.y - from.y
  if (Math.abs(dy) < 20 && dx > boxW * 2) {
    // Same row, skipping boxes: a curve above the row. A longer skip curves higher (its peak is 3/4 of the
    // control height), so the nested skips (quality -> export around detect -> aggregate) never touch.
    const x1 = from.x + boxW / 2
    const x2 = to.x + boxW / 2
    const span = Math.round(dx / (boxW + 36))
    const top = from.y - 30 - Math.max(0, span - 2) * 17
    return `M ${x1} ${from.y} C ${x1} ${top}, ${x2} ${top}, ${x2} ${to.y}`
  }
  if (from.lane === 'pipeline' && to.lane === 'output') {
    // Export -> views: a smooth curve into each view box. Start points are spread down Export's right edge
    // (top view leaves highest), so the five curves never sit on top of each other.
    const outputs = NODES.filter((node) => node.lane === 'output')
    const order = outputs.indexOf(to)
    const x1 = from.x + boxW
    const y1 = from.y + boxH * (0.1 + (0.8 * order) / Math.max(1, outputs.length - 1))
    const x2 = to.x
    const y2 = to.y + toH / 2 - Math.min(10, toH / 2 - 8)
    const mid = (x1 + x2) / 2
    return `M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`
  }
  if (Math.abs(dy) < 20) {
    const x1 = from.x + boxW
    const y1 = from.y + boxH / 2
    const x2 = to.x
    const y2 = to.y + toH / 2
    const mid = (x1 + x2) / 2
    return `M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`
  }
  if (to.lane === 'pipeline' && from.lane === 'check') {
    // validate → export: right side up into the target's bottom.
    const x1 = from.x + boxW
    const y1 = from.y + boxH / 2
    const x2 = to.x + boxW / 2
    const y2 = to.y + toH
    return `M ${x1} ${y1} C ${x2} ${y1}, ${x2} ${y1}, ${x2} ${y2}`
  }
  if (from.lane === 'source') {
    const x1 = from.x + boxW / 2
    const x2 = to.x + boxW / 2
    return `M ${x1} ${from.y} V ${BUS_Y + 8} Q ${x1} ${BUS_Y} ${x1 + Math.sign(x2 - x1) * 8} ${BUS_Y} H ${x2 - Math.sign(x2 - x1) * 8} Q ${x2} ${BUS_Y} ${x2} ${BUS_Y - 8} V ${to.y + toH}`
  }
  const up = dy < 0
  const x1 = from.x + boxW / 2
  const y1 = up ? from.y : from.y + boxH
  const x2 = to.x + boxW / 2
  const y2 = up ? to.y + toH : to.y
  const midY = (y1 + y2) / 2
  return `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`
}

/** The outside-sources label sits at the bottom; the dashed lines dip just above it. */
const SOURCES_LABEL_Y = CANVAS.height - 26

/** Dashed "used in" line: from under a source box, sweeping below the source row, up into a view's left side. */
function usesPath(source: PipeNode, view: PipeNode, heights: Heights): string {
  const sH = heights.get(source.id) ?? CANVAS.boxH
  const vH = heights.get(view.id) ?? CANVAS.boxH
  const x1 = source.x + boxW / 2
  const y1 = source.y + sH
  const x2 = view.x
  const y2 = view.y + vH / 2
  // Route: down to a lane under the source row, right to a channel just left of the views, up, then into the
  // view. Corners are smooth curves (r = 22); nothing crosses a box, and lines to the same view share the channel.
  // Each source has its own lane height and each view its own riser, so bundled lines stay 5-7 px apart;
  // the dashed line enters the view below its middle, away from the solid Export curve (which enters above).
  const sources = NODES.filter((node) => node.lane === 'source')
  const views = NODES.filter((node) => node.lane === 'output')
  const bus = SOURCES_LABEL_Y - 10 - sources.indexOf(source) * 7
  const trunk = OUT_X - 12 - views.indexOf(view) * 11
  const yIn = y2 + Math.min(14, vH / 2 - 8)
  const r = 16
  return `M ${x1} ${y1} V ${bus - r} Q ${x1} ${bus} ${x1 + r} ${bus} H ${trunk - r} Q ${trunk} ${bus} ${trunk} ${bus - r} V ${yIn + r} Q ${trunk} ${yIn} ${trunk + 8} ${yIn} H ${x2}`
}

/** Processing and check steps that feed a dashboard view directly (besides Export), so a trace never breaks. */
function builtBy(viewId: string): PipeNode[] {
  return NODES.filter((node) => (node.lane === 'pipeline' || node.lane === 'check') && node.id !== 'export' && node.links.includes(viewId))
}

/**
 * The details drawer (360 px wide on screen) never covers the Dashboard-views column: it goes to the far left,
 * or just left of that column ('mid'), whichever hides fewer of the opened box's lit boxes.
 */
function drawerSide(active: string, scale: number): 'left' | 'mid' {
  const lit = litNodes(active)
  const reach = (360 + 20) / Math.max(0.3, scale)
  const midEnd = OUT_X - 10 / Math.max(0.3, scale)
  const hidden = (side: 'left' | 'mid') => NODES.filter((node) => lit.has(node.id) && node.lane !== 'output' && (side === 'left' ? node.x < reach : node.x + boxW > midEnd - reach && node.x < midEnd)).length
  return hidden('left') < hidden('mid') ? 'left' : 'mid'
}

const DOWN = new Map<string, string[]>()
const UP = new Map<string, string[]>()
EDGES.forEach(([from, to]) => {
  DOWN.set(from, [...(DOWN.get(from) ?? []), to])
  UP.set(to, [...(UP.get(to) ?? []), from])
})
function reach(start: string, graph: Map<string, string[]>): Set<string> {
  const seen = new Set<string>([start])
  const queue = [start]
  while (queue.length) for (const next of graph.get(queue.shift()!) ?? []) if (!seen.has(next)) { seen.add(next); queue.push(next) }
  return seen
}
/**
 * Boxes lit for the active box: its anchors (itself, its links, and for a source or view the partners in
 * SOURCE_VIEWS) plus every box on a directed path from one anchor to another, so a lit path never breaks.
 */
function litNodes(active: string | null): Set<string> {
  if (!active) return new Set()
  const node = NODE_BY_ID.get(active)
  if (!node) return new Set()
  const anchors = new Set<string>([active, ...node.links])
  if (node.lane === 'source') (SOURCE_VIEWS[active] ?? []).forEach((id) => anchors.add(id))
  if (node.lane === 'output') viewSources(active).forEach((source) => anchors.add(source.id))
  const views = [...anchors].filter((id) => NODE_BY_ID.get(id)?.lane === 'output')
  const fromAnchors = new Set<string>()
  const toAnchors = new Set<string>()
  anchors.forEach((id) => {
    reach(id, DOWN).forEach((n) => fromAnchors.add(n))
    reach(id, UP).forEach((n) => toAnchors.add(n))
  })
  const lit = new Set<string>(anchors)
  NODES.forEach((n) => {
    // A view is only lit when it is an anchor (otherwise Export would light all five).
    if (n.lane === 'output' && !views.includes(n.id)) return
    if (fromAnchors.has(n.id) && toAnchors.has(n.id)) lit.add(n.id)
  })
  return lit
}

const LANES = [
  { label: 'Image pipeline (medallion: raw → bronze → silver → gold)', y: 8 },
  { label: 'Accuracy check', y: 194 },
  { label: `Outside sources (${NODES.filter((node) => node.lane === 'source').length} scrapers, cached, at most 1 request per second)`, y: SOURCES_LABEL_Y },
]

/** Key for the four box styles and the lines (the boxes differ by fill and border, never colour alone). */
function PipeLegend() {
  return (
    <ul className="legend legend-compact pipe-legend" aria-label="Pipeline key">
      <li><span className="pipe-swatch lane-pipeline is-layers" aria-hidden="true" />Processing step (colour = data layer)</li>
      <li><span className="pipe-swatch lane-check" aria-hidden="true" />Accuracy check</li>
      <li><span className="pipe-swatch lane-source" aria-hidden="true" />Outside source (dashed)</li>
      <li><span className="pipe-swatch lane-output" aria-hidden="true" />Dashboard view</li>
      <li><span className="pipe-swatch-line" aria-hidden="true" />Data flows (arrow)</li>
      <li><span className="pipe-swatch-uses" aria-hidden="true" />Hover a source or view: which view uses which source</li>
    </ul>
  )
}

export function PipelinePage() {
  const location = useLocation()
  const navigate = useNavigate()
  const reduce = useReducedMotion()
  const numbers = useNodeNumbers()
  const [hovered, setHovered] = useState<string | null>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(1)
  const [needsScroll, setNeedsScroll] = useState(false)
  // While the flow re-zooms (box opened or closed) the old width briefly overflows: hide the sideways
  // scrollbar for the length of the transition so it never flashes.
  const [settling, setSettling] = useState(false)
  const [heights, setHeights] = useState<Heights>(new Map())
  const nodeId = pathParts(location.pathname)[1] ?? null
  const selected = nodeId ? NODE_BY_ID.get(nodeId) ?? null : null

  useLayoutEffect(() => {
    const element = wrapRef.current
    if (!element) return
    // Fill the panel on wide screens. With a box open the details take the right column, so the whole flow
    // zooms out to fit beside them (down to 0.55x); otherwise below 0.5x (about 860 px of panel) narrow windows scroll sideways, with a hint.
    const minScale = 0.5
    const update = () => {
      setScale(Math.max(minScale, Math.min(1.2, element.clientWidth / CANVAS.width)))
      setNeedsScroll(element.clientWidth < CANVAS.width * minScale - 1)
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    setSettling(true)
    const timer = window.setTimeout(() => setSettling(false), 460)
    return () => { observer.disconnect(); window.clearTimeout(timer) }
  }, [selected != null])

  // Every zoom change animates the canvas (0.38 s): keep the sideways scrollbar hidden until it settles.
  useEffect(() => {
    setSettling(true)
    const timer = window.setTimeout(() => setSettling(false), 460)
    return () => window.clearTimeout(timer)
  }, [scale])

  // If the flow still does not fit (very narrow window), scroll it so the opened box sits in view, without dragging.
  useEffect(() => {
    const element = wrapRef.current
    if (!element || !selected || settling || element.scrollWidth <= element.clientWidth + 1) return
    const centre = (selected.x + boxW / 2) * scale
    element.scrollTo({ left: Math.max(0, centre - element.clientWidth / 2), behavior: reduce ? 'auto' : 'smooth' })
  }, [selected, scale, reduce, settling])

  // Measure each box (unscaled layout size) whenever its text can change.
  useLayoutEffect(() => {
    const next: Heights = new Map()
    NODES.forEach((node) => {
      const element = document.getElementById(`pipe-${node.id}`)
      if (element) next.set(node.id, element.offsetHeight)
    })
    setHeights((current) => (NODES.every((node) => current.get(node.id) === next.get(node.id)) ? current : next))
  }, [numbers])

  // Escape closes the detail and returns focus to the box of the node in the route at that moment.
  const nodeRef = useRef<string | null>(null)
  nodeRef.current = selected?.id ?? null
  const [returnFocus, setReturnFocus] = useState<string | null>(null)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !nodeRef.current) return
      // Escape in a text field (e.g. the header camera search) belongs to that field.
      const target = event.target
      if (target instanceof Element && target.closest('input, textarea, select, [contenteditable="true"]')) return
      setReturnFocus(nodeRef.current)
      navigate('/pipeline')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [navigate])
  // When the detail opens below the diagram (narrow layout), bring it into view.
  useEffect(() => {
    if (!selected) return
    const element = document.getElementById('pipe-detail')
    if (!element) return
    const rect = element.getBoundingClientRect()
    const below = wrapRef.current ? rect.top >= wrapRef.current.getBoundingClientRect().bottom : false
    if (below && rect.top > window.innerHeight * 0.5) element.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })
  }, [selected, reduce])
  useEffect(() => {
    if (!returnFocus || selected) return
    document.getElementById(`pipe-${returnFocus}`)?.focus()
    setReturnFocus(null)
  }, [returnFocus, selected])

  if (nodeId && !selected) return <NotFoundPage message={`No pipeline step “${nodeId}”.`} />

  // Boxes that feed this one's output (for steps with no dashboard view of their own).
  const nextTitles = selected ? EDGES.filter(([from]) => from === selected.id).map(([, to]) => NODE_BY_ID.get(to)?.title).filter(Boolean) : []

  const active = hovered ?? selected?.id ?? null
  const lit = litNodes(active)
  const sources = NODES.filter((node) => node.lane === 'source').length
  const outputs = NODES.filter((node) => node.lane === 'output').length
  const images = numbers.get('images')

  return (
    <div className="stack-tight">
      <PageHeader
        title="How the data flows"
        answer={`From ${images?.numbers[2]?.[1] ?? '…'} planned snapshots of ${images?.short ?? '…'} and ${sources} outside sources to ${outputs} dashboard views (4 pages plus the Exploratory tab in Validation). Click any box.`}
        aside={selected?.ai ? <AiTag /> : undefined}
      />
      <div className={`pipe-layout${selected ? ' has-detail' : ''}`} style={{ '--pipe-mid-right': `${Math.round((CANVAS.width - OUT_X) * scale + 24)}px` } as CSSProperties}>
        <Panel title="Pipeline" sub="Click a box for details; hover one to light its path to the dashboard views.">
          <PipeLegend />
          {needsScroll ? <p className="pipe-scroll-hint">The flow is wider than the window: scroll it sideways.</p> : null}
          <div ref={wrapRef} className={`pipe-wrap${settling ? ' is-settling' : ''}`} style={{ height: CANVAS.height * scale + 12 }}>
            <div className="pipe-sizer" style={{ width: CANVAS.width * scale, height: CANVAS.height * scale }} aria-hidden="true" />
            <div className="pipe-canvas" style={{ width: CANVAS.width, height: CANVAS.height, transform: `scale(${scale})` }}>
              <span className="pipe-lane pipe-lane-layers" style={{ top: 8 }}>
                Image pipeline: <span className="layer-chip layer-raw">Raw</span>→<span className="layer-chip layer-bronze">Bronze</span>→<span className="layer-chip layer-silver">Silver</span>→<span className="layer-chip layer-gold">Gold</span>→<span className="layer-chip layer-files">Output files</span>
              </span>
              {LANES.slice(1).map((lane) => <span key={lane.label} className="pipe-lane" style={{ top: lane.y }}>{lane.label}</span>)}
              <span className="pipe-lane" style={{ top: 8, left: OUT_X }}>Dashboard views</span>
              <svg className="pipe-edges" width={CANVAS.width} height={CANVAS.height} aria-hidden="true">
                <defs>
                  <marker id="pipe-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" className="pipe-arrow" /></marker>
                  <marker id="pipe-arrow-lit" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" className="pipe-arrow-lit" /></marker>
                </defs>
                {active && (NODE_BY_ID.get(active)?.lane === 'source' || NODE_BY_ID.get(active)?.lane === 'output')
                  ? Object.entries(SOURCE_VIEWS).flatMap(([sourceId, views]) => views
                    .filter((viewId) => active === sourceId || active === viewId)
                    .map((viewId) => (
                      <path key={`uses-${sourceId}-${viewId}`} className="pipe-uses" d={usesPath(NODE_BY_ID.get(sourceId)!, NODE_BY_ID.get(viewId)!, heights)} markerEnd="url(#pipe-arrow-lit)" />
                    )))
                  : null}
                {[...EDGES].sort((a, b) => Number(lit.has(a[0]) && lit.has(a[1])) - Number(lit.has(b[0]) && lit.has(b[1]))).map(([fromId, toId]) => {
                  const from = NODE_BY_ID.get(fromId)!
                  const to = NODE_BY_ID.get(toId)!
                  const d = edgePath(from, to, heights)
                  const on = lit.has(fromId) && lit.has(toId)
                  return (
                    <g key={`${fromId}-${toId}`} className={`pipe-edge${on ? ' is-lit' : ''}${active && !on ? ' is-dim' : ''}`}>
                      <path d={d} markerEnd={on ? 'url(#pipe-arrow-lit)' : 'url(#pipe-arrow)'} />
                      {on && !reduce && Math.hypot(to.x - from.x, to.y - from.y) > boxW * 1.6 ? (
                        <circle r={3} className="pipe-dot">
                          <animateMotion dur="1.8s" repeatCount="indefinite" path={d} />
                        </circle>
                      ) : null}
                    </g>
                  )
                })}
              </svg>
              {NODES.map((node) => {
                const info = numbers.get(node.id)
                const isLit = lit.has(node.id)
                return (
                  <button
                    key={node.id}
                    id={`pipe-${node.id}`}
                    type="button"
                    className={`pipe-box lane-${node.lane}${node.layer ? ` layer-${node.layer}` : ''}${selected?.id === node.id ? ' is-selected' : ''}${isLit ? ' is-lit' : ''}${active && !isLit ? ' is-dim' : ''}`}
                    style={{ left: node.x, top: node.y, width: node.lane === 'output' ? CANVAS.outW : boxW, minHeight: CANVAS.boxH }}
                    onMouseEnter={() => setHovered(node.id)}
                    onMouseLeave={() => setHovered(null)}
                    onFocus={() => setHovered(node.id)}
                    onBlur={() => setHovered(null)}
                    onClick={() => navigate(`/pipeline/${node.id}`)}
                    aria-pressed={selected?.id === node.id}
                    title={`${node.title}: open details`}
                  >
                    {node.tag ? <span className="pipe-tag">{node.tag}</span> : null}
                    <span className="pipe-title">{node.title}</span>
                    <span className="pipe-metric num">{info?.short ?? ''}</span>
                    {node.lane === 'source' ? (
                      <span className="pipe-uses-line">{(SOURCE_VIEWS[node.id] ?? []).length ? `Used in: ${SOURCE_VIEWS[node.id].map((id) => NODE_BY_ID.get(id)?.title).join(', ')}` : 'Used in: analysis only'}</span>
                    ) : null}
                    {node.lane === 'output' && builtBy(node.id).length ? (
                      <span className="pipe-uses-line">Built by: {builtBy(node.id).map((step) => step.title).join(', ')}</span>
                    ) : null}
                    {node.lane === 'output' && viewSources(node.id).length ? (
                      <span className="pipe-uses-line">Data from: {viewSources(node.id).map((source) => source.short).join(', ')}</span>
                    ) : null}
                  </button>
                )
              })}
            </div>
          </div>
        </Panel>

        {selected ? (
          <Panel
            key={selected.id}
            id="pipe-detail"
            className={`pipe-detail is-${drawerSide(selected.id, scale)}`}
            title={selected.title}
            sub={selected.tag ?? (selected.lane === 'source' ? 'Outside source' : selected.lane === 'output' ? 'Dashboard view' : undefined)}
            tools={<Link to="/pipeline" className="panel-go" aria-label="Close details"><X size={15} aria-hidden="true" /></Link>}
          >
            <p className="pipe-does">{selected.does}</p>
            {selected.terms?.length ? <p className="pipe-terms muted">{selected.terms.map((term) => <span key={term}><strong>{term}</strong>: {GLOSSARY[term]}. </span>)}</p> : null}
            {(numbers.get(selected.id)?.numbers.length ?? 0) > 0 ? (
              <dl className="pipe-numbers">
                {numbers.get(selected.id)!.numbers.map(([label, value]) => <div key={label}><dt>{label}</dt><dd className="num">{value}</dd></div>)}
              </dl>
            ) : null}
            {selected.lane === 'output' ? (
              <dl className="pipe-trace">
                <div><dt>Built by</dt><dd>Export{builtBy(selected.id).length ? `, with ${builtBy(selected.id).map((step) => step.title).join(', ')}` : ''}</dd></div>
                <div><dt>Data from</dt><dd>CCTV snapshots{viewSources(selected.id).length ? `, plus outside sources: ${viewSources(selected.id).map((source) => source.title).join(', ')}` : ''}</dd></div>
              </dl>
            ) : null}
            {selected.inputs.length ? <p className="pipe-files"><strong>In:</strong> {selected.inputs.join(', ')}</p> : null}
            {selected.outputs.length ? <p className="pipe-files"><strong>Out:</strong> {selected.outputs.join(', ')}</p> : null}
            {selected.sourceUrl ? (
              <div className="pipe-source">
                <p><strong>How we get it:</strong> {selected.how}</p>
                <p><a href={selected.sourceUrl} target="_blank" rel="noreferrer">{selected.sourceUrl.replace(/^https?:\/\//, '').split('?')[0]} <ExternalLink size={12} aria-hidden="true" /></a></p>
                <p className="muted">Raw responses are cached with their fetch time; at most 1 request per second.</p>
              </div>
            ) : null}
            {selected.limit ? <p className="note"><span>{selected.limit}</span></p> : null}
            {selected.ai ? <div className="pipe-ai"><AiTag compact /><MetricClaim /></div> : null}
            {selected.go ? <Link className="explore-link" to={selected.go.to}>{selected.go.label} <ArrowRight size={15} aria-hidden="true" /></Link> : (
              <p className="muted pipe-internal">Internal step: no dashboard view shows this output directly; it is used by {nextTitles.join(', ') || 'the next step'}.</p>
            )}
          </Panel>
        ) : null}
      </div>
    </div>
  )
}

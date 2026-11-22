// "How the data flows": the pipeline from the CCTV images through the medallion stages to the dashboard
// views, with the 7 outside sources feeding Enrich. Every box opens a detail panel (/pipeline/:node) with
// what it does, its files, key numbers read from the JSON, the source link for scrapers, and a link to
// the dashboard view that shows its result.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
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
import { CANVAS, EDGES, NODE_BY_ID, NODES, OUT_X, type PipeNode } from './model'

type Numbers = Array<[string, ReactNode]>

function useNodeNumbers(): Map<string, { short: string; numbers: Numbers }> {
  const { meta, cameras, modelEval } = useAppData()
  const findings = useFindings()
  const quality = useQuality()
  const atlas = useAtlas()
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
    set('src_otp', countByHand ? `${countByHand.items.length} count sites` : '…', [
      ['Cameras in the count-by-hand queue', countByHand ? `${countByHand.items.length} listed${qualify ? ` (${qualify[1]} qualify, cap ${qualify[2]})` : ''}` : 'Not available'],
      ['…with no OTP sensor within 150 m', intText(countByHand ? countByHand.items.filter((item) => item.reasons.some((reason) => reason.code === 'no_otp_sensor')).length : null)],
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
  }, [meta, cameras, modelEval, findings.data, quality.data, atlas.data])
}

const { boxW } = CANVAS
/** Horizontal bus the outside sources share on their way up into Enrich (below the accuracy row). */
const BUS_Y = 322

/** Box heights are measured after render (boxes grow with their text); edges use them. */
type Heights = Map<string, number>

function edgePath(from: PipeNode, to: PipeNode, heights: Heights): string {
  const boxH = Math.max(heights.get(from.id) ?? CANVAS.boxH, 1)
  const toH = Math.max(heights.get(to.id) ?? CANVAS.boxH, 1)
  const dx = to.x - from.x
  const dy = to.y - from.y
  if (Math.abs(dy) < 20 && dx > boxW * 2) {
    // Same row, skipping boxes: arc above the row.
    const x1 = from.x + boxW / 2
    const x2 = to.x + boxW / 2
    const top = from.y - 26
    return `M ${x1} ${from.y} C ${x1} ${top}, ${x2} ${top}, ${x2} ${to.y}`
  }
  if (Math.abs(dy) < 20 || (from.lane === 'pipeline' && to.lane === 'output')) {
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

const LANES = [
  { label: 'Image pipeline (medallion: raw → bronze → silver → gold)', y: 8 },
  { label: 'Accuracy check', y: 170 },
  { label: `Outside sources (${NODES.filter((node) => node.lane === 'source').length} scrapers, cached, at most 1 request per second)`, y: 486 },
]

/** Key for the four box styles and the lines (the boxes differ by fill and border, never colour alone). */
function PipeLegend() {
  return (
    <ul className="legend legend-compact pipe-legend" aria-label="Pipeline key">
      <li><span className="pipe-swatch lane-pipeline" aria-hidden="true" />Processing step</li>
      <li><span className="pipe-swatch lane-check" aria-hidden="true" />Accuracy check</li>
      <li><span className="pipe-swatch lane-source" aria-hidden="true" />Outside source (dashed)</li>
      <li><span className="pipe-swatch lane-output" aria-hidden="true" />Dashboard view</li>
      <li><span className="pipe-swatch-line" aria-hidden="true" />Data flows (arrow)</li>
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
  const [heights, setHeights] = useState<Heights>(new Map())
  const nodeId = pathParts(location.pathname)[1] ?? null
  const selected = nodeId ? NODE_BY_ID.get(nodeId) ?? null : null

  useLayoutEffect(() => {
    const element = wrapRef.current
    if (!element) return
    const update = () => setScale(Math.min(1.2, element.clientWidth / CANVAS.width))
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => observer.disconnect()
  }, [selected != null])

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
  const lit = new Set<string>(active ? [active, ...(NODE_BY_ID.get(active)?.links ?? [])] : [])
  const sources = NODES.filter((node) => node.lane === 'source').length
  const outputs = NODES.filter((node) => node.lane === 'output').length
  const images = numbers.get('images')

  return (
    <div className="stack-tight">
      <PageHeader
        title="How the data flows"
        answer={`From ${images?.numbers[2]?.[1] ?? '…'} planned snapshots of ${images?.short ?? '…'} and ${sources} outside sources to ${outputs} dashboard views. Click any box.`}
        aside={selected?.ai ? <AiTag /> : undefined}
      />
      <div className={`pipe-layout${selected ? ' has-detail' : ''}`}>
        <Panel title="Pipeline" sub="Click a box for details; hover one to light its path to the dashboard views." tools={<PipeLegend />}>
          <div ref={wrapRef} className="pipe-wrap" style={{ height: CANVAS.height * scale }}>
            <div className="pipe-canvas" style={{ width: CANVAS.width, height: CANVAS.height, transform: `scale(${scale})` }}>
              {LANES.map((lane) => <span key={lane.label} className="pipe-lane" style={{ top: lane.y }}>{lane.label}</span>)}
              <span className="pipe-lane" style={{ top: 8, left: OUT_X }}>Dashboard views</span>
              <svg className="pipe-edges" width={CANVAS.width} height={CANVAS.height} aria-hidden="true">
                <defs>
                  <marker id="pipe-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" className="pipe-arrow" /></marker>
                </defs>
                {[...EDGES].sort((a, b) => Number(lit.has(a[0]) && lit.has(a[1])) - Number(lit.has(b[0]) && lit.has(b[1]))).map(([fromId, toId]) => {
                  const from = NODE_BY_ID.get(fromId)!
                  const to = NODE_BY_ID.get(toId)!
                  const d = edgePath(from, to, heights)
                  const on = lit.has(fromId) && lit.has(toId)
                  return (
                    <g key={`${fromId}-${toId}`} className={`pipe-edge${on ? ' is-lit' : ''}${active && !on ? ' is-dim' : ''}`}>
                      <path d={d} markerEnd="url(#pipe-arrow)" />
                      {on && !reduce ? (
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
                    className={`pipe-box lane-${node.lane}${selected?.id === node.id ? ' is-selected' : ''}${isLit ? ' is-lit' : ''}${active && !isLit ? ' is-dim' : ''}`}
                    style={{ left: node.x, top: node.y, width: boxW, minHeight: CANVAS.boxH }}
                    onMouseEnter={() => setHovered(node.id)}
                    onMouseLeave={() => setHovered(null)}
                    onFocus={() => setHovered(node.id)}
                    onBlur={() => setHovered(null)}
                    onClick={() => navigate(`/pipeline/${node.id}`)}
                    aria-pressed={selected?.id === node.id}
                    aria-label={`${node.title}${info?.short ? `: ${info.short}` : ''}. Open details`}
                  >
                    {node.tag ? <span className="pipe-tag">{node.tag}</span> : null}
                    <span className="pipe-title">{node.title}</span>
                    <span className="pipe-metric num">{info?.short ?? ''}</span>
                  </button>
                )
              })}
            </div>
          </div>
        </Panel>

        {selected ? (
          <Panel
            id="pipe-detail"
            className="pipe-detail"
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

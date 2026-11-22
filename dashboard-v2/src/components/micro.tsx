// Micro charts for KPI tiles and small widgets (≈ 84 × 34). Decorative copies of numbers already shown
// as text in the tile, so they are aria-hidden by the tile; titles still help mouse users.

import { useChartTip } from './ChartTip'

const W = 84
const H = 34

/** Column spark: one bar per value on a [min, max] domain; `highlight` index at full ink. */
export function Spark({ values, domain, labels, highlight }: { values: Array<number | null>; domain?: [number, number]; labels?: string[]; highlight?: number }) {
  const finite = values.filter((value): value is number => value != null && Number.isFinite(value))
  const [low, high] = domain ?? [Math.min(...finite), Math.max(...finite)]
  const span = high - low || 1
  const band = W / Math.max(1, values.length)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" height="100%" className="spark">
      {values.map((value, index) => {
        if (value == null) return <rect key={index} x={index * band + 1} y={H - 2} width={band - 2} height={2} className="spark-na" />
        const h = Math.max(2, ((value - low) / span) * (H - 4) + 2)
        return (
          <rect key={index} x={index * band + 1} y={H - h} width={Math.max(2, band - 2)} height={h} rx={1.5} className={index === highlight ? 'spark-bar is-low' : 'spark-bar'}>
            {labels?.[index] ? <title>{labels[index]}</title> : null}
          </rect>
        )
      })}
    </svg>
  )
}

export interface StackPart {
  key: string
  value: number
  className: string
  label?: string
}

/**
 * One horizontal 100% bar. Segment labels use the shared chart tooltip; `interactive` also makes each
 * segment focusable (only where the bar is not inside a link, e.g. not in a KPI tile).
 */
export function MiniStack({ parts, height = 10, interactive = false }: { parts: StackPart[]; height?: number; interactive?: boolean }) {
  const tipProps = useChartTip()
  const total = parts.reduce((sum, part) => sum + part.value, 0) || 1
  return (
    <span className="mini-stack" style={{ height }}>
      {parts.filter((part) => part.value > 0).map((part) => (
        <span key={part.key} className={`mini-seg ${part.className}${interactive ? ' mark-focus' : ''}`} style={{ width: `${(part.value / total) * 100}%` }} role={part.label ? 'img' : undefined} {...(part.label ? tipProps(part.label, interactive) : {})} />
      ))}
    </span>
  )
}

/** People (filled) vs AI (hollow) on a fixed 0–max % axis. */
export function MiniDumbbell({ people, ai, max = 50 }: { people: number; ai: number; max?: number }) {
  const x = (value: number) => 4 + (Math.min(value, max) / max) * (W - 8)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" height="100%" className="mini-dumbbell">
      <line x1={4} x2={W - 4} y1={H / 2} y2={H / 2} className="md-axis" />
      <line x1={x(ai)} x2={x(people)} y1={H / 2} y2={H / 2} className="md-connect" />
      <circle cx={x(people)} cy={H / 2} r={4.5} className="md-people" />
      <circle cx={x(ai)} cy={H / 2} r={4} className="md-ai" />
    </svg>
  )
}

/** n dots, `filled` of them inked (e.g. detectors passing). */
export function DotRow({ n, filled }: { n: number; filled: number }) {
  const gap = W / Math.max(1, n)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" height="100%" className="dot-row">
      {Array.from({ length: n }, (_, index) => (
        <circle key={index} cx={gap * index + gap / 2} cy={H / 2} r={Math.min(5, gap / 2 - 1)} className={index < filled ? 'dr-on' : 'dr-off'} />
      ))}
    </svg>
  )
}

/** Two horizontal bars on 0–100% (e.g. coverage: 278-camera set vs our 100). */
export function MiniBars({ values }: { values: Array<{ value: number; className: string }> }) {
  const rowH = H / Math.max(1, values.length)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" height="100%" className="mini-bars">
      {values.map((item, index) => (
        <g key={index}>
          <rect x={0} y={index * rowH + 3} width={W} height={rowH - 6} rx={2} className="mb-track" />
          <rect x={0} y={index * rowH + 3} width={Math.max(2, (item.value / 100) * W)} height={rowH - 6} rx={2} className={item.className} />
        </g>
      ))}
    </svg>
  )
}

// Small chart primitives built from positioned elements on a fixed axis. Marks are keyed by id and tween
// their position on change (object constancy); prefers-reduced-motion makes them instant (MotionConfig).
import type { ReactNode } from 'react'
import { motion } from 'motion/react'
import { scaleLinear } from 'd3-scale'
import { formatPercent } from '../lib/format'
import { useChartTip } from './ChartTip'

const TWEEN = { type: 'tween', duration: 0.28, ease: [0.2, 0, 0, 1] } as const

export function useAxis(domain: [number, number]) {
  const scale = scaleLinear().domain(domain).range([0, 100]).clamp(true)
  return (value: number) => `${scale(value)}%`
}

export function AxisTicks({ domain, ticks, format }: { domain: [number, number]; ticks: number[]; format: (value: number) => string }) {
  const pos = useAxis(domain)
  return (
    <div className="axis-ticks" aria-hidden="true">
      {ticks.map((tick) => (
        <span key={tick} className="axis-tick" style={{ left: pos(tick) }}>{format(tick)}</span>
      ))}
    </div>
  )
}

function Gridlines({ domain, ticks }: { domain: [number, number]; ticks: number[] }) {
  const pos = useAxis(domain)
  return (
    <>
      {ticks.map((tick) => <span key={tick} className="gridline" style={{ left: pos(tick) }} aria-hidden="true" />)}
    </>
  )
}

export interface TrackMark {
  key: string
  value: number
  range?: [number, number] | null
  className: string
  /** Hollow marks (AI) vs filled (people); shape differs as well as colour. */
  hollow?: boolean
  /** Tooltip + accessible name; makes the mark focusable (shared chart tooltip). */
  tip?: string
}

/** One horizontal track with dots and optional 95% whiskers on a fixed domain. */
export function Track({ domain, ticks, marks, connect, height = 22 }: { domain: [number, number]; ticks: number[]; marks: TrackMark[]; connect?: [number, number]; height?: number }) {
  const tipProps = useChartTip()
  const pos = useAxis(domain)
  const scale = (value: number) => parseFloat(pos(value))
  return (
    <div className="track" style={{ height }}>
      <Gridlines domain={domain} ticks={ticks} />
      <span className="track-base" aria-hidden="true" />
      {connect ? (
        <motion.span
          className="track-connect"
          initial={false}
          animate={{ left: `${Math.min(scale(connect[0]), scale(connect[1]))}%`, width: `${Math.abs(scale(connect[1]) - scale(connect[0]))}%` }}
          transition={TWEEN}
          aria-hidden="true"
        />
      ) : null}
      {marks.map((mark) => (
        <span key={mark.key} className={`track-mark ${mark.className}`} aria-hidden={mark.tip ? undefined : true}>
          {mark.range ? (
            <motion.span
              className="track-range"
              initial={false}
              animate={{ left: `${scale(mark.range[0])}%`, width: `${Math.max(0.4, scale(mark.range[1]) - scale(mark.range[0]))}%` }}
              transition={TWEEN}
            />
          ) : null}
          <motion.span
            className={`track-dot${mark.hollow ? ' hollow' : ''}`}
            initial={false}
            animate={{ left: `${scale(mark.value)}%` }}
            transition={TWEEN}
            role={mark.tip ? 'img' : undefined}
            {...(mark.tip ? tipProps(mark.tip) : {})}
          />
        </span>
      ))}
    </div>
  )
}

/** Header row for a list of tracks: label column, axis ticks, value column. */
export function TrackHeader({ label, domain, ticks, format, valueLabel }: { label: ReactNode; domain: [number, number]; ticks: number[]; format: (value: number) => string; valueLabel: ReactNode }) {
  return (
    <div className="track-row track-row-header">
      <span className="track-label">{label}</span>
      <AxisTicks domain={domain} ticks={ticks} format={format} />
      <span className="track-value">{valueLabel}</span>
    </div>
  )
}

export interface ShareSegment {
  key: string
  label: string
  /** Fraction 0–1; null = not available (segment omitted, never drawn as 0). */
  value: number | null
  className: string
}

/** 100% composition bar with inline labels for segments wide enough to hold them. */
export function ShareBar({ segments }: { segments: ShareSegment[] }) {
  const present = segments.filter((segment) => segment.value != null && segment.value > 0)
  const total = present.reduce((sum, segment) => sum + (segment.value ?? 0), 0) || 1
  return (
    <div className="share-bar" role="img" aria-label={present.map((segment) => `${segment.label} ${formatPercent(((segment.value ?? 0) / total) * 100)}`).join(', ')}>
      {present.map((segment) => {
        const width = ((segment.value ?? 0) / total) * 100
        return (
          <motion.span key={segment.key} className={`share-seg ${segment.className}`} initial={false} animate={{ width: `${width}%` }} transition={TWEEN}>
            {width >= 9 ? <span>{segment.label} {formatPercent(width, { digits: 0 })}</span> : null}
          </motion.span>
        )
      })}
    </div>
  )
}

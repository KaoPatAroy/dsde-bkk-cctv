import { useEffect, useRef, useState, type HTMLAttributes, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useReducedMotion } from 'motion/react'
import { AlertTriangle, ArrowRight, CheckCircle2, FlaskConical, Info, OctagonAlert, Sparkles } from 'lucide-react'
import { useAppData } from '../AppData'
import { READINESS_LABELS, readinessLevel, roundHalfUp, type ReadinessLevel } from '../lib/readiness'
import { usableText } from '../lib/format'
import { AI_NOT_VALIDATED, EXPLORATORY_BADGE, METRIC_CLAIM } from '../lib/wording'

export function Card({ children, className = '', as: Tag = 'section', ...rest }: { children: ReactNode; className?: string; as?: 'section' | 'div' | 'article' } & HTMLAttributes<HTMLElement>) {
  return <Tag className={`card ${className}`} {...rest}>{children}</Tag>
}

export function CardHeader({ title, aside, sub }: { title: ReactNode; aside?: ReactNode; sub?: ReactNode }) {
  return (
    <header className="card-header">
      <div>
        <h2 className="card-title">{title}</h2>
        {sub ? <p className="card-sub">{sub}</p> : null}
      </div>
      {aside ? <div className="card-aside">{aside}</div> : null}
    </header>
  )
}

/** Shown next to every AI number while no detector passes the pre-registered rule. */
export function AiTag({ compact = false }: { compact?: boolean }) {
  const { aiValidated } = useAppData()
  if (aiValidated) return null
  return (
    <span className={`tag tag-ai${compact ? ' tag-compact' : ''}`} title={AI_NOT_VALIDATED}>
      <Sparkles size={12} aria-hidden="true" />
      {AI_NOT_VALIDATED}
    </span>
  )
}

export function ExploratoryBadge() {
  return (
    <span className="tag tag-exploratory">
      <FlaskConical size={12} aria-hidden="true" />
      {EXPLORATORY_BADGE}
    </span>
  )
}

export function MetricClaim() {
  return <p className="metric-claim">{METRIC_CLAIM}</p>
}

export function Note({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'warn' }) {
  const Icon = tone === 'warn' ? AlertTriangle : Info
  return (
    <p className={`note note-${tone}`}>
      <Icon size={14} aria-hidden="true" />
      <span>{children}</span>
    </p>
  )
}

export function NotAvailable({ children = 'Not available' }: { children?: ReactNode }) {
  return <span className="not-available">{children}</span>
}

export function LoadingBlock({ label = 'Loading data…', height = 160 }: { label?: string; height?: number }) {
  return <div className="loading-block" style={{ minHeight: height }} role="status">{label}</div>
}

export function AbsentBlock({ what }: { what: string }) {
  return (
    <div className="absent-block" role="status">
      <Info size={16} aria-hidden="true" />
      <span>{what} not computed: the data file is not available.</span>
    </div>
  )
}

const READINESS_ICONS: Record<ReadinessLevel, typeof CheckCircle2> = { high: CheckCircle2, medium: AlertTriangle, low: OctagonAlert }

export function ReadinessIcon({ level, size = 14 }: { level: ReadinessLevel | null; size?: number }) {
  if (!level) return null
  const Icon = READINESS_ICONS[level]
  return <Icon size={size} className={`readiness-icon level-${level}`} aria-hidden="true" />
}

/** Usable share with its level shown as icon + text, never colour alone. */
export function UsableValue({ percentage, showLabel = false }: { percentage: number | null; showLabel?: boolean }) {
  const level = readinessLevel(percentage)
  return (
    <span className={`usable-value${level ? ` level-${level}` : ''}`} title={level ? READINESS_LABELS[level] : 'Not available'}>
      <ReadinessIcon level={level} />
      <span className="num">{usableText(percentage)}</span>
      {showLabel && level ? <span className="usable-label">{READINESS_LABELS[level]}</span> : null}
    </span>
  )
}

export function ReadinessLegend() {
  return (
    <ul className="legend" aria-label="Usable-photo levels">
      {(['high', 'medium', 'low'] as ReadinessLevel[]).map((level) => (
        <li key={level}><span className={`legend-dot level-bg-${level}`} aria-hidden="true" /><ReadinessIcon level={level} size={12} />{READINESS_LABELS[level]}</li>
      ))}
    </ul>
  )
}

export function ExploreLink({ to, children = 'Explore' }: { to: string; children?: ReactNode }) {
  return (
    <Link to={to} className="explore-link">
      {children}
      <ArrowRight size={16} aria-hidden="true" />
    </Link>
  )
}

const counted = new Set<string>()

/**
 * One-time count-up per headline (first mount per page load), 600 ms ease-out, always ending exactly on
 * the formatted value; instant with prefers-reduced-motion or in a hidden tab.
 */
export function CountUp({ value, decimals = 1, suffix = '', id, format }: { value: number; decimals?: number; suffix?: string; id: string; format?: (value: number) => string }) {
  const reduce = useReducedMotion()
  const render = (current: number) => (format ? format(current) : `${roundHalfUp(current, decimals).toFixed(decimals)}${suffix}`)
  const [skip] = useState(() => reduce === true || counted.has(id) || (typeof document !== 'undefined' && document.hidden))
  const [shown, setShown] = useState(() => (skip ? value : 0))
  const frame = useRef(0)

  useEffect(() => {
    if (skip || reduce) { setShown(value); return }
    counted.add(id)
    const start = performance.now()
    const duration = 600
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration)
      setShown(t >= 1 ? value : value * (1 - (1 - t) ** 3))
      if (t < 1) frame.current = requestAnimationFrame(tick)
    }
    frame.current = requestAnimationFrame(tick)
    // Frames can be throttled (background tab): land on the exact value regardless.
    const stop = window.setTimeout(() => { cancelAnimationFrame(frame.current); setShown(value) }, duration + 50)
    return () => { cancelAnimationFrame(frame.current); window.clearTimeout(stop); setShown(value) }
  }, [value, skip, reduce, id])

  // Screen readers get the final number at once.
  return (
    <>
      <span aria-hidden="true">{render(shown)}</span>
      <span className="sr-only">{render(value)}</span>
    </>
  )
}

/** Which detector produced the numbers next to it (small, grey). */
export function DetectorNote({ kind }: { kind: 'dashboard' | 'eval' }) {
  const { meta, modelEval } = useAppData()
  const name = kind === 'dashboard' ? meta?.detectorName : modelEval?.config
  if (!name) return null
  return <p className="detector-note">{kind === 'dashboard' ? 'Dashboard detector' : 'Detector tested'}: {name}</p>
}

export function Stat({ label, value, sub }: { label: ReactNode; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="stat">
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      {sub ? <div className="stat-sub">{sub}</div> : null}
    </div>
  )
}

export function PageTitle({ title, sentence, aside }: { title: ReactNode; sentence?: ReactNode; aside?: ReactNode }) {
  return (
    <div className="page-title">
      <div>
        <h1>{title}</h1>
        {sentence ? <p className="headline-sentence">{sentence}</p> : null}
      </div>
      {aside ? <div className="page-title-aside">{aside}</div> : null}
    </div>
  )
}

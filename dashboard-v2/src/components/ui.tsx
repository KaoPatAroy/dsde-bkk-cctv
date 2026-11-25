import { useEffect, useRef, useState, type CSSProperties, type HTMLAttributes, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useReducedMotion } from 'motion/react'
import { AlertTriangle, ArrowRight, CheckCircle2, Clock, ExternalLink, FlaskConical, Info, MapPin, OctagonAlert, Sparkles } from 'lucide-react'
import { useAppData } from '../AppData'
import { useFindings } from '../data/findings'
import { READINESS_LABELS, readinessLevel, roundHalfUp, type ReadinessLevel } from '../lib/readiness'
import { usableText } from '../lib/format'
import { AI_NOT_VALIDATED, EXPLORATORY_BADGE, METRIC_CLAIM, REASON_COLORS, REASON_TEXT_COLORS, SMALL_N, SMALL_N_NOTE } from '../lib/wording'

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
/**
 * The one AI tag. Full ("AI output — not validated") appears once per page, in the page header; inside
 * cards, widgets and tables use `compact`: a short "AI" pill with the full text in its tooltip and name.
 */
export function AiTag({ compact = false }: { compact?: boolean }) {
  const { aiValidated } = useAppData()
  if (aiValidated) return null
  return (
    <span className={`tag tag-ai${compact ? ' tag-compact' : ''}`} title={AI_NOT_VALIDATED} aria-label={compact ? AI_NOT_VALIDATED : undefined} role={compact ? 'img' : undefined}>
      <Sparkles size={12} aria-hidden="true" />
      {compact ? <span aria-hidden="true">AI</span> : AI_NOT_VALIDATED}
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

/** "small n" pill when a row counts SMALL_N or fewer cameras/frames; nothing otherwise (or when n is unknown). */
export function SmallN({ n }: { n: number | null | undefined }) {
  if (n == null || n > SMALL_N) return null
  return <span className="tag tag-neutral tag-small-n" title={SMALL_N_NOTE} aria-label={`Small n (${n}). ${SMALL_N_NOTE}`}>small n</span>
}

export function MetricClaim({ also }: { also?: string }) {
  return <p className="metric-claim">{METRIC_CLAIM}{also ? ` ${also}` : ''}</p>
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

export function AbsentBlock({ what, onRetry }: { what: string; onRetry?: () => void }) {
  return (
    <div className="absent-block" role="status">
      <Info size={16} aria-hidden="true" />
      <span>{what}: not available (the data file could not be loaded).</span>
      {onRetry ? <button type="button" className="clear-chip" onClick={onRetry}>Retry</button> : null}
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

const COMPACT_LEVEL_LABELS: Record<ReadinessLevel, string> = { high: '95%+', medium: '85–95%', low: '<85%' }

export function ReadinessLegend({ compact = false }: { compact?: boolean }) {
  return (
    <ul className={`legend${compact ? ' legend-compact' : ''}`} aria-label="Usable-photo levels">
      {(['high', 'medium', 'low'] as ReadinessLevel[]).map((level) => (
        <li key={level} title={READINESS_LABELS[level]}><span className={`legend-dot level-bg-${level}`} aria-hidden="true" /><ReadinessIcon level={level} size={12} />{compact ? <><span aria-hidden="true">{COMPACT_LEVEL_LABELS[level]}</span><span className="sr-only">{READINESS_LABELS[level]}</span></> : READINESS_LABELS[level]}</li>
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

/**
 * "rtdetr-x-640, chosen on the tune half from the 6 tested; it also failed the rule": the detector behind the
 * per-class tables. Names and counts read from the JSON (model_eval.config / selection_basis,
 * findings.rq1_verdict).
 */
export function evalDetectorText(config: string | null | undefined, nTested: number | null | undefined, selectionBasis: string | null | undefined, nPassing?: number | null): string | null {
  if (!config) return null
  const where = selectionBasis && /tune/i.test(selectionBasis) ? ' on the tune half' : ''
  const from = nTested != null ? ` from the ${nTested} tested` : ''
  const failed = nPassing === 0 ? '; it also failed the rule' : ''
  return `${config}, chosen${where}${from}${failed}`
}

/**
 * Which detector produced the numbers next to it (small, grey). dashboard = meta.detector, behind the
 * site's AI shares, photo counts and street types; eval = model_eval.config, behind the per-class tables.
 */
export function DetectorNote({ kind }: { kind: 'dashboard' | 'eval' }) {
  const { meta, modelEval } = useAppData()
  const findings = useFindings()
  const verdict = findings.data?.verdict ?? null
  const evalText = evalDetectorText(modelEval?.config, verdict?.detectorsTested, modelEval?.selectionBasis, verdict?.detectorsPassing)
  const failed = verdict && verdict.detectorsPassing === 0
  // Two detectors, each named with its job: the site's AI numbers (meta.detector) vs the per-class tables (model_eval.config).
  const site = meta?.detectorName ? `This site's AI shares, photo boxes and exploratory views: ${meta.detectorName}${failed ? (kind === 'eval' ? ' (also failed)' : ' (failed the rule, like every detector tested)') : ''}.` : null
  const tables = evalText ? `Per-class tables: ${evalText}.` : null
  const parts = kind === 'eval' ? [tables, site] : [site, tables]
  const text = parts.filter(Boolean).join(' ')
  return text ? <p className="detector-note">{text}</p> : null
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

/** Atlas reason pill: tinted in the reason's own colour with a matching dot (frozen shows the dotted swatch). */
export function ReasonChip({ code, label, title }: { code: string; label: string; title?: string }) {
  const color = REASON_COLORS[code] ?? 'var(--neutral)'
  return (
    <span className="chip reason-chip" style={{ '--rc': color, ...(REASON_TEXT_COLORS[code] ? { '--rc-text': REASON_TEXT_COLORS[code] } : {}) } as CSSProperties} title={title}>
      {/* Clock setting touches every photo: same clock icon as its bar over the heatmap / strip. */}
      {code === 'clock_setting' ? <Clock size={12} className="reason-icon" aria-hidden="true" /> : <span className={`reason-dot${code === 'frozen' ? ' cat-frozen' : ''}`} aria-hidden="true" />}
      <span className="reason-label">{label}</span>
    </span>
  )
}

/** Google Maps pin at a point (opens in a new tab; only the coordinates are sent). */
export function googleMapsUrl(latitude: number, longitude: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${latitude.toFixed(6)},${longitude.toFixed(6)}`
}

export function GoogleMapsLink({ latitude, longitude, label = 'Google Maps', compact = false }: { latitude: number; longitude: number; label?: string; compact?: boolean }) {
  return (
    <a className={`gmaps-link${compact ? ' is-compact' : ''}`} href={googleMapsUrl(latitude, longitude)} target="_blank" rel="noopener noreferrer" title="Opens Google Maps in a new tab at this point">
      <MapPin size={14} aria-hidden="true" />{label}<ExternalLink size={12} aria-hidden="true" />
    </a>
  )
}

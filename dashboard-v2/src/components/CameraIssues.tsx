// Camera issues live in the heatmap / day strip itself: a dot per issue in each hour or slot, and under it one
// legend of issue pills. Hover or focus a pill to read the details (what was measured, where it shows, a photo
// link); click it to show that issue alone (its cells in full colour, the rest faded). Camera page + day page.
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Clock, X } from 'lucide-react'
import { dayEvidence, DOT_ORDER, hasDayMarks, hasWeekMarks, PATTERN_ON_STRIP, type CameraIssue } from '../data/cameraIssues'
import { REASON_COLORS, REASON_LABELS, REASON_TEXT_COLORS, SOURCE_LABELS } from '../lib/wording'
import { ReasonChip } from './ui'

export type IssueScope = { kind: 'week' } | { kind: 'day'; date: string; slotTs?: (index: number) => string | undefined }

const reduceMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** Bring a panel into view (e.g. the photo viewer after picking an issue's slot). */
export function revealMarks(targetId: string) {
  window.requestAnimationFrame(() => document.getElementById(targetId)?.scrollIntoView({ block: 'nearest', behavior: reduceMotion() ? 'auto' : 'smooth' }))
}

export function issueLabel(issue: CameraIssue) {
  return REASON_LABELS[issue.code] ?? issue.code
}

/** Legend of the issue dots as pills, under the heatmap (scope week) or the day strip (scope day). */
export function IssueLegend({ issues, scope, shown, onShow, action }: {
  issues: CameraIssue[]
  scope: IssueScope
  shown: string | null
  onShow: (code: string | null) => void
  /** Per-issue link inside the details (a photo of it, or the day where it shows). */
  action?: (issue: CameraIssue) => ReactNode
}) {
  const ordered = [...DOT_ORDER, 'clock_setting'].flatMap((code) => issues.filter((issue) => issue.code === code))
  const [openCode, setOpenCode] = useState<string | null>(null)
  const closeTimer = useRef<number | null>(null)
  const openPill = (code: string) => { if (closeTimer.current) window.clearTimeout(closeTimer.current); setOpenCode(code) }
  // A short delay lets the pointer travel from the pill into its card (which holds a link).
  const closePill = (code: string, delay = 160) => {
    if (closeTimer.current) window.clearTimeout(closeTimer.current)
    closeTimer.current = window.setTimeout(() => setOpenCode((current) => (current === code ? null : current)), delay)
  }
  if (!ordered.length) return null
  const unit = scope.kind === 'week' ? 'hour' : 'slot'
  return (
    <div className="issue-legend" role="group" aria-label="Camera issues">
      <span className="issue-legend-title" title={`${unit === 'hour' ? "Each issue is a dot in the hour's corner." : 'Each issue is a dot at the top of the slot.'}${ordered.some((issue) => issue.code === 'clock_setting') ? ' Clock setting is the bar above.' : ''} Hover a pill for details, click a dotted one to show it.`}>Camera issues <span className="muted">(dots in the cells{ordered.some((issue) => issue.code === 'clock_setting') ? ', clock as the bar above' : ''}; hover for details, click a dotted one to show it)</span>:</span>
      {ordered.map((issue) => <IssuePill key={issue.code} issue={issue} scope={scope} shown={shown === issue.code} onShow={onShow} action={action?.(issue)} open={openCode === issue.code} onOpen={() => openPill(issue.code)} onClose={(delay) => closePill(issue.code, delay)} />)}
    </div>
  )
}

function IssuePill({ issue, scope, shown, onShow, action, open, onOpen, onClose }: { issue: CameraIssue; scope: IssueScope; shown: boolean; onShow: (code: string | null) => void; action?: ReactNode; open: boolean; onOpen: () => void; onClose: (delay?: number) => void }) {
  const id = useId()
  const wrap = useRef<HTMLSpanElement>(null)
  const pop = useRef<HTMLDivElement>(null)
  const [place, setPlace] = useState<CSSProperties>({})
  const where = scope.kind === 'week' ? 'heatmap' : 'strip'
  const markable = scope.kind === 'week' ? hasWeekMarks(issue) : hasDayMarks(issue, scope.date)
  const patternOnly = scope.kind === 'day' && PATTERN_ON_STRIP.has(issue.code)
  const evidence = scope.kind === 'week' ? issue.evidence : dayEvidence(issue, scope.date, scope.slotTs)
  const color = REASON_COLORS[issue.code] ?? 'var(--neutral)'
  const show = () => {
    const box = wrap.current?.getBoundingClientRect()
    if (box) {
      const width = Math.min(340, window.innerWidth - 32)
      const left = Math.max(16, Math.min(box.left, window.innerWidth - width - 16))
      // Above the pill when there is room, else below it.
      setPlace(box.top > 280 ? { left, width, bottom: window.innerHeight - box.top + 8 } : { left, width, top: box.bottom + 8 })
    }
    onOpen()
  }
  // A scroll moves the pill away from a fixed card: close it.
  useEffect(() => {
    if (!open) return
    const onScroll = () => onClose(0)
    window.addEventListener('scroll', onScroll, true)
    return () => window.removeEventListener('scroll', onScroll, true)
  }, [open, onClose])
  return (
    <span
      ref={wrap}
      className="issue-pill-wrap"
      onMouseEnter={show}
      onMouseLeave={() => onClose()}
      onFocus={(event) => { if ((event.target as HTMLElement).matches(':focus-visible')) show() }}
      onBlur={(event) => { const next = event.relatedTarget as Node | null; if (!wrap.current?.contains(next) && !pop.current?.contains(next)) onClose(0) }}
      onKeyDown={(event) => { if (event.key === 'Escape') onClose(0) }}
    >
      <button
        type="button"
        className={`chip reason-chip issue-pill${shown ? ' is-shown' : ''}${markable ? '' : ' is-static'}`}
        style={{ '--rc': color, ...(REASON_TEXT_COLORS[issue.code] ? { '--rc-text': REASON_TEXT_COLORS[issue.code] } : {}) } as CSSProperties}
        aria-pressed={markable ? shown : undefined}
        aria-expanded={open}
        aria-controls={`${id}-pop`}
        onClick={() => { if (markable) onShow(shown ? null : issue.code) }}
      >
        {patternOnly ? <span className="cat-swatch cat-frozen issue-pill-swatch" aria-hidden="true" />
          : issue.code === 'clock_setting' ? <Clock size={13} className="issue-pill-clock" style={{ color }} aria-hidden="true" />
            : <span className="reason-dot" aria-hidden="true" />}
        {issueLabel(issue)}
      </button>
      {open ? createPortal((
        <div ref={pop} className="issue-pop" id={`${id}-pop`} style={place} onMouseEnter={onOpen} onMouseLeave={() => onClose()}>
          <p className="issue-pop-title">{issueLabel(issue)}</p>
          <p className="issue-pop-text">{issue.plain ?? issue.text}</p>
          {issue.plain ? <p className="issue-pop-measured"><span>Measured:</span> {issue.text}</p> : null}
          {patternOnly ? <p className="issue-pop-where">On the strip, frozen slots are the grey dotted blocks themselves, with no extra dot.</p> : null}
          {evidence ? <p className="issue-pop-evidence">{evidence}</p> : null}
          <p className="issue-pop-foot">
            {markable ? <span className="issue-pop-hint">{shown ? `Click the pill again to stop showing it.` : `Click the pill to show only this issue in the ${where}.`}</span> : null}
            {action}
            <span className="reason-source">Source: {SOURCE_LABELS[issue.source] ?? issue.source}</span>
          </p>
        </div>
      ), document.body) : null}
    </span>
  )
}

/** "Showing: …" line above the marked heatmap / strip, with its own Hide. */
export function IssueMarkNote({ issue, text, onClear }: { issue: CameraIssue; text: string; onClear: () => void }) {
  return (
    <div className="issue-mark-note" role="status">
      <ReasonChip code={issue.code} label={issueLabel(issue)} />
      <span className="issue-mark-text">{text}</span>
      <button type="button" className="button-ghost issue-mark-clear" onClick={onClear} aria-label={`Stop showing ${issueLabel(issue)}`}><X size={14} aria-hidden="true" />Hide</button>
    </div>
  )
}

/** What the marks mean while one issue is shown; only the kinds of mark it uses. */
export function IssueMarkLegend({ unit, strong, columns }: { unit: 'hour' | 'slot'; strong: boolean; columns: boolean }) {
  return (
    <ul className="legend issue-mark-legend" aria-label="Issue marks">
      <li><span className="mark-swatch is-marked" aria-hidden="true" />Shown issue's {unit}s (full colour)</li>
      {strong ? <li><span className="mark-swatch is-marked is-marked-strong" aria-hidden="true" />Longest run (dark outline)</li> : null}
      {columns ? <li><span className="mark-col" aria-hidden="true">20</span>Night hours (underlined)</li> : null}
      <li><span className="mark-swatch is-unmarked" aria-hidden="true" />Other {unit}s (faded)</li>
    </ul>
  )
}

/** The camera issues on one photo, as chips (snapshot viewer, hourly photos). */
export function PhotoIssues({ codes, lead = 'Issues on this photo' }: { codes: string[]; lead?: string }) {
  if (!codes.length) return null
  return (
    <p className="photo-issues"><span className="photo-issues-lead">{lead}:</span> {codes.map((code) => <ReasonChip key={code} code={code} label={REASON_LABELS[code] ?? code} />)}</p>
  )
}

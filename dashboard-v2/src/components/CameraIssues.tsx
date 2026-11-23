// One "Issues to check" card for the camera page and the day page: folded to one line by default, it opens
// to the Atlas reasons with their evidence, a button that marks the issue on the heatmap / slot strip, and a
// photo link. The mark note (with Hide) and the mark legend sit with the heatmap or strip they explain.
import { useId, useState, type ReactNode } from 'react'
import { ChevronRight, X } from 'lucide-react'
import { dayEvidence, DOT_ORDER, hasDayMarks, hasWeekMarks, PATTERN_ON_STRIP, type CameraIssue } from '../data/cameraIssues'
import { REASON_COLORS, REASON_LABELS, SOURCE_LABELS } from '../lib/wording'
import { InfoTip } from './hub'
import { ReasonChip } from './ui'

export type IssueScope = { kind: 'week' } | { kind: 'day'; date: string; slotTs?: (index: number) => string | undefined }

const reduceMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** Bring the heatmap / strip that shows the marks into view (it may sit below a tall card). */
export function revealMarks(targetId: string) {
  window.requestAnimationFrame(() => document.getElementById(targetId)?.scrollIntoView({ block: 'nearest', behavior: reduceMotion() ? 'auto' : 'smooth' }))
}

export function issueLabel(issue: CameraIssue) {
  return REASON_LABELS[issue.code] ?? issue.code
}

export function CameraIssuesPanel({ issues, scope, shown, onShow, actions, foot, markTarget }: {
  issues: CameraIssue[]
  scope: IssueScope
  shown: string | null
  onShow: (code: string | null) => void
  /** Per-issue links/buttons next to Show (photo link, select a slot…). */
  actions?: (issue: CameraIssue) => ReactNode
  foot?: ReactNode
  /** id of the heatmap / strip panel to scroll to when an issue is shown. */
  markTarget: string
}) {
  const id = useId()
  const [open, setOpen] = useState(false)
  if (!issues.length) return null
  const where = scope.kind === 'week' ? 'heatmap' : 'strip'
  const markable = (issue: CameraIssue) => (scope.kind === 'week' ? hasWeekMarks(issue) : hasDayMarks(issue, scope.date))
  return (
    <section className={`panel issues-fold${open ? ' is-open' : ''}`} aria-labelledby={`${id}-title`}>
      <button type="button" className="issues-summary" aria-expanded={open} aria-controls={`${id}-body`} onClick={() => setOpen((value) => !value)}>
        <ChevronRight size={15} className="issues-chevron" aria-hidden="true" />
        <span className="issues-title" id={`${id}-title`}>Issues to check <span className="issues-count num">{issues.length}</span></span>
        <span className="issues-chips">
          {issues.map((issue) => <ReasonChip key={issue.code} code={issue.code} label={issueLabel(issue)} />)}
        </span>
        <span className={`issues-hint${shown && !open ? ' is-showing' : ' muted'}`}>{open ? 'Hide details' : shown ? `Showing ${issueLabel(issues.find((issue) => issue.code === shown) ?? issues[0])} in the ${where}` : `Evidence and where it shows in the ${where}`}</span>
      </button>
      {open ? (
        <div className="issues-body" id={`${id}-body`}>
          <p className="issues-sub muted">From the Atlas list “Check this camera”: what was measured, where it shows in the {where} {scope.kind === 'week' ? 'below' : 'above the photos'}, and a photo of it.</p>
          <ul className="issue-list">
            {issues.map((issue) => {
              const isShown = shown === issue.code
              const evidence = scope.kind === 'week' ? issue.evidence : dayEvidence(issue, scope.date, scope.slotTs)
              return (
                <li key={issue.code} className={`issue-row${isShown ? ' is-shown' : ''}`}>
                  <ReasonChip code={issue.code} label={issueLabel(issue)} />
                  <div className="issue-body">
                    <p className="issue-text">
                      {issue.plain ?? issue.text}
                      {issue.plain ? <> <InfoTip label="Measured (Atlas wording)" text={issue.text} /></> : null}
                    </p>
                    {evidence ? <p className="issue-evidence">{evidence}</p> : null}
                    <div className="issue-actions">
                      {markable(issue) ? (
                        <button type="button" className="button-ghost issue-show" aria-pressed={isShown} onClick={() => { onShow(isShown ? null : issue.code); if (!isShown) revealMarks(markTarget) }}>
                          {isShown ? `Hide in ${where}` : `Show in ${where}`}
                        </button>
                      ) : null}
                      {actions?.(issue)}
                      <span className="reason-source">Source: {SOURCE_LABELS[issue.source] ?? issue.source}</span>
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
          {foot}
        </div>
      ) : null}
    </section>
  )
}

/** "Showing: …" line above the marked heatmap / strip, with its own Hide (the card may be folded). */
export function IssueMarkNote({ issue, text, onClear }: { issue: CameraIssue; text: string; onClear: () => void }) {
  return (
    <div className="issue-mark-note" role="status">
      <ReasonChip code={issue.code} label={issueLabel(issue)} />
      <span className="issue-mark-text">{text}</span>
      <button type="button" className="button-ghost issue-mark-clear" onClick={onClear} aria-label={`Stop showing ${issueLabel(issue)}`}><X size={14} aria-hidden="true" />Hide</button>
    </div>
  )
}

/** What the marks mean; only the kinds of mark the shown issue uses. */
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

/** Always under the heatmap / strip of a camera with issues: what each dot colour means. */
export function IssueDotLegend({ issues, unit }: { issues: CameraIssue[]; unit: 'hour' | 'slot' }) {
  const dotted = DOT_ORDER.flatMap((code) => issues.filter((issue) => issue.code === code && issue.cells.size > 0))
  const clock = issues.some((issue) => issue.code === 'clock_setting')
  if (!dotted.length && !clock) return null
  return (
    <ul className="legend issue-dot-legend" aria-label="Camera issue marks">
      <li className="issue-dot-legend-title">Camera issues ({unit === 'hour' ? "dot in the hour's corner" : 'dot at the top of the slot'}):</li>
      {dotted.map((issue) => unit === 'slot' && PATTERN_ON_STRIP.has(issue.code)
        ? <li key={issue.code}><span className="cat-swatch cat-frozen" aria-hidden="true" />{issueLabel(issue)}: the frozen slots themselves</li>
        : <li key={issue.code}><span className="issue-dot-swatch" style={{ background: REASON_COLORS[issue.code] }} aria-hidden="true" />{issueLabel(issue)}</li>)}
      {clock ? <li className="muted"><span className="issue-dot-swatch is-hollow" style={{ borderColor: REASON_COLORS.clock_setting }} aria-hidden="true" />Clock setting: every photo, so no dot</li> : null}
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

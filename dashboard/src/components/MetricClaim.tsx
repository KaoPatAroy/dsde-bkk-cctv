/** The metric claim, word for word (CLAUDE.md). Show it wherever an AI vehicle share appears. */
export const METRIC_CLAIM = 'Share of visible detected vehicles in usable frames.'

export function MetricClaim({ className = '' }: { className?: string }) {
  return <p className={`metric-claim-line${className ? ` ${className}` : ''}`}>{METRIC_CLAIM}</p>
}

import { READINESS_COLORS, READINESS_LABELS, type ReadinessLevel } from '../types'

const levels: ReadinessLevel[] = ['high', 'medium', 'low']

/** The one legend for usable-photo levels (Map, Trust). Colour always comes with text. */
export function ReadinessLegend({ showNoData = false }: { showNoData?: boolean }) {
  return (
    <span className="readiness-legend" aria-label="Usable-photo levels">
      {levels.map((level) => <span key={level}><i style={{ background: READINESS_COLORS[level] }} aria-hidden="true" />{READINESS_LABELS[level]}</span>)}
      {showNoData && <span><i className="no-data" aria-hidden="true" />No data</span>}
    </span>
  )
}

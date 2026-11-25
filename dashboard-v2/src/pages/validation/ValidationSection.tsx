// Validation: one frame (question, answer line, tab bar) around one view. The URL holds the view:
//   /validation                      The answer (verdict, people vs AI, how we checked)
//   /validation?view=time            By time of day → /validation/band/:band (one light band)
//   /validation/band/day/road        By road and rain (day photos only; ?view=road redirects here)
//   /validation?view=classes         By vehicle type (+ fixes tried); ?view=technical is the old name
//   /validation/exploratory/:tab     Exploratory: what the AI says, not checked
import { Navigate, useLocation } from 'react-router-dom'
import { useStreetTypes } from '../../data/exploratory'
import { BAND_LABELS } from '../../lib/wording'
import { EXPLORATORY_TABS, validationPath, type ExploratoryTab } from '../../routes'
import { DrillTransition } from '../../components/DrillTransition'
import { NotFoundPage } from '../NotFoundPage'
import { AnswerView } from './AnswerView'
import { ClassesView } from './ClassesView'
import { CLASSES_VIEW, ValHeader, ValNav, type ValTab } from './frame'
import { TimeView } from './TimeView'
import { ValidationBand } from './ValidationBand'
import { ValidationRoad } from './ValidationRoad'
import { Exploratory } from './Exploratory'

export function ValidationSection() {
  const location = useLocation()
  // Warm the small exploratory file as soon as the section opens, so its tab shows data, not a placeholder.
  useStreetTypes()
  const parts = location.pathname.split('/').filter(Boolean).slice(1)
  const [kind, value, deeper, ...extra] = parts
  const view = new URLSearchParams(location.search).get('view')

  if (!kind && view === 'road') return <Navigate to={validationPath('day', true)} replace />
  // The old Rain hours view (AI only) is gone; its old links open the people-checked rain rows.
  if (kind === 'exploratory' && value === 'rain' && !deeper) return <Navigate to={validationPath('day', true)} replace />
  if (!kind && view === 'technical') return <Navigate to={CLASSES_VIEW} replace />
  // An unknown ?view= goes to the canonical answer page (not a silent fallback with a stale URL).
  if (!kind && view && !['time', 'classes'].includes(view)) return <Navigate to={validationPath()} replace />

  let pane
  let tab: ValTab | null = null
  let depth = parts.length
  let key = location.pathname
  if (!kind) {
    depth = view ? 1 : 0
    key = `${location.pathname}?${view ?? ''}`
    if (view === 'time') { pane = <TimeView />; tab = 'time' }
    else if (view === 'classes') { pane = <ClassesView />; tab = 'classes' }
    else { pane = <AnswerView />; tab = 'answer' }
  } else if (kind === 'band' && value && BAND_LABELS[value] && !deeper) { pane = <ValidationBand band={value} />; tab = 'time' }
  else if (kind === 'band' && value === 'day' && deeper === 'road' && extra.length === 0) { pane = <ValidationRoad />; tab = 'road' }
  else if (kind === 'band' && value && BAND_LABELS[value] && deeper === 'road') { pane = <NotFoundPage message="The road and rain breakdown is computed for day photos only." back={{ label: 'Open it for day photos', to: validationPath('day', true) }} />; tab = 'road' }
  else if (kind === 'exploratory' && (!value || EXPLORATORY_TABS[value as ExploratoryTab]) && !deeper) {
    pane = <Exploratory tab={(value as ExploratoryTab) ?? 'street-types'} />
    tab = 'exploratory'
    depth = 1
    key = '/validation/exploratory' // sub-tabs switch in place
  } else pane = <NotFoundPage message="This Validation page does not exist." back={{ label: 'Back to Validation', to: validationPath() }} />

  return (
    <div className="fit-page val-page">
      <div className="fit-head val-frame">
        <ValHeader tab={tab} />
        <ValNav current={tab} />
      </div>
      <div className="fit-grow val-body">
        <DrillTransition routeKey={key} depth={depth}>{pane}</DrillTransition>
      </div>
    </div>
  )
}

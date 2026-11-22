// Validation drill: All → Band → Road class (day only). Exploratory views sit one level below:
// /validation/exploratory/:tab.
import { useLocation } from 'react-router-dom'
import { BAND_LABELS } from '../../lib/wording'
import { EXPLORATORY_TABS, type ExploratoryTab } from '../../routes'
import { DrillTransition } from '../../components/DrillTransition'
import { NotFoundPage } from '../NotFoundPage'
import { ValidationAll } from './ValidationAll'
import { ValidationBand } from './ValidationBand'
import { ValidationRoad } from './ValidationRoad'
import { Exploratory } from './Exploratory'

export function ValidationSection() {
  const location = useLocation()
  const parts = location.pathname.split('/').filter(Boolean).slice(1)
  const [kind, value, deeper, ...extra] = parts

  let pane
  let depth = parts.length
  let key = location.pathname
  if (!kind) pane = <ValidationAll />
  else if (kind === 'band' && value && BAND_LABELS[value] && !deeper) pane = <ValidationBand band={value} />
  else if (kind === 'band' && value === 'day' && deeper === 'road' && extra.length === 0) pane = <ValidationRoad />
  else if (kind === 'band' && value && BAND_LABELS[value] && deeper === 'road') pane = <NotFoundPage message="The road-class breakdown is computed for day frames only." />
  else if (kind === 'exploratory' && (!value || EXPLORATORY_TABS[value as ExploratoryTab]) && !deeper) {
    pane = <Exploratory tab={(value as ExploratoryTab) ?? 'street-types'} />
    depth = 1
    key = '/validation/exploratory' // tabs switch in place
  } else pane = <NotFoundPage />

  return <DrillTransition routeKey={key} depth={depth}>{pane}</DrillTransition>
}

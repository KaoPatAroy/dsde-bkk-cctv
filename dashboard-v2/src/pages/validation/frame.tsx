// The Validation section frame: the one question and its computed answer, then one tab bar that says
// where you are. Every tab is a Link (state in the URL); band and road pages light up their parent tab.
import { Link } from 'react-router-dom'
import { FlaskConical } from 'lucide-react'
import { useFindings } from '../../data/findings'
import { countRatioPhrase } from '../../lib/format'
import { exploratoryPath, validationPath } from '../../routes'
import { GlossaryTip } from '../../components/hub'
import { AiTag } from '../../components/ui'

export type ValTab = 'answer' | 'time' | 'road' | 'classes' | 'exploratory'

export const TIME_VIEW = `${validationPath()}?view=time`
export const CLASSES_VIEW = `${validationPath()}?view=classes`

const TABS: Array<{ id: ValTab; label: string; to: string; hint: string }> = [
  { id: 'answer', label: 'The answer', to: validationPath(), hint: 'The verdict and how we checked' },
  { id: 'time', label: 'By time of day', to: TIME_VIEW, hint: 'People vs AI at dawn, day, dusk and night' },
  { id: 'road', label: 'By road and rain', to: validationPath('day', true), hint: 'Daytime photos split by road class and by rain' },
  { id: 'classes', label: 'By vehicle type', to: CLASSES_VIEW, hint: 'Cars, motorcycles, buses, trucks against the rule' },
  { id: 'exploratory', label: 'Exploratory', to: exploratoryPath(), hint: 'What the AI says; not checked by people' },
]

/** Every term used on the Validation pages, in reading order (GLOSSARY in lib/wording.ts). */
const TERMS = ['detector', 'photo / frame', 'usable frames', 'labeller', 'count ratio', 'share', 'share gap', 'pp / points', 'count error', 'boxes found / correct', '95% range', 'tune / test half', 'small n', 'AI only']

export function ValHeader({ tab = null }: { tab?: ValTab | null }) {
  const findings = useFindings()
  const verdict = findings.data?.verdict ?? null
  const day = findings.data?.bands.find((band) => band.band === 'day') ?? null
  const phrase = day ? countRatioPhrase(day.aiMotorcyclesPerFrame, day.humanMotorcyclesPerFrame) : null
  let answer: string
  if (verdict) {
    const lead = verdict.detectorsPassing === 0 ? 'Not yet: ' : ''
    answer = `${lead}${verdict.detectorsPassing} of ${verdict.detectorsTested} AI detectors passed the rule we wrote down before checking.${phrase ? ` On daytime photos the AI finds ${phrase}.` : ''}`
  } else answer = findings.status === 'loading' ? ' ' : 'Verdict not available.'
  return (
    <header className="val-head">
      <div className="val-title-row">
        <h1>Can the AI count vehicles on these photos?</h1>
        <div className="page-head-aside">
          <GlossaryTip terms={[...TERMS, ...(tab === 'exploratory' ? ['silhouette', 'k-means vs Ward'] : [])]} />
          <AiTag />
        </div>
      </div>
      {/* The full answer leads The answer tab; other tabs keep it to one short line, with the way to the source. */}
      <p className={`page-answer${tab && tab !== 'answer' ? ' is-compact' : ''}`}>
        {tab && tab !== 'answer' ? (verdict ? `The answer: ${verdict.detectorsPassing === 0 ? 'not yet' : 'partly'} (${verdict.detectorsPassing} of ${verdict.detectorsTested} detectors pass).` : answer) : answer}{' '}
        <Link className="val-how" to="/pipeline/validate">How these numbers were made</Link>
      </p>
    </header>
  )
}

export function ValNav({ current }: { current: ValTab | null }) {
  return (
    <nav className="val-tabs" aria-label="Validation views">
      {TABS.map((tab) => (
        <Link key={tab.id} to={tab.to} title={tab.hint} className={tab.id === current ? 'is-active' : ''} aria-current={tab.id === current ? 'page' : undefined}>
          {tab.id === 'exploratory' ? <FlaskConical size={14} aria-hidden="true" /> : null}
          {tab.label}
          {tab.id === 'exploratory' ? <span className="val-tab-note" title="Numbers made by the AI detector alone, with no people check behind them">AI only</span> : null}
        </Link>
      ))}
    </nav>
  )
}

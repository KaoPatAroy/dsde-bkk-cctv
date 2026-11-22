import { Link } from 'react-router-dom'
import { ArrowRight, XCircle } from 'lucide-react'
import { useAppData } from '../../AppData'
import { BAND_ORDER, useFindings } from '../../data/findings'
import { parsePassRule } from '../../data/modelEval'
import { oneInN, percentText } from '../../lib/format'
import { BAND_LABELS } from '../../lib/wording'
import { EXPLORATORY_TABS, exploratoryPath, validationPath, type ExploratoryTab } from '../../routes'
import { TrackHeader } from '../../components/charts'
import { AbsentBlock, AiTag, Card, CardHeader, ExploratoryBadge, LoadingBlock, MetricClaim, PageTitle } from '../../components/ui'
import { BandTrack, ClassTable, PeopleAiLegend, SHARE_DOMAIN, SHARE_TICKS } from './shared'

export function ValidationAll() {
  const findings = useFindings()
  const { modelEval } = useAppData()
  const verdict = findings.data?.verdict ?? null
  const rule = parsePassRule(modelEval?.rule ?? null)
  const bands = findings.data?.bands ?? []
  const ordered = [...BAND_ORDER.map((name) => bands.find((band) => band.band === name)), bands.find((band) => band.band === 'all')].filter((band) => band != null)

  return (
    <div className="stack">
      <PageTitle
        title="Can the AI count?"
        sentence={verdict ? `${verdict.detectorsPassing} of ${verdict.detectorsTested} detectors pass the pre-set rule.` : 'Verdict not available.'}
      />

      {findings.status === 'loading' ? <LoadingBlock height={300} /> : null}
      {findings.status === 'absent' ? <AbsentBlock what="Validation findings" /> : null}

      <Card className="verdict-card">
        <XCircle size={22} className="verdict-icon" aria-hidden="true" />
        <div>
          <p className="verdict-line">
            {rule
              ? `Pass rule, written down before the human check: on day frames, the AI's share may differ from people's by at most ${rule.maxShareGapPoints.toFixed(1)} pp and its count error may be at most ${rule.maxCountErrorPercent.toFixed(1)}% of the human count.`
              : modelEval?.rule ? `Pass rule: ${modelEval.rule}` : 'Pass rule not available.'}
          </p>
          <p className="verdict-sub">
            {modelEval?.framesLabelled != null ? `${modelEval.framesLabelled} human-labelled frames` : null}
            {modelEval?.testDayFrames != null ? ` · verdict on ${modelEval.testDayFrames} day frames held out for testing` : null}
            {verdict ? ` · AI labeller ${verdict.aiLabellerAccepted ? 'accepted' : 'not accepted as a substitute'}` : null}
          </p>
        </div>
      </Card>

      {ordered.length > 0 ? (
        <Card>
          <CardHeader
            title="Motorcycle share: people vs AI, by light"
            sub="Click a band for its counts. n = cameras."
            aside={<AiTag compact />}
          />
          <div className="track-list">
            <TrackHeader label="Band" domain={SHARE_DOMAIN} ticks={SHARE_TICKS} format={(value) => `${value}%`} valueLabel="People · AI" />
            {ordered.map((band) => {
              const ratio = oneInN(band.aiMotorcyclesPerFrame, band.humanMotorcyclesPerFrame)
              return (
                <Link key={band.band} to={validationPath(band.band)} className={`track-row track-link${band.band === 'all' ? ' row-total' : ''}`}>
                  <span className="track-label">
                    <span>{BAND_LABELS[band.band]}</span>
                    <span className="track-n">n = {band.nCameras ?? band.nFrames}{ratio ? ` · finds about 1 in ${ratio}` : ''}</span>
                  </span>
                  <BandTrack band={band} />
                  <span className="track-value num">{percentText(band.humanMotorcycleSharePercentage)} · {percentText(band.aiMotorcycleSharePercentage)}</span>
                </Link>
              )
            })}
          </div>
          <PeopleAiLegend />
          <MetricClaim />
        </Card>
      ) : null}

      {modelEval && modelEval.classes.length > 0 ? (
        <Card>
          <CardHeader
            title="Per class, against the pre-set rule"
            sub={`Day frames held out for testing${modelEval.config ? ` · detector ${modelEval.config}` : ''}. Share gap and count error are the two rule tests.`}
            aside={<AiTag compact />}
          />
          <ClassTable rows={modelEval.classes} withRule countLabel="% of human count, day" />
        </Card>
      ) : null}

      <Card className="exploratory-entry">
        <CardHeader title="One level deeper" aside={<ExploratoryBadge />} sub="Views built on the AI's counts. They show what the AI says, not measured fact." />
        <ul className="link-list">
          {(Object.keys(EXPLORATORY_TABS) as ExploratoryTab[]).map((tab) => (
            <li key={tab}><Link to={exploratoryPath(tab)}>{EXPLORATORY_TABS[tab]}<ArrowRight size={15} aria-hidden="true" /></Link></li>
          ))}
          <li><Link to={validationPath('day', true)}>Where the AI misses, by road type<ArrowRight size={15} aria-hidden="true" /></Link></li>
        </ul>
      </Card>
    </div>
  )
}

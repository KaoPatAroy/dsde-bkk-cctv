import { Link } from 'react-router-dom'
import { ArrowRight, XCircle } from 'lucide-react'
import { useAppData } from '../../AppData'
import { BAND_ORDER, useFindings } from '../../data/findings'
import { countRatioText, percentText, ppText } from '../../lib/format'
import { BAND_LABELS, CLASS_LABELS } from '../../lib/wording'
import { EXPLORATORY_TABS, exploratoryPath, validationPath, type ExploratoryTab } from '../../routes'
import { TrackHeader } from '../../components/charts'
import { AbsentBlock, AiTag, Card, CardHeader, DetectorNote, evalDetectorText, ExploratoryBadge, LoadingBlock, MetricClaim, NotAvailable } from '../../components/ui'
import { BandTrack, ClassTable, ClassTableNotes, PassRuleCaption, PeopleAiLegend, SHARE_DOMAIN, SHARE_TICKS } from './shared'

export function ValidationAll() {
  const findings = useFindings()
  const { modelEval } = useAppData()
  const verdict = findings.data?.verdict ?? null
  const bands = findings.data?.bands ?? []
  const ordered = [...BAND_ORDER.map((name) => bands.find((band) => band.band === name)), bands.find((band) => band.band === 'all')].filter((band) => band != null)
  const fixes = findings.data?.fixAttempts ?? []

  return (
    <div className="stack">
      {findings.status === 'loading' ? <LoadingBlock height={300} /> : null}
      {findings.status === 'absent' ? <AbsentBlock what="Validation findings" /> : null}

      <Card className="verdict-hero">
        <p className="question-step">Can the AI count?</p>
        <div className="verdict-hero-row">
          <XCircle size={30} className="verdict-icon" aria-hidden="true" />
          <h1 className="verdict-number">
            {verdict ? `${verdict.detectorsPassing} of ${verdict.detectorsTested}` : <NotAvailable />}
            <span className="verdict-number-label"> detectors pass the pre-set rule</span>
          </h1>
        </div>
        <PassRuleCaption rule={modelEval?.rule ?? null} />
        <p className="verdict-sub">
          {modelEval?.framesLabelled != null ? `Checked against ${modelEval.framesLabelled} human-labelled frames` : null}
          {verdict ? ` · An AI labeller was also tested and ${verdict.aiLabellerAccepted ? 'accepted' : 'not accepted'}.` : null}
        </p>
        <DetectorNote kind="dashboard" />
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
              const ratio = countRatioText(band.aiMotorcyclesPerFrame, band.humanMotorcyclesPerFrame)
              return (
                <Link key={band.band} to={validationPath(band.band)} className={`track-row track-link${band.band === 'all' ? ' row-total' : ''}`}>
                  <span className="track-label">
                    <span>{BAND_LABELS[band.band]}</span>
                    <span className="track-n">n = {band.nCameras ?? <NotAvailable />}{ratio ? ` · AI finds ${ratio}` : ''}</span>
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
            title={`${evalDetectorText(modelEval.config, verdict?.detectorsTested, modelEval.selectionBasis, verdict?.detectorsPassing) ?? 'Per class'} · day test frames${modelEval.testDayFrames != null ? ` (n = ${modelEval.testDayFrames})` : ''}`}
            sub="The verdict is read on day frames held out for testing. The first two columns are the rule tests."
            aside={<AiTag compact />}
          />
          <ClassTable rows={modelEval.classes} withRule countLabel="% of people's count" />
          <ClassTableNotes />
          <MetricClaim />
        </Card>
      ) : null}

      {fixes.length > 0 ? (
        <Card>
          <CardHeader
            title="Fixes tried afterwards (motorcycles, day test frames)"
            sub="Not pre-registered. Calibration, tiling, upscaling and open-vocabulary setups."
            aside={<ExploratoryBadge />}
          />
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Setup</th>
                  <th scope="col" className="num-col">AI minus people<br /><span className="th-sub">motorcycle share, points</span></th>
                  <th scope="col" className="num-col">Count error<br /><span className="th-sub">% of people's count</span></th>
                  <th scope="col">Motorcycle rule</th>
                  <th scope="col">Classes passing</th>
                </tr>
              </thead>
              <tbody>
                {fixes.map((fix) => (
                  <tr key={fix.id}>
                    <th scope="row" className="setup-cell">{fix.label.replace(/ \(exploratory\)$/, '')}</th>
                    <td className="num-col">{ppText(fix.motoShareBiasPp)?.replace(' pp', '') ?? <NotAvailable />}</td>
                    <td className="num-col">{percentText(fix.motoCountErrorPct, 0) ?? <NotAvailable />}</td>
                    <td>{fix.passesMoto == null ? <NotAvailable /> : fix.passesMoto ? <span className="rule-cell pass">Passes</span> : <span className="rule-cell fail"><XCircle size={14} aria-hidden="true" /> Fails</span>}</td>
                    <td>{fix.validClasses.length ? fix.validClasses.map((name) => CLASS_LABELS[name] ?? name).join(', ') : 'None'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="table-notes">{fixes.filter((fix) => fix.passesMoto === false).length} of {fixes.length} setups fail the motorcycle rule.</p>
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

// The answer, read at a glance: people vs AI on the same labelled photos (all hours) (two headline numbers with bars),
// the pre-set rule as a scorecard, four short "how we checked" steps, and one card per detail view.
// Fine print sits in hover titles and folded notes, never in the main flow.
import { Link } from 'react-router-dom'
import { ArrowRight, CheckCircle2, ClipboardList, Images, PencilLine, Split, XCircle } from 'lucide-react'
import { useAppData } from '../../AppData'
import { BAND_ORDER, useFindings } from '../../data/findings'
import { parsePassRule } from '../../data/modelEval'
import { oneInN, percentText } from '../../lib/format'
import { roundHalfUp } from '../../lib/readiness'
import { BAND_LABELS, CLASS_LABELS, roadClassLabel } from '../../lib/wording'
import { exploratoryPath, validationPath } from '../../routes'
import { FoldNotes, InfoTip, Panel } from '../../components/hub'
import { AbsentBlock, AiTag, ExploratoryBadge, LoadingBlock, MetricClaim, NotAvailable, SmallN } from '../../components/ui'
import { CLASSES_VIEW } from './frame'
import { CountMeasure, MeasureNotes, PeopleAiLegend, ShareMeasure, SourceChip, SourceLine, bandRatioLabel } from './shared'
import { ofTen } from './ValidationRoad'

function RuleCheck({ name, limit, value, pass }: { name: string; limit: string; value: string | null; pass: boolean | null }) {
  return (
    <li className="rule-check">
      <span className="rule-check-name">{name}</span>
      <span className="rule-check-limit">pass: {limit}</span>
      {value != null && pass != null ? (
        <span className={`rule-cell ${pass ? 'pass' : 'fail'}`}>{pass ? <CheckCircle2 size={14} aria-hidden="true" /> : <XCircle size={14} aria-hidden="true" />}{value}</span>
      ) : <NotAvailable />}
    </li>
  )
}

export function AnswerView() {
  const findings = useFindings()
  const { modelEval, meta } = useAppData()
  if (findings.status === 'loading') return <LoadingBlock height={300} />
  if (findings.status === 'absent') return <AbsentBlock what="Validation findings (findings.json)" onRetry={findings.retry} />

  const { verdict, bands, whereAiMisses, humanAgreement, errorTaxonomy } = findings.data
  const agreeMoto = humanAgreement?.motorcycle ?? null
  const agreeText = agreeMoto?.icc != null ? `${humanAgreement?.nLabellers ?? 2} people agree · ICC ${agreeMoto.icc.toFixed(2)}` : null
  const agreeTip = agreeMoto?.icc != null && humanAgreement
    ? `Two people counted the same ${humanAgreement.nFrames} photos. ICC runs from 0 (no agreement) to 1 (same counts): motorcycles ${agreeMoto.icc.toFixed(2)}${humanAgreement.car?.icc != null ? `, cars ${humanAgreement.car.icc.toFixed(2)}` : ''}.${humanAgreement.motorcycleShareA != null && humanAgreement.motorcycleShareB != null ? ` Their motorcycle shares on these photos: ${roundHalfUp(humanAgreement.motorcycleShareA, 0)}% and ${roundHalfUp(humanAgreement.motorcycleShareB, 0)}%.` : ''}`
    : null
  const missed = errorTaxonomy?.missedEntirely ?? null
  const missedRange = missed?.ci95 ? `${roundHalfUp(missed.ci95[0], 0)}–${roundHalfUp(missed.ci95[1], 0)}%` : null
  const day = bands.find((band) => band.band === 'day') ?? null
  const all = bands.find((band) => band.band === 'all') ?? null
  const light = BAND_ORDER.map((name) => bands.find((band) => band.band === name)).filter((band) => band != null)
  const rule = parsePassRule(modelEval?.rule ?? null)
  const moto = modelEval?.classes.find((row) => row.className === 'motorcycle') ?? null
  const judged = (modelEval?.classes ?? []).filter((row) => row.passed != null)
  const failing = judged.filter((row) => row.passed === false)
  const otherFailing = failing.filter((row) => row.className !== 'motorcycle').map((row) => (CLASS_LABELS[row.className] ?? row.className).toLowerCase())
  // Band where the AI finds the smallest part of what people count (largest "1 in N"; "none" ranks first).
  const fewest = [...light].sort((a, b) => {
    const rank = (band: typeof a) => (band.aiMotorcyclesPerFrame === 0 ? Infinity : oneInN(band.aiMotorcyclesPerFrame, band.humanMotorcyclesPerFrame) ?? -1)
    return rank(b) - rank(a)
  })[0]
  const road = whereAiMisses.filter((row) => row.groupType === 'road_class')
  const worstRoad = [...road].sort((a, b) => (a.ratio ?? 99) - (b.ratio ?? 99))[0]
  const shareGap = moto?.shareBiasPercentagePoints ?? null
  const countError = moto?.countErrorPercentage ?? null
  const testFrames = modelEval?.testDayFrames
  const passed = verdict ? verdict.detectorsPassing > 0 : null
  const twoDetectors = meta?.detectorName && modelEval?.config
    ? `Two detectors appear in this section: ${meta.detectorName} makes the site's AI numbers (people vs AI, exploratory views); ${modelEval.config} was picked on the tune half and fills the per-type tables.${verdict?.detectorsPassing === 0 ? ' Both failed the rule.' : ''}`
    : null

  return (
    <div className="pane-stack val-answer">
      <div className="grid12">
        <Panel
          className="c-8"
          title={all ? `People vs AI · the same ${all.nFrames} labelled photos` : 'People vs AI · the same labelled photos'}
          tools={<><SourceChip detector="site" photos={all ? `${all.nFrames} photos, all hours` : 'all photos'} /><AiTag compact /></>}
        >
          <PeopleAiLegend whiskers />
          {all ? (
            <div className="measure-pair">
              <CountMeasure band={all} />
              <ShareMeasure band={all} />
            </div>
          ) : <NotAvailable>Results not available.</NotAvailable>}
          <MetricClaim />
          <FoldNotes>
            {all ? <MeasureNotes band={all} /> : null}
            <SourceLine photos={all ? <>{all.nFrames} photos from {all.nCameras ?? '…'} cameras, dawn to night, counted by people</> : <NotAvailable />} detector="site" />
          </FoldNotes>
        </Panel>

        <Panel className="c-4" title="The rule set in advance" tools={<SourceChip detector="eval" photos={testFrames != null ? `${testFrames} test photos` : 'test photos'} />}>
          <div className={`verdict-line-big${passed === false ? ' is-fail' : ''}`}>
            {passed === false ? <XCircle size={30} className="verdict-icon" aria-hidden="true" /> : <CheckCircle2 size={30} className="verdict-icon-ok" aria-hidden="true" />}
            <p className="verdict-number">{verdict ? <>{verdict.detectorsPassing} of {verdict.detectorsTested}</> : <NotAvailable />}<span className="verdict-number-label"> detectors passed</span></p>
          </div>
          {rule ? (
            <>
              <p className="rule-checks-head">
                Motorcycles, daytime
                {modelEval?.config && testFrames != null ? ` · ${modelEval.config} · ${testFrames} test photos` : null}
                <InfoTip label="Why these numbers differ from the left card" text={`Checked for each vehicle type on daytime photos. Motorcycles here are for ${modelEval?.config ?? 'the picked detector'} on the ${testFrames ?? ''} test photos: a different detector and photo set from the left card, so its gap differs. A type passes only if both checks pass.`} />
              </p>
              <ul className="rule-checks">
                <RuleCheck name="Share gap" limit={`within ${rule.maxShareGapPoints} points`} value={shareGap != null ? `${roundHalfUp(Math.abs(shareGap), 1).toFixed(1)} points ${shareGap < 0 ? 'too low' : 'too high'}` : null} pass={shareGap != null ? Math.abs(shareGap) <= rule.maxShareGapPoints : null} />
                <RuleCheck name="Count error" limit={`at most ${rule.maxCountErrorPercent}%`} value={countError != null ? `${percentText(countError, 0)} off` : null} pass={countError != null ? countError <= rule.maxCountErrorPercent : null} />
              </ul>
            </>
          ) : <p className="muted">Pass rule not available.</p>}
          {otherFailing.length ? (
            <Link to={CLASSES_VIEW} className="inline-go">{`${otherFailing.join(', ').replace(/, ([^,]*)$/, ' and $1').replace(/^./, (c) => c.toUpperCase())} fail too`}<ArrowRight size={14} aria-hidden="true" /></Link>
          ) : null}
          <FoldNotes>
            <SourceLine photos={testFrames != null ? <>{testFrames} daytime test photos</> : 'test half'} detector="eval" />
          </FoldNotes>
        </Panel>
      </div>

      <section className="how-checked" aria-labelledby="how-checked-title">
        <h2 id="how-checked-title" className="val-section-title">
          How we checked
          {twoDetectors ? <InfoTip label="Why two detector names?" text={twoDetectors} /> : null}
        </h2>
        <ol className="how-steps">
          <li title={all && light.length ? `${all.nFrames} photos (frames) from ${all.nCameras ?? '…'} cameras: ${light.map((band) => `${band.nFrames} ${BAND_LABELS[band.band].toLowerCase()}`).join(', ')}.` : undefined}>
            <span className="how-icon" aria-hidden="true"><Images size={16} /></span>
            <div>
              <h3>{all ? `${all.nFrames} photos` : 'Pick photos'}</h3>
              <p>{all ? `${all.nCameras ?? '…'} cameras, dawn to night` : 'Labelled photos'}</p>
            </div>
          </li>
          <li title={`People counted the vehicles in ${modelEval?.framesLabelled != null ? `all ${modelEval.framesLabelled}` : 'the'} photos by hand.${agreeTip ? ` ${agreeTip}` : ''}`}>
            <span className="how-icon" aria-hidden="true"><PencilLine size={16} /></span>
            <div>
              <h3>Counted by hand</h3>
              <p>{agreeText ?? (verdict ? `AI labeller ${verdict.aiLabellerAccepted ? 'accepted' : 'not accepted'}` : 'by people')}</p>
            </div>
          </li>
          <li title="The pass rule was written down before any result.">
            <span className="how-icon" aria-hidden="true"><ClipboardList size={16} /></span>
            <div>
              <h3>Rule set first</h3>
              <p>{rule ? `share ±${rule.maxShareGapPoints} pts · count ≤${rule.maxCountErrorPercent}%` : 'before any result'}</p>
            </div>
          </li>
          <li title={`Settings picked on the tune half of the photos, verdict on the test half${testFrames != null ? ` (${testFrames} daytime photos)` : ''}.`}>
            <span className="how-icon" aria-hidden="true"><Split size={16} /></span>
            <div>
              <h3>{verdict ? `${verdict.detectorsTested} detectors` : 'Fair test'}</h3>
              <p>tuned on one half, judged on the other</p>
            </div>
          </li>
        </ol>
      </section>

      <section aria-labelledby="val-next-title">
        <h2 id="val-next-title" className="val-section-title">Where the AI falls short</h2>
        <div className={`val-next${missed ? ' has-five' : ''}`}>
          {missed && errorTaxonomy && missed.ratePercentage != null ? (
            <div className="next-card next-card-static" title={`Of the ${errorTaxonomy.nBoxes} motorcycles people boxed (${errorTaxonomy.nCameras} cameras), ${roundHalfUp(missed.ratePercentage, 0)}% got no AI box at all${missedRange ? ` (95% range ${missedRange})` : ''}. ${errorTaxonomy.nBoxFrames != null ? `${errorTaxonomy.nBoxFrames} photos with drawn boxes. ` : ''}Exploratory${errorTaxonomy.caveat ? `: ${errorTaxonomy.caveat}` : ': descriptive check, not a population estimate'}.`}>
              <span className="next-label">No AI box at all <ExploratoryBadge /></span>
              <span className="next-value num">{roundHalfUp(missed.ratePercentage, 0)}%</span>
              <span className="next-sub">{`of ${errorTaxonomy.nBoxes} boxed motorcycles${missedRange ? ` · range ${missedRange}` : ''} · ${errorTaxonomy.nCameras} cameras`}<SmallN n={errorTaxonomy.nCameras} /></span>
            </div>
          ) : null}
          {fewest ? (
            <Link to={validationPath(fewest.band)} className="next-card" title={`${meta?.detectorName ?? 'AI'} · ${fewest.nFrames} ${BAND_LABELS[fewest.band].toLowerCase()} photos (count ratio)`}>
              <span className="next-label">By time of day</span>
              <span className="next-value num">{bandRatioLabel(fewest) === 'none' ? 'None' : bandRatioLabel(fewest) ?? '…'}</span>
              <span className="next-sub">{`found at ${BAND_LABELS[fewest.band].toLowerCase()} · ${fewest.nFrames} photos`}<SmallN n={fewest.nFrames} /></span>
              <ArrowRight size={15} className="next-arrow" aria-hidden="true" />
            </Link>
          ) : null}
          {worstRoad?.ratio != null ? (
            <Link to={validationPath('day', true)} className="next-card" title={`${meta?.detectorName ?? 'AI'} · ${day ? `${day.nFrames} day photos` : 'day photos'} (count ratio)`}>
              <span className="next-label">By road <ExploratoryBadge /></span>
              <span className="next-value num">{ofTen(worstRoad.ratio)} of 10</span>
              <span className="next-sub">{`found on ${roadClassLabel(worstRoad.group).toLowerCase()}s · ${worstRoad.nCameras ?? '…'} cameras`}<SmallN n={worstRoad.nCameras} /></span>
              <ArrowRight size={15} className="next-arrow" aria-hidden="true" />
            </Link>
          ) : null}
          {judged.length ? (
            <Link to={CLASSES_VIEW} className="next-card" title={`${modelEval?.config ?? 'detector'} · ${testFrames != null ? `${testFrames} test photos` : 'test photos'}: ${judged.map((row) => (CLASS_LABELS[row.className] ?? row.className).toLowerCase()).join(', ')}`}>
              <span className="next-label">By vehicle type</span>
              <span className="next-value num">{judged.length - failing.length} of {judged.length}</span>
              <span className="next-sub">types pass the rule</span>
              <ArrowRight size={15} className="next-arrow" aria-hidden="true" />
            </Link>
          ) : null}
          <Link to={exploratoryPath()} className="next-card next-card-explore" title="What the AI says on usable photos, the whole week: leads, not measured facts">
            <span className="next-label"><ExploratoryBadge /></span>
            <span className="next-value-text">Street types, rain, road classes</span>
            <span className="next-sub">AI output only</span>
            <ArrowRight size={15} className="next-arrow" aria-hidden="true" />
          </Link>
        </div>
      </section>
    </div>
  )
}

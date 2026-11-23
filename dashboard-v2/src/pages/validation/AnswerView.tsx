// The answer: people vs AI on the same daytime photos (two measures, labelled), the pass rule with the
// verdict, a four-step "how we checked" strip, and links that land on each detail.
import { Link } from 'react-router-dom'
import { ArrowRight, CheckCircle2, ClipboardList, Cpu, Images, PencilLine, Split, XCircle } from 'lucide-react'
import { useAppData } from '../../AppData'
import { BAND_ORDER, useFindings } from '../../data/findings'
import { parsePassRule } from '../../data/modelEval'
import { oneInN, percentText } from '../../lib/format'
import { roundHalfUp } from '../../lib/readiness'
import { BAND_LABELS, CLASS_LABELS, roadClassLabel } from '../../lib/wording'
import { exploratoryPath, validationPath } from '../../routes'
import { Panel } from '../../components/hub'
import { AbsentBlock, AiTag, ExploratoryBadge, LoadingBlock, MetricClaim, NotAvailable, SmallN } from '../../components/ui'
import { CLASSES_VIEW } from './frame'
import { CountMeasure, PeopleAiLegend, ShareMeasure, SourceChip, SourceLine, bandRatioLabel } from './shared'
import { ofTen } from './ValidationRoad'

export function AnswerView() {
  const findings = useFindings()
  const { modelEval, meta } = useAppData()
  if (findings.status === 'loading') return <LoadingBlock height={300} />
  if (findings.status === 'absent') return <AbsentBlock what="Validation findings (findings.json)" onRetry={findings.retry} />

  const { verdict, bands, whereAiMisses } = findings.data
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

  return (
    <div className="pane-stack val-answer">
      <div className="grid12">
        <Panel
          className="c-7"
          title={day ? `People vs AI on the same ${day.nFrames} daytime photos` : 'People vs AI on the same daytime photos'}
          tools={<><SourceChip detector="site" photos={day ? `${day.nFrames} day photos` : 'day photos'} /><AiTag compact /></>}
        >
          <PeopleAiLegend whiskers />
          {day ? (
            <div className="measure-pair">
              <CountMeasure band={day} />
              <ShareMeasure band={day} />
            </div>
          ) : <NotAvailable>Day results not available.</NotAvailable>}
          <SourceLine photos={day ? <>{day.nFrames} daytime photos from {day.nCameras ?? '…'} cameras, counted by people</> : <NotAvailable />} detector="site" />
          <MetricClaim />
        </Panel>

        <Panel className="c-5" title="Did any detector pass the rule set in advance?" tools={<SourceChip detector="eval" photos={testFrames != null ? `${testFrames} test photos` : 'test photos'} />}>
          <div className="verdict-line-big">
            {verdict && verdict.detectorsPassing === 0 ? <XCircle size={30} className="verdict-icon" aria-hidden="true" /> : <CheckCircle2 size={30} className="verdict-icon-ok" aria-hidden="true" />}
            <p className="verdict-number">{verdict ? <>{verdict.detectorsPassing} of {verdict.detectorsTested}</> : <NotAvailable />}<span className="verdict-number-label"> detectors passed</span></p>
          </div>
          {rule ? (
            <table className="rule-table">
              <caption>{`Checked for each vehicle type on daytime photos. Motorcycles below are for ${modelEval?.config ?? 'the picked detector'} on the ${testFrames ?? ''} test photos: a different detector and photo set from the left card, so its gap differs.`.replace('  ', ' ')}</caption>
              <thead>
                <tr><th scope="col">Check</th><th scope="col">To pass</th><th scope="col">Motorcycles</th></tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row">Share gap<span className="rule-explain">AI&apos;s share vs people&apos;s</span></th>
                  <td>within {rule.maxShareGapPoints} points</td>
                  <td>{shareGap != null ? <span className={`rule-cell ${Math.abs(shareGap) <= rule.maxShareGapPoints ? 'pass' : 'fail'}`}>{Math.abs(shareGap) <= rule.maxShareGapPoints ? <CheckCircle2 size={14} aria-hidden="true" /> : <XCircle size={14} aria-hidden="true" />}{roundHalfUp(Math.abs(shareGap), 1).toFixed(1)} points {shareGap < 0 ? 'too low' : 'too high'}</span> : <NotAvailable />}</td>
                </tr>
                <tr>
                  <th scope="row">Count error<span className="rule-explain">average miss per photo</span></th>
                  <td>at most {rule.maxCountErrorPercent}%</td>
                  <td>{countError != null ? <span className={`rule-cell ${countError <= rule.maxCountErrorPercent ? 'pass' : 'fail'}`}>{countError <= rule.maxCountErrorPercent ? <CheckCircle2 size={14} aria-hidden="true" /> : <XCircle size={14} aria-hidden="true" />}{percentText(countError, 0)} off</span> : <NotAvailable />}</td>
                </tr>
              </tbody>
            </table>
          ) : <p className="muted">Pass rule not available.</p>}
          {otherFailing.length ? <p className="table-notes">{`${otherFailing.join(', ').replace(/, ([^,]*)$/, ' and $1').replace(/^./, (c) => c.toUpperCase())} fail too: `}<Link to={CLASSES_VIEW}>see every vehicle type</Link>.</p> : null}
          <SourceLine photos={testFrames != null ? <>{testFrames} daytime test photos</> : 'test half'} detector="eval" />
        </Panel>
      </div>

      <section className="how-checked" aria-labelledby="how-checked-title">
        <h2 id="how-checked-title" className="val-section-title">How we checked</h2>
        <ol className="how-steps">
          <li>
            <span className="how-icon" aria-hidden="true"><Images size={16} /></span>
            <div>
              <h3>1 · Pick photos</h3>
              <p>{all ? `${all.nFrames} photos (frames) from ${all.nCameras ?? '…'} cameras` : 'Labelled photos'}{light.length ? `: ${light.map((band) => `${band.nFrames} ${BAND_LABELS[band.band].toLowerCase()}`).join(', ')}.` : '.'}</p>
            </div>
          </li>
          <li>
            <span className="how-icon" aria-hidden="true"><PencilLine size={16} /></span>
            <div>
              <h3>2 · People count</h3>
              <p>{`A person counted the vehicles in ${modelEval?.framesLabelled != null ? `all ${modelEval.framesLabelled}` : 'the'} photos by hand.${verdict ? ` An AI labeller was tried: ${verdict.aiLabellerAccepted ? 'accepted' : 'not accepted'}.` : ''}`}</p>
            </div>
          </li>
          <li>
            <span className="how-icon" aria-hidden="true"><ClipboardList size={16} /></span>
            <div>
              <h3>3 · Rule first</h3>
              <p>{rule ? `Set before any result: share within ${rule.maxShareGapPoints} points, count error at most ${rule.maxCountErrorPercent}%.` : 'The pass rule was written down before any result.'}</p>
            </div>
          </li>
          <li>
            <span className="how-icon" aria-hidden="true"><Split size={16} /></span>
            <div>
              <h3>4 · Fair test</h3>
              <p>{`${verdict ? `${verdict.detectorsTested} detectors.` : 'Detectors tried.'} Settings picked on the tune half of the photos, verdict on the test half${testFrames != null ? ` (${testFrames} daytime photos)` : ''}.`}</p>
            </div>
          </li>
        </ol>
        {meta?.detectorName && modelEval?.config ? (
          <p className="how-detectors">
            <Cpu size={13} aria-hidden="true" />
            <span>{'Two detectors appear in this section: '}<code>{meta.detectorName}</code>{' makes the site’s AI numbers (people vs AI, exploratory views); '}<code>{modelEval.config}</code>{` was picked on the tune half and fills the per-type tables.${verdict?.detectorsPassing === 0 ? ' Both failed the rule.' : ''}`}</span>
          </p>
        ) : null}
      </section>

      <section aria-labelledby="val-next-title">
        <h2 id="val-next-title" className="val-section-title">Where the AI falls short <span className="val-section-sub">click to open the detail</span></h2>
        <div className="val-next">
          {fewest ? (
            <Link to={validationPath(fewest.band)} className="next-card" aria-label={`By time of day: fewest motorcycles found at ${BAND_LABELS[fewest.band].toLowerCase()}. Open the detail`}>
              <SourceChip detector="site" photos={`${fewest.nFrames} ${BAND_LABELS[fewest.band].toLowerCase()} photos`} />
              <span className="next-label">By time of day · fewest found at {BAND_LABELS[fewest.band].toLowerCase()}</span>
              <span className="next-value num">{bandRatioLabel(fewest) === 'none' ? 'None' : bandRatioLabel(fewest) ?? '…'}</span>
              <span className="next-sub">{`motorcycles found (count ratio) · ${fewest.nFrames} photos`}<SmallN n={fewest.nFrames} /></span>
              <ArrowRight size={15} className="next-arrow" aria-hidden="true" />
            </Link>
          ) : null}
          {worstRoad?.ratio != null ? (
            <Link to={validationPath('day', true)} className="next-card" aria-label={`By road: ${roadClassLabel(worstRoad.group).toLowerCase()}s, about ${ofTen(worstRoad.ratio)} of 10 motorcycles found. Open the detail`}>
              <SourceChip detector="site" photos={day ? `${day.nFrames} day photos` : 'day photos'} />
              <span className="next-label">By road · {roadClassLabel(worstRoad.group).toLowerCase()}s, daytime</span>
              <span className="next-value num">about {ofTen(worstRoad.ratio)} of 10</span>
              <span className="next-sub">{`motorcycles found (count ratio) · ${worstRoad.nCameras ?? '…'} cameras`}<SmallN n={worstRoad.nCameras} /></span>
              <ArrowRight size={15} className="next-arrow" aria-hidden="true" />
            </Link>
          ) : null}
          {judged.length ? (
            <Link to={CLASSES_VIEW} className="next-card" aria-label={`By vehicle type: ${judged.length - failing.length} of ${judged.length} pass the rule. Open the detail`}>
              <SourceChip detector="eval" photos={testFrames != null ? `${testFrames} test photos` : 'test photos'} />
              <span className="next-label">By vehicle type · passing the rule</span>
              <span className="next-value num">{judged.length - failing.length} of {judged.length}</span>
              <span className="next-sub">{judged.map((row) => (CLASS_LABELS[row.className] ?? row.className).toLowerCase()).join(', ')}</span>
              <ArrowRight size={15} className="next-arrow" aria-hidden="true" />
            </Link>
          ) : null}
          <Link to={exploratoryPath()} className="next-card next-card-explore" aria-label="Exploratory, AI output: street types, rain hours, road classes. Open">
            <SourceChip detector="site" photos="usable photos, whole week" />
            <span className="next-label"><ExploratoryBadge /></span>
            <span className="next-value-text">Street types, rain hours, road classes</span>
            <span className="next-sub">What the AI says: leads, not measured facts</span>
            <ArrowRight size={15} className="next-arrow" aria-hidden="true" />
          </Link>
        </div>
      </section>
    </div>
  )
}

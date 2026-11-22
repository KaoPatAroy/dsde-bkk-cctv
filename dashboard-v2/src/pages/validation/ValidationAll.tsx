// Validation: question → one answer line → KPI strip → ONE primary chart (people vs AI by band) →
// secondary (where the AI misses) → technical details (closed) → exploratory links.
import { Link } from 'react-router-dom'
import { ArrowRight, XCircle } from 'lucide-react'
import { useAppData } from '../../AppData'
import { BAND_ORDER, useFindings } from '../../data/findings'
import { parsePassRule } from '../../data/modelEval'
import { countRatioText, oneInN, percentText, ppText } from '../../lib/format'
import { BAND_LABELS, CLASS_LABELS, roadClassLabel } from '../../lib/wording'
import { EXPLORATORY_TABS, exploratoryPath, validationPath, type ExploratoryTab } from '../../routes'
import { TrackHeader } from '../../components/charts'
import { Details, KpiStrip, KpiTile, PageHeader, Panel } from '../../components/hub'
import { DotRow, MiniDumbbell } from '../../components/micro'
import { AbsentBlock, AiTag, DetectorNote, evalDetectorText, ExploratoryBadge, LoadingBlock, MetricClaim, NotAvailable } from '../../components/ui'
import { BandTrack, ClassTable, ClassTableNotes, PassRuleCaption, PeopleAiLegend, SHARE_DOMAIN, SHARE_TICKS } from './shared'
import { MissRows, ofTen } from './ValidationRoad'

export function ValidationAll() {
  const findings = useFindings()
  const { modelEval } = useAppData()
  const verdict = findings.data?.verdict ?? null
  const bands = findings.data?.bands ?? []
  const ordered = [...BAND_ORDER.map((name) => bands.find((band) => band.band === name)), bands.find((band) => band.band === 'all')].filter((band) => band != null)
  const day = bands.find((band) => band.band === 'day') ?? null
  const ratio = day ? oneInN(day.aiMotorcyclesPerFrame, day.humanMotorcyclesPerFrame) : null
  const ratioText = day ? countRatioText(day.aiMotorcyclesPerFrame, day.humanMotorcyclesPerFrame) : null
  const road = (findings.data?.whereAiMisses ?? []).filter((row) => row.groupType === 'road_class')
  const worstRoad = [...road].sort((a, b) => (a.ratio ?? 99) - (b.ratio ?? 99))[0]
  const fixes = findings.data?.fixAttempts ?? []
  const rule = parsePassRule(modelEval?.rule ?? null)

  return (
    <div className="stack-tight">
      <PageHeader
        title="Can the AI count?"
        answer={verdict ? `No: ${verdict.detectorsPassing} of ${verdict.detectorsTested} detectors pass the pre-set rule${ratioText ? `, and the AI finds ${ratioText} motorcycles that people count (day)` : ''}.` : 'Verdict not available.'}
        aside={<AiTag compact />}
      />
      {findings.status === 'loading' ? <LoadingBlock height={240} /> : null}
      {findings.status === 'absent' ? <AbsentBlock what="Validation findings" /> : null}

      <KpiStrip cols={4}>
        <KpiTile
          label="Detectors passing"
          value={verdict ? <>{verdict.detectorsPassing}<span className="kpi-slash"> of </span>{verdict.detectorsTested}</> : <NotAvailable />}
          meta={rule ? `share within ${rule.maxShareGapPoints} points, count error ≤ ${rule.maxCountErrorPercent}%` : 'pre-set rule'}
          spark={verdict ? <DotRow n={verdict.detectorsTested} filled={verdict.detectorsPassing} /> : null}
          tone={verdict && verdict.detectorsPassing === 0 ? 'bad' : undefined}
          tip={<PassRuleCaption rule={modelEval?.rule ?? null} />}
        />
        <KpiTile
          label="Motorcycle share (day)"
          value={day ? <>{percentText(day.humanMotorcycleSharePercentage)}<span className="kpi-slash"> vs </span>{percentText(day.aiMotorcycleSharePercentage)}</> : <NotAvailable />}
          meta="people vs AI, visible vehicles"
          spark={day ? <MiniDumbbell people={day.humanMotorcycleSharePercentage} ai={day.aiMotorcycleSharePercentage} /> : null}
          to={validationPath('day')}
          flag={<AiTag compact />}
        />
        <KpiTile
          label="AI finds (day)"
          value={ratio ? `about 1 in ${ratio}` : ratioText === 'none' ? 'None' : <NotAvailable />}
          meta="motorcycles people count (count ratio)"
          to={validationPath('day')}
          flag={<AiTag compact />}
        />
        <KpiTile
          label={worstRoad ? `On ${roadClassLabel(worstRoad.group).toLowerCase()}s` : 'By road type'}
          value={worstRoad?.ratio != null ? `about ${ofTen(worstRoad.ratio)} of 10` : <NotAvailable />}
          meta={worstRoad ? `motorcycles found · ${worstRoad.nCameras ?? '…'} cameras · exploratory` : undefined}
          to={validationPath('day', true)}
          flag={<AiTag compact />}
        />
      </KpiStrip>

      {ordered.length > 0 ? (
        <Panel title="Motorcycle share: people vs AI, by light" sub="Click a band for its counts. n = cameras." tools={<AiTag compact />}>
          <div className="track-list">
            <TrackHeader label="Band" domain={SHARE_DOMAIN} ticks={SHARE_TICKS} format={(value) => `${value}%`} valueLabel="People · AI" />
            {ordered.map((band) => {
              const text = countRatioText(band.aiMotorcyclesPerFrame, band.humanMotorcyclesPerFrame)
              return (
                <Link key={band.band} to={validationPath(band.band)} className={`track-row track-link${band.band === 'all' ? ' row-total' : ''}`}>
                  <span className="track-label">
                    <span>{BAND_LABELS[band.band]}</span>
                    <span className="track-n">n = {band.nCameras ?? <NotAvailable />}{text ? ` · AI finds ${text}` : ''}</span>
                  </span>
                  <BandTrack band={band} />
                  <span className="track-value num">{percentText(band.humanMotorcycleSharePercentage)} · {percentText(band.aiMotorcycleSharePercentage)}</span>
                </Link>
              )
            })}
          </div>
          <PeopleAiLegend />
          <MetricClaim />
          <DetectorNote kind="dashboard" />
        </Panel>
      ) : null}

      {road.length > 0 ? (
        <Panel title="Where the AI misses most (day frames)" sub="AI motorcycle count ÷ people's count, per 10; bar = 95% range. A lead, not a finding." tools={<ExploratoryBadge />} to={validationPath('day', true)} toLabel="Open road-type detail">
          <MissRows rows={road} />
        </Panel>
      ) : null}

      <Details summary="Technical details: per-class results, fixes tried, detectors">
        {modelEval && modelEval.classes.length > 0 ? (
          <div>
            <h3>{`${evalDetectorText(modelEval.config, verdict?.detectorsTested, modelEval.selectionBasis, verdict?.detectorsPassing) ?? 'Per class'} · day test frames${modelEval.testDayFrames != null ? ` (n = ${modelEval.testDayFrames})` : ''}`}</h3>
            <ClassTable rows={modelEval.classes} withRule countLabel="% of people's count" />
            <ClassTableNotes />
            <MetricClaim />
          </div>
        ) : null}
        {fixes.length > 0 ? (
          <div>
            <h3>Fixes tried afterwards (motorcycles, day test frames) <ExploratoryBadge /></h3>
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
          </div>
        ) : null}
        <p className="table-notes">
          {modelEval?.framesLabelled != null ? `Checked against ${modelEval.framesLabelled} human-labelled frames.` : null}
          {verdict ? ` An AI labeller was also tested and ${verdict.aiLabellerAccepted ? 'accepted' : 'not accepted'}.` : null}
        </p>
      </Details>

      <Panel title="Exploratory views" sub="Built on the AI's counts: what the AI says, not measured fact." tools={<ExploratoryBadge />}>
        <ul className="link-list">
          {(Object.keys(EXPLORATORY_TABS) as ExploratoryTab[]).map((tab) => (
            <li key={tab}><Link to={exploratoryPath(tab)}>{EXPLORATORY_TABS[tab]}<ArrowRight size={15} aria-hidden="true" /></Link></li>
          ))}
          <li><Link to={validationPath('day', true)}>Where the AI misses, by road type<ArrowRight size={15} aria-hidden="true" /></Link></li>
        </ul>
      </Panel>
    </div>
  )
}

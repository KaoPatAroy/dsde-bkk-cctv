// Validation: question → one answer line → KPI strip → one job per sub-view (?view=):
// Verdict · By time of day · By road type · Technical. Each view fits 1440×900.
import { Link } from 'react-router-dom'
import { ArrowRight, XCircle } from 'lucide-react'
import { useAppData } from '../../AppData'
import { BAND_ORDER, useFindings } from '../../data/findings'
import { parsePassRule } from '../../data/modelEval'
import { countRatioText, oneInN, percentText, ppText } from '../../lib/format'
import { BAND_LABELS, CLASS_LABELS, roadClassLabel } from '../../lib/wording'
import { EXPLORATORY_TABS, exploratoryPath, validationPath, type ExploratoryTab } from '../../routes'
import { TrackHeader } from '../../components/charts'
import { KpiStrip, KpiTile, PageHeader, Panel, SubNav, useSubView } from '../../components/hub'
import { DotRow, MiniDumbbell } from '../../components/micro'
import { AbsentBlock, AiTag, DetectorNote, evalDetectorText, ExploratoryBadge, LoadingBlock, MetricClaim, NotAvailable } from '../../components/ui'
import { BandTrack, ClassTable, ClassTableNotes, PassRuleCaption, PeopleAiLegend, SHARE_DOMAIN, SHARE_TICKS } from './shared'
import { MissRows, ofTen } from './ValidationRoad'

const VIEWS = [
  { id: 'verdict', label: 'Verdict' },
  { id: 'time', label: 'By time of day' },
  { id: 'road', label: 'By road type' },
  { id: 'technical', label: 'Technical' },
] as const
type ViewId = (typeof VIEWS)[number]['id']

export function ValidationAll() {
  const [view, setView] = useSubView<ViewId>(VIEWS.map((item) => item.id))
  const findings = useFindings()
  const { modelEval } = useAppData()
  const verdict = findings.data?.verdict ?? null
  const bands = findings.data?.bands ?? []
  const ordered = [...BAND_ORDER.map((name) => bands.find((band) => band.band === name)), bands.find((band) => band.band === 'all')].filter((band) => band != null)
  const day = bands.find((band) => band.band === 'day') ?? null
  const ratio = day ? oneInN(day.aiMotorcyclesPerFrame, day.humanMotorcyclesPerFrame) : null
  const ratioText = day ? countRatioText(day.aiMotorcyclesPerFrame, day.humanMotorcyclesPerFrame) : null
  const misses = findings.data?.whereAiMisses ?? []
  const road = misses.filter((row) => row.groupType === 'road_class')
  const rain = misses.filter((row) => row.groupType === 'rain')
  const worstRoad = [...road].sort((a, b) => (a.ratio ?? 99) - (b.ratio ?? 99))[0]
  const fixes = findings.data?.fixAttempts ?? []
  const rule = parsePassRule(modelEval?.rule ?? null)

  return (
    <div className="fit-page">
      <div className="fit-head">
        <PageHeader
          title="Can the AI count?"
          answer={verdict ? `No: ${verdict.detectorsPassing} of ${verdict.detectorsTested} detectors pass the pre-set rule${ratioText ? `, and the AI finds ${ratioText} motorcycles that people count (day)` : ''}.` : findings.status === 'loading' ? ' ' : 'Verdict not available.'}
          aside={<AiTag />}
        />
        {findings.status === 'absent' ? <AbsentBlock what="Validation findings (findings.json)" onRetry={findings.retry} /> : null}
        <KpiStrip cols={4}>
          <KpiTile
            label="Detectors passing"
            value={verdict ? <>{verdict.detectorsPassing}<span className="kpi-slash"> of </span>{verdict.detectorsTested}</> : findings.status === 'loading' ? '…' : <NotAvailable />}
            meta={rule ? `share within ${rule.maxShareGapPoints} points, count error ≤ ${rule.maxCountErrorPercent}%` : 'pre-set rule'}
            spark={verdict ? <DotRow n={verdict.detectorsTested} filled={verdict.detectorsPassing} /> : null}
            tone={verdict && verdict.detectorsPassing === 0 ? 'bad' : undefined}
            tip={<PassRuleCaption rule={modelEval?.rule ?? null} />}
            onClick={() => setView('verdict')}
            active={view === 'verdict'}
          />
          <KpiTile
            label="Motorcycle share (day)"
            value={day ? <>{percentText(day.humanMotorcycleSharePercentage)}<span className="kpi-slash"> vs </span>{percentText(day.aiMotorcycleSharePercentage)}</> : findings.status === 'loading' ? '…' : <NotAvailable />}
            meta="people vs AI, visible vehicles"
            spark={day ? <MiniDumbbell people={day.humanMotorcycleSharePercentage} ai={day.aiMotorcycleSharePercentage} /> : null}
            onClick={() => setView('time')}
            active={view === 'time'}
            flag={<AiTag compact />}
          />
          <KpiTile
            label="AI finds (day)"
            value={ratio ? `about 1 in ${ratio}` : ratioText === 'none' ? 'None' : findings.status === 'loading' ? '…' : <NotAvailable />}
            meta="motorcycles people count (count ratio)"
            to={validationPath('day')}
            flag={<AiTag compact />}
          />
          <KpiTile
            label={worstRoad ? `On ${roadClassLabel(worstRoad.group).toLowerCase()}s` : 'By road type'}
            value={worstRoad?.ratio != null ? `about ${ofTen(worstRoad.ratio)} of 10` : findings.status === 'loading' ? '…' : <NotAvailable />}
            meta={worstRoad ? `motorcycles found · ${worstRoad.nCameras ?? '…'} cameras · exploratory` : undefined}
            onClick={() => setView('road')}
            active={view === 'road'}
            flag={<AiTag compact />}
          />
        </KpiStrip>
        <SubNav views={VIEWS} current={view} onChange={setView} label="Validation view" />
      </div>

      {findings.status === 'loading' ? <LoadingBlock height={240} /> : null}

      {view === 'verdict' ? (
        <div className="grid12 fit-grow">
          <Panel className="c-7" title="The pre-set rule" sub="Written down before the human check; judged on day frames held out for testing.">
            <div className="verdict-hero-row">
              <XCircle size={26} className="verdict-icon" aria-hidden="true" />
              <p className="verdict-number">{verdict ? <>{verdict.detectorsPassing} of {verdict.detectorsTested}</> : <NotAvailable />}<span className="verdict-number-label"> detectors pass</span></p>
            </div>
            <PassRuleCaption rule={modelEval?.rule ?? null} />
            <p className="table-notes">
              {modelEval?.framesLabelled != null ? `Checked against ${modelEval.framesLabelled} human-labelled frames.` : null}
              {verdict ? ` An AI labeller was also tested and ${verdict.aiLabellerAccepted ? 'accepted' : 'not accepted'}.` : null}
            </p>
            <DetectorNote kind="dashboard" />
          </Panel>
          <Panel className="c-5" title="Exploratory views" sub="Built on the AI's counts: what the AI says, not measured fact." tools={<ExploratoryBadge />}>
            <ul className="link-list link-list-1">
              {(Object.keys(EXPLORATORY_TABS) as ExploratoryTab[]).map((tab) => (
                <li key={tab}><Link to={exploratoryPath(tab)}>{EXPLORATORY_TABS[tab]}<ArrowRight size={15} aria-hidden="true" /></Link></li>
              ))}
            </ul>
          </Panel>
        </div>
      ) : null}

      {view === 'time' && ordered.length > 0 ? (
        <Panel className="fit-grow pane-card" title="Motorcycle share: people vs AI, by light" sub="Hover or focus a dot for values; click a band name for its counts. n = cameras." tools={<AiTag compact />}>
          <div className="pane-scroll">
            <div className="track-list">
              <TrackHeader label="Band" domain={SHARE_DOMAIN} ticks={SHARE_TICKS} format={(value) => `${value}%`} valueLabel="People · AI" />
              {ordered.map((band) => {
                const text = countRatioText(band.aiMotorcyclesPerFrame, band.humanMotorcyclesPerFrame)
                return (
                  <div key={band.band} className={`track-row${band.band === 'all' ? ' row-total' : ''}`}>
                    <span className="track-label">
                      <Link to={validationPath(band.band)}>{BAND_LABELS[band.band]}</Link>
                      <span className="track-n">n = {band.nCameras ?? <NotAvailable />}{text ? ` · AI finds ${text}` : ''}</span>
                    </span>
                    <BandTrack band={band} />
                    <span className="track-value num">{percentText(band.humanMotorcycleSharePercentage)} · {percentText(band.aiMotorcycleSharePercentage)}</span>
                  </div>
                )
              })}
            </div>
            <PeopleAiLegend />
            <MetricClaim />
          </div>
        </Panel>
      ) : null}

      {view === 'road' ? (
        <Panel className="fit-grow pane-card" title="Where the AI misses most (day frames)" sub="AI motorcycle count ÷ people's count, per 10; bar = 95% range. A lead, not a finding." tools={<><ExploratoryBadge /><AiTag compact /></>} to={validationPath('day', true)} toLabel="Open road-type detail">
          <div className="pane-scroll">
            {misses.length === 0 && findings.status === 'ready' ? <NotAvailable>Not computed in this data.</NotAvailable> : null}
            {road.length ? <><h3 className="mini-title">By road class</h3><MissRows rows={road} /></> : null}
            {rain.length ? <><h3 className="mini-title">By rain at the nearest gauge</h3><MissRows rows={rain} /></> : null}
            <MetricClaim />
          </div>
        </Panel>
      ) : null}

      {view === 'technical' ? (
        <Panel className="fit-grow pane-card" title="Technical details" sub="Per-class results and the fixes tried afterwards." tools={<AiTag compact />}>
          <div className="pane-scroll pane-stack">
            {modelEval && modelEval.classes.length > 0 ? (
              <div>
                <h3 className="mini-title">{`${evalDetectorText(modelEval.config, verdict?.detectorsTested, modelEval.selectionBasis, verdict?.detectorsPassing) ?? 'Per class'} · day test frames${modelEval.testDayFrames != null ? ` (n = ${modelEval.testDayFrames})` : ''}`}</h3>
                <ClassTable rows={modelEval.classes} withRule countLabel="% of people's count" />
                <ClassTableNotes />
                <MetricClaim />
              </div>
            ) : <NotAvailable>Per-class results not available.</NotAvailable>}
            {fixes.length > 0 ? (
              <div>
                <h3 className="mini-title">Fixes tried afterwards (motorcycles, day test frames) <ExploratoryBadge /></h3>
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
          </div>
        </Panel>
      ) : null}
    </div>
  )
}

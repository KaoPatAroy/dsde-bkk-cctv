// Validation: question → one answer line → KPI strip → one job per sub-view (?view=):
// Verdict · By time of day · By road type · Technical. Each view fits 1440×900.
import { Link } from 'react-router-dom'
import { ArrowRight, XCircle } from 'lucide-react'
import { useAppData } from '../../AppData'
import { BAND_ORDER, useFindings } from '../../data/findings'
import { parsePassRule } from '../../data/modelEval'
import { countRatioPhrase, countRatioText, oneInN, percentText, ppText } from '../../lib/format'
import { BAND_LABELS, CLASS_LABELS, roadClassLabel } from '../../lib/wording'
import { EXPLORATORY_TABS, exploratoryPath, validationPath, type ExploratoryTab } from '../../routes'
import { TrackHeader } from '../../components/charts'
import { GlossaryTip, KpiStrip, KpiTile, PageHeader, Panel, SubNav, useSubView } from '../../components/hub'
import { DotRow, MiniDumbbell } from '../../components/micro'
import { AbsentBlock, AiTag, DetectorNote, ExploratoryBadge, LoadingBlock, MetricClaim, NotAvailable } from '../../components/ui'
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
  // Populations (findings.json rq1_by_band): bands split the labelled frames by light; a camera can sit in
  // more than one band, so band cameras can add up to more than "All bands" counts.
  const allBand = bands.find((band) => band.band === 'all') ?? null
  const lightBands = bands.filter((band) => band.band !== 'all')
  const bandCameraSum = lightBands.reduce((sum, band) => sum + (band.nCameras ?? 0), 0)
  const populationNote = allBand
    ? `Population: all ${allBand.nFrames} human-labelled frames (findings.json), split by light.${allBand.nCameras != null && bandCameraSum > allBand.nCameras ? ` Band cameras add up to ${bandCameraSum}; All bands counts ${allBand.nCameras} distinct cameras, because some cameras appear in more than one band.` : ''}`
    : null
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
          answer={verdict ? `No: ${verdict.detectorsPassing} of ${verdict.detectorsTested} detectors pass the pre-set rule${day && ratioText ? `, and the AI finds ${countRatioPhrase(day.aiMotorcyclesPerFrame, day.humanMotorcyclesPerFrame)} (day)` : ''}.` : findings.status === 'loading' ? ' ' : 'Verdict not available.'}
          aside={<><GlossaryTip terms={['count ratio', 'pp / points']} /><AiTag /></>}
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
            meta="share of visible vehicles: people vs AI"
            spark={day ? <MiniDumbbell people={day.humanMotorcycleSharePercentage} ai={day.aiMotorcycleSharePercentage} /> : null}
            onClick={() => setView('time')}
            active={view === 'time'}
            flag={<AiTag compact />}
          />
          <KpiTile
            label="AI finds (day)"
            value={ratio ? `1 in ${ratio}` : ratioText === 'none' ? 'None' : findings.status === 'loading' ? '…' : <NotAvailable />}
            meta={day ? `${countRatioPhrase(day.aiMotorcyclesPerFrame, day.humanMotorcyclesPerFrame) ?? 'of the motorcycles people count'} (count ratio, not the share)` : 'count ratio'}
            tip="Count ratio: AI motorcycles per photo ÷ people's motorcycles per photo. The share tile compares motorcycles with all visible vehicles, a different number."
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
        <Panel className="fit-grow pane-card" title="Motorcycle share: people vs AI, by light" sub="Dots: motorcycle share of visible vehicles. Under each band: its frames and cameras, and the count ratio (of the motorcycles people count, how many the AI finds). Click a band name for its counts." tools={<AiTag compact />}>
          <div className="pane-scroll">
            <div className="track-list">
              <TrackHeader label="Band" domain={SHARE_DOMAIN} ticks={SHARE_TICKS} format={(value) => `${value}%`} valueLabel="Share: people · AI" />
              {ordered.map((band) => {
                const n = oneInN(band.aiMotorcyclesPerFrame, band.humanMotorcyclesPerFrame)
                const none = countRatioText(band.aiMotorcyclesPerFrame, band.humanMotorcyclesPerFrame) === 'none'
                return (
                  <div key={band.band} className={`track-row${band.band === 'all' ? ' row-total' : ''}`}>
                    <span className="track-label">
                      <Link to={validationPath(band.band)}>{BAND_LABELS[band.band]}</Link>
                      <span className="track-n">{band.nFrames} frames · {band.nCameras ?? <NotAvailable />} cameras</span>
                      {n || none ? <span className="track-n">Count ratio: {none ? 'AI finds none' : `AI finds 1 of every ${n}`}</span> : null}
                    </span>
                    <BandTrack band={band} />
                    <span className="track-value num">{percentText(band.humanMotorcycleSharePercentage)} · {percentText(band.aiMotorcycleSharePercentage)}</span>
                  </div>
                )
              })}
            </div>
            <PeopleAiLegend />
            {populationNote ? <p className="table-notes">{populationNote}</p> : null}
            <MetricClaim />
          </div>
        </Panel>
      ) : null}

      {view === 'road' ? (
        <Panel className="fit-grow pane-card" title="Where the AI misses most (day frames)" sub="AI motorcycle count ÷ people's count, per 10; bar = 95% range. A lead, not a finding." tools={<><ExploratoryBadge /><AiTag compact /></>} to={validationPath('day', true)} toLabel="Open road-type detail">
          <div className="pane-scroll">
            {misses.length === 0 && findings.status === 'ready' ? <NotAvailable>Not computed in this data.</NotAvailable> : null}
            {road.length ? <><h3 className="mini-title">By road class</h3><MissRows rows={road} linkTo={validationPath('day', true)} /></> : null}
            {rain.length ? <><h3 className="mini-title">By rain at the nearest gauge</h3><MissRows rows={rain} linkTo={validationPath('day', true)} /></> : null}
            <MetricClaim />
          </div>
        </Panel>
      ) : null}

      {view === 'technical' ? (
        <Panel className="fit-grow pane-card" title="Technical details" sub="Per-class results and the fixes tried afterwards." tools={<AiTag compact />}>
          <div className="pane-scroll pane-stack">
            {modelEval && modelEval.classes.length > 0 ? (
              <div>
                <h3 className="mini-title">{`Per class · test half${modelEval.testDayFrames != null ? ` (day frames n = ${modelEval.testDayFrames})` : ''}`}</h3>
                <ClassTable rows={modelEval.classes} withRule countLabel="% of people's count" />
                <ClassTableNotes />
                <p className="table-notes">{`Population (model_eval.json): the share and count columns use the test half's day frames${modelEval.testDayFrames != null ? ` (n = ${modelEval.testDayFrames})` : ''}; Found, Correct and Human boxes use the blind human-box frames in the test half.${day ? ` The time-of-day view uses all ${day.nFrames} labelled day frames (findings.json), so its numbers differ.` : ''}`}</p>
                <DetectorNote kind="eval" />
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

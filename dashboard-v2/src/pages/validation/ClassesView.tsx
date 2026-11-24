// By vehicle type: the chosen detector's per-class results against the pass rule (model_eval.json), then
// the fixes tried afterwards (findings.json fix_attempts) behind a closed disclosure.
import { XCircle } from 'lucide-react'
import { useAppData } from '../../AppData'
import { useFindings } from '../../data/findings'
import { parsePassRule } from '../../data/modelEval'
import { percentText, ppText } from '../../lib/format'
import { CLASS_LABELS, FIX_GROUPS } from '../../lib/wording'
import { Details, FoldNotes, Panel } from '../../components/hub'
import { AiTag, ExploratoryBadge, MetricClaim, NotAvailable } from '../../components/ui'
import { ClassTable, ClassTableFootnote, ClassTableNotes, SourceChip, SourceLine } from './shared'

export function ClassesView() {
  const { modelEval } = useAppData()
  const findings = useFindings()
  const fixes = findings.data?.fixAttempts ?? []
  const rule = parsePassRule(modelEval?.rule ?? null)
  const classes = modelEval?.classes ?? []
  const judged = classes.filter((row) => row.passed != null)
  const passing = judged.filter((row) => row.passed)
  const notJudged = classes.filter((row) => row.passed == null).map((row) => (CLASS_LABELS[row.className] ?? row.className).toLowerCase())
  const fixGroups = [...new Set(fixes.map((fix) => fix.id.split(':')[0]))].map((group) => ({ group, setups: fixes.filter((fix) => fix.id.split(':')[0] === group) }))
  const fixFails = fixes.filter((fix) => fix.passesMoto === false).length

  return (
    <div className="pane-stack">
      <Panel
        className="val-card"
        title={judged.length ? `${passing.length} of ${judged.length} vehicle types pass the rule` : 'Per vehicle type'}
        sub={rule ? <span className="rule-pills"><span className="rule-pill">Share gap within ±{rule.maxShareGapPoints} points</span><span className="rule-pill-and">and</span><span className="rule-pill">Count error at most {rule.maxCountErrorPercent}%</span></span> : undefined}
        tools={<><SourceChip detector="eval" photos={modelEval?.testDayFrames != null ? `${modelEval.testDayFrames} test photos` : 'test photos'} /><AiTag compact /></>}
      >
        {classes.length ? (
          <>
            <ClassTable rows={classes} withRule rule={rule} />
            <MetricClaim />
            <FoldNotes>
              <ClassTableNotes />
              {notJudged.length ? <p>{`${notJudged.join(' and ').replace(/^./, (c) => c.toUpperCase())}: counted but not judged (not in the vehicle mix).`}</p> : null}
              <ClassTableFootnote rows={classes} />
              <SourceLine photos={modelEval?.testDayFrames != null ? <>share and count: {modelEval.testDayFrames} daytime photos in the test half; boxes: the test half&apos;s photos with blind human boxes, not split by light</> : 'test half'} detector="eval" />
            </FoldNotes>
          </>
        ) : <NotAvailable>Per-type results not available.</NotAvailable>}
      </Panel>

      {fixes.length ? (
        <Details summary={<>Fixes tried later: {fixFails} of {fixes.length} still fail on motorcycles <ExploratoryBadge /></>}>
          <p className="table-notes details-lead">
            <SourceChip detector={`${fixes.length} setups`} photos="day test photos" />{' '}
            {`Not part of the pre-set check. A detector is the model; a setup is one way of running it (the name's suffix, e.g. input size, tiling or upscaling). `}
            {fixGroups.map((item) => `${item.setups.length} ${FIX_GROUPS[item.group] ?? item.group}`).join('; ')}.
          </p>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Setup</th>
                  <th scope="col" className="num-col">Share gap<br /><span className="th-sub">motorcycles, points{rule ? ` · limit ±${rule.maxShareGapPoints}` : ''}</span></th>
                  <th scope="col" className="num-col">Count error<br /><span className="th-sub">motorcycles{rule ? ` · limit ${rule.maxCountErrorPercent}%` : ''}</span></th>
                  <th scope="col">Motorcycle rule</th>
                  <th scope="col">Types passing</th>
                </tr>
              </thead>
              <tbody>
                {fixes.map((fix) => (
                  <tr key={fix.id}>
                    <th scope="row" className="setup-cell"><code>{fix.label.replace(/ \(exploratory\)$/, '')}</code></th>
                    <td className="num-col">{ppText(fix.motoShareBiasPp)?.replace(' pp', '') ?? <NotAvailable />}</td>
                    <td className="num-col">{percentText(fix.motoCountErrorPct, 0) ?? <NotAvailable />}</td>
                    <td>{fix.passesMoto == null ? <NotAvailable /> : fix.passesMoto ? <span className="rule-cell pass">Passes</span> : <span className="rule-cell fail"><XCircle size={14} aria-hidden="true" /> Fails</span>}</td>
                    <td>{fix.validClasses.length ? fix.validClasses.map((name) => CLASS_LABELS[name] ?? name).join(', ') : 'None'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="table-notes">Motorcycles, daytime test photos (findings.json fix_attempts).</p>
        </Details>
      ) : null}
    </div>
  )
}

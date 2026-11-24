// One light band (under "By time of day"): the same two measures as the answer, the share with its 95%
// ranges, and the chosen detector's per-type results for this light (a different, smaller photo set).
import { Link } from 'react-router-dom'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { useAppData } from '../../AppData'
import { BAND_ORDER, useFindings } from '../../data/findings'
import { BAND_LABELS } from '../../lib/wording'
import { validationPath } from '../../routes'
import { FoldNotes, InfoTip, Panel } from '../../components/hub'
import { AbsentBlock, AiTag, LoadingBlock, MetricClaim, Note, SmallN } from '../../components/ui'
import { TIME_VIEW } from './frame'
import { ClassTable, ClassTableNotes, CountMeasure, MeasureNotes, PeopleAiLegend, ShareMeasure, SourceChip, SourceLine } from './shared'

export function ValidationBand({ band: bandName }: { band: string }) {
  const findings = useFindings()
  const { modelEval } = useAppData()
  if (findings.status === 'loading') return <LoadingBlock height={300} />
  if (findings.status === 'absent') return <AbsentBlock what="Validation findings" onRetry={findings.retry} />
  const band = findings.data.bands.find((row) => row.band === bandName)
  const label = BAND_LABELS[bandName] ?? bandName
  const noun = bandName === 'all' ? 'photos at every time of day' : `${label.toLowerCase()} photos`
  const siblings = [...BAND_ORDER, 'all' as const].filter((name) => findings.data.bands.some((row) => row.band === name))
  // model_eval.by_lighting holds one row set per light band; 'all' has no per-type table of its own.
  const lighting = bandName === 'all' ? [] : (modelEval?.byLighting ?? []).filter((row) => row.lighting === bandName)

  const bar = (
    <div className="band-bar">
      <Link to={TIME_VIEW} className="back-link"><ArrowLeft size={14} aria-hidden="true" />All times of day</Link>
      <span className="band-bar-label">Time of day</span>
      <nav className="segmented" aria-label="Time of day">
        {siblings.map((name) => (
          <Link key={name} to={validationPath(name)} aria-current={name === bandName ? 'page' : undefined} className={name === bandName ? 'is-active' : ''}>{BAND_LABELS[name]}</Link>
        ))}
      </nav>
    </div>
  )

  if (!band) return <div className="pane-stack">{bar}<Note>{`${label}: not available in this data.`}</Note></div>

  return (
    <div className="pane-stack">
      {bar}
      <Panel className="val-card" title={<>{`People vs AI on the same ${band.nFrames} ${noun}`}<SmallN n={band.nFrames} /></>} tools={<><SourceChip detector="site" photos={`${band.nFrames} ${bandName === 'all' ? 'labelled' : label.toLowerCase()} photos`} /><AiTag compact /></>}>
        <PeopleAiLegend whiskers />
        <div className="measure-pair">
          <CountMeasure band={band} />
          <ShareMeasure band={band} />
        </div>
        <MetricClaim />
        <FoldNotes>
          <MeasureNotes band={band} />
          {bandName === 'all' && band.nCameras != null && band.nCameras < band.nFrames ? <p>Some cameras have more than one labelled photo (in different light).</p> : null}
          <SourceLine photos={`all ${band.nFrames} labelled ${noun}, ${band.nCameras ?? '…'} cameras`} detector="site" />
        </FoldNotes>
      </Panel>

      {lighting.length > 0 ? (
        <Panel
          className="val-card"
          title={<>{`Per vehicle type, ${label.toLowerCase()} photos in the test half`}<InfoTip label="About this photo set" text={`A smaller, different photo set from the card above: only the test half${bandName === 'day' && modelEval?.testDayFrames != null ? ` (${modelEval.testDayFrames} photos)` : ' (the number of photos is not in the results file)'}.${bandName === 'day' ? ' Share and count match By vehicle type; boxes found and correct differ, because that table pools every light.' : ' The pass rule itself is judged on daytime photos only.'}`} /></>}
          sub="Small numbers: read as a direction only."
          tools={<><SourceChip detector="eval" photos={bandName === 'day' && modelEval?.testDayFrames != null ? `${modelEval.testDayFrames} test photos` : `${label.toLowerCase()} test photos`} /><AiTag compact /></>}
        >
          <ClassTable rows={lighting} withRule={false} />
          <FoldNotes>
            <ClassTableNotes />
            <SourceLine photos={`test half, ${label.toLowerCase()} photos only`} detector="eval" />
          </FoldNotes>
        </Panel>
      ) : null}
      {bandName === 'all' ? <Note>Per-type results are shown for each time of day (pick one above) and against the rule under By vehicle type.</Note> : null}

      {bandName === 'day' ? (
        <Link to={validationPath('day', true)} className="next-card next-card-wide">
          <span className="next-label">Daytime photos, split further</span>
          <span className="next-value-text">Where does the AI miss most? By road class and by rain</span>
          <ArrowRight size={15} className="next-arrow" aria-hidden="true" />
        </Link>
      ) : null}
    </div>
  )
}

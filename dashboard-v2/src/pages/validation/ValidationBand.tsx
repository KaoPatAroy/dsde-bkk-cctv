import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { useAppData } from '../../AppData'
import { BAND_ORDER, useFindings } from '../../data/findings'
import { countRatioText, oneInN, percentText, rangeText } from '../../lib/format'
import { BAND_LABELS } from '../../lib/wording'
import { validationPath } from '../../routes'
import { AxisTicks } from '../../components/charts'
import { AbsentBlock, AiTag, Card, CardHeader, CountUp, DetectorNote, LoadingBlock, MetricClaim, NotAvailable, Note, Stat } from '../../components/ui'
import { PageHeader } from '../../components/hub'
import { BandTrack, ClassTable, ClassTableNotes, PeopleAiLegend, SHARE_DOMAIN, SHARE_TICKS } from './shared'

export function ValidationBand({ band: bandName }: { band: string }) {
  const findings = useFindings()
  const { modelEval } = useAppData()
  if (findings.status === 'loading') return <LoadingBlock height={300} />
  if (findings.status === 'absent') return <AbsentBlock what="Validation findings" />
  const band = findings.data.bands.find((row) => row.band === bandName)
  const label = BAND_LABELS[bandName] ?? bandName
  const title = bandName === 'all' ? 'All frames' : `${label} frames`
  const siblings = [...BAND_ORDER, 'all' as const].filter((name) => findings.data.bands.some((row) => row.band === name))
  // model_eval.by_class is day test frames only, so the 'all' band shows no per-class table.
  const lighting = bandName === 'all' ? [] : (modelEval?.byLighting ?? []).filter((row) => row.lighting === bandName)

  const switcher = (
    <nav className="segmented" aria-label="Light band">
      {siblings.map((name) => (
        <Link key={name} to={validationPath(name)} aria-current={name === bandName ? 'page' : undefined} className={name === bandName ? 'is-active' : ''}>{BAND_LABELS[name]}</Link>
      ))}
    </nav>
  )

  if (!band) {
    return (
      <div className="stack">
        <PageHeader title={title} answer="Not available in this data." aside={switcher} />
      </div>
    )
  }

  const ratio = oneInN(band.aiMotorcyclesPerFrame, band.humanMotorcyclesPerFrame)
  const ratioText = countRatioText(band.aiMotorcyclesPerFrame, band.humanMotorcyclesPerFrame)
  const camerasText = band.nCameras != null ? <>{band.nCameras} cameras</> : <>cameras: <NotAvailable /></>

  return (
    <div className="fit-page">
      <PageHeader
        title={title}
        answer={band.humanMotorcyclesPerFrame != null && band.aiMotorcyclesPerFrame != null
          ? <>{`People counted ${band.humanMotorcyclesPerFrame.toFixed(2)} motorcycles per photo, the AI ${band.aiMotorcyclesPerFrame.toFixed(2)}${ratioText ? `: it finds ${ratioText} (count ratio)` : ''}. ${band.nFrames} frames, `}{camerasText}.</>
          : `${band.nFrames} frames.`}
        aside={<>{switcher}<AiTag /></>}
      />
      <div className="fit-grow pane-scroll pane-stack">

      <div className="grid-1-2">
        <Card>
          <CardHeader title="Motorcycles the AI finds" aside={<AiTag compact />} />
          <div className="big-number">{ratio ? <><span className="big-prefix">1 in </span><CountUp id={`band-${bandName}`} value={ratio} decimals={0} /></> : ratioText === 'none' ? 'None' : <NotAvailable />}</div>
          <p className="big-number-caption">{ratioText === 'none' ? 'the AI found none of the motorcycles people counted' : 'of the motorcycles people count (count ratio)'}</p>
          <div className="stat-row stat-row-tight">
            <Stat label="People, per photo" value={band.humanMotorcyclesPerFrame != null ? <span className="num">{band.humanMotorcyclesPerFrame.toFixed(2)}</span> : <NotAvailable />} />
            <Stat label="AI, per photo" value={band.aiMotorcyclesPerFrame != null ? <span className="num">{band.aiMotorcyclesPerFrame.toFixed(2)}</span> : <NotAvailable />} />
          </div>
        </Card>
        <Card>
          <CardHeader title="Motorcycle share of visible vehicles" sub={band.nCameras != null ? `n = ${band.nCameras} cameras` : <>n cameras: <NotAvailable /></>} aside={<AiTag compact />} />
          <div className="dumbbell-big">
            <AxisTicks domain={SHARE_DOMAIN} ticks={SHARE_TICKS} format={(value) => `${value}%`} />
            <BandTrack band={band} height={40} />
          </div>
          <dl className="pair-values">
            <div><dt><span className="legend-mark mark-people" aria-hidden="true" />People</dt><dd><span className="num">{percentText(band.humanMotorcycleSharePercentage)}</span>{band.humanCi95 ? <span className="muted"> 95% range {rangeText(band.humanCi95)}</span> : null}</dd></div>
            <div><dt><span className="legend-mark mark-ai hollow" aria-hidden="true" />AI</dt><dd><span className="num">{percentText(band.aiMotorcycleSharePercentage)}</span>{band.aiCi95 ? <span className="muted"> 95% range {rangeText(band.aiCi95)}</span> : null}</dd></div>
            {band.differenceCi95 ? <div><dt>AI minus people</dt><dd><span className="muted">95% range {rangeText(band.differenceCi95, ' points')}</span></dd></div> : null}
          </dl>
          <PeopleAiLegend />
          <MetricClaim />
          <DetectorNote kind="dashboard" />
        </Card>
      </div>

      {lighting.length > 0 ? (
        <Card>
          <CardHeader title={`Per class · ${label.toLowerCase()} test frames`} sub="Frames held out for testing, split by light; small numbers, read as a direction only. The pass rule is judged on day frames only." aside={<AiTag compact />} />
          <ClassTable rows={lighting} withRule={false} countLabel="% of people's count" />
          <ClassTableNotes />
          <MetricClaim />
          <DetectorNote kind="eval" />
        </Card>
      ) : null}
      {bandName === 'all' ? <Note>Per-class results are shown per light band; the rule verdict uses day test frames (see <Link to={validationPath()}>Validation</Link>).</Note> : null}

      {bandName === 'day' ? (
        <Card className="exploratory-entry">
          <Link to={validationPath('day', true)} className="explore-link">Where does the AI miss? By road type<ArrowRight size={16} aria-hidden="true" /></Link>
        </Card>
      ) : (
        <Note>The road-type breakdown is computed for day frames only.</Note>
      )}
      </div>
    </div>
  )
}

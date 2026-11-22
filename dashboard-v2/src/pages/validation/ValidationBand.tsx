import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { useAppData } from '../../AppData'
import { BAND_ORDER, useFindings } from '../../data/findings'
import { oneInN, percentText, rangeText } from '../../lib/format'
import { BAND_LABELS } from '../../lib/wording'
import { validationPath } from '../../routes'
import { AxisTicks } from '../../components/charts'
import { AbsentBlock, AiTag, Card, CardHeader, CountUp, LoadingBlock, MetricClaim, Note, PageTitle, Stat } from '../../components/ui'
import { BandTrack, ClassTable, PeopleAiLegend, SHARE_DOMAIN, SHARE_TICKS } from './shared'

export function ValidationBand({ band: bandName }: { band: string }) {
  const findings = useFindings()
  const { modelEval } = useAppData()
  if (findings.status === 'loading') return <LoadingBlock height={300} />
  if (findings.status === 'absent') return <AbsentBlock what="Validation findings" />
  const band = findings.data.bands.find((row) => row.band === bandName)
  const label = BAND_LABELS[bandName] ?? bandName
  const title = bandName === 'all' ? 'All frames' : `${label} frames`
  const siblings = [...BAND_ORDER, 'all' as const].filter((name) => findings.data.bands.some((row) => row.band === name))
  const lighting = bandName === 'all' ? modelEval?.classes ?? [] : (modelEval?.byLighting ?? []).filter((row) => row.lighting === bandName)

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
        <PageTitle title={title} sentence="Not available in this data." aside={switcher} />
      </div>
    )
  }

  const ratio = oneInN(band.aiMotorcyclesPerFrame, band.humanMotorcyclesPerFrame)

  return (
    <div className="stack">
      <PageTitle
        title={title}
        sentence={band.humanMotorcyclesPerFrame != null && band.aiMotorcyclesPerFrame != null
          ? `People counted ${band.humanMotorcyclesPerFrame.toFixed(2)} motorcycles per photo, the AI ${band.aiMotorcyclesPerFrame.toFixed(2)}${ratio ? `: it finds about 1 in ${ratio} (count ratio)` : ''}. ${band.nFrames} frames, ${band.nCameras ?? 'n/a'} cameras.`
          : `${band.nFrames} frames.`}
        aside={switcher}
      />

      <div className="grid-1-2">
        <Card>
          <CardHeader title="Motorcycles the AI finds" aside={<AiTag compact />} />
          <div className="big-number">{ratio ? <><span className="big-prefix">1 in </span><CountUp id={`band-${bandName}`} value={ratio} decimals={0} /></> : 'Not available'}</div>
          <p className="big-number-caption">count ratio, AI vs people</p>
          <div className="stat-row stat-row-tight">
            <Stat label="People, per photo" value={<span className="num">{band.humanMotorcyclesPerFrame?.toFixed(2) ?? 'Not available'}</span>} />
            <Stat label="AI, per photo" value={<span className="num">{band.aiMotorcyclesPerFrame?.toFixed(2) ?? 'Not available'}</span>} />
          </div>
        </Card>
        <Card>
          <CardHeader title="Motorcycle share of visible vehicles" sub={`n = ${band.nCameras ?? band.nFrames} cameras`} aside={<AiTag compact />} />
          <div className="dumbbell-big">
            <AxisTicks domain={SHARE_DOMAIN} ticks={SHARE_TICKS} format={(value) => `${value}%`} />
            <BandTrack band={band} height={40} />
          </div>
          <dl className="pair-values">
            <div><dt><span className="legend-mark mark-people" aria-hidden="true" />People</dt><dd><span className="num">{percentText(band.humanMotorcycleSharePercentage)}</span>{band.humanCi95 ? <span className="muted"> 95% range {rangeText(band.humanCi95)}</span> : null}</dd></div>
            <div><dt><span className="legend-mark mark-ai hollow" aria-hidden="true" />AI</dt><dd><span className="num">{percentText(band.aiMotorcycleSharePercentage)}</span>{band.aiCi95 ? <span className="muted"> 95% range {rangeText(band.aiCi95)}</span> : null}</dd></div>
            {band.differenceCi95 ? <div><dt>Gap, AI − people</dt><dd><span className="muted">95% range {rangeText(band.differenceCi95, ' pp')}</span></dd></div> : null}
          </dl>
          <PeopleAiLegend />
          <MetricClaim />
        </Card>
      </div>

      {lighting.length > 0 ? (
        <Card>
          <CardHeader title={`Per class, ${title.toLowerCase()}`} sub={`Detector ${modelEval?.config ?? 'n/a'}; small numbers of frames, read as a direction only.`} aside={<AiTag compact />} />
          <ClassTable rows={lighting} withRule={bandName === 'all'} countLabel={bandName === 'all' ? '% of human count, day' : '% of human count'} />
        </Card>
      ) : null}

      {bandName === 'day' ? (
        <Card className="exploratory-entry">
          <Link to={validationPath('day', true)} className="explore-link">Where does the AI miss? By road type<ArrowRight size={16} aria-hidden="true" /></Link>
        </Card>
      ) : (
        <Note>The road-type breakdown is computed for day frames only.</Note>
      )}
    </div>
  )
}

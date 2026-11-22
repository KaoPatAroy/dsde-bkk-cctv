// By time of day: people vs AI motorcycle share per light band (dumbbell with 95% ranges) plus the count
// ratio in its own labelled column. Each row opens that band.
import { Link, useNavigate } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { BAND_ORDER, useFindings } from '../../data/findings'
import { oneInN, percentText } from '../../lib/format'
import { BAND_LABELS } from '../../lib/wording'
import { validationPath } from '../../routes'
import { AxisTicks } from '../../components/charts'
import { Panel } from '../../components/hub'
import { AbsentBlock, AiTag, LoadingBlock, MetricClaim, NotAvailable, SmallN } from '../../components/ui'
import { BandTrack, PeopleAiLegend, SHARE_DOMAIN, SHARE_TICKS, SourceChip, SourceLine, bandRatioLabel } from './shared'

export function TimeView() {
  const findings = useFindings()
  const navigate = useNavigate()
  if (findings.status === 'loading') return <LoadingBlock height={300} />
  if (findings.status === 'absent') return <AbsentBlock what="Validation findings (findings.json)" onRetry={findings.retry} />
  const bands = findings.data.bands
  const light = BAND_ORDER.map((name) => bands.find((band) => band.band === name)).filter((band) => band != null)
  const all = bands.find((band) => band.band === 'all') ?? null
  const rows = all ? [...light, all] : light
  const rank = (band: (typeof light)[number]) => (band.aiMotorcyclesPerFrame === 0 ? Infinity : oneInN(band.aiMotorcyclesPerFrame, band.humanMotorcyclesPerFrame) ?? -1)
  const fewest = [...light].sort((a, b) => rank(b) - rank(a))[0]
  const most = [...light].sort((a, b) => rank(a) - rank(b))[0]
  const bandCameraSum = light.reduce((sum, band) => sum + (band.nCameras ?? 0), 0)

  return (
    <div className="pane-stack">
      <Panel
        className="val-card"
        title="People vs AI at each time of day"
        sub={fewest && most && fewest !== most
          ? `The AI finds the smallest part of people's motorcycles at ${BAND_LABELS[fewest.band].toLowerCase()} (${bandRatioLabel(fewest)}) and the largest at ${BAND_LABELS[most.band].toLowerCase()} (${bandRatioLabel(most)}). Click a time of day for its detail.`
          : 'Click a time of day for its detail.'}
        tools={<><SourceChip detector="site" photos={all ? `${all.nFrames} labelled photos` : "labelled photos"} /><AiTag compact /></>}
      >
        <PeopleAiLegend splitRange />
        <div className="track-list band-list">
          <div className="track-row band-row track-row-header">
            <span className="track-label">Time of day</span>
            <AxisTicks domain={SHARE_DOMAIN} ticks={SHARE_TICKS} format={(value) => `${value}%`} />
            <span className="track-value">Share<br />people vs AI</span>
            <span className="track-value">Count ratio<br />AI finds</span>
          </div>
          {rows.map((band) => (
            // The whole row opens the band for the mouse; the name is the keyboard / screen-reader link.
            <div key={band.band} className={`track-row band-row track-link${band.band === 'all' ? ' row-total' : ''}`} onClick={() => navigate(validationPath(band.band))}>
              <span className="track-label">
                <Link to={validationPath(band.band)} className="band-name" onClick={(event) => event.stopPropagation()}>{BAND_LABELS[band.band]}<ChevronRight size={14} aria-hidden="true" /></Link>
                <span className="track-n">{band.nFrames} photos · {band.nCameras ?? <NotAvailable />} cameras<SmallN n={band.nFrames} /></span>
              </span>
              <BandTrack band={band} />
              <span className="track-value num">{percentText(band.humanMotorcycleSharePercentage)} vs {percentText(band.aiMotorcycleSharePercentage)}</span>
              <span className="track-value num">{bandRatioLabel(band) === 'none' ? 'none' : bandRatioLabel(band) ?? <NotAvailable />}</span>
            </div>
          ))}
        </div>
        <p className="table-notes">
          {`Share: motorcycles as a % of all visible vehicles in the photos (dots). Count ratio: of the motorcycles people count, how many the AI finds; a different measure.`}
          {all ? ` Bands split all ${all.nFrames} labelled photos by light.${all.nCameras != null && bandCameraSum > all.nCameras ? ` Some cameras appear in more than one band, so band cameras add up to ${bandCameraSum}, not ${all.nCameras}.` : ''}` : ''}
        </p>
        <SourceLine photos={all ? `all ${all.nFrames} labelled photos, by light` : 'labelled photos, by light'} detector="site" />
        <MetricClaim />
      </Panel>
    </div>
  )
}

import type { ReactNode } from 'react'
import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import { DataStatusBadge } from '../components/DataStatusBadge'
import { PageHeader } from '../components/PageHeader'
import { useAtlas } from '../hooks/useAtlas'
import { useCameras } from '../hooks/useCameras'
import { parsePassRule, useDetectorValidation } from '../hooks/useDetectorValidation'
import { useFindings } from '../hooks/useFindings'
import { MetricClaim } from '../components/MetricClaim'
import { cameraSetText, fractionToPercent, oneInN, percentText, rangeText } from '../lib/format'

const NOT_AVAILABLE = 'Not available'

interface TileProps {
  step: string
  question: string
  value: ReactNode
  label: ReactNode
  detail?: ReactNode
  claim?: ReactNode
  badge: ReactNode
  to: string
  linkLabel?: string
}

function KeyNumberTile({ step, question, value, label, detail, claim, badge, to, linkLabel = 'See evidence' }: TileProps) {
  const missing = value === NOT_AVAILABLE
  return (
    <article className={`key-tile${missing ? ' missing' : ''}`}>
      <header><span className="key-tile-step">{step}</span><span className="key-tile-question">{question}</span></header>
      <strong className="key-tile-value">{value}</strong>
      <p className="key-tile-label">{label}</p>
      {claim}
      {detail && <p className="key-tile-detail">{detail}</p>}
      <footer>{badge}<Link to={to}>{linkLabel} <ArrowRight size={14} aria-hidden="true" /></Link></footer>
    </article>
  )
}

const queueNouns: Record<string, string> = {
  check_camera: 'cameras to check',
  count_by_hand: 'cameras to count by hand',
  data_gap: 'districts with a data gap',
}

export function OverviewPage() {
  const { cameras, meta } = useCameras({ withRain: false })
  const { findings, loading: findingsLoading } = useFindings()
  const { rule, selected } = useDetectorValidation()
  const { atlas, loading: atlasLoading } = useAtlas()

  const usable = findings?.usable ?? null
  const day = findings?.bands.find((band) => band.band === 'day') ?? null
  const ratio = oneInN(day?.aiMotorcyclesPerFrame, day?.humanMotorcyclesPerFrame)
  const verdict = findings?.verdict ?? null
  const plainRule = parsePassRule(rule)
  const coverage = findings?.coverage ?? null
  const unionShare = fractionToPercent(coverage?.union500?.share)
  const studyShare = fractionToPercent(coverage?.studyOnly500?.share)
  const cameraSet = cameraSetText(coverage?.nCamerasUnion, coverage?.nCamerasStudy)
  const coverageReady = unionShare != null && cameraSet != null
  const outsideSchedule = atlas?.queues.find((queue) => queue.id === 'data_gap')?.outsideScheduleShare ?? null
  const loadingText = findingsLoading ? 'Loading…' : NOT_AVAILABLE

  const headlineParts = [
    usable ? `${percentText(usable.usablePercentage)} of planned photo slots gave a usable photo` : null,
    ratio ? `the AI finds about 1 in ${ratio} motorcycles that people count` : null,
    verdict ? `${verdict.detectorsPassing} of ${verdict.detectorsTested} detectors pass the rule set before testing` : null,
  ].filter(Boolean)

  return (
    <AppShell cameraCount={cameras.length} dataStart={meta?.dateStart} dataEnd={meta?.dateEnd} isMock={meta?.isMock}>
      <section className="page overview-page">
        <PageHeader
          title="Overview"
          subtitle="Key numbers and their evidence"
          headline={headlineParts.length ? `${headlineParts.join(' · ')}.` : undefined}
          dateStart={meta?.dateStart}
          dateEnd={meta?.dateEnd}
        />

        <section className="key-tiles" aria-label="Key numbers">
          <KeyNumberTile
            step="1 · Trust"
            question="Are the photos usable?"
            value={usable ? percentText(usable.usablePercentage) : loadingText}
            label="of planned 10-minute photo slots gave a usable photo (passed the quality check)"
            detail={usable?.nUsable != null && usable.nSlots != null ? `${usable.nUsable.toLocaleString()} of ${usable.nSlots.toLocaleString()} slots · ${cameras.length || '—'} cameras. A missing photo is missing, not zero traffic.` : undefined}
            badge={<DataStatusBadge status="quality" size="small" />}
            to="/trust"
          />

          <KeyNumberTile
            step="2 · Validation"
            question="Can the AI count?"
            value={day ? <><span className="ai-number">AI {percentText(day.aiMotorcycleSharePercentage, 0)}</span><span className="vs">vs</span><span className="human-number">people {percentText(day.humanMotorcycleSharePercentage, 0)}</span></> : loadingText}
            label="motorcycle share of visible vehicles in daytime photos, AI vs people counting the same photos"
            claim={day ? <MetricClaim /> : undefined}
            detail={day ? <>
              {ratio ? <>The AI finds about 1 in {ratio} motorcycles (count ratio). </> : null}
              {day.aiCi95 && day.humanCi95 ? <>95% range: AI {rangeText(day.aiCi95)}, people {rangeText(day.humanCi95)}. </> : null}
              {day.nFrames} photos{day.nCameras ? `, ${day.nCameras} cameras` : ''}.
            </> : undefined}
            badge={<DataStatusBadge status="ai" validated={selected === true} size="small" />}
            to="/validation"
          />

          <KeyNumberTile
            step="2 · Validation"
            question="Does any detector pass?"
            value={verdict ? `${verdict.detectorsPassing} of ${verdict.detectorsTested}` : loadingText}
            label="detectors pass the rule fixed before testing"
            detail={plainRule ? `Rule: on daytime photos, AI share within ${plainRule.maxShareGapPoints} points of the human share and count error at most ${plainRule.maxCountErrorPercent}%.` : rule ?? undefined}
            badge={<DataStatusBadge status="ai" validated={selected === true} size="small" />}
            to="/validation"
          />

          <KeyNumberTile
            step="Context"
            question="Do cameras sit near crash records?"
            value={coverageReady ? unionShare : loadingText}
            label={coverageReady ? <>of crash records lie within 500 m of {cameraSet}{studyShare ? `; our ${coverage?.nCamerasStudy} alone ${studyShare}` : ''}</> : 'crash-record coverage by cameras'}
            detail={coverageReady ? `${coverage?.nRecords != null ? `${coverage.nRecords.toLocaleString()} crash records (MOT 2025–26). ` : ''}Counts of records, not risk.` : undefined}
            badge={<DataStatusBadge status="records" size="small" />}
            to="/map?layer=crashes"
          />

          <KeyNumberTile
            step="3 · Action"
            question="What should be checked next?"
            value={atlas ? <span className="atlas-counts">{atlas.queues.map((queue) => <span key={queue.id}>{queue.items.length}</span>)}</span> : atlasLoading ? 'Loading…' : NOT_AVAILABLE}
            label={atlas ? <span className="atlas-count-labels">{atlas.queues.map((queue) => <Link key={queue.id} to={`/atlas?queue=${encodeURIComponent(queue.id)}`}>{queue.items.length} {queueNouns[queue.id] ?? queue.title}</Link>)}</span> : 'work lists in the Atlas'}
            detail={atlas ? <>
              For: {atlas.queues.map((queue) => queue.user).join(' · ')}
              {outsideSchedule?.value != null && <Link className="key-tile-sublink" to="/atlas?queue=data_gap">{outsideSchedule.text} →</Link>}
            </> : undefined}
            badge={<DataStatusBadge status="exploratory" size="small" />}
            to="/atlas"
            linkLabel="Open Atlas"
          />
        </section>
      </section>
    </AppShell>
  )
}

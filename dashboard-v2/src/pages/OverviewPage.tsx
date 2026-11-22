import { Camera, ClipboardList, ScanSearch } from 'lucide-react'
import { useAppData } from '../AppData'
import { useAtlas } from '../data/atlas'
import { useFindings } from '../data/findings'
import { cameraSetText, countRatioText, fractionToPercent, intText, oneInN, percentText, rangeText, usableText } from '../lib/format'
import { atlasPath, validationPath } from '../routes'
import { AbsentBlock, AiTag, Card, CountUp, DetectorNote, ExploreLink, LoadingBlock, MetricClaim, NotAvailable } from '../components/ui'

export function OverviewPage() {
  const findings = useFindings()
  const atlas = useAtlas()
  const { meta } = useAppData()
  const data = findings.data
  const usable = data?.usable ?? null
  const day = data?.bands.find((band) => band.band === 'day') ?? null
  const verdict = data?.verdict ?? null
  const ratio = day ? oneInN(day.aiMotorcyclesPerFrame, day.humanMotorcyclesPerFrame) : null
  const ratioText = day ? countRatioText(day.aiMotorcyclesPerFrame, day.humanMotorcyclesPerFrame) : null
  const checkQueue = atlas.data?.queues.find((queue) => queue.id === 'check_camera') ?? null
  const otherQueues = atlas.data?.queues.filter((queue) => queue.id !== 'check_camera') ?? []
  const coverage = data?.coverage ?? null

  return (
    <div className="overview">
      <div className="overview-head">
        <h1>Can Bangkok's free CCTV snapshots count who uses the streets?</h1>
        <p className="headline-sentence">
          {meta ? `${intText(usable?.nSlots ?? null)} planned snapshot slots from 100 cameras, one week (${meta.dateStart} to ${meta.dateEnd}).` : ' '}
        </p>
      </div>

      {findings.status === 'loading' ? <LoadingBlock height={320} /> : null}
      {findings.status === 'absent' ? <AbsentBlock what="Findings" /> : null}

      {data ? (
        <ol className="question-grid">
          <li>
            <Card className="question-card">
              <div className="question-step"><span className="step-num">1</span><Camera size={16} aria-hidden="true" /> Trust</div>
              <h2 className="question">Are the photos usable?</h2>
              <div className="big-number">
                {usable ? <CountUp id="overview-usable" value={usable.usablePercentage} suffix="%" /> : <NotAvailable />}
              </div>
              <p className="big-number-caption">of planned 10-minute slots gave a usable photo</p>
              <p className="question-detail">
                {usable ? `${intText(usable.nUsable)} of ${intText(usable.nSlots)} slots` : null}
                {usable?.worstCamera ? ` · lowest camera ${usable.worstCamera}: ${usableText(usable.worstUsablePercentage)}` : null}
              </p>
              <ExploreLink to="/trust">Explore trust</ExploreLink>
            </Card>
          </li>
          <li>
            <Card className="question-card">
              <div className="question-step"><span className="step-num">2</span><ScanSearch size={16} aria-hidden="true" /> Validation</div>
              <h2 className="question">Can the AI count?</h2>
              <div className="big-number">
                {ratio ? <><span className="big-prefix">1 in </span><CountUp id="overview-ratio" value={ratio} decimals={0} /></> : ratioText === 'none' ? 'None' : <NotAvailable />}
              </div>
              <p className="big-number-caption">{ratioText === 'none' ? 'The AI found none of the motorcycles people counted (daytime)' : `AI finds ${ratioText ?? 'an unknown share'} motorcycles that people count (daytime)`}</p>
              {day ? (
                <p className="question-detail">
                  Motorcycle share: AI {percentText(day.aiMotorcycleSharePercentage)}{day.aiCi95 ? ` (95% range ${rangeText(day.aiCi95)})` : ''} vs people {percentText(day.humanMotorcycleSharePercentage)}{day.humanCi95 ? ` (${rangeText(day.humanCi95)})` : ''}{day.nCameras != null ? `, ${day.nCameras} cameras` : ''}.
                </p>
              ) : null}
              {verdict ? <p className="question-detail strong">{verdict.detectorsPassing} of {verdict.detectorsTested} detectors pass.</p> : null}
              <div className="question-tags"><AiTag compact /></div>
              <MetricClaim />
              <DetectorNote kind="dashboard" />
              <ExploreLink to={validationPath()}>Explore validation</ExploreLink>
            </Card>
          </li>
          <li>
            <Card className="question-card">
              <div className="question-step"><span className="step-num">3</span><ClipboardList size={16} aria-hidden="true" /> Action</div>
              <h2 className="question">What should be checked next?</h2>
              {atlas.status === 'ready' && checkQueue ? (
                <>
                  <div className="big-number"><CountUp id="overview-check" value={checkQueue.items.length} decimals={0} /></div>
                  <p className="big-number-caption">cameras to check (frozen image, clock setting, dark view or camera-specific loss)</p>
                  <ul className="question-detail queue-mini">
                    {otherQueues.map((queue) => (
                      <li key={queue.id}>{queue.items.length} · {queue.title}</li>
                    ))}
                  </ul>
                  <p className="question-detail muted">Built from non-detector facts (survey rank shown only as AI context).</p>
                  <ExploreLink to={atlasPath(checkQueue.id)}>Explore the atlas</ExploreLink>
                </>
              ) : atlas.status === 'loading' ? <LoadingBlock height={120} /> : (
                <p className="question-detail">Atlas not computed: the work-queue file is not available.</p>
              )}
            </Card>
          </li>
        </ol>
      ) : null}

      {coverage?.union500 && coverage.studyOnly500 ? (
        <p className="context-line">
          Crash-record coverage: {fractionToPercent(coverage.union500.share)} of {intText(coverage.nRecords)} records (MOT 2025–26) within 500 m of {cameraSetText(coverage.nCamerasUnion, coverage.nCamerasStudy)}; our {coverage.nCamerasStudy} alone {fractionToPercent(coverage.studyOnly500.share)}. Counts, not risk.
        </p>
      ) : null}
    </div>
  )
}

// Exploratory views on the AI's counts: street types, rain hours, compare by road class.
// Every number here is detector output and carries the not-validated tag.
import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { median } from 'd3-array'
import { useAppData } from '../../AppData'
import { useRainComparison, useStreetTypes, type StreetType } from '../../data/exploratory'
import { useFindings } from '../../data/findings'
import { fractionToPercent, ppText, rangeText } from '../../lib/format'
import { CLASS_LABELS, GLOSSARY, RAIN_NOTE, roadClassLabel } from '../../lib/wording'
import { EXPLORATORY_TABS, cameraLabel, cameraPath, exploratoryPath, type ExploratoryTab } from '../../routes'
import { AxisTicks, ShareBar, Track, TrackHeader } from '../../components/charts'
import { useChartTip } from '../../components/ChartTip'
import { AbsentBlock, AiTag, Card, CardHeader, ExploratoryBadge, MetricClaim, NotAvailable, Note, SmallN } from '../../components/ui'
import { SourceChip, SourceLine } from './shared'
import { Details } from '../../components/hub'

export function Exploratory({ tab }: { tab: ExploratoryTab }) {
  return (
    <div className="pane-stack">
      <div className="explore-bar">
        <p className="explore-intro"><ExploratoryBadge /><span>What the AI says about street types, rain hours and road classes. The AI did not pass the people check, so read these as leads, not measured facts.</span></p>
        <nav className="segmented" aria-label="Exploratory views">
          {(Object.keys(EXPLORATORY_TABS) as ExploratoryTab[]).map((key) => (
            <Link key={key} to={exploratoryPath(key)} className={key === tab ? 'is-active' : ''} aria-current={key === tab ? 'page' : undefined}>{EXPLORATORY_TABS[key]}</Link>
          ))}
        </nav>
      </div>
      {tab === 'street-types' ? <StreetTypesView /> : null}
      {tab === 'rain' ? <RainView /> : null}
      {tab === 'road-class' ? <RoadClassView /> : null}
    </div>
  )
}

/** Placeholder with the card's real title and grey bars where the rows will be, so the page does not jump. */
function ExploreSkeleton({ title, rows }: { title: string; rows: number }) {
  return (
    <Card aria-busy="true">
      <CardHeader title={title} aside={<><ExploratoryBadge /><AiTag compact /></>} />
      <div className="skel-list" role="status" aria-label="Loading data">
        {Array.from({ length: rows }, (_, index) => <div key={index} className="skel-row"><span className="skel-label" /><span className="skel-bar" /></div>)}
      </div>
    </Card>
  )
}

const CLASS_NOUNS = { motorcycle: 'motorcycles', car: 'cars', bus: 'buses', truck: 'trucks/vans' } as const

/**
 * What a street-type name means, relative to the other groups (street_types.json): the class where this
 * group's share leads the other groups' by the widest margin. null when it leads in no class.
 */
function relativeMeaning(name: string, rows: StreetType[]): string | null {
  const row = rows.find((candidate) => candidate.streetType === name)
  if (!row || rows.length < 2) return null
  let best: { key: keyof typeof CLASS_NOUNS; lead: number } | null = null
  for (const key of Object.keys(CLASS_NOUNS) as Array<keyof typeof CLASS_NOUNS>) {
    const own = row.shares[key]
    const others = rows.filter((candidate) => candidate !== row).map((candidate) => candidate.shares[key]).filter((value): value is number => value != null)
    if (own == null || others.length === 0) continue
    const maxOther = Math.max(...others)
    if (maxOther <= 0 || own <= maxOther) continue
    if (!best || own / maxOther > best.lead) best = { key, lead: own / maxOther }
  }
  return best ? `relative: more ${CLASS_NOUNS[best.key]} than the other groups` : null
}

function segmentsFor(shares: { car: number | null; motorcycle: number | null; bus: number | null; truck: number | null }) {
  return [
    { key: 'motorcycle', label: CLASS_LABELS.motorcycle, value: shares.motorcycle, className: 'seg-moto' },
    { key: 'car', label: CLASS_LABELS.car, value: shares.car, className: 'seg-car' },
    { key: 'bus', label: CLASS_LABELS.bus, value: shares.bus, className: 'seg-bus' },
    { key: 'truck', label: CLASS_LABELS.truck, value: shares.truck, className: 'seg-truck' },
  ]
}

function ShareLegend() {
  return (
    <ul className="legend val-legend" aria-label="Chart key">
      {segmentsFor({ car: 1, motorcycle: 1, bus: 1, truck: 1 }).map((segment) => (
        <li key={segment.key}><span className={`legend-dot ${segment.className}`} aria-hidden="true" />{segment.label}</li>
      ))}
    </ul>
  )
}

function StreetTypesView() {
  const types = useStreetTypes()
  const { meta } = useAppData()
  if (types.status === 'loading') return <ExploreSkeleton title="Street types from the AI's daytime mix" rows={3} />
  if (types.status === 'absent' || types.data.length === 0) return <AbsentBlock what="Street types" />
  const total = types.data.reduce((sum, row) => sum + row.nCameras, 0)
  return (
    <Card>
      <CardHeader title="Street types from the AI's daytime mix" sub={`${total} cameras in ${types.data.length} groups. Each bar: the AI's share of each vehicle type at that group's cameras. The groups overlap a lot, so the names are rough labels, relative to the other cameras.`} aside={<><SourceChip detector="site" photos={`${total} cameras, whole week`} /><ExploratoryBadge /><AiTag compact /></>} />
      <ShareLegend />
      <div className="type-list">
        {types.data.map((row) => (
          <div key={row.streetType} className="type-row">
            <div className="type-head">
              <h3>{row.streetType}{relativeMeaning(row.streetType, types.data) ? <span className="type-rel"> ({relativeMeaning(row.streetType, types.data)})</span> : null}</h3>
              <span className="track-n">n = {row.nCameras} cameras<SmallN n={row.nCameras} /></span>
            </div>
            <ShareBar segments={segmentsFor(row.shares)} />
            <ul className="type-values" aria-label={`${row.streetType} composition`}>
              {segmentsFor(row.shares).map((segment) => (
                <li key={segment.key}><span className={`legend-dot ${segment.className}`} aria-hidden="true" />{segment.label} <span className="num">{fractionToPercent(segment.value) ?? <NotAvailable />}</span></li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <SourceLine photos={`usable daytime photos of ${total} cameras, the whole week`} detector="site" />
      <MetricClaim />
      <Note>Read these as what the AI says, not measured facts: the AI missed many motorcycles in the people-vs-AI check.</Note>
      {meta?.analysisNotes.streetTypes ? (
        <Details summary="How the groups were made (for data people)">
          <p className="table-notes">{meta.analysisNotes.streetTypes}</p>
          <ul className="table-notes">{types.data.map((row) => <li key={row.streetType}>{row.description}</li>)}</ul>
          {/silhouette|k-means|ward/i.test(meta.analysisNotes.streetTypes + types.data.map((row) => row.description).join(' ')) ? (
            <dl className="table-notes table-defs plain-terms">
              <div><dt>Silhouette</dt><dd>{GLOSSARY.silhouette}.</dd></div>
              <div><dt>k-means vs Ward</dt><dd>{GLOSSARY['k-means vs Ward']}.</dd></div>
            </dl>
          ) : null}
        </Details>
      ) : null}
    </Card>
  )
}

const RAIN_DOMAIN: [number, number] = [0, 20]
const RAIN_TICKS = [0, 5, 10, 15, 20]

function RainView() {
  const rain = useRainComparison()
  const types = useStreetTypes()
  const findings = useFindings()
  const rainUsable = findings.data?.rainUsable ?? null
  const allRow = rain.data?.find((row) => row.scope === 'all') ?? null
  const groupSum = (rain.data ?? []).filter((row) => row.scope !== 'all').reduce((sum, row) => sum + row.nCameras, 0)

  return (
    <>
      {rain.status === 'loading' ? <ExploreSkeleton title="AI motorcycle share, dry vs rain hours" rows={4} /> : null}
      {rain.status === 'absent' ? <AbsentBlock what="Rain-hour comparison" /> : null}
      {rain.data && rain.data.length > 0 ? (
        <Card>
          <CardHeader
            title="AI motorcycle share, dry vs rain hours"
            sub={`Same camera, same time of day; rain = nearest BMA (Bangkok Metropolitan Administration) gauge ≥ 0.5 mm in the hour. n = cameras in this comparison${allRow && groupSum === allRow.nCameras ? ` (the groups add up to all ${allRow.nCameras})` : ''}. pp = percentage points.`}
            aside={<><SourceChip detector="site" photos={allRow ? `${allRow.nCameras} cameras, whole week` : 'whole week'} /><ExploratoryBadge /><AiTag compact /></>}
          />
          <ul className="legend val-legend" aria-label="Chart key">
            <li><span className="legend-mark mark-dry" aria-hidden="true" />Dry hours (AI share)</li>
            <li><span className="legend-mark mark-rain" aria-hidden="true" />Rain hours (AI share)</li>
            <li>Right column: rain minus dry, percentage points (pp)</li>
          </ul>
          <div className="track-list">
            <TrackHeader label="Group" domain={RAIN_DOMAIN} ticks={RAIN_TICKS} format={(value) => `${value}%`} valueLabel="Rain − dry" />
            {rain.data.map((row) => (
              <div key={row.scope} className={`track-row${row.scope === 'all' ? ' row-total' : ''}`}>
                <span className="track-label">
                  <span className="type-name">{row.scope === 'all' ? 'All cameras' : row.scope}</span>
                  {row.scope !== 'all' && types.data && relativeMeaning(row.scope, types.data) ? <span className="track-n">{relativeMeaning(row.scope, types.data)}</span> : null}
                  <span className="track-n">n = {row.nCameras}<SmallN n={row.nCameras} /> · dry {fractionToPercent(row.motoShareDry) ?? <NotAvailable />} · rain {fractionToPercent(row.motoShareRain) ?? <NotAvailable />}</span>
                </span>
                {row.motoShareDry != null && row.motoShareRain != null ? (
                  <Track
                    domain={RAIN_DOMAIN}
                    ticks={RAIN_TICKS}
                    connect={[row.motoShareDry * 100, row.motoShareRain * 100]}
                    marks={[
                      { key: 'dry', value: row.motoShareDry * 100, className: 'mark-dry', tip: `${row.scope === 'all' ? 'All cameras' : row.scope} · dry hours: ${fractionToPercent(row.motoShareDry)}` },
                      { key: 'rain', value: row.motoShareRain * 100, className: 'mark-rain', tip: `${row.scope === 'all' ? 'All cameras' : row.scope} · rain hours: ${fractionToPercent(row.motoShareRain)}` },
                    ]}
                  />
                ) : <span className="muted">Not available</span>}
                <span className="track-value num">{ppText(row.differencePp) ?? <NotAvailable />}</span>
                {row.ci ? <p className="track-caption">95% range {rangeText(row.ci, ' pp')}</p> : null}
              </div>
            ))}
          </div>
          <SourceLine photos={allRow ? `usable photos of ${allRow.nCameras} cameras, the whole week` : 'usable photos'} detector="site" />
          <MetricClaim />
          <Note>{RAIN_NOTE}</Note>
        </Card>
      ) : null}

      {rainUsable ? (
        <Card>
          <CardHeader title="Usable photos in rain hours" sub={<span title="Sources: findings.json rain_usable; rain_effect.json">{`Not AI output: the photo quality check only. Same camera and hour, rain minus dry.${allRow && rainUsable.nCameras != null && rainUsable.nCameras !== allRow.nCameras ? ` A different camera set from the AI comparison above (${rainUsable.nCameras} here, ${allRow.nCameras} there).` : ''}`}</span>} />
          <p className="headline-sentence">
            Median {ppText(rainUsable.medianPercentagePoints) ?? <NotAvailable />}, mean {ppText(rainUsable.meanPercentagePoints) ?? <NotAvailable />}{rainUsable.meanCi95 ? ` (95% range ${rangeText(rainUsable.meanCi95, ' pp')})` : ''}, {rainUsable.nCameras != null ? `${rainUsable.nCameras} cameras` : <>cameras: <NotAvailable /></>}. pp = percentage points.
          </p>
          <Note>{RAIN_NOTE}</Note>
        </Card>
      ) : null}
    </>
  )
}

const ROAD_ORDER = ['trunk', 'primary', 'secondary', 'tertiary', 'unclassified']
const STRIP_DOMAIN: [number, number] = [0, 40]
const STRIP_TICKS = [0, 10, 20, 30, 40]

function RoadClassView() {
  const tipProps = useChartTip()
  const { cameras } = useAppData()
  const navigate = useNavigate()
  const [hovered, setHovered] = useState<string | null>(null)
  const groups = useMemo(() => {
    const byClass = new Map<string, Array<{ id: string; share: number; name: string }>>()
    let missing = 0
    for (const camera of cameras?.list ?? []) {
      if (camera.shareMotorcycle == null) { missing += 1; continue }
      const key = camera.roadClass ?? 'unknown'
      byClass.set(key, [...(byClass.get(key) ?? []), { id: camera.cameraId, share: camera.shareMotorcycle * 100, name: camera.nameTh }])
    }
    const rows = [...byClass].map(([roadClass, list]) => ({ roadClass, list, median: median(list, (item) => item.share) ?? null }))
    rows.sort((a, b) => (ROAD_ORDER.indexOf(a.roadClass) + 99) % 99 - (ROAD_ORDER.indexOf(b.roadClass) + 99) % 99)
    return { rows, missing }
  }, [cameras])

  if (!cameras) return <ExploreSkeleton title="AI motorcycle share by road class" rows={5} />
  return (
    <Card>
      <CardHeader
        title="AI motorcycle share by road class"
        sub="Each camera's AI motorcycle share over the week. Click a dot to open that camera."
        aside={<><SourceChip detector="site" photos="each camera, whole week" /><ExploratoryBadge /><AiTag compact /></>}
      />
      <ul className="legend val-legend" aria-label="Chart key">
        <li><span className="legend-dot strip-dot-key" aria-hidden="true" />One camera</li>
        <li><span className="strip-median-key" aria-hidden="true" />Median of the road class</li>
        <li>n = cameras</li>
      </ul>
      <div className="strip-plot">
        <div className="track-row track-row-header">
          <span className="track-label">Road class</span>
          <AxisTicks domain={STRIP_DOMAIN} ticks={STRIP_TICKS} format={(value) => `${value}%`} />
          <span className="track-value">Median</span>
        </div>
        {groups.rows.map((row) => (
          <div key={row.roadClass} className="track-row">
            <span className="track-label">
              <span>{roadClassLabel(row.roadClass === 'unknown' ? null : row.roadClass)}</span>
              <span className="track-n">n = {row.list.length}<SmallN n={row.list.length} /></span>
            </span>
            <div className="strip-track">
              {STRIP_TICKS.map((tick) => <span key={tick} className="gridline" style={{ left: `${(tick / STRIP_DOMAIN[1]) * 100}%` }} aria-hidden="true" />)}
              {row.median != null ? <span className="strip-median" style={{ left: `${Math.min(100, (row.median / STRIP_DOMAIN[1]) * 100)}%` }} aria-hidden="true" /> : null}
              {row.list.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`strip-dot${hovered === item.id ? ' is-hovered' : ''}`}
                  style={{ left: `${Math.min(100, (item.share / STRIP_DOMAIN[1]) * 100)}%` }}
                  {...tipProps(`${cameraLabel(item.id)} · ${item.name} · AI motorcycle share ${fractionToPercent(item.share / 100)}`)}
                  onMouseOver={() => setHovered(item.id)}
                  onMouseOut={() => setHovered(null)}
                  onClick={() => navigate(cameraPath(cameras, item.id))}
                />
              ))}
            </div>
            <span className="track-value num">{row.median != null ? fractionToPercent(row.median / 100) : <NotAvailable />}</span>
          </div>
        ))}
      </div>
      {groups.missing > 0 ? <p className="muted">{groups.missing} cameras without an AI share are not shown (not available, not zero).</p> : null}
      <SourceLine photos="usable photos of each camera, the whole week" detector="site" />
      <MetricClaim />
    </Card>
  )
}

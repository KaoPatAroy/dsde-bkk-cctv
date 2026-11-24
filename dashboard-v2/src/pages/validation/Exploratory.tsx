// Exploratory views on the AI's counts: street types, rain hours, compare by road class.
// Every number here is detector output and carries the not-validated tag.
import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { median } from 'd3-array'
import { useAppData } from '../../AppData'
import { useRainComparison, useStreetTypes, type StreetType } from '../../data/exploratory'
import { rainUsableVerdict, useFindings } from '../../data/findings'
import { dayText, fractionToPercent, pointsText, rangeText } from '../../lib/format'
import { ArrowRight } from 'lucide-react'
import { trustPath } from '../../routes'
import { CLASS_LABELS, GLOSSARY, RAIN_CHART_SUB, RAIN_NOTE, RAIN_WARNING, roadClassLabel } from '../../lib/wording'
import { EXPLORATORY_TABS, cameraLabel, cameraPath, exploratoryPath, type ExploratoryTab } from '../../routes'
import { AxisTicks, ShareBar, Track, TrackHeader } from '../../components/charts'
import { useChartTip } from '../../components/ChartTip'
import { AbsentBlock, AiTag, Card, CardHeader, ExploratoryBadge, MetricClaim, NotAvailable, Note, SmallN } from '../../components/ui'
import { SourceChip, SourceLine } from './shared'
import { FoldNotes } from '../../components/hub'

export function Exploratory({ tab }: { tab: ExploratoryTab }) {
  return (
    <div className="pane-stack">
      <div className="explore-bar">
        <p className="explore-intro"><ExploratoryBadge /><span>AI output only. The AI failed the people check: leads, not measured facts.</span></p>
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

function StreetTypesView() {
  const types = useStreetTypes()
  const { meta } = useAppData()
  if (types.status === 'loading') return <ExploreSkeleton title="Street types from the AI's daytime mix" rows={3} />
  if (types.status === 'absent' || types.data.length === 0) return <AbsentBlock what="Street types" />
  const total = types.data.reduce((sum, row) => sum + row.nCameras, 0)
  return (
    <Card>
      <CardHeader title="Street types from the AI's daytime mix" sub={`${total} cameras in ${types.data.length} groups. The groups overlap a lot: the names are rough labels.`} aside={<><SourceChip detector="site" photos={`${total} cameras, whole week`} /><ExploratoryBadge /><AiTag compact /></>} />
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
      <MetricClaim />
      <FoldNotes>
        <p>Each bar: the AI&apos;s share of each vehicle type at that group&apos;s cameras. Names are relative to the other groups. Read these as what the AI says, not measured facts: the AI missed many motorcycles in the people-vs-AI check.</p>
        <SourceLine photos={`usable daytime photos of ${total} cameras, the whole week`} detector="site" />
      </FoldNotes>
      {meta?.analysisNotes.streetTypes ? (
        <FoldNotes label="How the groups were made (for data people)">
          <p className="table-notes">{meta.analysisNotes.streetTypes}</p>
          <ul className="table-notes">{types.data.map((row) => <li key={row.streetType}>{row.description}</li>)}</ul>
          {/silhouette|k-means|ward/i.test(meta.analysisNotes.streetTypes + types.data.map((row) => row.description).join(' ')) ? (
            <dl className="table-notes table-defs plain-terms">
              <div><dt>Silhouette</dt><dd>{GLOSSARY.silhouette}.</dd></div>
              <div><dt>k-means vs Ward</dt><dd>{GLOSSARY['k-means vs Ward']}.</dd></div>
            </dl>
          ) : null}
        </FoldNotes>
      ) : null}
    </Card>
  )
}

/** A rain hour a viewer can open and check (12.5 mm at the gauge; the hour page shows the reading). */
const RAIN_EXAMPLE = { cameraId: '938', date: '2026-08-29', hour: 15, slot: '1530' }

const RAIN_DOMAIN: [number, number] = [0, 20]
const RAIN_TICKS = [0, 5, 10, 15, 20]

const RAIN_BAR_MAX = 25

/** Two bars on one points scale, same look as the answer page's AI bars: size from 0, thin line = 95% range. */
function RainBars({ rows }: { rows: Array<{ key: string; label: string; value: number; range: [number, number] | null }> }) {
  const top = rows.reduce((max, row) => Math.max(max, Math.abs(row.value), ...(row.range ?? []).map(Math.abs)), 0)
  const max = Math.max(RAIN_BAR_MAX, Math.ceil(top / 5) * 5)
  const pct = (value: number) => Math.max(0, Math.min(100, (Math.abs(value) / max) * 100))
  return (
    <div className="bar-pair rain-bars">
      {rows.map((row) => {
        // A range that crosses 0 is drawn from 0; otherwise between its two distances from 0.
        const bounds = row.range ? (row.range[0] * row.range[1] < 0 ? [0, Math.max(pct(row.range[0]), pct(row.range[1]))] : [pct(row.range[0]), pct(row.range[1])].sort((a, b) => a - b)) : null
        const valueText = pointsText(row.value) ?? ''
        const label = RAIN_WARNING.barLabel(row.label, valueText, row.range ? rangeText(row.range, ' points') : null)
        return (
          <div key={row.key} className="bar-row bar-ai">
            <span className="bar-who">{row.label}</span>
            <span className="bar-track" role="img" aria-label={label} title={label}>
              <span className="bar-fill" style={{ width: `${Math.max(1.5, pct(row.value))}%` }} />
              {bounds ? <span className="bar-range" style={{ left: `${bounds[0]}%`, width: `${Math.max(0.5, bounds[1] - bounds[0])}%` }} aria-hidden="true" /> : null}
            </span>
            <span className="bar-value num">{valueText}</span>
          </div>
        )
      })}
    </div>
  )
}

function RainView() {
  const rain = useRainComparison()
  const types = useStreetTypes()
  const findings = useFindings()
  const dayBand = findings.data?.bands.find((band) => band.band === 'day') ?? null
  const allRow = rain.data?.find((row) => row.scope === 'all') ?? null
  const groupSum = (rain.data ?? []).filter((row) => row.scope !== 'all').reduce((sum, row) => sum + row.nCameras, 0)

  // Warning example: the AI's own motorcycle miss (day photos, people vs AI) against the change it reports in rain.
  const change = allRow?.differencePp ?? null
  const miss = dayBand ? dayBand.aiMotorcycleSharePercentage - dayBand.humanMotorcycleSharePercentage : null
  // "Inside the error" is tested against the miss's 95% range (its smallest absolute bound), not the point value.
  const missRange = dayBand?.differenceCi95 ?? null
  const inside = change != null && miss != null && missRange != null && missRange[0] * missRange[1] > 0 && Math.abs(change) < Math.min(Math.abs(missRange[0]), Math.abs(missRange[1]))
  const rainVerdict = rainUsableVerdict(findings.data?.rainUsable ?? null)
  const rainUsable = findings.data?.rainUsable ?? null
  const { cameras } = useAppData()
  const examplePath = `${cameraPath(cameras, RAIN_EXAMPLE.cameraId, RAIN_EXAMPLE.date)}?hour=${RAIN_EXAMPLE.hour}&slot=${RAIN_EXAMPLE.slot}`

  return (
    <>
      {allRow && change != null && miss != null ? (
        <Card>
          <CardHeader title={RAIN_WARNING.title} aside={<><ExploratoryBadge /><AiTag compact /></>} />
          <p className="measure-big rain-answer">{missRange == null ? RAIN_WARNING.noComparison : inside ? RAIN_WARNING.inside : RAIN_WARNING.notSmaller}</p>
          <p className="measure-range">{RAIN_WARNING.summary(Math.round(Math.abs(change)), Math.round(Math.abs(miss)))}</p>
          <RainBars rows={[
            { key: 'change', label: RAIN_WARNING.barChange, value: change, range: allRow.ci },
            { key: 'miss', label: RAIN_WARNING.barMiss, value: miss, range: missRange },
          ]} />
          <Note>{RAIN_NOTE}</Note>
          <MetricClaim />
          <ul className="rain-links">
            {rainVerdict ? (
              <li><Link className="inline-go" to={trustPath()}>{RAIN_WARNING.photoQuality(rainVerdict.text.toLowerCase())}<ArrowRight size={14} aria-hidden="true" /></Link></li>
            ) : null}
            <li><Link className="inline-go" to={examplePath}>{RAIN_WARNING.exampleLink(`${cameraLabel(RAIN_EXAMPLE.cameraId)}, ${dayText(RAIN_EXAMPLE.date)} ${RAIN_EXAMPLE.slot.slice(0, 2)}:${RAIN_EXAMPLE.slot.slice(2)}`)}<ArrowRight size={14} aria-hidden="true" /></Link></li>
          </ul>
          <FoldNotes>
            {missRange ? <p>{inside ? RAIN_WARNING.takeaway(Math.round(Math.abs(miss)), Math.round(Math.abs(change))) : RAIN_WARNING.fallback}</p> : null}
            {RAIN_WARNING.notes(allRow.nCameras, rainUsable?.nCameras ?? null).map((line) => (line ? <p key={line}>{line}</p> : null))}
          </FoldNotes>
        </Card>
      ) : null}
      {rain.status === 'loading' ? <ExploreSkeleton title="AI motorcycle share, dry vs rain hours" rows={4} /> : null}
      {rain.status === 'absent' ? <AbsentBlock what="Rain-hour comparison" /> : null}
      {rain.data && rain.data.length > 0 ? (
        <Card>
          <CardHeader
            title="AI motorcycle share, dry vs rain hours"
            sub={RAIN_CHART_SUB}
            aside={<><SourceChip detector="site" photos={allRow ? `${allRow.nCameras} cameras, whole week` : 'whole week'} /><ExploratoryBadge /><AiTag compact /></>}
          />
          <ul className="legend val-legend" aria-label="Chart key">
            <li><span className="legend-mark mark-dry" aria-hidden="true" />Dry hours (AI share)</li>
            <li><span className="legend-mark mark-rain" aria-hidden="true" />Rain hours (AI share)</li>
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
                <span className="track-value num">{pointsText(row.differencePp) ?? <NotAvailable />}</span>
                {row.ci ? <p className="track-caption">95% range {rangeText(row.ci, ' points')}</p> : null}
              </div>
            ))}
          </div>
          <Note>{RAIN_NOTE}</Note>
          <MetricClaim />
          <FoldNotes>
            <p>{`Rain = nearest BMA (Bangkok Metropolitan Administration) gauge, at least 0.5 mm in the hour. n = cameras in this comparison${allRow && groupSum === allRow.nCameras ? ` (the groups add up to all ${allRow.nCameras})` : ''}. Right column: rain minus dry, in percentage points.`}</p>
            <SourceLine photos={allRow ? `usable photos of ${allRow.nCameras} cameras, the whole week` : 'usable photos'} detector="site" />
          </FoldNotes>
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
  const { cameras, camerasStatus } = useAppData()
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

  if (camerasStatus === 'absent') return <AbsentBlock what="Road class camera data (cameras.json)" />
  if (!cameras) return <ExploreSkeleton title="AI motorcycle share by road class" rows={5} />
  return (
    <Card>
      <CardHeader
        title="AI motorcycle share by road class"
        sub="One dot per camera, the whole week. Click a dot to open it."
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
      <MetricClaim />
      <FoldNotes>
        <SourceLine photos="usable photos of each camera, the whole week" detector="site" />
      </FoldNotes>
    </Card>
  )
}

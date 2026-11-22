import { Link } from 'react-router-dom'
import { useFindings, type AiMissGroup } from '../../data/findings'
import { ppText, rangeText } from '../../lib/format'
import { roundHalfUp } from '../../lib/readiness'
import { roadClassLabel } from '../../lib/wording'
import { Track, TrackHeader } from '../../components/charts'
import { AbsentBlock, AiTag, Card, CardHeader, DetectorNote, ExploratoryBadge, LoadingBlock, MetricClaim, NotAvailable, Note, SmallN } from '../../components/ui'
import { RAIN_NOTE } from '../../lib/wording'
import { PageHeader } from '../../components/hub'

const DOMAIN: [number, number] = [0, 10]
const TICKS = [0, 2, 4, 6, 8, 10]

export function ofTen(ratio: number) {
  return Math.round(ratio * 10)
}

function groupLabel(row: AiMissGroup) {
  if (row.groupType === 'road_class') return roadClassLabel(row.group)
  if (row.groupType === 'rain') return row.group === 'rain' ? 'Rain hours' : 'Dry hours'
  return row.group
}

/** Rows are links only when `linkTo` names a detail page; otherwise they carry no hover affordance. */
/**
 * One line on what a group of miss rows covers, against the day band's cameras (findings, day band).
 * Rain + dry adding up to the day cameras means every labelled day frame sits in one of them.
 */
export function missPopulation(rows: AiMissGroup[], dayCameras: number | null | undefined, what: string): string {
  const sum = rows.reduce((total, row) => total + (row.nCameras ?? 0), 0)
  if (dayCameras == null || !rows.length) return 'Population as reported in the results file.'
  if (sum === dayCameras) return `These rows split the ${dayCameras} cameras with a labelled day frame by ${what}; they add up to ${dayCameras}, not to all 100 cameras.`
  return `These rows cover ${sum} of the ${dayCameras} cameras with a labelled day frame; other ${what === 'rain at the nearest gauge' ? 'groups' : 'road classes'} are not in the results file.`
}

export function MissRows({ rows, linkTo }: { rows: AiMissGroup[]; linkTo?: string }) {
  const sorted = [...rows].sort((a, b) => (a.ratio ?? 99) - (b.ratio ?? 99))
  return (
    <div className={`track-list${linkTo ? '' : ' is-static'}`}>
      <TrackHeader label="Group" domain={DOMAIN} ticks={TICKS} format={(value) => String(value)} valueLabel="Of every 10" />
      {sorted.map((row) => (
        <div key={`${row.groupType}-${row.group}`} className="track-row">
          <span className="track-label">
            {linkTo ? <Link to={linkTo}>{groupLabel(row)}</Link> : <span>{groupLabel(row)}</span>}
            <span className="track-n">{row.nCameras != null ? `n = ${row.nCameras} cameras` : <>cameras: <NotAvailable /></>}<SmallN n={row.nCameras} /></span>
          </span>
          {row.ratio != null ? (
            <Track
              domain={DOMAIN}
              ticks={TICKS}
              marks={[{ key: 'ratio', value: row.ratio * 10, range: row.ratioCi95 ? [row.ratioCi95[0] * 10, row.ratioCi95[1] * 10] : null, className: 'mark-ai', hollow: true, tip: `${groupLabel(row)}: AI finds about ${ofTen(row.ratio)} of every 10 motorcycles people count${row.ratioCi95 ? ` (95% range ${roundHalfUp(row.ratioCi95[0] * 10, 1).toFixed(1)}–${roundHalfUp(row.ratioCi95[1] * 10, 1).toFixed(1)})` : ''}` }]}
            />
          ) : <span className="muted">Not available</span>}
          <span className="track-value num">{row.ratio != null ? `about ${ofTen(row.ratio)} of 10` : <NotAvailable />}</span>
          <p className="track-caption">
            {row.ratio != null ? `AI finds about ${ofTen(row.ratio)} of every 10 motorcycles people count` : 'Not available'}
            {row.ratioCi95 ? ` (95% range ${roundHalfUp(row.ratioCi95[0] * 10, 1).toFixed(1)}–${roundHalfUp(row.ratioCi95[1] * 10, 1).toFixed(1)})` : ''}
            {row.differencePercentagePoints != null ? `; AI minus people, motorcycle share: ${ppText(row.differencePercentagePoints)?.replace(' pp', ' points')}` : ''}
            {row.differenceCi95 ? ` (${rangeText(row.differenceCi95, ' points')})` : ''}.
          </p>
        </div>
      ))}
    </div>
  )
}

export function ValidationRoad() {
  const findings = useFindings()
  if (findings.status === 'loading') return <LoadingBlock height={300} />
  if (findings.status === 'absent') return <AbsentBlock what="Validation findings" />
  const rows = findings.data.whereAiMisses
  const road = rows.filter((row) => row.groupType === 'road_class')
  const rain = rows.filter((row) => row.groupType === 'rain')
  const worst = [...road].sort((a, b) => (a.ratio ?? 99) - (b.ratio ?? 99))[0]
  const dayCameras = findings.data.bands.find((band) => band.band === 'day')?.nCameras

  return (
    <div className="fit-page">
      <PageHeader
        title="Where does the AI miss? (day frames)"
        answer={worst?.ratio != null ? `On ${roadClassLabel(worst.group).toLowerCase()}s the AI finds about ${ofTen(worst.ratio)} of every 10 motorcycles people count (${worst.nCameras} cameras).` : 'Not computed in this data.'}
        aside={<AiTag />}
      />
      <div className="fit-grow pane-scroll pane-stack">
      {rows.length === 0 ? <Card><p className="muted">Not available: this breakdown was not computed.</p></Card> : null}
      {road.length > 0 ? (
        <Card>
          <CardHeader title="By road class" sub="Dot = AI motorcycle count ÷ people's count, shown per 10; bar = 95% range. A lead, not a finding." aside={<><ExploratoryBadge /><AiTag compact /></>} />
          <MissRows rows={road} />
          <p className="table-notes">{missPopulation(road, dayCameras, 'road class')}</p>
          <MetricClaim />
        </Card>
      ) : null}
      {rain.length > 0 ? (
        <Card>
          <CardHeader title="By rain at the nearest gauge" sub="Same measure, day frames split by rain hour. Few rain cameras: wide range." aside={<><ExploratoryBadge /><AiTag compact /></>} />
          <MissRows rows={rain} />
          <p className="table-notes">{missPopulation(rain, dayCameras, 'rain at the nearest gauge')}</p>
          <Note>{RAIN_NOTE}</Note>
          <MetricClaim />
        </Card>
      ) : null}
      {rows.length > 0 ? <DetectorNote kind="dashboard" /> : null}
      </div>
    </div>
  )
}

// By road and rain (day photos only): of every 10 motorcycles people count, how many the AI finds, split by
// road class and by rain at the nearest gauge (findings.json where_ai_misses). One axis, one key.
import { Fragment } from 'react'
import { useFindings, type AiMissGroup } from '../../data/findings'
import { ppText, rangeText } from '../../lib/format'
import { roundHalfUp } from '../../lib/readiness'
import { RAIN_NOTE, SMALL_N, roadClassLabel } from '../../lib/wording'
import { AxisTicks, Track } from '../../components/charts'
import { FoldNotes, Panel } from '../../components/hub'
import { AbsentBlock, AiTag, ExploratoryBadge, LoadingBlock, MetricClaim, NotAvailable, Note, SmallN } from '../../components/ui'
import { SourceChip, SourceLine } from './shared'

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

function rangeOfTen(row: AiMissGroup) {
  return row.ratioCi95 ? `${roundHalfUp(row.ratioCi95[0] * 10, 1).toFixed(1)}–${roundHalfUp(row.ratioCi95[1] * 10, 1).toFixed(1)}` : null
}

/**
 * One line on what a group of rows covers, against the day band's cameras (findings, day band).
 * Rain + dry adding up to the day cameras means every labelled day photo sits in one of them.
 */
export function missPopulation(rows: AiMissGroup[], dayCameras: number | null | undefined, what: string): string {
  const sum = rows.reduce((total, row) => total + (row.nCameras ?? 0), 0)
  if (dayCameras == null || !rows.length) return 'Population as reported in the results file.'
  if (sum === dayCameras) return `${what}: these rows split the ${dayCameras} cameras with a labelled day photo; they add up to ${dayCameras}, not to all 100 cameras.`
  return `${what}: these rows cover ${sum} of the ${dayCameras} cameras with a labelled day photo; other road groups had too few cameras to report.`
}

function MissRow({ row }: { row: AiMissGroup }) {
  const range = rangeOfTen(row)
  const tip = `${groupLabel(row)}: AI finds about ${row.ratio != null ? ofTen(row.ratio) : '…'} of every 10 motorcycles people count${range ? ` (95% range ${range})` : ''}`
  return (
    <div className="track-row miss-row">
      <span className="track-label">
        <span>{groupLabel(row)} <span className="miss-n">({row.nCameras != null ? `${row.nCameras} cameras` : <>cameras: <NotAvailable /></>})</span></span>
        {row.nCameras != null && row.nCameras <= SMALL_N ? <span className="track-n"><SmallN n={row.nCameras} /></span> : null}
      </span>
      {row.ratio != null ? (
        <Track domain={DOMAIN} ticks={TICKS} marks={[{ key: 'ratio', value: row.ratio * 10, range: row.ratioCi95 ? [row.ratioCi95[0] * 10, row.ratioCi95[1] * 10] : null, className: 'mark-ai', hollow: true, tip }]} />
      ) : <span className="muted">Not available</span>}
      <span className="track-value num">{row.ratio != null ? <>about {ofTen(row.ratio)} of 10{range ? <span className="track-n">range {range}</span> : null}</> : <NotAvailable />}</span>
      <span className="track-value num" title={row.differenceCi95 ? `95% range ${rangeText(row.differenceCi95, ' points')}` : undefined}>{ppText(row.differencePercentagePoints)?.replace(' pp', '') ?? <NotAvailable />}</span>
    </div>
  )
}

export function ValidationRoad() {
  const findings = useFindings()
  if (findings.status === 'loading') return <LoadingBlock height={300} />
  if (findings.status === 'absent') return <AbsentBlock what="Validation findings" onRetry={findings.retry} />
  const rows = findings.data.whereAiMisses
  const sorted = (list: AiMissGroup[]) => [...list].sort((a, b) => (a.ratio ?? 99) - (b.ratio ?? 99))
  const road = sorted(rows.filter((row) => row.groupType === 'road_class'))
  const rain = sorted(rows.filter((row) => row.groupType === 'rain'))
  const day = findings.data.bands.find((band) => band.band === 'day')
  const worst = road[0]
  const groups: Array<[string, AiMissGroup[]]> = [['By road class', road], ['By rain at the nearest gauge', rain]]

  return (
    <div className="pane-stack">
      <Panel
        className="val-card"
        title="Where does the AI miss most? Daytime photos"
        sub={worst?.ratio != null ? `${roadClassLabel(worst.group)}s: about ${ofTen(worst.ratio)} of every 10 motorcycles found (${worst.nCameras} cameras). A lead, not a finding.` : 'Not computed in this data.'}
        tools={<><SourceChip detector="site" photos={day ? `${day.nFrames} day photos` : 'day photos'} /><ExploratoryBadge /><AiTag compact /></>}
      >
        {rows.length === 0 ? <NotAvailable>Not computed in this data.</NotAvailable> : (
          <>
            <ul className="legend val-legend" aria-label="Chart key">
              <li><span className="legend-mark mark-ai hollow" aria-hidden="true" />Motorcycles the AI finds, of every 10 people count</li>
              <li><span className="legend-range legend-range-ai" aria-hidden="true" />95% range (camera-level)</li>
            </ul>
            <div className="track-list miss-list">
              <div className="track-row miss-row track-row-header">
                <span className="track-label">Group</span>
                <AxisTicks domain={DOMAIN} ticks={TICKS} format={(value) => String(value)} />
                <span className="track-value">Of every 10</span>
                <span className="track-value">Share gap<br />points</span>
              </div>
              {groups.filter(([, list]) => list.length).map(([title, list]) => (
                <Fragment key={title}>
                  <h3 className="miss-group">{title}</h3>
                  {list.map((row) => <MissRow key={`${row.groupType}-${row.group}`} row={row} />)}
                </Fragment>
              ))}
            </div>
            {rain.length ? <Note>{`Rain = nearest BMA gauge, not at the camera. ${RAIN_NOTE}`}</Note> : null}
            <MetricClaim />
            <FoldNotes>
              <p>
                {"Count ratio: of every 10 motorcycles people count, how many the AI finds. Share gap: the AI's motorcycle share minus people's, in percentage points (hover for its 95% range). "}
                {road.length ? missPopulation(road, day?.nCameras, 'Road class') : ''}
                {rain.length ? ` ${missPopulation(rain, day?.nCameras, 'Rain')}` : ''}
              </p>
              {rain.length ? <p>Rain hours: rain at the nearest BMA (Bangkok Metropolitan Administration) gauge, not measured at the camera.</p> : null}
              <SourceLine photos={day ? `${day.nFrames} labelled daytime photos` : 'labelled daytime photos'} detector="site" />
            </FoldNotes>
          </>
        )}
      </Panel>
    </div>
  )
}

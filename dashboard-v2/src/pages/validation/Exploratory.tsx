// Exploratory view on the AI's counts: street types.
// Every number here is detector output and carries the not-validated tag.
import { useAppData } from '../../AppData'
import { useStreetTypes, type StreetType } from '../../data/exploratory'
import { fractionToPercent } from '../../lib/format'
import { CLASS_LABELS, GLOSSARY } from '../../lib/wording'
import { ShareBar } from '../../components/charts'
import { AbsentBlock, AiTag, Card, CardHeader, ExploratoryBadge, MetricClaim, NotAvailable, SmallN } from '../../components/ui'
import { SourceChip, SourceLine } from './shared'
import { FoldNotes } from '../../components/hub'

export function Exploratory() {
  return (
    <div className="pane-stack">
      <p className="explore-intro"><ExploratoryBadge /><span>AI output only. The AI failed the people check: leads, not measured facts.</span></p>
      <StreetTypesView />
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

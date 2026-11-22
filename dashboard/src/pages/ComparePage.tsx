import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, BarChart3, CalendarDays, ChevronDown, CloudRain, Info, RotateCcw } from 'lucide-react'
import { AppShell } from '../components/AppShell'
import { AiOutputBanner } from '../components/AiOutputBanner'
import { DataStatusBadge } from '../components/DataStatusBadge'
import { MetricClaim } from '../components/MetricClaim'
import { PageHeader } from '../components/PageHeader'
import { useFindings } from '../hooks/useFindings'
import { oneInN } from '../lib/format'
import { useCameras } from '../hooks/useCameras'
import { type CompareHourlyRow, useCompareData } from '../hooks/useCompareData'
import { useDetectorValidation } from '../hooks/useDetectorValidation'
import { roundHalfUp, type Camera as CameraRecord } from '../types'

type GroupDimension = 'roadClass' | 'landUse' | 'streetType'
type DayFilter = 'all' | 'weekday' | 'weekend'
type VehicleClassKey = 'car' | 'motorcycle' | 'bus' | 'truck'
type OverviewSection = 'vehicle' | 'rain'

interface GroupMix {
  key: string
  cameraCount: number
  usableHourlyRows: number
  carShare: number
  motorcycleShare: number
  busShare: number
  truckShare: number
}

interface ShareValues {
  car: number
  motorcycle: number
  bus: number
  truck: number
}

interface HeatmapCell extends ShareValues {
  cameras: number
}

interface DailyRainfall {
  rainMm: number
  rainyHours: number
  stations: number
}

const hours = Array.from({ length: 16 }, (_, index) => index + 6)
const groupLabels: Record<GroupDimension, string> = {
  roadClass: 'Road type',
  landUse: 'Land use',
  streetType: 'AI street type (circular)',
}
const availableGroupDimensions: GroupDimension[] = ['roadClass', 'streetType']

const roadClassLabels: Record<string, string> = {
  primary: 'Major roads (Primary)',
  secondary: 'Secondary roads',
  tertiary: 'Tertiary roads',
  trunk: 'Trunk roads',
  unclassified: 'Unclassified roads',
  'No data': 'No road type data',
}

const roadClassDescriptions: Record<string, string> = {
  primary: 'Major arterial roads',
  secondary: 'District connector roads',
  tertiary: 'Local connector roads',
  trunk: 'High-capacity through roads',
  unclassified: 'Road type not classified by OSM',
  'No data': 'No mapped road type',
}

const streetTypeLabels: Record<string, string> = {
  'bus corridor': 'Bus corridor',
  'motorcycle-heavy': 'Motorcycle-heavy',
  'truck/van-heavy': 'Truck / van-heavy',
  'No data': 'No observed pattern',
}

function groupDisplayName(dimension: GroupDimension, key: string) {
  if (dimension === 'roadClass') return roadClassLabels[key] ?? key
  if (dimension === 'streetType') return streetTypeLabels[key] ?? key
  return key === 'No data' ? 'No land-use data' : key
}

function groupDescription(dimension: GroupDimension, key: string, streetTypeDescriptions: Map<string, string>) {
  if (dimension === 'roadClass') return roadClassDescriptions[key] ?? 'Mapped OpenStreetMap road type'
  if (dimension === 'streetType') return streetTypeDescriptions.get(key) ?? 'Observed visible-vehicle pattern'
  return key === 'No data' ? 'No mapped land-use category' : `Cameras in ${key.toLocaleLowerCase()} areas`
}

function isWeekend(date: string) {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay()
  return day === 0 || day === 6
}

function cameraGroup(camera: CameraRecord, dimension: GroupDimension) {
  const value = dimension === 'roadClass' ? camera.roadClass : dimension === 'landUse' ? camera.landUse : camera.streetType
  return value?.trim() || 'No data'
}

function aggregateMix(
  cameras: CameraRecord[],
  hourly: CompareHourlyRow[],
  dimension: GroupDimension,
  startHour: number,
  endHour: number,
  dayFilter: DayFilter,
  selectedDate: string | null = null,
) {
  const cameraById = new Map(cameras.map((camera) => [camera.cameraId, camera]))
  const perCamera = new Map<string, { car: number; motorcycle: number; bus: number; truck: number; rows: number }>()

  hourly.forEach((row) => {
    if (row.hour < startHour || row.hour > endHour || row.framesOk <= 0) return
    if (selectedDate && row.date !== selectedDate) return
    const weekend = isWeekend(row.date)
    if (dayFilter === 'weekday' && weekend) return
    if (dayFilter === 'weekend' && !weekend) return
    const means = [row.meanCar, row.meanMotorcycle, row.meanBus, row.meanTruck]
    if (means.some((value) => value == null)) return

    const current = perCamera.get(row.cameraId) ?? { car: 0, motorcycle: 0, bus: 0, truck: 0, rows: 0 }
    current.car += (row.meanCar as number) * row.framesOk
    current.motorcycle += (row.meanMotorcycle as number) * row.framesOk
    current.bus += (row.meanBus as number) * row.framesOk
    current.truck += (row.meanTruck as number) * row.framesOk
    current.rows += 1
    perCamera.set(row.cameraId, current)
  })

  const groups = new Map<string, { cameras: number; rows: number; car: number; motorcycle: number; bus: number; truck: number }>()
  perCamera.forEach((counts, cameraId) => {
    const camera = cameraById.get(cameraId)
    const total = counts.car + counts.motorcycle + counts.bus + counts.truck
    if (!camera || total <= 0) return
    const key = cameraGroup(camera, dimension)
    const group = groups.get(key) ?? { cameras: 0, rows: 0, car: 0, motorcycle: 0, bus: 0, truck: 0 }
    group.cameras += 1
    group.rows += counts.rows
    group.car += counts.car / total
    group.motorcycle += counts.motorcycle / total
    group.bus += counts.bus / total
    group.truck += counts.truck / total
    groups.set(key, group)
  })

  return [...groups.entries()]
    .map(([key, group]) => ({
      key,
      cameraCount: group.cameras,
      usableHourlyRows: group.rows,
      carShare: group.car / group.cameras,
      motorcycleShare: group.motorcycle / group.cameras,
      busShare: group.bus / group.cameras,
      truckShare: group.truck / group.cameras,
    } satisfies GroupMix))
    .sort((left, right) => right.cameraCount - left.cameraCount || left.key.localeCompare(right.key))
}

function rowShares(row: CompareHourlyRow): ShareValues | null {
  if (row.framesOk <= 0) return null
  const values = [row.meanCar, row.meanMotorcycle, row.meanBus, row.meanTruck]
  if (values.some((value) => value == null)) return null
  const car = row.meanCar as number
  const motorcycle = row.meanMotorcycle as number
  const bus = row.meanBus as number
  const truck = row.meanTruck as number
  const total = car + motorcycle + bus + truck
  if (total <= 0) return null
  return { car: car / total, motorcycle: motorcycle / total, bus: bus / total, truck: truck / total }
}

function aggregateHeatmap(hourly: CompareHourlyRow[]) {
  const cells = new Map<string, HeatmapCell>()
  hourly.forEach((row) => {
    const shares = rowShares(row)
    if (!shares) return
    const key = `${row.date}:${row.hour}`
    const cell = cells.get(key) ?? { car: 0, motorcycle: 0, bus: 0, truck: 0, cameras: 0 }
    cell.car += shares.car
    cell.motorcycle += shares.motorcycle
    cell.bus += shares.bus
    cell.truck += shares.truck
    cell.cameras += 1
    cells.set(key, cell)
  })
  cells.forEach((cell) => {
    cell.car /= cell.cameras
    cell.motorcycle /= cell.cameras
    cell.bus /= cell.cameras
    cell.truck /= cell.cameras
  })
  return cells
}

function aggregateDailyShares(hourly: CompareHourlyRow[], startHour: number, endHour: number) {
  const perCamera = new Map<string, { date: string; counts: ShareValues; rows: number }>()
  hourly.forEach((row) => {
    if (row.hour < startHour || row.hour > endHour || row.framesOk <= 0) return
    const values = [row.meanCar, row.meanMotorcycle, row.meanBus, row.meanTruck]
    if (values.some((value) => value == null)) return
    const key = `${row.date}:${row.cameraId}`
    const current = perCamera.get(key) ?? { date: row.date, counts: { car: 0, motorcycle: 0, bus: 0, truck: 0 }, rows: 0 }
    current.counts.car += (row.meanCar as number) * row.framesOk
    current.counts.motorcycle += (row.meanMotorcycle as number) * row.framesOk
    current.counts.bus += (row.meanBus as number) * row.framesOk
    current.counts.truck += (row.meanTruck as number) * row.framesOk
    current.rows += 1
    perCamera.set(key, current)
  })

  const days = new Map<string, HeatmapCell>()
  perCamera.forEach(({ date, counts }) => {
    const total = counts.car + counts.motorcycle + counts.bus + counts.truck
    if (total <= 0) return
    const day = days.get(date) ?? { car: 0, motorcycle: 0, bus: 0, truck: 0, cameras: 0 }
    day.car += counts.car / total
    day.motorcycle += counts.motorcycle / total
    day.bus += counts.bus / total
    day.truck += counts.truck / total
    day.cameras += 1
    days.set(date, day)
  })
  days.forEach((day) => {
    day.car /= day.cameras
    day.motorcycle /= day.cameras
    day.bus /= day.cameras
    day.truck /= day.cameras
  })
  return days
}

function aggregateDailyRainfall(hourly: CompareHourlyRow[], cameras: CameraRecord[], startHour: number, endHour: number) {
  const stationByCamera = new Map(cameras.map((camera) => [camera.cameraId, camera.nearestRainStation ?? `camera-${camera.cameraId}`]))
  const stationHours = new Map<string, { date: string; hour: number; station: string; rainMm: number; isRain: boolean | null }>()

  hourly.forEach((row) => {
    if (row.hour < startHour || row.hour > endHour || row.rainMm == null) return
    const station = stationByCamera.get(row.cameraId) ?? `camera-${row.cameraId}`
    const key = `${row.date}:${row.hour}:${station}`
    if (!stationHours.has(key)) stationHours.set(key, { date: row.date, hour: row.hour, station, rainMm: row.rainMm, isRain: row.isRain })
  })

  const hourlyGaugeMeans = new Map<string, { date: string; values: number[]; rainFlags: boolean[]; stations: Set<string> }>()
  stationHours.forEach(({ date, hour, station, rainMm, isRain }) => {
    const key = `${date}:${hour}`
    const current = hourlyGaugeMeans.get(key) ?? { date, values: [], rainFlags: [], stations: new Set<string>() }
    current.values.push(rainMm)
    if (isRain != null) current.rainFlags.push(isRain)
    current.stations.add(station)
    hourlyGaugeMeans.set(key, current)
  })

  const days = new Map<string, { rainMm: number; rainyHours: number; stations: Set<string> }>()
  hourlyGaugeMeans.forEach(({ date, values, rainFlags, stations }) => {
    if (!values.length) return
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length
    const day = days.get(date) ?? { rainMm: 0, rainyHours: 0, stations: new Set<string>() }
    day.rainMm += mean
    if (rainFlags.some(Boolean)) day.rainyHours += 1
    stations.forEach((station) => day.stations.add(station))
    days.set(date, day)
  })

  return new Map([...days.entries()].map(([date, day]) => [date, { rainMm: day.rainMm, rainyHours: day.rainyHours, stations: day.stations.size } satisfies DailyRainfall]))
}

function dateLabel(date: string) {
  return new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: '2-digit', month: 'short', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`))
}

function percent(value: number) {
  return `${roundHalfUp(value * 100, 1).toFixed(1)}%`
}

const mixClasses = [
  { key: 'car', label: 'Cars', value: (group: GroupMix) => group.carShare },
  { key: 'motorcycle', label: 'Motorcycles', value: (group: GroupMix) => group.motorcycleShare },
  { key: 'bus', label: 'Buses', value: (group: GroupMix) => group.busShare },
  { key: 'truck', label: 'Trucks / vans', value: (group: GroupMix) => group.truckShare },
] as const

const vehicleClassLabels: Record<VehicleClassKey, string> = {
  car: 'Cars',
  motorcycle: 'Motorcycles',
  bus: 'Buses',
  truck: 'Trucks / vans',
}

interface ComparisonGroupSelectProps {
  label: string
  value: string
  groups: GroupMix[]
  dimension: GroupDimension
  streetTypeDescriptions: Map<string, string>
  onChange: (value: string) => void
}

function ComparisonGroupSelect({ label, value, groups, dimension, streetTypeDescriptions, onChange }: ComparisonGroupSelectProps) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const selectedGroup = groups.find((group) => group.key === value) ?? groups[0]
  const selectedName = selectedGroup ? groupDisplayName(dimension, selectedGroup.key) : 'No group selected'

  useEffect(() => {
    if (!open) return
    const closeOnOutsideClick = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', closeOnOutsideClick)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('mousedown', closeOnOutsideClick)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [open])

  return <div className="comparison-selector-field" ref={rootRef}>
    <span>{label}</span>
    <div className={`group-select${open ? ' open' : ''}`}>
      <button type="button" className="group-select-trigger" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((current) => !current)}>
        <strong>{selectedName}</strong><ChevronDown size={18} />
      </button>
      {open && <div className="group-select-menu" role="listbox" aria-label={`${label} camera group`}>
        {groups.map((group) => <button type="button" role="option" aria-selected={group.key === selectedGroup?.key} className={group.key === selectedGroup?.key ? 'selected' : ''} key={group.key} onClick={() => { onChange(group.key); setOpen(false) }}>
          <span>{groupDisplayName(dimension, group.key)}</span><small>{group.cameraCount} cameras</small>
        </button>)}
      </div>}
    </div>
    <small className="group-select-description">{selectedGroup ? `${selectedGroup.cameraCount} cameras · ${groupDescription(dimension, selectedGroup.key, streetTypeDescriptions)}` : 'No cameras in this group'}</small>
  </div>
}

interface ComparisonTimeSelectProps {
  label: string
  value: number
  onChange: (value: number) => void
}

function ComparisonTimeSelect({ label, value, onChange }: ComparisonTimeSelectProps) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const formattedValue = `${String(value).padStart(2, '0')}:00`

  useEffect(() => {
    if (!open) return
    const closeOnOutsideClick = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', closeOnOutsideClick)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('mousedown', closeOnOutsideClick)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [open])

  return <div className="compare-select compare-select-time" ref={rootRef}>
    <span>{label}</span>
    <div className={`group-select time-select${open ? ' open' : ''}`}>
      <button type="button" className="group-select-trigger" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((current) => !current)}>
        <strong>{formattedValue}</strong><ChevronDown size={15} />
      </button>
      {open && <div className="group-select-menu time-select-menu" role="listbox" aria-label={`${label} hour`}>
        {hours.map((hour) => <button type="button" role="option" aria-selected={hour === value} className={hour === value ? 'selected' : ''} key={hour} onClick={() => { onChange(hour); setOpen(false) }}>{String(hour).padStart(2, '0')}:00</button>)}
      </div>}
    </div>
  </div>
}

function TrendSparkline({ values, vehicleClass }: { values: number[]; vehicleClass: VehicleClassKey }) {
  if (!values.length) return <div className="trend-empty">No observations</div>
  const minimum = Math.min(...values)
  const maximum = Math.max(...values)
  const range = maximum - minimum || 1
  const points = values.map((value, index) => {
    const x = values.length === 1 ? 50 : index / (values.length - 1) * 100
    const y = 25 - (value - minimum) / range * 19
    return `${x},${y}`
  }).join(' ')

  return (
    <svg className={`weekly-trend-line trend-${vehicleClass}`} viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">
      <line x1="0" y1="26" x2="100" y2="26" />
      <polyline points={points} />
    </svg>
  )
}

function VehicleMixDonut({ group }: { group: GroupMix }) {
  let offset = 0

  return (
    <div className="donut-widget-body">
      <div className="mix-donut" role="img" aria-label={`${group.key}: cars ${percent(group.carShare)}, motorcycles ${percent(group.motorcycleShare)}, buses ${percent(group.busShare)}, trucks or vans ${percent(group.truckShare)}`}>
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <circle className="donut-track" cx="60" cy="60" r="47" pathLength="100" />
          {mixClasses.map((item) => {
            const value = item.value(group) * 100
            const dashOffset = -offset
            offset += value
            return <circle key={item.key} className={`donut-segment donut-${item.key}`} cx="60" cy="60" r="47" pathLength="100" strokeDasharray={`${value} ${100 - value}`} strokeDashoffset={dashOffset}><title>{item.label} {value.toFixed(1)}%</title></circle>
          })}
        </svg>
        <div className="donut-center"><strong>{group.cameraCount}</strong><span>CAMERAS</span></div>
      </div>
      <div className="donut-mix-table">
        <div className="donut-table-heading"><span>CLASS</span><span>SHARE</span></div>
        {mixClasses.map((item) => <div className="donut-table-row" key={item.key}><span><i className={`mix-${item.key}`}></i>{item.label}</span><strong>{percent(item.value(group))}</strong></div>)}
      </div>
    </div>
  )
}

function scopeLabel(scope: string) {
  return scope === 'all' ? 'All cameras' : scope
}

export function ComparePage() {
  const { cameras, meta, streetTypes, loading: camerasLoading, error: camerasError } = useCameras({ withRain: false })
  const { selected: detectorSelected } = useDetectorValidation()
  const { hourly, rainEffects, loading: compareLoading, error: compareError } = useCompareData()
  const { findings } = useFindings()
  const [dimension, setDimension] = useState<GroupDimension>('roadClass')
  const [startHour, setStartHour] = useState(6)
  const [endHour, setEndHour] = useState(21)
  const [dayFilter, setDayFilter] = useState<DayFilter>('all')
  const [groupAKey, setGroupAKey] = useState('')
  const [groupBKey, setGroupBKey] = useState('')
  const [overviewClass, setOverviewClass] = useState<VehicleClassKey>('motorcycle')
  const [overviewSection, setOverviewSection] = useState<OverviewSection>('vehicle')
  const [selectedDate, setSelectedDate] = useState<string | null>(null)
  const dailyDetailRef = useRef<HTMLElement>(null)

  const groups = useMemo(() => aggregateMix(cameras, hourly, dimension, startHour, endHour, selectedDate ? 'all' : dayFilter, selectedDate), [cameras, hourly, dimension, startHour, endHour, dayFilter, selectedDate])
  const heatmap = useMemo(() => aggregateHeatmap(hourly), [hourly])
  const dailyShares = useMemo(() => aggregateDailyShares(hourly, startHour, endHour), [hourly, startHour, endHour])
  const dailyRainfall = useMemo(() => aggregateDailyRainfall(hourly, cameras, startHour, endHour), [hourly, cameras, startHour, endHour])
  const visibleHours = hours.filter((hour) => hour >= startHour && hour <= endHour)
  const visibleDates = [...new Set(hourly.map((row) => row.date))]
    .sort()
    .filter((date) => dayFilter === 'all' || (dayFilter === 'weekend') === isWeekend(date))
  const heatValues = visibleDates.flatMap((date) => visibleHours.map((hour) => heatmap.get(`${date}:${hour}`)?.[overviewClass]).filter((value): value is number => value != null))
  const heatMinimum = heatValues.length ? Math.min(...heatValues) : 0
  const heatMaximum = heatValues.length ? Math.max(...heatValues) : 1
  const minimumHeatmapCameras = Math.max(1, Math.ceil(cameras.length * .8))
  const rainfallMaximum = Math.max(1, ...visibleDates.map((date) => dailyRainfall.get(date)?.rainMm ?? 0))
  const rainShareMaximum = Math.max(.01, ...rainEffects.flatMap((row) => [row.motorcycleShareDry, row.motorcycleShareRain])) * 1.05
  const contributingCameras = groups.reduce((sum, group) => sum + group.cameraCount, 0)
  const usableHourlyRows = groups.reduce((sum, group) => sum + group.usableHourlyRows, 0)
  const loading = camerasLoading || compareLoading
  const error = camerasError ?? compareError
  const detectorInvalid = detectorSelected !== true
  const dayBand = findings?.bands.find((band) => band.band === 'day')
  const motorcycleRatio = oneInN(dayBand?.aiMotorcyclesPerFrame, dayBand?.humanMotorcyclesPerFrame)
  const filtersChanged = startHour !== 6 || endHour !== 21 || dayFilter !== 'all' || overviewSection !== 'vehicle' || overviewClass !== 'motorcycle' || selectedDate != null || dimension !== 'roadClass'
  const streetTypeDescriptions = new Map(streetTypes.map((streetType) => [streetType.streetType, streetType.description]))
  const groupA = groups.find((group) => group.key === groupAKey) ?? groups[0]
  const groupB = groups.find((group) => group.key === groupBKey) ?? groups[1] ?? groups[0]
  const groupAName = groupA ? groupDisplayName(dimension, groupA.key) : ''
  const groupBName = groupB ? groupDisplayName(dimension, groupB.key) : ''
  const groupBasis = dimension === 'roadClass'
    ? 'Groups use each camera’s mapped road type.'
    : dimension === 'landUse'
      ? 'Groups use the mapped land use around each camera.'
      : 'Circular: street types are built from the AI vehicle mix itself, so comparing their AI mix mostly restates how they were made.'

  useEffect(() => {
    if (!groups.length) {
      setGroupAKey('')
      setGroupBKey('')
      return
    }
    setGroupAKey((current) => groups.some((group) => group.key === current) ? current : groups[0].key)
    setGroupBKey((current) => groups.some((group) => group.key === current) ? current : (groups[1] ?? groups[0]).key)
  }, [groups])

  useEffect(() => {
    if (!selectedDate || overviewSection !== 'vehicle') return
    requestAnimationFrame(() => dailyDetailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }, [selectedDate, overviewSection])

  const resetFilters = () => {
    setDimension('roadClass')
    setStartHour(6)
    setEndHour(21)
    setDayFilter('all')
    setOverviewClass('motorcycle')
    setOverviewSection('vehicle')
    setSelectedDate(null)
  }

  return (
    <AppShell cameraCount={cameras.length} dataStart={meta?.dateStart} dataEnd={meta?.dateEnd} isMock={meta?.isMock}>
      <section className="compare-page">
        <PageHeader
          title="Compare"
          subtitle={overviewSection === 'vehicle' ? 'Exploratory · what the AI reports by hour, day and road type' : 'Exploratory · rain and the AI vehicle mix'}
          badges={<><DataStatusBadge status="exploratory" /><DataStatusBadge status="ai" validated={!detectorInvalid} /></>}
          headline={motorcycleRatio ? `Read every share here as AI output: in the human check the AI found about 1 in ${motorcycleRatio} motorcycles. Rain: association in this data week, not a causal effect.` : 'Read every share here as AI output. Rain: association in this data week, not a causal effect.'}
          dateStart={meta?.dateStart}
          dateEnd={meta?.dateEnd}
        />

        <AiOutputBanner visible={detectorInvalid} />

        <section className="compare-filters" aria-label="Comparison filters">
          <div className="overview-view-switch" aria-label="Overview section">
            <button type="button" className={overviewSection === 'vehicle' ? 'active' : ''} onClick={() => setOverviewSection('vehicle')}>Vehicle mix</button>
            <button type="button" className={overviewSection === 'rain' ? 'active rain-active' : ''} onClick={() => { setOverviewSection('rain'); setSelectedDate(null) }}><CloudRain size={15} /> Rainfall</button>
          </div>
          <ComparisonTimeSelect label="From" value={startHour} onChange={(value) => { setStartHour(value); if (value > endHour) setEndHour(value) }} />
          <ComparisonTimeSelect label="To" value={endHour} onChange={(value) => { setEndHour(value); if (value < startHour) setStartHour(value) }} />
          <div className={`compare-filter-group day-filter${overviewSection === 'rain' ? ' rain-day-filter' : ''}`}>
            <span>Days</span>
            <div className="segmented-control">{(['all', 'weekday', 'weekend'] as DayFilter[]).map((value) => <button type="button" key={value} className={dayFilter === value ? 'active' : ''} onClick={() => { setDayFilter(value); setSelectedDate(null) }}>{value === 'all' ? 'All' : value === 'weekday' ? 'Weekdays' : 'Weekend'}</button>)}</div>
          </div>
          {filtersChanged && <button type="button" className="reset-filters" onClick={resetFilters}><RotateCcw size={14} /> Reset</button>}
        </section>

        {loading ? <div className="compare-state">Loading comparison data…</div> : error ? <div className="compare-state error">{error}</div> : (
          <div className="compare-content">
            {selectedDate && overviewSection === 'vehicle' && <section ref={dailyDetailRef} className="mix-comparison-panel goodvision-widget">
              <header className="widget-chrome"><div><BarChart3 size={18} /><strong>Two camera groups</strong></div><span>AI VEHICLE MIX</span></header>
              <div className="daily-detail-controls">
                <div className="compare-filter-group dimension-filter">
                  <span>Compare cameras by</span>
                  <div className="segmented-control">
                    {availableGroupDimensions.map((value) => <button type="button" key={value} className={dimension === value ? 'active' : ''} onClick={() => setDimension(value)}>{groupLabels[value]}</button>)}
                  </div>
                </div>
                <button type="button" className="daily-back-button" onClick={() => setSelectedDate(null)}><ArrowLeft size={16} /> Hide detail</button>
              </div>
              <div className="widget-context-heading">
                <div><span>{dateLabel(selectedDate)} · {String(startHour).padStart(2, '0')}:00–{String(endHour).padStart(2, '0')}:00</span><h2>Compare two camera groups</h2><small>{contributingCameras} cameras · {usableHourlyRows.toLocaleString()} usable camera-hours</small><details className="ux-details group-notes"><summary>Group details</summary><p>{groupBasis}</p></details></div>
              </div>
              <MetricClaim className="compare-claim" />

              {groups.length && groupA && groupB ? <>
                <div className="comparison-selectors">
                  <ComparisonGroupSelect label="GROUP A" value={groupA.key} groups={groups} dimension={dimension} streetTypeDescriptions={streetTypeDescriptions} onChange={(next) => { if (next === groupB.key) setGroupBKey(groupA.key); setGroupAKey(next) }} />
                  <span className="selector-vs">VS</span>
                  <ComparisonGroupSelect label="GROUP B" value={groupB.key} groups={groups} dimension={dimension} streetTypeDescriptions={streetTypeDescriptions} onChange={(next) => { if (next === groupA.key) setGroupAKey(groupB.key); setGroupBKey(next) }} />
                </div>

                <div className="goodvision-comparison-board">
                  <article className="comparison-donut-side side-a">
                    <header><div><strong title={groupDescription(dimension, groupA.key, streetTypeDescriptions)}>{groupAName}</strong><small>{groupA.cameraCount} cameras · {groupA.usableHourlyRows.toLocaleString()} usable camera-hours</small></div></header>
                    <VehicleMixDonut group={groupA} />
                  </article>
                  <div className="comparison-divider"><span>VS</span></div>
                  <article className="comparison-donut-side side-b">
                    <header><div><strong title={groupDescription(dimension, groupB.key, streetTypeDescriptions)}>{groupBName}</strong><small>{groupB.cameraCount} cameras · {groupB.usableHourlyRows.toLocaleString()} usable camera-hours</small></div></header>
                    <VehicleMixDonut group={groupB} />
                  </article>
                </div>

                <div className="mix-difference-panel">
                  <header><div><span>CLASS DIFFERENCE</span><strong>{groupBName} − {groupAName} · percentage points</strong></div><small>Positive means the share is higher in {groupBName}</small></header>
                  <div>{mixClasses.map((item) => { const difference = (item.value(groupB) - item.value(groupA)) * 100; return <div className="difference-cell" key={item.key}><span><i className={`mix-${item.key}`}></i>{item.label}</span><strong className={difference > 0 ? 'positive' : difference < 0 ? 'negative' : ''}>{difference > 0 ? '+' : ''}{difference.toFixed(1)} pp</strong></div> })}</div>
                </div>
              </> : <div className="compare-empty"><Info size={20} /><strong>No usable observations</strong><span>Try a wider hour range or a different day selection.</span></div>}
            </section>}

            {overviewSection === 'vehicle' && <section className="weekly-overview-panel goodvision-widget">
              <header className="widget-chrome"><div><CalendarDays size={18} /><strong>Weekly overview</strong></div><span>{vehicleClassLabels[overviewClass].toUpperCase()} SHARE</span></header>
              <div className="widget-context-heading weekly-context-heading">
                <div><span>CLICK A DAY TO COMPARE GROUPS</span><h2>Weekly pattern</h2></div>
              </div>
              <MetricClaim className="compare-claim" />

              <div className="compare-filter-group overview-class-filter weekly-class-filter">
                <span>Colour by visible share</span>
                <div className="segmented-control">
                  {(Object.keys(vehicleClassLabels) as VehicleClassKey[]).map((value) => <button type="button" key={value} className={overviewClass === value ? 'active' : ''} onClick={() => setOverviewClass(value)}>{vehicleClassLabels[value]}</button>)}
                </div>
              </div>

              <div className="weekly-overview-board">
                <div className="weekly-heatmap-wrap">
                  <div className="weekly-heatmap-scroll">
                    <div className="weekly-heatmap-header" style={{ gridTemplateColumns: `118px repeat(${visibleHours.length}, minmax(34px, 1fr))` }}>
                      <span>DAY</span>{visibleHours.map((hour) => <span key={hour}>{String(hour).padStart(2, '0')}</span>)}
                    </div>
                    <div className="weekly-heatmap-rows">
                      {visibleDates.map((date) => <div className="weekly-heatmap-row" key={date} style={{ gridTemplateColumns: `118px repeat(${visibleHours.length}, minmax(34px, 1fr))` }}>
                        <button type="button" className="weekly-day-button" onClick={() => setSelectedDate(date)}><strong>{dateLabel(date).split(' ')[0]}</strong><span>{dateLabel(date).split(' ').slice(1).join(' ')}</span></button>
                        {visibleHours.map((hour) => {
                          const cell = heatmap.get(`${date}:${hour}`)
                          const value = cell?.[overviewClass]
                          const intensity = value == null ? 0 : .2 + (value - heatMinimum) / (heatMaximum - heatMinimum || 1) * .8
                          const label = value == null ? `${dateLabel(date)} ${hour}:00 · no usable observations` : `${dateLabel(date)} ${hour}:00 · ${vehicleClassLabels[overviewClass]} ${percent(value)} · ${cell?.cameras ?? 0} cameras`
                          const lowSample = Boolean(cell && cell.cameras < minimumHeatmapCameras)
                          return <button type="button" className={`weekly-heat-cell ${value == null ? 'empty' : ''}${lowSample ? ' low-sample' : ''}`} key={hour} disabled={value == null} style={value == null ? undefined : { backgroundColor: `rgba(132, 220, 52, ${intensity})` }} title={`${label}${lowSample ? ` · dimmed below ${minimumHeatmapCameras}-camera display threshold` : ''}`} aria-label={label} onClick={() => setSelectedDate(date)}>{value == null ? '—' : <span>{Math.round(value * 100)}</span>}</button>
                        })}
                      </div>)}
                    </div>
                  </div>
                  <div className="weekly-heatmap-footer"><span>Lower {vehicleClassLabels[overviewClass].toLocaleLowerCase()} share</span><div><i></i><i></i><i></i><i></i></div><span>Higher share</span><b>Dimmed below {minimumHeatmapCameras} cameras · click a day</b></div>
                </div>

                <aside className="weekly-trends">
                  {(Object.keys(vehicleClassLabels) as VehicleClassKey[]).map((vehicleClass) => {
                    const values = visibleDates.map((date) => dailyShares.get(date)?.[vehicleClass]).filter((value): value is number => value != null)
                    const average = values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null
                    return <article key={vehicleClass}>
                      <header><strong>{vehicleClassLabels[vehicleClass]}</strong><span>{average == null ? '—' : percent(average)} weekly mean</span></header>
                      <TrendSparkline values={values} vehicleClass={vehicleClass} />
                    </article>
                  })}
                </aside>
              </div>
            </section>}

            {overviewSection === 'rain' && <section className="rainfall-overview-panel goodvision-widget">
              <header className="widget-chrome"><div><CloudRain size={18} /><strong>Observed rainfall</strong></div><span>MM BY DAY</span></header>
              <div className="rainfall-widget-heading">
                <div><span>{String(startHour).padStart(2, '0')}:00–{String(endHour).padStart(2, '0')}:00</span><h2>Daily rainfall</h2></div>
                <div className="rainfall-legend"><i></i><span>Rainfall (mm)</span></div>
              </div>
              {visibleDates.some((date) => dailyRainfall.has(date)) ? <div className="rainfall-bars" style={{ gridTemplateColumns: `repeat(${visibleDates.length}, minmax(72px, 1fr))` }}>
                {visibleDates.map((date) => {
                  const rainfall = dailyRainfall.get(date)
                  const label = rainfall ? `${dateLabel(date)} · ${rainfall.rainMm.toFixed(1)} mm mean accumulated rainfall · ${rainfall.rainyHours} rainy hours · ${rainfall.stations} represented gauges` : `${dateLabel(date)} · no gauge data`
                  return <article key={date} title={label} aria-label={label}>
                    <strong>{rainfall ? <>{rainfall.rainMm.toFixed(1)}<small> mm</small></> : '—'}</strong>
                    <div className={`rainfall-bar-track${rainfall ? '' : ' missing'}`}>{rainfall && <i style={{ height: `${rainfall.rainMm ? Math.max(4, rainfall.rainMm / rainfallMaximum * 100) : 2}%` }}></i>}</div>
                    <b>{dateLabel(date).split(' ')[0]}</b>
                    <span>{rainfall ? `${rainfall.rainyHours} rainy h` : 'No gauge data'}</span>
                  </article>
                })}
              </div> : <div className="compare-empty"><CloudRain size={20} /><strong>No rainfall observations</strong><span>No hourly gauge values are available for the selected range.</span></div>}
            </section>}

            {overviewSection === 'rain' && <aside className="rain-comparison-panel">
              <header className="widget-chrome"><div><CloudRain size={18} /><strong>Rain comparison</strong></div><span>RAIN VS DRY</span></header>
              <div className="widget-context-heading rain-comparison-context compact-heading"><div><span>RAIN VS DRY</span><h2>Visible motorcycle share</h2><p>Association in this data week, not a causal effect.</p></div><div className="weather-symbol"><CloudRain size={20} /></div></div>
              <MetricClaim className="compare-claim" />
              {rainEffects.length ? <div className="rain-effect-list">
                <div className="rain-effect-table-header" aria-hidden="true"><span>Camera group</span><span>Visible motorcycle share</span><span>Rain − dry</span></div>
                {rainEffects.map((row) => (
                  <article className="rain-effect-row" key={row.scope}>
                    <div className="rain-effect-title"><strong>{scopeLabel(row.scope)}</strong><span>{row.nCameras} cameras</span></div>
                    <div className="rain-share-bars" aria-label={`${scopeLabel(row.scope)}: dry ${percent(row.motorcycleShareDry)}, rain ${percent(row.motorcycleShareRain)}`}>
                      <div><span><i className="weather-dot dry"></i>Dry</span><i><b style={{ width: `${Math.min(100, row.motorcycleShareDry / rainShareMaximum * 100)}%` }}></b></i><strong>{percent(row.motorcycleShareDry)}</strong></div>
                      <div><span><i className="weather-dot rain"></i>Rain</span><i><b style={{ width: `${Math.min(100, row.motorcycleShareRain / rainShareMaximum * 100)}%` }}></b></i><strong>{percent(row.motorcycleShareRain)}</strong></div>
                    </div>
                    <div className="rain-change-summary"><b className={row.differencePercentagePoints < 0 ? 'negative' : 'positive'}>{row.differencePercentagePoints > 0 ? '+' : ''}{row.differencePercentagePoints.toFixed(2)} pp</b><span>95% range {row.confidenceIntervalLow.toFixed(2)} to {row.confidenceIntervalHigh.toFixed(2)} pp</span></div>
                  </article>
                ))}
              </div> : <div className="compare-empty compact"><CloudRain size={20} /><strong>Rain analysis pending</strong><span>No rain comparison was exported for this data.</span></div>}
            </aside>}
          </div>
        )}
      </section>
    </AppShell>
  )
}

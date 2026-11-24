// One quiet line beside the photo: rain at the nearest BMA gauge in the photo's hour. Context only, not AI output.
import { CloudRain } from 'lucide-react'
import type { Camera } from '../data/cameras'
import { rainKey, useRainHourly } from '../data/rainHourly'
import { RAIN_GAUGE_NOTE, RAIN_MIN_MM, gaugeDistanceText } from '../lib/wording'
import { InfoTip } from './hub'

export function RainLine({ camera, date, hour }: { camera: Camera; date: string; hour: number | null }) {
  const rain = useRainHourly()
  if (hour == null || rain.status === 'absent') return null
  const loading = rain.status === 'loading'
  const mm = rain.data ? rain.data.get(rainKey(camera.cameraId, date, hour)) ?? null : null
  const text = loading ? '…'
    : mm == null ? 'Rain at the nearest gauge: not available'
    : mm >= RAIN_MIN_MM ? `Rain at the nearest gauge: ${mm.toFixed(1)} mm in this hour`
    : 'No rain at the nearest gauge in this hour'
  const distance = gaugeDistanceText(camera.rainStationDistM)
  const gauge = camera.nearestRainStation
  return (
    <p className="snap-rain" aria-live="polite">
      <CloudRain size={14} aria-hidden="true" />
      <span>{text}{!loading && distance ? <span className="snap-rain-dist"> · gauge {distance} away</span> : null}</span>
      <InfoTip label="About this rain reading" text={<>{gauge ? <>Gauge: {gauge}. </> : null}{RAIN_GAUGE_NOTE}</>} />
    </p>
  )
}

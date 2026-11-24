// One quiet line beside the photo: rain at the nearest BMA gauge in the photo's hour. Context only, not AI output.
import { CloudRain } from 'lucide-react'
import type { Camera } from '../data/cameras'
import { rainKey, useRainHourly } from '../data/rainHourly'
import { RAIN_DEFINITION, RAIN_GAUGE_NOTE, RAIN_LINE, RAIN_MIN_MM, gaugeDistanceText } from '../lib/wording'
import { InfoTip } from './hub'

export function RainLine({ camera, date, hour }: { camera: Camera; date: string; hour: number | null }) {
  const rain = useRainHourly()
  if (hour == null || rain.status === 'absent') return null
  const loading = rain.status === 'loading'
  const mm = rain.data ? rain.data.get(rainKey(camera.cameraId, date, hour)) ?? null : null
  const text = loading ? RAIN_LINE.loading
    : mm == null ? RAIN_LINE.missing
    : mm >= RAIN_MIN_MM ? RAIN_LINE.rain(mm)
    : RAIN_LINE.dry
  const distance = gaugeDistanceText(camera.rainStationDistM)
  const gauge = camera.nearestRainStation
  return (
    <p className="snap-rain">
      <CloudRain size={14} aria-hidden="true" />
      <span className="snap-rain-body">
        <span className="snap-rain-text">{text}<InfoTip label={RAIN_LINE.tipLabel} text={<>{gauge ? <>Gauge: {gauge}. </> : null}{RAIN_GAUGE_NOTE} {RAIN_DEFINITION}</>} /></span>
        {!loading && distance ? <span className="snap-rain-dist">{RAIN_LINE.distance(distance)}</span> : null}
      </span>
    </p>
  )
}

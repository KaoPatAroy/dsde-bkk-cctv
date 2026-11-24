import { REASON_COLORS, REASON_LABELS } from '../lib/wording'
import { PhotoIssues } from './CameraIssues'
import { useState, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ImageOff } from 'lucide-react'
import type { CameraFrame } from '../data/exploratory'
import { categoryOf, HOURS, SLOTS_PER_HOUR, type DayQuality, type SlotCategory } from '../data/quality'
import { CATEGORY_SHORT } from './quality'
import { dataUrl } from '../data/client'
import { dayText, hourText } from '../lib/format'
import { AiTag, DetectorNote } from './ui'

function aiCountText(frame: CameraFrame) {
  if (frame.aiVehicles == null) return 'AI count: Not available'
  return `AI: ${frame.aiVehicles} vehicle${frame.aiVehicles === 1 ? '' : 's'} · ${frame.aiMotorcycles == null ? 'motorcycles: Not available' : `${frame.aiMotorcycles} motorcycle${frame.aiMotorcycles === 1 ? '' : 's'}`}`
}

/** Hourly photos for one day (rows of camera_frames_week.json for that date), with the detector's boxes drawn. */
/** Why an hour has no photo: the most common lost status among its slots (from frame_quality). */
export function hourLostNotes(day: DayQuality | undefined): Record<number, string> {
  const notes: Record<number, string> = {}
  if (!day) return notes
  HOURS.forEach((hour, hourIndex) => {
    const slots = day.slots.slice(hourIndex * SLOTS_PER_HOUR, (hourIndex + 1) * SLOTS_PER_HOUR).filter((slot) => slot != null)
    if (!slots.length || slots.some((slot) => slot!.status === 'ok')) return
    const counts = new Map<string, number>()
    slots.forEach((slot) => { const category = categoryOf(slot!.status); counts.set(category, (counts.get(category) ?? 0) + 1) })
    const top = [...counts].sort((a, b) => b[1] - a[1])[0][0] as SlotCategory
    notes[hour] = CATEGORY_SHORT[top] ?? top
  })
  return notes
}

export function PhotoStrip({ frames, initialHour, hourNotes = {}, hourIssues = {}, clockIssue = false, rain }: { frames: CameraFrame[]; initialHour?: number; hourNotes?: Record<number, string>; hourIssues?: Record<number, string[]>; clockIssue?: boolean; rain?: (hour: number) => ReactNode }) {
  const firstWithPhoto = frames.find((frame) => frame.path)?.hour ?? frames[0]?.hour
  const [hour, setHour] = useState<number | undefined>(initialHour ?? (frames.some((frame) => frame.hour === 12 && frame.path) ? 12 : firstWithPhoto))
  const selected = frames.find((frame) => frame.hour === hour) ?? frames[0]
  if (!selected) return null

  return (
    <div className="photo-strip">
      <div className="photo-main">
        <AnimatePresence mode="wait" initial={false}>
          <motion.figure key={selected.hour} className="photo-figure" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
            {selected.path ? (
              <img src={dataUrl(`data/${selected.path}`)} alt={`Camera ${selected.cameraId} at ${hourText(selected.hour)} on ${dayText(selected.date)}, with AI boxes drawn`} width={352} height={288} />
            ) : (
              <div className="photo-missing"><ImageOff size={28} aria-hidden="true" /><span>{hourNotes[selected.hour] ? `No usable photo this hour: ${hourNotes[selected.hour]}. ` : 'No usable photo this hour. '}Not available, not zero vehicles.</span></div>
            )}
            <figcaption>
              <span className="num">{selected.ts ? `${dayText(selected.date)} ${selected.ts.slice(11, 16)} (file-name time)` : `${dayText(selected.date)} ${hourText(selected.hour)}`}</span>
              {selected.path ? <span>{aiCountText(selected)} <AiTag compact /></span> : null}
            </figcaption>
          </motion.figure>
        </AnimatePresence>
        {rain ? rain(selected.hour) : null}
      </div>
      <div>
      <PhotoIssues codes={[...(hourIssues[selected.hour] ?? []), ...(clockIssue && selected.path ? ['clock_setting'] : [])]} lead="Camera issues this hour" />
      <p className="thumbs-caption">Number under each photo: motorcycles the AI found <AiTag compact /></p>
      <div className="photo-thumbs" role="group" aria-label="Choose an hour">
        {frames.map((frame) => (
          <button
            key={frame.hour}
            type="button"
            aria-pressed={frame.hour === selected.hour}
            className={`photo-thumb${frame.hour === selected.hour ? ' is-selected' : ''}${frame.path ? '' : ' is-missing'}`}
            onClick={() => setHour(frame.hour)}
            title={(frame.path ? `${hourText(frame.hour)} · ${aiCountText(frame)}` : `${hourText(frame.hour)} · no usable photo${hourNotes[frame.hour] ? ` (${hourNotes[frame.hour]})` : ''}`) + (hourIssues[frame.hour]?.length ? ` · issues: ${hourIssues[frame.hour].map((code) => REASON_LABELS[code] ?? code).join(', ')}` : '')}
          >
            {frame.path ? <img src={dataUrl(`data/${frame.path}`)} alt="" width={88} height={72} /> : <span className="thumb-missing"><ImageOff size={14} aria-hidden="true" /></span>}
            <span className="thumb-hour num">{String(frame.hour).padStart(2, '0')}</span>
            {hourIssues[frame.hour]?.length ? <span className="issue-dots thumb-dots" aria-hidden="true">{hourIssues[frame.hour].map((code) => <i key={code} style={{ background: REASON_COLORS[code] }} />)}</span> : null}
            {frame.path ? <span className="thumb-count num">{frame.aiMotorcycles != null ? `${frame.aiMotorcycles} moto` : '—'}</span> : <span className="thumb-reason">{hourNotes[frame.hour] ?? 'no photo'}</span>}
          </button>
        ))}
      </div>
      <DetectorNote kind="dashboard" />
      </div>
    </div>
  )
}

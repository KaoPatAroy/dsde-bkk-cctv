import { useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ImageOff } from 'lucide-react'
import type { CameraFrame } from '../data/exploratory'
import { dataUrl } from '../data/client'
import { dayText, hourText } from '../lib/format'
import { AiTag, DetectorNote } from './ui'

function aiCountText(frame: CameraFrame) {
  if (frame.aiVehicles == null) return 'AI count: Not available'
  return `AI: ${frame.aiVehicles} vehicle${frame.aiVehicles === 1 ? '' : 's'} · ${frame.aiMotorcycles == null ? 'motorcycles: Not available' : `${frame.aiMotorcycles} motorcycle${frame.aiMotorcycles === 1 ? '' : 's'}`}`
}

/** Hourly photos for one day (rows of camera_frames_week.json for that date), with the detector's boxes drawn. */
export function PhotoStrip({ frames, initialHour }: { frames: CameraFrame[]; initialHour?: number }) {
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
              <div className="photo-missing"><ImageOff size={28} aria-hidden="true" /><span>No usable photo this hour. Not available, not zero vehicles.</span></div>
            )}
            <figcaption>
              <span className="num">{selected.ts ? `${dayText(selected.date)} ${selected.ts.slice(11, 16)} (file-name time)` : `${dayText(selected.date)} ${hourText(selected.hour)}`}</span>
              {selected.path ? <span>{aiCountText(selected)} <AiTag compact /></span> : null}
            </figcaption>
          </motion.figure>
        </AnimatePresence>
      </div>
      <div>
      <p className="thumbs-caption">Number under each photo: motorcycles the AI found <AiTag compact /></p>
      <div className="photo-thumbs" role="group" aria-label="Choose an hour">
        {frames.map((frame) => (
          <button
            key={frame.hour}
            type="button"
            aria-pressed={frame.hour === selected.hour}
            className={`photo-thumb${frame.hour === selected.hour ? ' is-selected' : ''}${frame.path ? '' : ' is-missing'}`}
            onClick={() => setHour(frame.hour)}
            title={frame.path ? `${hourText(frame.hour)} · ${aiCountText(frame)}` : `${hourText(frame.hour)} · no usable photo`}
          >
            {frame.path ? <img src={dataUrl(`data/${frame.path}`)} alt="" width={88} height={72} /> : <span className="thumb-missing"><ImageOff size={14} aria-hidden="true" /></span>}
            <span className="thumb-hour num">{String(frame.hour).padStart(2, '0')}</span>
            <span className="thumb-count num">{frame.path && frame.aiMotorcycles != null ? `${frame.aiMotorcycles} moto` : '—'}</span>
          </button>
        ))}
      </div>
      <DetectorNote kind="dashboard" />
      </div>
    </div>
  )
}

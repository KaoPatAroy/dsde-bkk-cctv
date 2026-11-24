import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { FoldNotes } from './hub'
import { AlertTriangle, ChevronLeft, ChevronRight, ImageOff, Pause, Play } from 'lucide-react'
import type { DayQuality } from '../data/quality'
import { categoryOf } from '../data/quality'
import type { BoxClass, SnapDay, SnapSlot } from '../data/snapshots'
import { dataUrl } from '../data/client'
import { dayText } from '../lib/format'
import { CATEGORY_LABELS } from './quality'
import { AiTag, DetectorNote } from './ui'
import { PhotoIssues } from './CameraIssues'
import { BoxKey, FullBar, FullscreenButton, usePhotoFullscreen } from './PhotoFull'
import { cameraLabel } from '../routes'
import { PHOTO_FULL } from '../lib/wording'

/**
 * Box colours use the shared vehicle-class tokens (the same colour per class as the exploratory bars), so a car
 * box is never the accent blue and no class box is red. (The hourly photos' baked-in boxes come from the
 * pipeline's own palette.)
 */
export const BOX_COLORS: Record<BoxClass, string> = {
  car: 'var(--class-car)',
  motorcycle: 'var(--class-moto)',
  bus: 'var(--class-bus)',
  truck: 'var(--class-truck)',
  person: '#111827',
}
const BOX_LABELS: Record<BoxClass, string> = { car: 'Car', motorcycle: 'Motorcycle', bus: 'Bus', truck: 'Truck', person: 'Person' }

/** Why a slot's photo is (or is not) usable, in plain words. */
const STATUS_NOTES: Record<string, string> = {
  ok: 'Usable photo. Boxes are what the AI found (not checked by people).',
  missing: 'No photo was saved for this slot. Not available, not zero vehicles.',
  blank: 'Blank image (one flat colour): no road visible, so the AI does not count it.',
  frozen: 'Frozen: the same picture as the slot before, so it is not a new look at the road.',
  corrupt: 'Corrupt image (broken or cut-off file): not used for counting.',
  blur: 'Too blurred to count: not used for counting.',
}

const PLAY_MS = 450

function slotAt(day: DayQuality, snap: SnapDay, index: number | null): SnapSlot | null {
  if (index == null) return null
  const slot = day.slots[index]
  return slot ? snap.byTs.get(slot.ts) ?? null : null
}

/** The next / previous strip position that has a planned slot (or null at the ends). */
export function stepSlot(day: DayQuality, from: number, step: 1 | -1): number | null {
  for (let index = from + step; index >= 0 && index < day.slots.length; index += step) {
    if (day.slots[index]) return index
  }
  return null
}

function aiText(slot: SnapSlot) {
  if (slot.aiVehicles == null) return null
  return `AI: ${slot.aiVehicles} vehicle${slot.aiVehicles === 1 ? '' : 's'} (${slot.aiMotorcycles ?? 0} motorcycle${slot.aiMotorcycles === 1 ? '' : 's'})`
}

/**
 * Every snapshot of one camera-day: the photo of the slot picked in the 10-minute strip (a frame of the
 * day's video), the AI's boxes drawn over usable photos, previous / next, and play through the day.
 */
export function SnapshotViewer({ day, snap, selected, onSelect, clockNote, issues = [], extra, rain, cameraId }: { cameraId?: string; day: DayQuality; snap: SnapDay; selected: number | null; onSelect: (index: number) => void; clockNote?: string; issues?: string[]; extra?: ReactNode; rain?: ReactNode }) {
  const video = useRef<HTMLVideoElement>(null)
  const [ready, setReady] = useState(false)
  const [shownFrame, setShownFrame] = useState<number | null>(null)
  const [showBoxes, setShowBoxes] = useState(true)
  const [playing, setPlaying] = useState(false)
  const slot = slotAt(day, snap, selected)
  const frame = slot?.frame ?? null
  // Full screen: the same photo box (and the same <video>) grows to fill the window, so nothing reloads or loses its place.
  const photoRoot = useRef<HTMLDivElement>(null)
  const full = usePhotoFullscreen(photoRoot, (event) => {
    if (event.key !== ' ' || event.shiftKey) return
    if ((event.target as HTMLElement | null)?.closest?.('button, input, a, select, textarea')) return
    event.preventDefault()
    setPlaying((value) => !value)
  })

  // Seek the paused video to the slot's frame (the middle of its second, so the decoder lands on it).
  useEffect(() => {
    const element = video.current
    if (!element || !ready || frame == null) return
    const target = (frame + 0.5) / snap.fps
    if (Math.abs(element.currentTime - target) < 0.01) { setShownFrame(frame); return }
    const onSeeked = () => setShownFrame(frame)
    element.addEventListener('seeked', onSeeked, { once: true })
    element.currentTime = target
    return () => element.removeEventListener('seeked', onSeeked)
  }, [frame, ready, snap.fps])

  // Play = step through the planned slots, one every PLAY_MS; stops at the last slot.
  useEffect(() => {
    if (!playing || selected == null) return
    const timer = window.setTimeout(() => {
      const next = stepSlot(day, selected, 1)
      if (next == null) setPlaying(false)
      else onSelect(next)
    }, PLAY_MS)
    return () => window.clearTimeout(timer)
  }, [playing, selected, day, onSelect])

  const previous = selected != null ? stepSlot(day, selected, -1) : null
  const next = selected != null ? stepSlot(day, selected, 1) : null
  // Left / Right step the photos from anywhere on the page, unless typing, another control already handled
  // the key, or a map dialog is open.
  const stepKeys = useRef({ previous, next, onSelect })
  stepKeys.current = { previous, next, onSelect }
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
      if (document.body.classList.contains('has-map-expanded')) return
      const target = event.target as HTMLElement | null
      if (target?.closest('input, textarea, select, [contenteditable], [role="listbox"], [role="slider"], .map-frame')) return
      const { previous: before, next: after, onSelect: select } = stepKeys.current
      const to = event.key === 'ArrowLeft' ? before : after
      if (to == null) return
      event.preventDefault()
      setPlaying(false)
      select(to)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const category = slot ? categoryOf(slot.status) : null
  const onFrame = frame != null && shownFrame === frame
  const time = slot ? slot.ts.slice(11, 16) : null
  const position = slot ? snap.slots.indexOf(slot) + 1 : 0
  const unusable = Boolean(slot && category && category !== 'ok')
  const noPhoto = Boolean(slot && frame == null)
  // Red only for a real fault (corrupt or blurred file); blank, frozen and missing slots keep the strip's neutral look.
  const fault = unusable && category === 'other' && !noPhoto
  const reserveAlert = day.counts.ok < day.planned
  const statusLabel = slot && category ? (slot.status === 'missing' ? CATEGORY_LABELS.missing : CATEGORY_LABELS[category]) : ''

  return (
    <div className={`snap-viewer${extra ? ' has-extra' : ''}`} onKeyDown={(event) => {
      if (event.key === 'ArrowLeft' && previous != null) { event.preventDefault(); setPlaying(false); onSelect(previous) }
      if (event.key === 'ArrowRight' && next != null) { event.preventDefault(); setPlaying(false); onSelect(next) }
    }}>
      <div ref={photoRoot} className={`snap-photo${full.open ? ' is-full' : ''}${unusable ? (fault ? ' is-unusable' : ' is-nophoto') : ''}${reserveAlert ? ' reserve-alert' : ''}`}
        {...(full.open ? { role: 'dialog', 'aria-modal': true, tabIndex: -1, 'aria-label': PHOTO_FULL.dialogLabel(`${cameraId ? `${cameraLabel(cameraId)}, ` : ''}${dayText(snap.slots[0]?.ts.slice(0, 10) ?? '')} ${time ?? ''}`.trim()) } : {})}>
      {unusable ? (
        <div className={`snap-alert-bar${fault ? '' : ' is-nophoto'}`} role="status">
          {noPhoto ? <ImageOff size={15} aria-hidden="true" /> : <AlertTriangle size={15} aria-hidden="true" />}
          <span><strong>{noPhoto ? 'No photo' : 'Not usable'}</strong> · {statusLabel}</span>
        </div>
      ) : null}
      <div className="snap-stage">
      <figure className={`snap-figure${full.open ? '' : ' is-zoomable'}`} onClick={full.open ? undefined : full.openFull} style={{ aspectRatio: `${snap.width} / ${snap.height}`, '--ar': snap.width / snap.height } as CSSProperties}>
        <video
          ref={video}
          src={dataUrl(`data/${snap.video}`)}
          muted
          playsInline
          preload="auto"
          onLoadedData={() => setReady(true)}
          aria-label={slot && frame != null ? `Camera photo, ${dayText(snap.slots[0]?.ts.slice(0, 10) ?? '')} ${time} (file-name time)` : 'Camera photo'}
          aria-describedby="day-slot-description"
          className={frame == null ? 'is-hidden' : ''}
        />
        {showBoxes && onFrame && slot?.boxes?.length ? (
          <svg className="snap-boxes" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">
            {slot.boxes.map((box, index) => (
              <rect key={index} x={box.x1 * 1000} y={box.y1 * 1000} width={(box.x2 - box.x1) * 1000} height={(box.y2 - box.y1) * 1000}
                style={{ stroke: BOX_COLORS[box.cls] }} strokeWidth={box.cls === 'person' ? 1.4 : 2} strokeDasharray={box.cls === 'person' ? '4 3' : undefined} vectorEffect="non-scaling-stroke" fill="none" />
            ))}
          </svg>
        ) : null}
        {slot && frame == null ? (
          <div className="snap-missing"><ImageOff size={28} aria-hidden="true" /><span>{STATUS_NOTES[slot.status] ?? STATUS_NOTES.missing}</span></div>
        ) : null}
        {frame != null && !ready ? <div className="snap-loading">Loading the day's photos…</div> : null}
        {full.open ? null : <FullscreenButton buttonRef={full.buttonRef} onOpen={full.openFull} />}
      </figure>
      </div>
      {full.open ? (
        <FullBar
          onClose={() => full.closeFull()}
          legend={showBoxes && slot?.status === 'ok' && frame != null && onFrame && slot.boxes?.length ? <BoxKey items={(Object.keys(BOX_COLORS) as BoxClass[]).map((cls) => ({ label: BOX_LABELS[cls], color: BOX_COLORS[cls] }))} /> : null}
          facts={(
            <>
              <span className="photo-full-fact"><strong>{cameraId ? cameraLabel(cameraId) : 'Camera'}</strong> · {dayText(snap.slots[0]?.ts.slice(0, 10) ?? '')}</span>
              <span className="photo-full-fact num"><strong>{time ?? '—'}</strong></span>
              {slot ? <span className="photo-full-fact">{noPhoto ? PHOTO_FULL.noPhoto : statusLabel}</span> : null}
              {slot && frame != null && aiText(slot) ? <span className="photo-full-fact">{aiText(slot)} <AiTag compact /></span> : null}
              {rain}
            </>
          )}
        >
          <button type="button" className="photo-full-ctl" disabled={previous == null} onClick={() => { setPlaying(false); if (previous != null) onSelect(previous) }} aria-label="Prev: previous slot"><ChevronLeft size={16} aria-hidden="true" />{PHOTO_FULL.prev}</button>
          <button type="button" className="photo-full-ctl" aria-pressed={playing} disabled={selected == null || (next == null && !playing)} onClick={() => setPlaying((value) => !value)}>
            {playing ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}{playing ? PHOTO_FULL.pause : PHOTO_FULL.play}
          </button>
          <button type="button" className="photo-full-ctl" disabled={next == null} onClick={() => { setPlaying(false); if (next != null) onSelect(next) }} aria-label="Next: next slot">{PHOTO_FULL.next}<ChevronRight size={16} aria-hidden="true" /></button>
          <label className="photo-full-ctl photo-full-toggle">
            <input type="checkbox" checked={showBoxes && Boolean(slot) && slot?.status === 'ok' && frame != null} disabled={!slot || slot.status !== 'ok' || frame == null} onChange={(event) => setShowBoxes(event.target.checked)} />
            <span>{PHOTO_FULL.boxes}</span>
          </label>
        </FullBar>
      ) : null}
      </div>

      <div className="snap-side">
        <div className="snap-time">
          <span className="snap-clock num">{time ?? '—'}</span>
          <span className="muted">{slot ? `file-name time · slot ${position} of ${snap.slots.length}` : 'Pick a block in the strip above'}</span>
        </div>
        <PhotoIssues codes={slot ? issues : []} />
        {unusable && slot ? (
          <div className={`snap-alert${fault ? '' : ' is-neutral'}`} aria-live="polite">
            <AlertTriangle size={16} aria-hidden="true" />
            <div>
              <strong>Not used for counting</strong>
              <p>{STATUS_NOTES[slot.status] ?? ''}</p>
            </div>
          </div>
        ) : (
          <p className="snap-note" aria-live="polite">{slot ? STATUS_NOTES[slot.status] ?? '' : ''}</p>
        )}
        {slot && aiText(slot) ? <p className="snap-ai">{aiText(slot)} <AiTag compact /></p> : null}
        {clockNote && frame != null ? <p className="snap-clock-note"><strong>The time printed on the photo can differ:</strong> {clockNote}</p> : null}
        {/* Hour context after the photo's own readout (status, AI count, clock). */}
        {rain}

        <div className="snap-controls" role="group" aria-label="Move between slots">
          <button type="button" className="button-ghost" disabled={previous == null} title={previous == null ? 'First photo of the day' : 'Previous photo (Left arrow)'} onClick={() => { setPlaying(false); if (previous != null) onSelect(previous) }} aria-label="Prev: previous slot"><ChevronLeft size={16} aria-hidden="true" />Prev</button>
          <button type="button" className="button-ghost snap-play" aria-pressed={playing} disabled={selected == null || (next == null && !playing)} onClick={() => setPlaying((value) => !value)}>
            {playing ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}{playing ? 'Pause' : 'Play the day'}
          </button>
          <button type="button" className="button-ghost" disabled={next == null} title={next == null ? 'Last photo of the day' : 'Next photo (Right arrow)'} onClick={() => { setPlaying(false); if (next != null) onSelect(next) }} aria-label="Next: next slot">Next<ChevronRight size={16} aria-hidden="true" /></button>
        </div>

        <label className="snap-toggle">
          <input type="checkbox" checked={showBoxes && Boolean(slot) && slot?.status === 'ok' && frame != null} disabled={!slot || slot.status !== 'ok' || frame == null} onChange={(event) => setShowBoxes(event.target.checked)} />
          <span>Show the AI's boxes{slot && (slot.status !== 'ok' || frame == null) ? <span className="muted"> (usable photos only)</span> : null}</span>
        </label>
        <ul className="snap-legend" aria-label="Box colours">
          {(Object.keys(BOX_COLORS) as BoxClass[]).map((cls) => (
            <li key={cls}><span className="snap-swatch" style={{ borderColor: BOX_COLORS[cls] }} aria-hidden="true" />{BOX_LABELS[cls]}</li>
          ))}
        </ul>
        <FoldNotes><DetectorNote kind="dashboard" /></FoldNotes>
      </div>
      {extra ? <div className="snap-extra">{extra}</div> : null}
    </div>
  )
}

// snaps/{camera_id}/{date}.json (contract 0.8.0): every snapshot of one camera-day, as frames of one video.
import { useResource } from './client'
import type { SlotStatus } from './quality'

export type BoxClass = 'car' | 'motorcycle' | 'bus' | 'truck' | 'person'

export interface SnapBox {
  cls: BoxClass
  /** 0..1 of the photo's width / height. */
  x1: number
  y1: number
  x2: number
  y2: number
}

export interface SnapSlot {
  ts: string
  status: SlotStatus
  /** Frame number in the day's video; null = no photo (missing or undecodable). */
  frame: number | null
  boxes: SnapBox[] | null
  aiVehicles: number | null
  aiMotorcycles: number | null
}

export interface SnapDay {
  video: string
  fps: number
  width: number
  height: number
  slots: SnapSlot[]
  byTs: Map<string, SnapSlot>
}

interface RawSnapDay {
  video: string
  fps: number
  width: number
  height: number
  box_scale: number
  classes: BoxClass[]
  slots: Array<{ ts: string; status: SlotStatus; frame: number | null; boxes: number[][] | null; ai_vehicles: number | null; ai_motorcycles: number | null }>
}

function mapSnapDay(raw: RawSnapDay): SnapDay {
  if (!raw || !Array.isArray(raw.slots) || typeof raw.video !== 'string') throw new Error('Not a snapshot index')
  const scale = raw.box_scale || 1000
  const slots = raw.slots.map((slot) => ({
    ts: slot.ts,
    status: slot.status,
    frame: typeof slot.frame === 'number' ? slot.frame : null,
    boxes: slot.boxes ? slot.boxes.map(([c, x1, y1, x2, y2]) => ({ cls: raw.classes[c], x1: x1 / scale, y1: y1 / scale, x2: x2 / scale, y2: y2 / scale })) : null,
    aiVehicles: slot.ai_vehicles,
    aiMotorcycles: slot.ai_motorcycles,
  }))
  return { video: raw.video, fps: raw.fps || 1, width: raw.width, height: raw.height, slots, byTs: new Map(slots.map((slot) => [slot.ts, slot])) }
}

/** One camera-day of snapshots; status 'absent' when the site has no snapshot videos (then show hourly photos). */
export function useSnapshotDay(cameraId: string, date: string) {
  return useResource<RawSnapDay, SnapDay>(`data/snaps/${cameraId}/${date}.json`, mapSnapDay)
}

// Approximate TRAFFIC direction per camera, for the map arrows. Display asset only, built by
// scripts/export_v2_directions.py: the camera's own note ("From X towards Y") with X and Y looked up on
// OpenStreetMap. Not the camera's view direction or range (the data has neither). Fetched on first use.
import { useEffect, useState } from 'react'
import directionsUrl from '../assets/camera_directions.json?url'

export type NoArrowReason = 'no_text' | 'road_only' | 'not_on_osm' | 'own_junction'

export interface CameraDirection {
  /** Degrees, 0 = north; null = no arrow (see reason). */
  bearing: number | null
  reason: NoArrowReason | null
}

/** Why a camera has no arrow, for the map card. */
export const NO_ARROW_TEXT: Record<NoArrowReason, string> = {
  no_text: 'its note gives no direction',
  road_only: 'its note names only a road, not a point to aim at',
  not_on_osm: 'the place in its note was not found on OpenStreetMap within 6 km',
  own_junction: 'the place in its note is the camera’s own junction',
}

interface RawDirections {
  cameras: Record<string, { bearing: number | null; reason?: NoArrowReason }>
}

let promise: Promise<Map<string, CameraDirection>> | null = null
let cache: Map<string, CameraDirection> | null = null

function load(): Promise<Map<string, CameraDirection>> {
  if (!promise) {
    promise = fetch(directionsUrl)
      .then((response) => {
        if (!response.ok) throw new Error(`directions ${response.status}`)
        return response.json() as Promise<RawDirections>
      })
      .then((raw) => {
        const byId = new Map<string, CameraDirection>()
        for (const [id, entry] of Object.entries(raw.cameras)) byId.set(id, { bearing: entry.bearing, reason: entry.bearing == null ? entry.reason ?? 'not_on_osm' : null })
        cache = byId
        return byId
      })
      .catch((error: unknown) => {
        promise = null
        throw error
      })
  }
  return promise
}

/** Camera id -> direction (bearing or the reason for no arrow), or null while loading / if the file is missing. */
export function useCameraDirections(): Map<string, CameraDirection> | null {
  const [directions, setDirections] = useState<Map<string, CameraDirection> | null>(cache)
  useEffect(() => {
    if (directions) return
    let cancelled = false
    load().then((loaded) => { if (!cancelled) setDirections(loaded) }).catch(() => undefined)
    return () => { cancelled = true }
  }, [directions])
  return directions
}

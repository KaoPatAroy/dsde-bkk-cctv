// Approximate TRAFFIC direction per camera, for the map arrows. Display asset only, built by
// scripts/export_v2_directions.py: the camera's own text ("From X towards Y") with X and Y looked up on
// OpenStreetMap. Not the camera's view direction or range (the data has neither). Fetched on first use.
import { useEffect, useState } from 'react'
import directionsUrl from '../assets/camera_directions.json?url'

interface RawDirections {
  cameras: Record<string, { bearing: number | null; basis: string }>
}

let promise: Promise<Map<string, number>> | null = null
let cache: Map<string, number> | null = null

function load(): Promise<Map<string, number>> {
  if (!promise) {
    promise = fetch(directionsUrl)
      .then((response) => {
        if (!response.ok) throw new Error(`directions ${response.status}`)
        return response.json() as Promise<RawDirections>
      })
      .then((raw) => {
        const byId = new Map<string, number>()
        for (const [id, entry] of Object.entries(raw.cameras)) if (entry.bearing != null) byId.set(id, entry.bearing)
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

/** Camera id -> traffic bearing in degrees (0 = north), or null while loading / if the file is missing. */
export function useCameraDirections(): Map<string, number> | null {
  const [directions, setDirections] = useState<Map<string, number> | null>(cache)
  useEffect(() => {
    if (directions) return
    let cancelled = false
    load().then((loaded) => { if (!cancelled) setDirections(loaded) }).catch(() => undefined)
    return () => { cancelled = true }
  }, [directions])
  return directions
}

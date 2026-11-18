import { useEffect, useState } from 'react'
import { fetchJsonCached } from '../lib/dataClient'

export interface CameraFrame {
  cameraId: string
  date: string
  hour: number
  path: string | null
  timestamp: string | null
  aiVehicles: number | null
  aiMotorcycles: number | null
}

interface RawCameraFrame {
  camera_id: string
  date: string
  hour: number
  path: string | null
  ts: string | null
  ai_vehicles: number | null
  ai_motorcycles: number | null
}

interface CameraFramesState {
  frames: CameraFrame[]
  loading: boolean
  error: string | null
}

export function useCameraFrames(cameraId: string | undefined): CameraFramesState {
  const [state, setState] = useState<CameraFramesState>({ frames: [], loading: true, error: null })

  useEffect(() => {
    if (!cameraId) {
      setState({ frames: [], loading: false, error: null })
      return
    }

    let cancelled = false
    const dataRoot = `${import.meta.env.BASE_URL}data`
    setState({ frames: [], loading: true, error: null })

    fetchJsonCached<RawCameraFrame[]>(`${dataRoot}/camera_frames.json`)
      .then((rows) => {
        const frames = (Array.isArray(rows) ? rows : [])
          .filter((row) => row.camera_id === cameraId)
          .map((row) => ({
            cameraId: row.camera_id,
            date: row.date,
            hour: row.hour,
            path: row.path,
            timestamp: row.ts,
            aiVehicles: row.ai_vehicles,
            aiMotorcycles: row.ai_motorcycles,
          }))
          .sort((a, b) => a.hour - b.hour)

        if (!cancelled) setState({ frames, loading: false, error: null })
      })
      .catch((error: unknown) => {
        if (!cancelled) setState({ frames: [], loading: false, error: error instanceof Error ? error.message : 'Unable to load hourly camera frames.' })
      })

    return () => { cancelled = true }
  }, [cameraId])

  return state
}

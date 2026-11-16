import { useEffect, useState } from 'react'
import { fetchJsonCached } from '../lib/dataClient'

export interface CrashRecordPoint {
  latitude: number
  longitude: number
  motorcycleInvolved: boolean
  distanceMeters: number
  covered500: boolean
  district: string
  sourceYear: number
}

export interface CoverageCameraPoint {
  latitude: number
  longitude: number
  source: 'study' | 'registry'
}

export interface CoveragePoints {
  claim: string
  coverMeters: number
  records: CrashRecordPoint[]
  cameras: CoverageCameraPoint[]
}

interface RawCoverageRecord {
  lat: number
  lon: number
  moto_involved: boolean
  dist_m: number
  covered_500: boolean
  district: string
  source_year: number
}

interface RawCoverageCamera {
  lat: number
  lon: number
  source: 'study' | 'registry'
}

interface RawCoveragePoints {
  claim: string
  cover_m: number
  records: RawCoverageRecord[]
  cameras: RawCoverageCamera[]
}

interface CoveragePointsState {
  coverage: CoveragePoints | null
  loading: boolean
  error: string | null
}

export function useCoveragePoints(): CoveragePointsState {
  const [state, setState] = useState<CoveragePointsState>({ coverage: null, loading: true, error: null })

  useEffect(() => {
    let cancelled = false
    const dataRoot = `${import.meta.env.BASE_URL}data`

    fetchJsonCached<RawCoveragePoints>(`${dataRoot}/coverage_points.json`)
      .then((raw) => {
        const coverage: CoveragePoints = {
          claim: raw.claim,
          coverMeters: raw.cover_m,
          records: (raw.records ?? []).map((record) => ({
            latitude: record.lat,
            longitude: record.lon,
            motorcycleInvolved: record.moto_involved,
            distanceMeters: record.dist_m,
            covered500: record.covered_500,
            district: record.district,
            sourceYear: record.source_year,
          })),
          cameras: (raw.cameras ?? []).map((camera) => ({ latitude: camera.lat, longitude: camera.lon, source: camera.source })),
        }
        if (!cancelled) setState({ coverage, loading: false, error: null })
      })
      .catch((error: unknown) => {
        if (!cancelled) setState({ coverage: null, loading: false, error: error instanceof Error ? error.message : 'Coverage points are unavailable.' })
      })

    return () => { cancelled = true }
  }, [])

  return state
}

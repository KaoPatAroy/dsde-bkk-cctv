// District (khet) outlines for map highlights. Display asset only (OpenStreetMap, ODbL), built by
// scripts/export_v2_districts.py from the pipeline's OSM scrape; not part of the data contract.
// Fetched on first use so the 51 KB file stays out of the JS bundle.
import { useEffect, useState } from 'react'
import type { Feature, FeatureCollection, MultiPolygon, Polygon } from 'geojson'
import districtsUrl from '../assets/districts.geojson?url'

export type DistrictShape = Feature<Polygon | MultiPolygon, { name: string; name_osm: string; name_en: string }>

let shapesPromise: Promise<Map<string, DistrictShape>> | null = null
let shapesCache: Map<string, DistrictShape> | null = null

function loadShapes(): Promise<Map<string, DistrictShape>> {
  if (!shapesPromise) {
    shapesPromise = fetch(districtsUrl)
      .then((response) => {
        if (!response.ok) throw new Error(`districts ${response.status}`)
        return response.json() as Promise<FeatureCollection<Polygon | MultiPolygon, DistrictShape['properties']>>
      })
      .then((collection) => {
        const byName = new Map<string, DistrictShape>()
        // Camera data and OSM spell one district differently; both names find the outline.
        for (const feature of collection.features) {
          byName.set(feature.properties.name, feature)
          byName.set(feature.properties.name_osm, feature)
        }
        shapesCache = byName
        return byName
      })
      .catch((error: unknown) => {
        shapesPromise = null
        throw error
      })
  }
  return shapesPromise
}

/** District outlines by Thai name, or null while loading / if the file is missing (map just shows no outline). */
export function useDistrictShapes(): Map<string, DistrictShape> | null {
  const [shapes, setShapes] = useState<Map<string, DistrictShape> | null>(shapesCache)
  useEffect(() => {
    if (shapes) return
    let cancelled = false
    loadShapes().then((loaded) => { if (!cancelled) setShapes(loaded) }).catch(() => undefined)
    return () => { cancelled = true }
  }, [shapes])
  return shapes
}

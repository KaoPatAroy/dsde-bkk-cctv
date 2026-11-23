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

/** Area-weighted centre of a district outline (its largest part), used as the district's map marker. */
export function shapeCentre(shape: Feature<Polygon | MultiPolygon>): { latitude: number; longitude: number } | null {
  const polygons = shape.geometry.type === 'Polygon' ? [shape.geometry.coordinates] : shape.geometry.coordinates
  let best: { area: number; x: number; y: number } | null = null
  for (const polygon of polygons) {
    const ring = polygon[0]
    let area = 0
    let cx = 0
    let cy = 0
    for (let i = 0; i < ring.length - 1; i += 1) {
      const [x1, y1] = ring[i]
      const [x2, y2] = ring[i + 1]
      const cross = x1 * y2 - x2 * y1
      area += cross
      cx += (x1 + x2) * cross
      cy += (y1 + y2) * cross
    }
    if (!area) continue
    const candidate = { area: Math.abs(area / 2), x: cx / (3 * area), y: cy / (3 * area) }
    if (!best || candidate.area > best.area) best = candidate
  }
  return best ? { latitude: best.y, longitude: best.x } : null
}

/** Is a point inside a district outline (outer rings, even-odd)? */
export function insideShape(shape: Feature<Polygon | MultiPolygon>, latitude: number, longitude: number): boolean {
  const polygons = shape.geometry.type === 'Polygon' ? [shape.geometry.coordinates] : shape.geometry.coordinates
  return polygons.some((polygon) => {
    const ring = polygon[0]
    let inside = false
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
      const [xi, yi] = ring[i]
      const [xj, yj] = ring[j]
      if ((yi > latitude) !== (yj > latitude) && longitude < ((xj - xi) * (latitude - yi)) / (yj - yi) + xi) inside = !inside
    }
    return inside
  })
}

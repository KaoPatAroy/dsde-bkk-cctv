import { useEffect, useMemo, useRef } from 'react'
import {
  Map as MapLibreMap,
  NavigationControl,
  Popup,
  setWorkerUrl,
  type GeoJSONSource,
  type MapGeoJSONFeature,
} from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import type { FeatureCollection, Point } from 'geojson'
import type { CoveragePoints } from '../hooks/useCoveragePoints'
import { usableText } from '../lib/format'
import { bkkVisionStyle } from '../map/bkkVisionStyle'
import { AI_READY_HIGH_THRESHOLD, AI_READY_REVIEW_THRESHOLD, READINESS_COLORS, type Camera, type StreetTypeDefinition } from '../types'

setWorkerUrl(workerUrl)

export type BangkokMapMode = 'network' | 'coverage' | 'districts'
/** 'status' and 'aiReady' both colour by the shared usable-photo levels (types.ts); 'neutral' = one colour, no meaning. */
export type CameraColorMode = 'status' | 'streetType' | 'aiReady' | 'motorcycle' | 'neutral'

interface BangkokVectorMapProps {
  cameras: Camera[]
  mode: BangkokMapMode
  colorMode: CameraColorMode
  showRain: boolean
  showAccidents: boolean
  coveragePoints?: CoveragePoints | null
  streetTypes: StreetTypeDefinition[]
  selectedCameraId: string | null
  /** Extra camera drawn with the selection ring (e.g. a hovered list row); never moves the map. */
  highlightCameraId?: string | null
  onSelectCamera: (camera: Camera) => void
  focusOnSelection?: boolean
  focusRequest?: number
}

type CameraProperties = {
  cameraId: string
  location: string
  status: Camera['status']
  imageCount: number
  streetType: Camera['streetType']
  aiReadyPercentage: number
  motorcycleShare: Camera['motorcycleShare']
}

function cameraColorExpression(mode: CameraColorMode, streetTypes: StreetTypeDefinition[]) {
  if (mode === 'streetType') {
    if (!streetTypes.length) return '#899795'
    return ['match', ['get', 'streetType'], ...streetTypes.flatMap((item) => [item.streetType, item.color]), '#899795']
  }
  if (mode === 'neutral') return '#8fb8d8'
  if (mode === 'aiReady' || mode === 'status') {
    return ['step', ['get', 'aiReadyPercentage'], READINESS_COLORS.low, AI_READY_REVIEW_THRESHOLD, READINESS_COLORS.medium, AI_READY_HIGH_THRESHOLD, READINESS_COLORS.high]
  }
  if (mode === 'motorcycle') {
    return ['case', ['==', ['get', 'motorcycleShare'], null], '#899795', ['interpolate', ['linear'], ['get', 'motorcycleShare'], 0, '#57c7ef', 20, '#f5c451', 45, '#ef6548']]
  }
  return '#8fb8d8'
}

function toRainGeoJson(cameras: Camera[]): FeatureCollection<Point, { intensity: number; rainyHours: number }> {
  return {
    type: 'FeatureCollection',
    features: cameras
      .filter((camera) => camera.rainyHours != null && camera.rainyHours > 0)
      .map((camera) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [camera.longitude, camera.latitude] },
        properties: {
          intensity: Math.min(1, Math.max(0.3, (camera.rainyHours ?? 0) / 12)),
          rainyHours: camera.rainyHours ?? 0,
        },
      })),
  }
}

function toCoverageRecordGeoJson(coverage: CoveragePoints | null | undefined): FeatureCollection<Point, { covered500: boolean; district: string; distanceMeters: number; motorcycleInvolved: boolean; sourceYear: number }> {
  return {
    type: 'FeatureCollection',
    features: (coverage?.records ?? []).map((record) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [record.longitude, record.latitude] },
        properties: {
          covered500: record.covered500,
          district: record.district,
          distanceMeters: record.distanceMeters,
          motorcycleInvolved: record.motorcycleInvolved,
          sourceYear: record.sourceYear,
        },
      })),
  }
}

function toCoverageCameraGeoJson(coverage: CoveragePoints | null | undefined): FeatureCollection<Point, { source: string }> {
  return {
    type: 'FeatureCollection',
    features: (coverage?.cameras ?? []).map((camera) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [camera.longitude, camera.latitude] },
      properties: { source: camera.source },
    })),
  }
}

function toCameraGeoJson(cameras: Camera[]): FeatureCollection<Point, CameraProperties> {
  return {
    type: 'FeatureCollection',
    features: cameras.map((camera) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [camera.longitude, camera.latitude] },
      properties: {
        cameraId: camera.cameraId,
        location: camera.location,
        status: camera.status,
        imageCount: camera.imageCount,
        streetType: camera.streetType,
        aiReadyPercentage: camera.aiReadyPercentage,
        motorcycleShare: camera.motorcycleShare,
      },
    })),
  }
}

function toSelectedCameraGeoJson(cameras: Camera[], selectedCameraId: string | null, highlightCameraId: string | null = null): FeatureCollection<Point, CameraProperties> {
  return toCameraGeoJson(cameras.filter((camera) => camera.cameraId === selectedCameraId || camera.cameraId === highlightCameraId))
}

function readCameraId(feature: MapGeoJSONFeature | undefined) {
  const value = feature?.properties?.cameraId
  return typeof value === 'string' || typeof value === 'number' ? String(value) : null
}

function roundedRectangle(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
  context.beginPath()
  context.moveTo(x + radius, y)
  context.lineTo(x + width - radius, y)
  context.quadraticCurveTo(x + width, y, x + width, y + radius)
  context.lineTo(x + width, y + height - radius)
  context.quadraticCurveTo(x + width, y + height, x + width - radius, y + height)
  context.lineTo(x + radius, y + height)
  context.quadraticCurveTo(x, y + height, x, y + height - radius)
  context.lineTo(x, y + radius)
  context.quadraticCurveTo(x, y, x + radius, y)
  context.closePath()
}

function createClusterCameraIcon() {
  const size = 56
  const pixelRatio = 2
  const canvas = document.createElement('canvas')
  canvas.width = size * pixelRatio
  canvas.height = size * pixelRatio

  const context = canvas.getContext('2d')
  if (!context) throw new Error('Unable to create camera cluster icon')
  context.scale(pixelRatio, pixelRatio)

  const drawCard = (x: number, y: number, fill: string, stroke: string) => {
    context.save()
    context.shadowColor = 'rgba(3, 12, 13, 0.38)'
    context.shadowBlur = 4
    context.shadowOffsetY = 2
    roundedRectangle(context, x, y, 32, 27, 7)
    context.fillStyle = fill
    context.fill()
    context.shadowColor = 'transparent'
    context.strokeStyle = stroke
    context.lineWidth = 1.25
    context.stroke()
    context.restore()
  }

  drawCard(7, 20, '#355740', '#6c9d63')
  drawCard(12, 14, '#4f813f', '#8dbf66')
  drawCard(18, 8, '#8bd936', '#d9ffb0')

  context.fillStyle = '#172326'
  roundedRectangle(context, 26, 16, 14, 10, 2.5)
  context.fill()

  context.beginPath()
  context.moveTo(40, 18)
  context.lineTo(46, 14.5)
  context.lineTo(46, 27.5)
  context.lineTo(40, 24)
  context.closePath()
  context.fill()

  context.beginPath()
  context.arc(33, 21, 2.4, 0, Math.PI * 2)
  context.fillStyle = '#bdf47d'
  context.fill()

  return context.getImageData(0, 0, canvas.width, canvas.height)
}

export function BangkokVectorMap({ cameras, mode, colorMode, showRain, showAccidents, coveragePoints = null, streetTypes, selectedCameraId, highlightCameraId = null, onSelectCamera, focusOnSelection = false, focusRequest = 0 }: BangkokVectorMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<MapLibreMap | null>(null)
  const camerasRef = useRef(cameras)
  const onSelectRef = useRef(onSelectCamera)
  const modeRef = useRef(mode)
  const colorModeRef = useRef(colorMode)
  const showRainRef = useRef(showRain)
  const showAccidentsRef = useRef(showAccidents)
  const coveragePointsRef = useRef(coveragePoints)
  const streetTypesRef = useRef(streetTypes)
  const selectedCameraIdRef = useRef(selectedCameraId)
  const cameraGeoJson = useMemo(() => toCameraGeoJson(cameras), [cameras])
  const rainGeoJson = useMemo(() => toRainGeoJson(cameras), [cameras])
  const accidentGeoJson = useMemo(() => toCoverageRecordGeoJson(coveragePoints), [coveragePoints])
  const coverageCameraGeoJson = useMemo(() => toCoverageCameraGeoJson(coveragePoints), [coveragePoints])

  camerasRef.current = cameras
  onSelectRef.current = onSelectCamera
  modeRef.current = mode
  colorModeRef.current = colorMode
  showRainRef.current = showRain
  showAccidentsRef.current = showAccidents
  coveragePointsRef.current = coveragePoints
  streetTypesRef.current = streetTypes
  selectedCameraIdRef.current = selectedCameraId

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return

    const map = new MapLibreMap({
      container: containerRef.current,
      style: bkkVisionStyle,
      center: [100.5018, 13.7563],
      zoom: 10.7,
      minZoom: 9.3,
      maxZoom: 18,
      maxBounds: [[100.25, 13.57], [100.85, 13.98]],
      attributionControl: false,
      pitchWithRotate: false,
      dragRotate: false,
      touchPitch: false,
    })

    mapRef.current = map
    map.addControl(new NavigationControl({ showCompass: false, visualizePitch: false }), 'bottom-left')
    const hoverPopup = new Popup({ closeButton: false, closeOnClick: false, offset: 13, className: 'camera-hover-popup' })

    const setInteractionCursor = (cursor: string) => { map.getCanvas().style.cursor = cursor }

    map.on('load', () => {
      map.addImage('camera-cluster-stack', createClusterCameraIcon(), { pixelRatio: 2 })

      map.addSource('cameras', {
        type: 'geojson',
        data: toCameraGeoJson(camerasRef.current),
        cluster: true,
        clusterRadius: 42,
        clusterMaxZoom: 12,
      })

      map.addSource('selected-camera-point', {
        type: 'geojson',
        data: toSelectedCameraGeoJson(camerasRef.current, selectedCameraIdRef.current),
      })

      map.addLayer({
        id: 'camera-heat',
        type: 'heatmap',
        source: 'cameras',
        maxzoom: 14,
        layout: { visibility: modeRef.current === 'coverage' ? 'visible' : 'none' },
        paint: {
          'heatmap-weight': ['interpolate', ['linear'], ['get', 'imageCount'], 600, 0.45, 635, 1],
          'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 9, 0.7, 13, 1.5],
          'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 9, 28, 14, 54],
          'heatmap-opacity': 0.7,
          'heatmap-color': [
            'interpolate', ['linear'], ['heatmap-density'],
            0, 'rgba(121,200,50,0)',
            0.25, 'rgba(121,200,50,0.14)',
            0.55, 'rgba(121,200,50,0.32)',
            0.8, 'rgba(155,226,75,0.58)',
            1, 'rgba(214,255,167,0.82)',
          ],
        },
      })

      map.addSource('rain-cells', { type: 'geojson', data: toRainGeoJson(camerasRef.current) })
      map.addLayer({
        id: 'rain-layer',
        type: 'heatmap',
        source: 'rain-cells',
        maxzoom: 15,
        layout: { visibility: showRainRef.current ? 'visible' : 'none' },
        paint: {
          'heatmap-weight': ['get', 'intensity'],
          'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 9, 0.95, 14, 1.65],
          'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 9, 55, 14, 105],
          'heatmap-opacity': 0.9,
          'heatmap-color': [
            'interpolate', ['linear'], ['heatmap-density'],
            0, 'rgba(0,229,255,0)',
            0.16, 'rgba(0,229,255,0.22)',
            0.34, 'rgba(0,205,255,0.5)',
            0.54, 'rgba(0,137,255,0.7)',
            0.72, 'rgba(31,79,255,0.82)',
            0.88, 'rgba(91,63,255,0.9)',
            1, 'rgba(183,84,255,0.95)',
          ],
        },
      })

      map.addSource('accidents', { type: 'geojson', data: toCoverageRecordGeoJson(coveragePointsRef.current) })
      map.addLayer({
        id: 'accidents-glow',
        type: 'circle',
        source: 'accidents',
        layout: { visibility: showAccidentsRef.current ? 'visible' : 'none' },
        paint: {
          'circle-color': ['case', ['get', 'covered500'], '#8bd936', '#e1a94b'],
          'circle-radius': 8,
          'circle-opacity': 0.13,
          'circle-blur': 0.45,
        },
      })
      map.addLayer({
        id: 'accidents-layer',
        type: 'circle',
        source: 'accidents',
        layout: { visibility: showAccidentsRef.current ? 'visible' : 'none' },
        paint: {
          'circle-color': ['case', ['get', 'covered500'], '#8bd936', '#e1a94b'],
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 2.3, 14, 4.2],
          'circle-opacity': 0.74,
          'circle-stroke-color': '#172326',
          'circle-stroke-width': .7,
        },
      })

      map.addSource('coverage-cameras', { type: 'geojson', data: toCoverageCameraGeoJson(coveragePointsRef.current) })
      map.addLayer({
        id: 'coverage-registry-cameras',
        type: 'circle',
        source: 'coverage-cameras',
        filter: ['==', ['get', 'source'], 'registry'],
        layout: { visibility: showAccidentsRef.current ? 'visible' : 'none' },
        paint: { 'circle-color': '#55bce6', 'circle-radius': 3.6, 'circle-opacity': .86, 'circle-stroke-color': '#d7f2fb', 'circle-stroke-width': 1 },
      })
      map.addLayer({
        id: 'coverage-study-cameras',
        type: 'circle',
        source: 'coverage-cameras',
        filter: ['==', ['get', 'source'], 'study'],
        layout: { visibility: showAccidentsRef.current ? 'visible' : 'none' },
        paint: { 'circle-color': '#172326', 'circle-radius': 4.5, 'circle-stroke-color': '#b7f37c', 'circle-stroke-width': 2 },
      })

      map.addLayer({
        id: 'camera-clusters-glow',
        type: 'circle',
        source: 'cameras',
        filter: ['has', 'point_count'],
        paint: {
          'circle-color': 'rgba(121,200,50,0.2)',
          'circle-radius': ['step', ['get', 'point_count'], 19, 10, 23, 25, 27],
          'circle-blur': 0.55,
        },
      })

      map.addLayer({
        id: 'camera-clusters',
        type: 'symbol',
        source: 'cameras',
        filter: ['has', 'point_count'],
        layout: {
          'icon-image': 'camera-cluster-stack',
          'icon-size': ['step', ['get', 'point_count'], 0.8, 10, 0.9, 25, 1],
          'icon-allow-overlap': true,
        },
      })

      map.addLayer({
        id: 'camera-cluster-badge',
        type: 'circle',
        source: 'cameras',
        filter: ['has', 'point_count'],
        paint: {
          'circle-color': '#172326',
          'circle-radius': 10,
          'circle-stroke-color': '#d9ffb0',
          'circle-stroke-width': 1.5,
          'circle-translate': [15, 15],
          'circle-translate-anchor': 'viewport',
        },
      })

      map.addLayer({
        id: 'camera-cluster-count',
        type: 'symbol',
        source: 'cameras',
        filter: ['has', 'point_count'],
        layout: {
          'text-field': ['get', 'point_count_abbreviated'],
          'text-font': ['noto_sans_regular'],
          'text-size': 11,
          'text-allow-overlap': true,
        },
        paint: {
          'text-color': '#f1f6f2',
          'text-translate': [15, 15],
          'text-translate-anchor': 'viewport',
        },
      })

      map.addLayer({
        id: 'camera-points-glow',
        type: 'circle',
        source: 'cameras',
        filter: ['!', ['has', 'point_count']],
        paint: {
          'circle-color': cameraColorExpression(colorModeRef.current, streetTypesRef.current) as never,
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 8, 15, 12],
          'circle-opacity': 0.22,
          'circle-blur': 0.6,
        },
      })

      map.addLayer({
        id: 'camera-points',
        type: 'circle',
        source: 'cameras',
        filter: ['!', ['has', 'point_count']],
        paint: {
          'circle-color': cameraColorExpression(colorModeRef.current, streetTypesRef.current) as never,
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 4.5, 15, 7],
          'circle-stroke-color': '#d9ffb0',
          'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 10, 1, 15, 2],
        },
      })

      map.addLayer({
        id: 'camera-labels',
        type: 'symbol',
        source: 'cameras',
        minzoom: 13,
        filter: ['!', ['has', 'point_count']],
        layout: {
          'text-field': ['concat', 'CAM-', ['get', 'cameraId']],
          'text-font': ['noto_sans_regular'],
          'text-size': 12,
          'text-offset': [0, 1.4],
          'text-anchor': 'top',
          'text-allow-overlap': false,
        },
        paint: {
          'text-color': '#dce7e2',
          'text-halo-color': '#172326',
          'text-halo-width': 1.5,
        },
      })

      map.addLayer({
        id: 'selected-camera',
        type: 'circle',
        source: 'selected-camera-point',
        paint: {
          'circle-color': 'rgba(139,217,54,0.18)',
          'circle-radius': 16,
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 2.5,
        },
      })
    })

    map.on('click', 'camera-clusters', async (event) => {
      const feature = event.features?.[0]
      const clusterId = Number(feature?.properties?.cluster_id)
      const coordinates = feature?.geometry.type === 'Point' ? feature.geometry.coordinates : null
      const source = map.getSource('cameras') as GeoJSONSource | undefined
      if (!source || !coordinates || !Number.isFinite(clusterId)) return
      const zoom = await source.getClusterExpansionZoom(clusterId)
      map.easeTo({ center: [coordinates[0], coordinates[1]], zoom })
    })

    map.on('click', 'camera-points', (event) => {
      const cameraId = readCameraId(event.features?.[0])
      const camera = camerasRef.current.find((item) => item.cameraId === cameraId)
      if (!camera) return
      onSelectRef.current(camera)
      map.easeTo({ center: [camera.longitude, camera.latitude], zoom: Math.max(map.getZoom(), 14), duration: 650 })
    })

    map.on('mouseenter', 'camera-clusters', () => setInteractionCursor('pointer'))
    map.on('mouseleave', 'camera-clusters', () => setInteractionCursor(''))
    map.on('mouseenter', 'camera-points', (event) => {
      setInteractionCursor('pointer')
      const cameraId = readCameraId(event.features?.[0])
      const camera = camerasRef.current.find((item) => item.cameraId === cameraId)
      const coordinates = event.features?.[0]?.geometry.type === 'Point' ? event.features[0].geometry.coordinates : null
      if (!camera || !coordinates) return
      const content = document.createElement('div')
      const title = document.createElement('strong')
      const location = document.createElement('span')
      const metrics = document.createElement('small')
      title.textContent = `CAM-${camera.cameraId}`
      location.textContent = camera.location
      metrics.textContent = `Usable photos ${usableText(camera.usablePercentage)} of planned slots · AI motorcycle share ${camera.motorcycleShare == null ? 'not available' : `${camera.motorcycleShare}% (AI output, not validated)`}`
      content.append(title, location, metrics)
      hoverPopup.setLngLat([coordinates[0], coordinates[1]]).setDOMContent(content).addTo(map)
    })
    map.on('mouseleave', 'camera-points', () => {
      setInteractionCursor('')
      hoverPopup.remove()
    })
    map.on('mouseenter', 'accidents-layer', (event) => {
      setInteractionCursor('pointer')
      const feature = event.features?.[0]
      const coordinates = feature?.geometry.type === 'Point' ? feature.geometry.coordinates : null
      if (!feature || !coordinates) return
      const content = document.createElement('div')
      const title = document.createElement('strong')
      const district = document.createElement('span')
      const metrics = document.createElement('small')
      title.textContent = feature.properties.covered500 ? 'Camera within 500 m' : 'No camera within 500 m'
      district.textContent = `${feature.properties.district || 'District unavailable'} · ${feature.properties.sourceYear}`
      metrics.textContent = `Nearest camera ${Number(feature.properties.distanceMeters).toFixed(0)} m · ${feature.properties.motorcycleInvolved ? 'Motorcycle involved' : 'No motorcycle field flag'}`
      content.append(title, district, metrics)
      hoverPopup.setLngLat([coordinates[0], coordinates[1]]).setDOMContent(content).addTo(map)
    })
    map.on('mouseleave', 'accidents-layer', () => {
      setInteractionCursor('')
      hoverPopup.remove()
    })

    return () => {
      map.remove()
      mapRef.current = null
    }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !map.isStyleLoaded()) return
    const cameraSource = map.getSource('cameras') as GeoJSONSource | undefined
    const rainSource = map.getSource('rain-cells') as GeoJSONSource | undefined
    const accidentSource = map.getSource('accidents') as GeoJSONSource | undefined
    const coverageCameraSource = map.getSource('coverage-cameras') as GeoJSONSource | undefined
    cameraSource?.setData(cameraGeoJson)
    rainSource?.setData(rainGeoJson)
    accidentSource?.setData(accidentGeoJson)
    coverageCameraSource?.setData(coverageCameraGeoJson)
  }, [cameraGeoJson, rainGeoJson, accidentGeoJson, coverageCameraGeoJson])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !map.isStyleLoaded()) return
    const selectedSource = map.getSource('selected-camera-point') as GeoJSONSource | undefined
    selectedSource?.setData(toSelectedCameraGeoJson(cameras, selectedCameraId, highlightCameraId))
  }, [cameras, selectedCameraId, highlightCameraId])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !focusOnSelection || !selectedCameraId) return
    const selectedCamera = camerasRef.current.find((camera) => camera.cameraId === selectedCameraId)
    if (!selectedCamera) return

    const focusCamera = () => map.easeTo({
      center: [selectedCamera.longitude, selectedCamera.latitude],
      zoom: Math.max(map.getZoom(), 15),
      duration: 750,
      essential: true,
    })

    if (map.isStyleLoaded()) {
      focusCamera()
      return
    }

    map.once('load', focusCamera)
    return () => {
      map.off('load', focusCamera)
    }
  }, [focusOnSelection, focusRequest, selectedCameraId])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !map.isStyleLoaded()) return
    map.setLayoutProperty('camera-heat', 'visibility', mode === 'coverage' ? 'visible' : 'none')
    map.setPaintProperty('district-boundaries', 'line-opacity', mode === 'districts' ? 0.9 : 0.48)
    map.setPaintProperty('district-labels', 'text-opacity', mode === 'districts' ? 1 : 0.72)
    map.setPaintProperty('street-major', 'line-opacity', mode === 'network' ? 1 : 0.72)
    map.setPaintProperty('street-local', 'line-opacity', mode === 'network' ? 0.72 : 0.42)
  }, [mode])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !map.isStyleLoaded() || !map.getLayer('camera-points')) return
    const color = cameraColorExpression(colorMode, streetTypes) as never
    map.setPaintProperty('camera-points', 'circle-color', color)
    map.setPaintProperty('camera-points-glow', 'circle-color', color)
  }, [colorMode, streetTypes])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !map.isStyleLoaded()) return
    if (map.getLayer('rain-layer')) map.setLayoutProperty('rain-layer', 'visibility', showRain ? 'visible' : 'none')
  }, [showRain])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !map.isStyleLoaded()) return
    const visibility = showAccidents ? 'visible' : 'none'
    if (map.getLayer('accidents-glow')) map.setLayoutProperty('accidents-glow', 'visibility', visibility)
    if (map.getLayer('accidents-layer')) map.setLayoutProperty('accidents-layer', 'visibility', visibility)
    if (map.getLayer('coverage-registry-cameras')) map.setLayoutProperty('coverage-registry-cameras', 'visibility', visibility)
    if (map.getLayer('coverage-study-cameras')) map.setLayoutProperty('coverage-study-cameras', 'visibility', visibility)
  }, [showAccidents])

  return (
    <div className="bangkok-vector-map-wrap">
      <div ref={containerRef} className="bangkok-vector-map" aria-label="Custom Bangkok street map with CCTV camera locations" />
      <div className="map-data-attribution"><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a></div>
    </div>
  )
}

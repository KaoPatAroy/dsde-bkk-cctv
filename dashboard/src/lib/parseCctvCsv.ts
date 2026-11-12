import type { Camera } from '../types'

function cameraSeed(cameraId: string) {
  return [...cameraId].reduce((total, character, index) => total + character.charCodeAt(0) * (index + 3), 0)
}

function parseRows(source: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index]
    const next = source[index + 1]

    if (char === '"') {
      if (quoted && next === '"') {
        field += '"'
        index += 1
      } else {
        quoted = !quoted
      }
      continue
    }

    if (char === ',' && !quoted) {
      row.push(field)
      field = ''
      continue
    }

    if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && next === '\n') index += 1
      row.push(field)
      if (row.some((value) => value.length > 0)) rows.push(row)
      row = []
      field = ''
      continue
    }

    field += char
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field)
    rows.push(row)
  }

  return rows
}

export function parseCctvCsv(source: string): Camera[] {
  const [headerRow, ...dataRows] = parseRows(source.replace(/^\uFEFF/, ''))
  if (!headerRow) return []

  const header = new Map(headerRow.map((name, index) => [name.trim(), index]))
  const value = (row: string[], key: string) => row[header.get(key) ?? -1]?.trim() ?? ''

  return dataRows
    .map((row) => {
      const latitude = Number(value(row, 'latitude'))
      const longitude = Number(value(row, 'longitude'))
      const imageCount = Number(value(row, 'image_count'))
      const seed = cameraSeed(value(row, 'camera_id'))
      const streetTypes = ['motorcycle-heavy', 'bus corridor', 'truck/van-heavy'] as const

      return {
        cameraId: value(row, 'camera_id'),
        location: value(row, 'location'),
        locationDetail: value(row, 'location_detail'),
        locationEn: value(row, 'location_en'),
        locationDetailEn: value(row, 'location_detail_en'),
        latitude,
        longitude,
        ipAddress: value(row, 'ip_address'),
        imageCount,
        status: imageCount >= 610 ? 'active' : 'review',
        streetType: streetTypes[seed % streetTypes.length],
        aiReadyPercentage: 62 + (seed * 7) % 38,
        carShare: null,
        motorcycleShare: 18 + (seed * 11) % 57,
        busShare: null,
        truckShare: null,
        personMean: null,
        roadClass: null,
        landUse: null,
        district: null,
        framesOk: imageCount,
        mainFailReason: null,
        crashes500m: null,
        rainMm: null,
        nearestRainStation: null,
        rainStationDistM: null,
        thumb: null,
      } satisfies Camera
    })
    .filter((camera) => camera.cameraId && Number.isFinite(camera.latitude) && Number.isFinite(camera.longitude))
}

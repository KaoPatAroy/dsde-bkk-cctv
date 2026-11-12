export type CameraStatus = 'active' | 'review'
export type StreetType = 'motorcycle-heavy' | 'bus corridor' | 'truck/van-heavy' | 'unclassified'

export interface DashboardMeta {
  contractVersion: string
  generatedAt: string
  isMock: boolean
  provisional: boolean
  provisionalReason: string | null
  dateStart: string
  dateEnd: string
  sectionsPending: string[]
}

export interface Camera {
  cameraId: string
  location: string
  locationDetail: string
  locationEn: string
  locationDetailEn: string
  latitude: number
  longitude: number
  ipAddress: string
  imageCount: number
  status: CameraStatus
  streetType: StreetType
  aiReadyPercentage: number
  carShare: number | null
  motorcycleShare: number | null
  busShare: number | null
  truckShare: number | null
  personMean: number | null
  roadClass: string | null
  landUse: string | null
  district: string | null
  framesOk: number
  mainFailReason: string | null
  crashes500m: number | null
  rainMm: number | null
  nearestRainStation: string | null
  rainStationDistM: number | null
  thumb: string | null
}

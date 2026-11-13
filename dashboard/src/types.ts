export type CameraStatus = 'active' | 'review'

export const AI_READY_REVIEW_THRESHOLD = 85
export const AI_READY_HIGH_THRESHOLD = 95

export interface StreetTypeDefinition {
  streetType: string
  nCameras: number
  description: string
  color: string
}

export interface DashboardMeta {
  contractVersion: string
  generatedAt: string
  isMock: boolean
  provisional: boolean
  provisionalReason: string | null
  dateStart: string
  dateEnd: string
  sectionsPending: string[]
  analysisNotes: {
    streetTypes: string | null
    rainEffect: string | null
    surveyPriority: string | null
  }
}

export interface Camera {
  cameraId: string
  location: string
  locationSource: string
  locationDetail: string
  locationEn: string
  locationDetailEn: string
  latitude: number
  longitude: number
  ipAddress: string
  imageCount: number
  status: CameraStatus
  streetType: string | null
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
  rainyHours: number | null
  rainHoursObserved: number
  nearestRainStation: string | null
  rainStationDistM: number | null
  thumb: string | null
}

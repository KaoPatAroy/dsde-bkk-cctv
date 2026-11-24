import { createContext, useContext, type ReactNode } from 'react'
import { useCameras, useMeta, type CameraIndex, type DashboardMeta } from './data/cameras'
import { useModelEval, type ModelEval } from './data/modelEval'

interface AppData {
  meta: DashboardMeta | null
  cameras: CameraIndex | null
  modelEval: ModelEval | null
  camerasStatus: 'loading' | 'ready' | 'absent'
  retryCameras?: () => void
  /** Rule: `model_eval.selected !== true` → every AI number is "AI output — not validated". */
  aiValidated: boolean
}

const AppDataContext = createContext<AppData>({ meta: null, cameras: null, modelEval: null, camerasStatus: 'loading', aiValidated: false })

export function AppDataProvider({ children }: { children: ReactNode }) {
  const meta = useMeta()
  const cameras = useCameras()
  const modelEval = useModelEval()
  const value: AppData = {
    meta: meta.data,
    cameras: cameras.data,
    modelEval: modelEval.data,
    camerasStatus: cameras.status,
    retryCameras: cameras.retry,
    aiValidated: modelEval.data?.selected === true && modelEval.data.synthetic !== true,
  }
  return <AppDataContext.Provider value={value}>{children}</AppDataContext.Provider>
}

export function useAppData() {
  return useContext(AppDataContext)
}

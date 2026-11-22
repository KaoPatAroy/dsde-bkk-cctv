import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AtlasPage } from './pages/AtlasPage'
import { CameraRoutePage } from './pages/CameraRoutePage'
import { ComparePage } from './pages/ComparePage'
import { MapOverviewPage } from './pages/MapOverviewPage'
import { NotFoundPage } from './pages/NotFoundPage'
import { OverviewPage } from './pages/OverviewPage'
import { TrustPage } from './pages/TrustPage'
import { ValidationPage } from './pages/ValidationPage'

export default function App() {
  return (
    <HashRouter>
      <Routes>
        <Route path="/" element={<OverviewPage />} />
        <Route path="/trust" element={<TrustPage />} />
        <Route path="/validation" element={<ValidationPage />} />
        <Route path="/atlas" element={<AtlasPage />} />
        <Route path="/map" element={<MapOverviewPage />} />
        <Route path="/camera/:cameraId" element={<CameraRoutePage />} />
        <Route path="/compare" element={<ComparePage />} />
        {/* Old links keep working. */}
        <Route path="/survey" element={<Navigate to="/atlas?queue=count_by_hand" replace />} />
        <Route path="/dashboards" element={<Navigate to="/compare" replace />} />
        <Route path="/data-sources" element={<Navigate to="/" replace />} />
        <Route path="/storage" element={<Navigate to="/" replace />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </HashRouter>
  )
}

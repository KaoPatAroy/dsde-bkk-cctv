import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { CameraRoutePage } from './pages/CameraRoutePage'
import { ComparePage } from './pages/ComparePage'
import { MapOverviewPage } from './pages/MapOverviewPage'
import { PlaceholderPage } from './pages/PlaceholderPage'
import { SurveyPage } from './pages/SurveyPage'
import { TrustPage } from './pages/TrustPage'
import { ValidationPage } from './pages/ValidationPage'

export default function App() {
  return (
    <HashRouter>
      <Routes>
        <Route path="/" element={<MapOverviewPage />} />
        <Route path="/camera/:cameraId" element={<CameraRoutePage />} />
        <Route path="/compare" element={<ComparePage />} />
        <Route path="/validation" element={<ValidationPage />} />
        <Route path="/trust" element={<TrustPage />} />
        <Route path="/survey" element={<SurveyPage />} />
        <Route path="/data-sources" element={<PlaceholderPage title="Data sources" />} />
        <Route path="/storage" element={<PlaceholderPage title="Storage" />} />
        <Route path="/dashboards" element={<Navigate to="/compare" replace />} />
      </Routes>
    </HashRouter>
  )
}

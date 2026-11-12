import { HashRouter, Route, Routes } from 'react-router-dom'
import { CameraRoutePage } from './pages/CameraRoutePage'
import { MapOverviewPage } from './pages/MapOverviewPage'
import { PlaceholderPage } from './pages/PlaceholderPage'

export default function App() {
  return (
    <HashRouter>
      <Routes>
        <Route path="/" element={<MapOverviewPage />} />
        <Route path="/camera/:cameraId" element={<CameraRoutePage />} />
        <Route path="/data-sources" element={<PlaceholderPage title="Data sources" />} />
        <Route path="/storage" element={<PlaceholderPage title="Storage" />} />
        <Route path="/dashboards" element={<PlaceholderPage title="Dashboards" />} />
      </Routes>
    </HashRouter>
  )
}

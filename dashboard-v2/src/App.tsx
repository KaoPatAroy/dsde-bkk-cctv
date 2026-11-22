import { useCallback, useEffect, useState } from 'react'
import { Route, Routes, useLocation } from 'react-router-dom'
import { MotionConfig } from 'motion/react'
import { AppDataProvider } from './AppData'
import { Breadcrumb, HelpDialog, TopBar } from './components/Shell'
import { DrillTransition } from './components/DrillTransition'
import { OverviewPage } from './pages/OverviewPage'
import { TrustSection } from './pages/trust/TrustSection'
import { ValidationSection } from './pages/validation/ValidationSection'
import { AtlasPage } from './pages/AtlasPage'
import { NotFoundPage } from './pages/NotFoundPage'

export function App() {
  const location = useLocation()
  const [helpOpen, setHelpOpen] = useState(false)
  const closeHelp = useCallback(() => setHelpOpen(false), [])
  const section = location.pathname.split('/').filter(Boolean)[0] ?? 'overview'

  useEffect(() => {
    window.scrollTo({ top: 0 })
  }, [section])

  return (
    <MotionConfig reducedMotion="user">
      <AppDataProvider>
        <a href="#main" className="skip-link">Skip to content</a>
        <TopBar onHelp={() => setHelpOpen(true)} />
        <div className="crumb-bar">
          <Breadcrumb />
        </div>
        <main id="main" className="page">
          <DrillTransition routeKey={section} depth={section === 'overview' ? 0 : 1}>
            <Routes location={location}>
              <Route path="/" element={<OverviewPage />} />
              <Route path="/trust/*" element={<TrustSection />} />
              <Route path="/validation/*" element={<ValidationSection />} />
              <Route path="/atlas" element={<AtlasPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </DrillTransition>
        </main>
        <HelpDialog open={helpOpen} onClose={closeHelp} />
      </AppDataProvider>
    </MotionConfig>
  )
}

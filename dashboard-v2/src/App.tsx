import { useCallback, useEffect, useState, type MouseEvent } from 'react'
import { useScrollMemory } from './lib/scrollMemory'
import { Route, Routes, useLocation } from 'react-router-dom'
import { MotionConfig } from 'motion/react'
import { AppDataProvider } from './AppData'
import { Breadcrumb, HelpDialog, TopBar } from './components/Shell'
import { DrillTransition } from './components/DrillTransition'
import { ErrorBoundary } from './components/ErrorBoundary'
import { ChartTipProvider } from './components/ChartTip'
import { OverviewPage } from './pages/OverviewPage'
import { TrustSection } from './pages/trust/TrustSection'
import { ValidationSection } from './pages/validation/ValidationSection'
import { AtlasPage } from './pages/AtlasPage'
import { NotFoundPage } from './pages/NotFoundPage'
import { PipelinePage } from './pages/pipeline/PipelinePage'

/** The skip link must not touch the hash (HashRouter): move focus instead. */
function skipToMain(event: MouseEvent<HTMLAnchorElement>) {
  event.preventDefault()
  const main = document.getElementById('main')
  main?.focus()
  main?.scrollIntoView({ block: 'start' })
}

export function App() {
  const location = useLocation()
  const [helpOpen, setHelpOpen] = useState(false)
  const closeHelp = useCallback(() => setHelpOpen(false), [])
  const section = location.pathname.split('/').filter(Boolean)[0] ?? 'overview'
  const resetKey = location.pathname + location.search

  useEffect(() => {
    window.scrollTo({ top: 0 })
  }, [section])
  useScrollMemory()

  return (
    <MotionConfig reducedMotion="user">
      <AppDataProvider>
        <ChartTipProvider>
        <a href="#main" className="skip-link" onClick={skipToMain}>Skip to content</a>
        <TopBar onHelp={() => setHelpOpen(true)} />
        <div className="crumb-bar">
          <ErrorBoundary resetKey={resetKey} compact>
            <Breadcrumb />
          </ErrorBoundary>
        </div>
        <main id="main" className="page" tabIndex={-1}>
          <ErrorBoundary resetKey={resetKey}>
            <DrillTransition routeKey={section} depth={section === 'overview' ? 0 : 1}>
              <Routes location={location}>
                <Route path="/" element={<OverviewPage />} />
                <Route path="/trust/*" element={<TrustSection />} />
                <Route path="/validation/*" element={<ValidationSection />} />
                <Route path="/atlas" element={<AtlasPage />} />
                <Route path="/pipeline/*" element={<PipelinePage />} />
                <Route path="*" element={<NotFoundPage />} />
              </Routes>
            </DrillTransition>
          </ErrorBoundary>
        </main>
        <HelpDialog open={helpOpen} onClose={closeHelp} />
        </ChartTipProvider>
      </AppDataProvider>
    </MotionConfig>
  )
}

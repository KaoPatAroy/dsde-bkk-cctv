import { lazy, Suspense, useCallback, useEffect, useState, type MouseEvent } from 'react'
import { useScrollMemory } from './lib/scrollMemory'
import { Route, Routes, useLocation } from 'react-router-dom'
import { MotionConfig } from 'motion/react'
import { AppDataProvider } from './AppData'
import { Breadcrumb, HelpDialog, TopBar } from './components/Shell'
import { DrillTransition } from './components/DrillTransition'
import { ErrorBoundary } from './components/ErrorBoundary'
import { ChartTipProvider } from './components/ChartTip'
import { LoadingBlock } from './components/ui'
import { NotFoundPage } from './pages/NotFoundPage'
import './pages/pipeline/model' // Register titles before the shell renders pipeline breadcrumbs.

const OverviewPage = lazy(() => import('./pages/OverviewPage').then((page) => ({ default: page.OverviewPage })))
const TrustSection = lazy(() => import('./pages/trust/TrustSection').then((page) => ({ default: page.TrustSection })))
const ValidationSection = lazy(() => import('./pages/validation/ValidationSection').then((page) => ({ default: page.ValidationSection })))
const AtlasPage = lazy(() => import('./pages/AtlasPage').then((page) => ({ default: page.AtlasPage })))
const PipelinePage = lazy(() => import('./pages/pipeline/PipelinePage').then((page) => ({ default: page.PipelinePage })))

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
              <Suspense fallback={<LoadingBlock height={480} />}>
                <Routes location={location}>
                  <Route path="/" element={<OverviewPage />} />
                  <Route path="/trust/*" element={<TrustSection />} />
                  <Route path="/validation/*" element={<ValidationSection />} />
                  <Route path="/atlas" element={<AtlasPage />} />
                  <Route path="/pipeline/*" element={<PipelinePage />} />
                  <Route path="*" element={<NotFoundPage />} />
                </Routes>
              </Suspense>
            </DrillTransition>
          </ErrorBoundary>
        </main>
        <HelpDialog open={helpOpen} onClose={closeHelp} />
        </ChartTipProvider>
      </AppDataProvider>
    </MotionConfig>
  )
}

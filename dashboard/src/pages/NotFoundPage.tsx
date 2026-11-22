import { Compass } from 'lucide-react'
import { Link } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import { useCameras } from '../hooks/useCameras'

export function NotFoundPage() {
  const { cameras, meta } = useCameras({ withRain: false })
  return (
    <AppShell cameraCount={cameras.length} dataStart={meta?.dateStart} dataEnd={meta?.dateEnd} isMock={meta?.isMock}>
      <section className="page">
        <div className="empty-state">
          <Compass size={30} aria-hidden="true" />
          <h1>Page not found</h1>
          <p>This link does not match a page in the dashboard.</p>
          <div className="empty-state-actions"><Link to="/">Go to Overview</Link><Link to="/map">Open the camera map</Link></div>
        </div>
      </section>
    </AppShell>
  )
}

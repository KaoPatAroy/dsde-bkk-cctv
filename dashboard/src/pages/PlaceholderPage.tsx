import { Construction } from 'lucide-react'
import { AppShell } from '../components/AppShell'
import { useCameras } from '../hooks/useCameras'

interface PlaceholderPageProps { title: string }

export function PlaceholderPage({ title }: PlaceholderPageProps) {
  const { cameras, meta } = useCameras({ withRain: false })
  return <AppShell cameraCount={cameras.length} dataStart={meta?.dateStart} dataEnd={meta?.dateEnd}><div className="placeholder-page"><Construction size={34} /><h1>{title}</h1><p>This page is planned for the next dashboard milestone.</p></div></AppShell>
}

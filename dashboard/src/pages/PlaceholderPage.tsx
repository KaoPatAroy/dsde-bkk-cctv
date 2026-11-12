import { Construction } from 'lucide-react'
import { AppShell } from '../components/AppShell'
import { useCameras } from '../hooks/useCameras'

interface PlaceholderPageProps { title: string }

export function PlaceholderPage({ title }: PlaceholderPageProps) {
  const { cameras } = useCameras()
  return <AppShell cameraCount={cameras.length}><div className="placeholder-page"><Construction size={34} /><h1>{title}</h1><p>หน้านี้อยู่ในลำดับการพัฒนาถัดไป</p></div></AppShell>
}

import { AlertTriangle, ArrowRight } from 'lucide-react'
import { Link } from 'react-router-dom'

interface DetectorValidityBannerProps {
  visible: boolean
}

export function DetectorValidityBanner({ visible }: DetectorValidityBannerProps) {
  if (!visible) return null

  return (
    <Link className="detector-validity-banner" to="/trust" role="status">
      <AlertTriangle size={19} aria-hidden="true" />
      <strong>Detector output — not validated <span>(see Trust page)</span></strong>
      <ArrowRight size={17} aria-hidden="true" />
    </Link>
  )
}

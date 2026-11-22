import { AlertTriangle, ArrowRight } from 'lucide-react'
import { Link } from 'react-router-dom'

interface AiOutputBannerProps {
  visible: boolean
}

/** The one banner for pages that show detector numbers. Links to the evidence (Validation). */
export function AiOutputBanner({ visible }: AiOutputBannerProps) {
  if (!visible) return null

  return (
    <Link className="detector-validity-banner" to="/validation" role="status">
      <AlertTriangle size={19} aria-hidden="true" />
      <strong>AI output — not validated. <span>Vehicle numbers here come from the detector, which has not passed the human-count check. See evidence</span></strong>
      <ArrowRight size={17} aria-hidden="true" />
    </Link>
  )
}

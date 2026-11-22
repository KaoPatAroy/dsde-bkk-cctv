import { AlertTriangle, CheckCircle2, FlaskConical, MapPinned, ShieldCheck, TestTube2, Users } from 'lucide-react'

/**
 * One badge for where a number comes from. Plain terms used across the app:
 * - quality: "usable photo" = passed the photo quality check (not from the AI)
 * - human:   people counted vehicles in the same photos
 * - ai:      "AI output — not validated" (vehicle detector)
 * - records: crash-record counts (never risk)
 * - exploratory: a lead, not a finding
 * - mock:    generated data for interface work
 */
export type DataStatus = 'quality' | 'human' | 'ai' | 'records' | 'exploratory' | 'mock'

const config = {
  quality: { label: 'Photo quality check', icon: ShieldCheck, title: 'From the photo quality check, not from the AI. A missing photo is missing, not zero traffic.' },
  human: { label: 'People vs AI', icon: Users, title: 'People counted vehicles in the same photos the AI saw.' },
  ai: { label: 'AI output — not validated', icon: AlertTriangle, title: 'From the vehicle detector, which has not passed the human-count check. See the Validation page.' },
  records: { label: 'Crash-record counts', icon: MapPinned, title: 'Counts of crash records near cameras (MOT 2025–26), not risk and not a rate.' },
  exploratory: { label: 'Exploratory', icon: FlaskConical, title: 'Exploratory: one week, 100 cameras. A lead to check, not a finding.' },
  mock: { label: 'Mock data', icon: TestTube2, title: 'Generated numbers for interface work, not real data.' },
} as const

interface DataStatusBadgeProps {
  status: DataStatus
  /** For status="ai": true only when model_eval says the detector passed. */
  validated?: boolean
  size?: 'normal' | 'small'
}

export function DataStatusBadge({ status, validated = false, size = 'normal' }: DataStatusBadgeProps) {
  const passedAi = status === 'ai' && validated
  const { label, icon: Icon, title } = passedAi
    ? { label: 'AI output — passed human check', icon: CheckCircle2, title: 'The detector passed the pre-set human-count rule for at least one class.' }
    : config[status]
  return (
    <span className={`status-badge ${passedAi ? 'quality' : status}${size === 'small' ? ' small' : ''}`} title={title}>
      <Icon size={size === 'small' ? 11 : 13} aria-hidden="true" />
      {label}
    </span>
  )
}

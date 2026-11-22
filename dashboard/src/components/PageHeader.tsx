import type { ReactNode } from 'react'
import { CalendarDays } from 'lucide-react'

interface PageHeaderProps {
  title: string
  subtitle: string
  /** DataStatusBadge elements. */
  badges?: ReactNode
  /** One line, computed from the data. */
  headline?: ReactNode
  dateStart?: string
  dateEnd?: string
}

export function PageHeader({ title, subtitle, badges, headline, dateStart, dateEnd }: PageHeaderProps) {
  return (
    <header className="page-header">
      <div className="page-header-main">
        <div className="page-header-title">
          <h1>{title}</h1>
          <span className="page-subtitle">{subtitle}</span>
          {badges && <span className="page-header-badges">{badges}</span>}
        </div>
        {headline && <p className="page-headline">{headline}</p>}
      </div>
      {dateStart && dateEnd && <div className="page-period"><CalendarDays size={15} aria-hidden="true" /><span>Data week</span><strong>{dateStart} – {dateEnd}</strong></div>}
    </header>
  )
}

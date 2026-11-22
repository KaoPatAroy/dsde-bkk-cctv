import { Link } from 'react-router-dom'
import { SearchX } from 'lucide-react'
import { Card } from '../components/ui'

export function NotFoundPage({ message = 'This page is not part of the dashboard.' }: { message?: string }) {
  return (
    <Card className="not-found">
      <SearchX size={28} aria-hidden="true" />
      <h1>Not found</h1>
      <p>{message}</p>
      <p><Link to="/">Back to the overview</Link> · <Link to="/trust">All cameras</Link></p>
    </Card>
  )
}

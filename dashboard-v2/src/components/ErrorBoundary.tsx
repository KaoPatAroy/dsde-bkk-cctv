import { Component, type ErrorInfo, type ReactNode } from 'react'

interface Props {
  /** Changing this key (e.g. the URL) clears a caught error, so navigating away recovers. */
  resetKey: string
  compact?: boolean
  children: ReactNode
}

interface State {
  error: Error | null
  key: string
}

/** Catches a render error in one region so the rest of the app (top bar, navigation) keeps working. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, key: this.props.resetKey }

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    return props.resetKey !== state.key ? { error: null, key: props.resetKey } : null
  }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('View failed to render', error, info.componentStack)
  }

  render() {
    if (!this.state.error) return this.props.children
    if (this.props.compact) return <a href="#/" className="crumb-current">Overview</a>
    return (
      <div className="card not-found" role="alert">
        <h1>Something went wrong</h1>
        <p>This view could not be shown.</p>
        <p><a href="#/">Back to Overview</a></p>
      </div>
    )
  }
}

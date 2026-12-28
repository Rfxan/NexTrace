import { Component, type ErrorInfo, type ReactNode } from 'react'
import { ErrorState } from './Feedback'

interface Props {
  resetKey: string
  children: ReactNode
}

interface State {
  error: Error | null
}

/** Catches unexpected runtime errors inside a page so the sidebar & navigation never go blank. */
export class PageErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidUpdate(prevProps: Props) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.error) {
      this.setState({ error: null })
    }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Page render error:', error, info)
  }

  render() {
    if (this.state.error) {
      const msg = this.state.error.message || 'This page encountered an unexpected error.'
      const isOutdatedBackend = /reading '(map|keys|length)'|undefined/i.test(msg)
      return (
        <ErrorState
          message={
            isOutdatedBackend
              ? `${msg} — If you just pulled new code, restart the NexTrace server (python start.py) and refresh.`
              : msg
          }
          onRetry={() => window.location.reload()}
        />
      )
    }
    return this.props.children
  }
}

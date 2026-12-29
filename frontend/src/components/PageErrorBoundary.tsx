import { Component, type ErrorInfo, type ReactNode } from 'react'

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
      return <section className="ws-empty" role="alert"><h1>This page could not open</h1>
        <p>If NexTrace was just updated, close the window it runs in and start it again with <b>python start.py</b>. Your data is safe.</p>
        <button className="ws-button" onClick={() => window.location.reload()}>Try again</button></section>
    }
    return this.props.children
  }
}

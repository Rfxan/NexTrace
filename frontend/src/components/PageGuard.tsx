import { Component, type ReactNode } from 'react'

/** Keeps the menu on screen when one page fails, so nobody is left with a blank window. */
export class PageGuard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() {
    if (!this.state.failed) return this.props.children
    return <section className="ws-empty" role="alert"><h1>This page could not open</h1>
      <p>If NexTrace was just updated, close the window it runs in and start it again with <b>python start.py</b>. Your data is safe.</p>
      <button className="ws-button" onClick={() => location.reload()}>Try again</button></section>
  }
}

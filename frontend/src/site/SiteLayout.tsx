import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Logo } from '../components/Logo'
import { NexTraceChatbot } from '../workspace/NexTraceChatbot'
import './site.css'

export function SiteLayout({ children }: { children: ReactNode }) {
  return <div className="site">
    <header className="site-top"><Link to="/" aria-label="NexTrace home"><Logo /></Link>
      <nav aria-label="Site"><a href="/#how">How it works</a><a href="/#who">Who it is for</a><a href="/#data">Your data</a><a href="/#pricing">Pricing</a></nav>
      <Link className="site-button small" to="/today">Open the demo</Link></header>
    <main>{children}</main>
    <footer className="site-foot"><Logo /><p>Customer intelligence for companies that sell to other companies.</p>
      <nav aria-label="Footer"><Link to="/today">Demo</Link><a href="/#pricing">Pricing</a><Link to="/business">Business plan</Link></nav></footer>
    <NexTraceChatbot />
  </div>
}

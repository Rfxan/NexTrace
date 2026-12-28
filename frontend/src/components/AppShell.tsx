import { useCallback, useEffect, useMemo, useState } from 'react'
import { CalendarCheck, CircleHelp, Building2, Database, HelpCircle, LogOut, MapPin, Moon, Sun, UserPlus } from 'lucide-react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { useConnection } from '../hooks/useConnection'
import type { WorkspaceContext } from '../hooks/useWorkspace'
import { useApi } from '../hooks/useApi'
import { loadInfo, loadSession, signOut, type SessionState } from '../api/workspace'
import { SignIn } from '../workspace/SignIn'
import { ExplainGuideOverlay } from '../workspace/ExplainGuideOverlay'
import { day } from '../workspace/format'
import { Logo } from './Logo'
import '../workspace/workspace.css'

const main = [
  { to: '/today', label: 'Today', icon: CalendarCheck },
  { to: '/customers', label: 'Customers', icon: Building2 },
  { to: '/prospects', label: 'Lead Discovery', icon: UserPlus },
  { to: '/visits', label: 'Visits', icon: MapPin },
  { to: '/data', label: 'Data', icon: Database },
  { to: '/how', label: 'How it works', icon: CircleHelp, desk: true },
]
const advanced = [
  ['/accounts', 'Account explorer'], ['/territory', 'Territory map'], ['/leads', 'Lead analysis'],
  ['/next-need', 'Next needs'], ['/pathfinder', 'Pathfinder'], ['/trajectory', 'Account history'], ['/collect', 'Read a website'],
]

export function AppShell() {
  const first = useApi('session', loadSession)
  const [changed, setChanged] = useState<SessionState | null>(null)
  const session = changed ?? first.data
  if (first.loading) return null
  if (session?.sign_in_required && !session.person) return <SignIn onSignedIn={setChanged} />
  return <Shell session={session} onSignedOut={setChanged} />
}

function Shell({ session, onSignedOut }: { session?: SessionState; onSignedOut: (state: SessionState) => void }) {
  const [refreshVersion, setRefreshVersion] = useState(0)
  const [explainMode, setExplainMode] = useState(false)
  const toggleExplainMode = useCallback(() => setExplainMode((prev) => !prev), [])
  const { connection, refreshConnection } = useConnection()
  const refresh = useCallback(() => { refreshConnection(); setRefreshVersion((value) => value + 1) }, [refreshConnection])
  const workspace = useMemo(() => ({ connection, refreshVersion, refresh, canChange: session?.can_change ?? false, canManage: session?.can_manage ?? false }) satisfies WorkspaceContext, [connection, refreshVersion, refresh, session])
  const info = useApi(`info:${refreshVersion}`, loadInfo).data
  const { pathname } = useLocation()
  useEffect(() => { window.scrollTo(0, 0) }, [pathname])

  return (
    <div className="ws-shell">
      <a className="ws-skip" href="#content">Skip to content</a>
      <aside className="ws-side">
        <Link to="/" className="ws-brand" aria-label="NexTrace home"><Logo /></Link>
        <nav className="ws-nav" aria-label="Main navigation">
          {main.map(({ to, label, icon: Icon, desk }) => <NavLink key={to} to={to} className={({ isActive }) => `${isActive || to === '/data' && pathname === '/review' ? 'active' : ''}${desk ? ' desk' : ''}`}><Icon size={19} aria-hidden /><span>{label}</span></NavLink>)}
        </nav>
        <details className="ws-advanced" open={advanced.some(([to]) => pathname.startsWith(to)) || undefined}>
          <summary>Advanced tools</summary>
          <nav aria-label="Advanced tools">{advanced.map(([to, label]) => <NavLink key={to} to={to}>{label}</NavLink>)}</nav>
        </details>
        <div className="ws-foot">{session?.person && <button className="ws-theme" onClick={() => void signOut().then(onSignedOut)}><LogOut size={16} aria-hidden />Sign out {session.person.name}</button>}<ThemeButton /></div>
      </aside>
      <div className="ws-body">
        <div className="ws-bar">
          <Link to="/" className="ws-brand small" aria-label="NexTrace home"><Logo /></Link>
          {info?.supplier && <strong>{info.supplier}</strong>}
          {info && <span>{info.sample_data && <b title="Fictional companies, orders and signals">Sample data</b>} As of {day(info.as_of)}</span>}
          {connection.phase === 'disconnected' && <span role="status">Not connected</span>}
          <button
            type="button"
            data-explain-ignore="true"
            className={`ws-explain-toggle${explainMode ? ' active' : ''}`}
            aria-pressed={explainMode}
            aria-label={explainMode ? 'Exit explain' : 'Explain mode'}
            title={explainMode ? 'Turn off interactive Explain mode' : 'Click any element to learn what it does'}
            onClick={toggleExplainMode}
          >
            <HelpCircle size={15} aria-hidden />
            <span>{explainMode ? 'Exit explain' : 'Explain mode'}</span>
          </button>
        </div>
        <main id="content" className={[...main.map((m) => m.to), '/review', '/ask', '/enquiry'].some((to) => pathname.startsWith(to)) ? 'ws-main' : 'ws-main wide'}>
          <Outlet context={workspace} />
        </main>
      </div>
      <ExplainGuideOverlay active={explainMode} onExit={toggleExplainMode} />
    </div>
  )
}

function ThemeButton() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'))
  return <button className="ws-theme" onClick={() => {
    document.documentElement.classList.toggle('dark', !dark)
    try { localStorage.setItem('nextrace-theme', dark ? 'light' : 'dark') } catch { /* storage may be blocked */ }
    setDark(!dark)
  }}>{dark ? <Sun size={16} aria-hidden /> : <Moon size={16} aria-hidden />}{dark ? 'Light mode' : 'Dark mode'}</button>
}

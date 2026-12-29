import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CalendarCheck, CircleHelp, Building2, Database, HelpCircle, LogOut, MapPin, Moon, Sun, UserPlus } from 'lucide-react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { useConnection } from '../hooks/useConnection'
import type { WorkspaceContext } from '../hooks/useWorkspace'
import { useApi } from '../hooks/useApi'
import { useSavedChanges } from '../hooks/useSavedChanges'
import { loadInfo, loadSession, signOut, type SessionState } from '../api/workspace'
import { SignIn } from '../workspace/SignIn'
import { ExplainGuideOverlay } from '../workspace/ExplainGuideOverlay'
import { NexTraceChatbot } from '../workspace/NexTraceChatbot'
import { day } from '../workspace/format'
import { Logo } from './Logo'
import '../workspace/workspace.css'

const main = [
  { to: '/today', label: 'Today', icon: CalendarCheck },
  { to: '/customers', label: 'Customers', icon: Building2 },
  { to: '/prospects', label: 'Lead Discovery', icon: UserPlus },
  { to: '/segments', label: 'Territory & Segments', icon: MapPin },
  { to: '/data', label: 'Data', icon: Database },
  { to: '/how', label: 'How it works', icon: CircleHelp, desk: true },
]
const advanced = [
  ['/accounts', 'Account explorer'], ['/leads', 'Lead analysis'],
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
  const themeTriggerRef = useRef<(() => void) | null>(null)
  const registerThemeToggle = useCallback((fn: () => void) => { themeTriggerRef.current = fn }, [])
  const toggleThemeFromChat = useCallback(() => themeTriggerRef.current?.(), [])
  const { connection, refreshConnection } = useConnection()
  const reload = useCallback(() => { refreshConnection(); setRefreshVersion((value) => value + 1) }, [refreshConnection])
  const refresh = useSavedChanges(reload)
  const { data: info, error, loading } = useApi(`info:${refreshVersion}`, loadInfo)
  const workspace = useMemo(() => ({
    connection, refreshVersion, refresh, person: session?.person?.name ?? null, business: { data: info, error, loading },
    canChange: session?.can_change ?? false, canManage: session?.can_manage ?? false,
  }) satisfies WorkspaceContext, [connection, refreshVersion, refresh, session, info, error, loading])
  const { pathname } = useLocation()
  useEffect(() => { window.scrollTo(0, 0) }, [pathname])

  return (
    <div className="ws-shell">
      <a className="ws-skip" href="#content">Skip to content</a>
      <aside className="ws-side">
        <Link to="/" className="ws-brand" aria-label="NexTrace home"><Logo /></Link>
        <nav className="ws-nav" aria-label="Main navigation">
          {main.map(({ to, label, icon: Icon, desk }) => <NavLink key={to} to={to} className={({ isActive }) => `${isActive || to === '/data' && pathname === '/review' || to === '/segments' && pathname === '/territory' ? 'active' : ''}${desk ? ' desk' : ''}`}><Icon size={19} aria-hidden /><span>{label}</span></NavLink>)}
        </nav>
        <details className="ws-advanced" open={advanced.some(([to]) => pathname.startsWith(to)) || undefined}>
          <summary>Advanced tools</summary>
          <nav aria-label="Advanced tools">{advanced.map(([to, label]) => <NavLink key={to} to={to}>{label}</NavLink>)}</nav>
        </details>
        <div className="ws-foot">{session?.person && <button className="ws-theme" onClick={() => void signOut().then(onSignedOut)}><LogOut size={16} aria-hidden />Sign out {session.person.name}</button>}<ThemeButton onRegisterToggle={registerThemeToggle} /></div>
      </aside>
      <div className="ws-body">
        <div className="ws-bar">
          <Link to="/" className="ws-brand small" aria-label="NexTrace home"><Logo /></Link>
          {info?.supplier && <strong>{info.supplier}</strong>}
          {info && <span>{info.sample_data && <b title="Fictional companies, orders and signals">Sample data</b>}{info.practice && <Link to="/live" title="A throwaway copy. Your saved workspace is not changed"><b>Practice copy</b></Link>} As of {day(info.as_of)}</span>}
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
        <main id="content" className={[...main.map((m) => m.to).filter((to) => to !== '/segments'), '/review', '/ask', '/enquiry', '/live'].some((to) => pathname.startsWith(to)) ? 'ws-main' : 'ws-main wide'}>
          <Outlet context={workspace} />
        </main>
      </div>
      <ExplainGuideOverlay active={explainMode} onExit={toggleExplainMode} />
      <NexTraceChatbot
        explainMode={explainMode}
        onSetExplainMode={setExplainMode}
        onToggleTheme={toggleThemeFromChat}
      />
    </div>
  )
}

function ThemeButton({ onRegisterToggle }: { onRegisterToggle: (fn: () => void) => void }) {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'))
  const [switching, setSwitching] = useState(false)
  const btnRef = useRef<HTMLButtonElement>(null)

  const toggleTheme = useCallback(() => {
    const root = document.documentElement
    const next = !root.classList.contains('dark')
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches

    const applyTheme = () => {
      root.classList.toggle('dark', next)
      try { localStorage.setItem('nextrace-theme', next ? 'dark' : 'light') } catch { /* storage may be blocked */ }
      setDark(next)
    }

    setSwitching(true)
    window.setTimeout(() => setSwitching(false), 450)

    const docWithVT = document as Document & {
      startViewTransition?: (cb: () => void) => { ready: Promise<void>; finished: Promise<void> }
    }

    if (!reduced && typeof docWithVT.startViewTransition === 'function' && btnRef.current) {
      const rect = btnRef.current.getBoundingClientRect()
      const x = rect.left + rect.width / 2
      const y = rect.top + rect.height / 2
      const endRadius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y))

      const transition = docWithVT.startViewTransition(applyTheme)
      void transition.ready.then(() => {
        document.documentElement.animate(
          {
            clipPath: [
              `circle(0px at ${x}px ${y}px)`,
              `circle(${endRadius}px at ${x}px ${y}px)`,
            ],
          },
          {
            duration: 520,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            pseudoElement: '::view-transition-new(root)',
          },
        )
      }).catch(() => { /* ignore aborted transition */ })
      return
    }

    root.classList.add('nx-theme-animating')
    applyTheme()
    window.setTimeout(() => root.classList.remove('nx-theme-animating'), 420)
  }, [])

  useEffect(() => {
    onRegisterToggle(toggleTheme)
  }, [onRegisterToggle, toggleTheme])

  return (
    <button ref={btnRef} className="ws-theme" data-switching={switching} onClick={toggleTheme}>
      <span className="ws-theme-icon" aria-hidden>{dark ? <Sun size={16} /> : <Moon size={16} />}</span>
      <span>{dark ? 'Light mode' : 'Dark mode'}</span>
    </button>
  )
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  BookOpen,
  Building2,
  CalendarCheck,
  Database,
  GitMerge,
  HelpCircle,
  LogOut,
  MapPin,
  Moon,
  Plus,
  Sun,
  UserPlus,
} from 'lucide-react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { useConnection } from '../hooks/useConnection'
import type { WorkspaceContext } from '../hooks/useWorkspace'
import { useApi } from '../hooks/useApi'
import { loadData, loadInfo, loadSession, signOut, type SessionState } from '../api/workspace'
import { SignIn } from '../workspace/SignIn'
import { QuickEnquiryDrawer } from '../workspace/QuickEnquiryDrawer'
import { ExplainGuideOverlay } from '../workspace/ExplainGuideOverlay'
import { day } from '../workspace/format'
import { Logo } from './Logo'
import '../workspace/workspace.css'

const daily = [
  { to: '/today', label: 'Today', icon: CalendarCheck },
  { to: '/customers', label: 'Customers', icon: Building2 },
  { to: '/prospects', label: 'Leads', icon: UserPlus },
  { to: '/visits', label: 'Visits', icon: MapPin },
]
const trust = [
  { to: '/review', label: 'Review', icon: GitMerge, desk: true },
  { to: '/data', label: 'Data', icon: Database },
  { to: '/how-it-works', label: 'How it works', icon: BookOpen },
]
const advanced = [
  ['/accounts', 'Account explorer'],
  ['/territory', 'Territory map'],
  ['/leads', 'Lead analysis'],
  ['/next-need', 'Next needs'],
  ['/pathfinder', 'Pathfinder'],
  ['/trajectory', 'Account history'],
  ['/collect', 'Read a website'],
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
  const [explainMode, setExplainMode] = useState(() => {
    try { return localStorage.getItem('nextrace-explain') === '1' } catch { return false }
  })
  const [enquiryOpen, setEnquiryOpen] = useState(false)
  const [enquiryName, setEnquiryName] = useState('')
  const { connection, refreshConnection } = useConnection()
  const refresh = useCallback(() => {
    refreshConnection()
    setRefreshVersion((value) => value + 1)
  }, [refreshConnection])
  const toggleExplainMode = useCallback(() => {
    setExplainMode((prev) => {
      const next = !prev
      try { localStorage.setItem('nextrace-explain', next ? '1' : '0') } catch { /* storage may be blocked */ }
      return next
    })
  }, [])
  const openEnquiry = useCallback((prefillName = '') => {
    setEnquiryName(prefillName)
    setEnquiryOpen(true)
  }, [])

  const workspace = useMemo(
    () =>
      ({
        connection,
        refreshVersion,
        refresh,
        canChange: session?.can_change ?? false,
        canManage: session?.can_manage ?? false,
        explainMode,
        toggleExplainMode,
        openEnquiry,
      }) satisfies WorkspaceContext,
    [connection, refreshVersion, refresh, session, explainMode, toggleExplainMode, openEnquiry],
  )

  const info = useApi(`info:${refreshVersion}`, loadInfo).data
  const dataSummary = useApi(`nav-data:${refreshVersion}`, loadData).data
  const reviewCount = dataSummary?.to_review ?? 0
  const { pathname } = useLocation()
  useEffect(() => { window.scrollTo(0, 0) }, [pathname])

  const narrowRoutes = [...daily, ...trust].map((m) => m.to).concat(['/ask', '/enquiry'])

  return (
    <div className="ws-shell">
      <a className="ws-skip" href="#content">Skip to content</a>
      <aside className="ws-side">
        <Link to="/" className="ws-brand" aria-label="NexTrace home"><Logo /></Link>

        <div className="ws-nav-group">
          <span className="ws-nav-label">Daily work</span>
          <nav className="ws-nav" aria-label="Daily navigation">
            {daily.map(({ to, label, icon: Icon }) => (
              <NavLink key={to} to={to} className={({ isActive }) => (isActive ? 'active' : '')}>
                <Icon size={18} aria-hidden />
                <span>{label}</span>
              </NavLink>
            ))}
          </nav>
        </div>

        <div className="ws-nav-group">
          <span className="ws-nav-label">Data &amp; logic</span>
          <nav className="ws-nav" aria-label="Data and logic navigation">
            {trust.map(({ to, label, icon: Icon, desk }) => (
              <NavLink key={to} to={to} className={({ isActive }) => `${isActive ? 'active' : ''}${desk ? ' desk' : ''}`}>
                <Icon size={18} aria-hidden />
                <span>{label}</span>
                {to === '/review' && reviewCount > 0 && <b className="ws-nav-badge">{reviewCount}</b>}
              </NavLink>
            ))}
          </nav>
        </div>

        <details className="ws-advanced" open={advanced.some(([to]) => pathname.startsWith(to)) || undefined}>
          <summary>Deep analysis</summary>
          <nav aria-label="Deep analysis tools">
            {advanced.map(([to, label]) => <NavLink key={to} to={to}>{label}</NavLink>)}
          </nav>
        </details>

        <div className="ws-foot">
          {session?.person && (
            <button className="ws-theme" onClick={() => void signOut().then(onSignedOut)}>
              <LogOut size={16} aria-hidden />
              Sign out {session.person.name}
            </button>
          )}
          <ThemeButton />
        </div>
      </aside>

      <div className="ws-body">
        <div className="ws-bar">
          <Link to="/" className="ws-brand small" aria-label="NexTrace home"><Logo /></Link>
          {info?.supplier && <strong>{info.supplier}</strong>}
          {info && (
            <span className="ws-bar-meta">
              {info.sample_data && <b title="Fictional companies, orders and signals">Sample data</b>}
              As of {day(info.as_of)}
            </span>
          )}
          {connection.phase === 'disconnected' && <span role="status">Not connected</span>}
          <div className="ws-bar-actions">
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
            <button
              type="button"
              className="ws-button small accent"
              onClick={() => openEnquiry()}
            >
              <Plus size={15} aria-hidden />
              <span>Add enquiry</span>
            </button>
          </div>
        </div>
        <main id="content" className={narrowRoutes.some((to) => pathname.startsWith(to)) ? 'ws-main' : 'ws-main wide'}>
          <Outlet context={workspace} />
        </main>
      </div>
      <QuickEnquiryDrawer
        open={enquiryOpen}
        initialName={enquiryName}
        canChange={workspace.canChange}
        refresh={workspace.refresh}
        onClose={() => setEnquiryOpen(false)}
      />
      <ExplainGuideOverlay
        active={explainMode}
        onExit={toggleExplainMode}
      />
    </div>
  )
}

function ThemeButton() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'))
  const [switching, setSwitching] = useState(false)
  const btnRef = useRef<HTMLButtonElement>(null)

  function toggleTheme() {
    const next = !dark
    const root = document.documentElement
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
  }

  return (
    <button ref={btnRef} className="ws-theme" data-switching={switching} onClick={toggleTheme}>
      <span className="ws-theme-icon" aria-hidden>{dark ? <Sun size={16} /> : <Moon size={16} />}</span>
      <span>{dark ? 'Light mode' : 'Dark mode'}</span>
    </button>
  )
}

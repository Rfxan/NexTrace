import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import type { ApiState } from '../hooks/useApi'
import { ErrorState, LoadingState } from '../components/Feedback'

export function Heading({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return <header className="ws-heading"><div><h1>{title}</h1>{children && <p>{children}</p>}</div>{action}</header>
}
const tones: Record<string, string> = {
  Active: 'good', Strong: 'good', 'Reorder due': 'warn', 'Buying now': 'hot', 'Gone quiet': 'bad',
}
export function Tag({ children, icon: Icon }: { children: string; icon?: LucideIcon }) {
  return <span className={`ws-tag ${tones[children] ?? ''}`}>{Icon && <Icon size={14} aria-hidden />}{children}</span>
}
/** One view at a time. The first is the reason people open the page, the rest are a click away. */
export function Views({ label, views, value, onChange }: { label: string; views: readonly (readonly [string, string])[]; value: string; onChange: (id: string) => void }) {
  return <div className="ws-tabs" role="group" aria-label={label}>{views.map(([id, name]) => <button key={id} aria-pressed={value === id} onClick={() => onChange(id)}>{name}</button>)}</div>
}
export function Loaded<T>({ state, retry, children }: { state: ApiState<T>; retry: () => void; children: (data: T) => ReactNode }) {
  if (state.error) return <ErrorState message={state.error.message} onRetry={retry} />
  if (!state.data) return <LoadingState message="Loading…" />
  return children(state.data)
}
export function Notice({ tone = '', children }: { tone?: 'good' | 'warn' | 'bad' | ''; children: ReactNode }) {
  return <div className={`ws-notice ${tone}`} role="status">{children}</div>
}
export function Empty({ title, children }: { title: string; children: ReactNode }) {
  return <div className="ws-empty"><strong>{title}</strong><p>{children}</p></div>
}

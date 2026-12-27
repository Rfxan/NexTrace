import { useState } from 'react'
import { signIn, type SessionState } from '../api/workspace'
import { Logo } from '../components/Logo'
import { useTitle } from './format'
import './workspace.css'

export function SignIn({ onSignedIn }: { onSignedIn: (state: SessionState) => void }) {
  useTitle('Sign in')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit() {
    setBusy(true); setError('')
    try { onSignedIn(await signIn(name.trim(), password)) } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not sign in. Try again.'); setBusy(false)
    }
  }
  return <main className="ws-signin"><Logo />
    <form className="ws-form" onSubmit={(event) => { event.preventDefault(); void submit() }}>
      <h1>Sign in</h1>
      <label>Name<input value={name} autoComplete="username" autoCapitalize="none" required maxLength={80} onChange={(e) => setName(e.target.value)} /></label>
      <label>Password<input type="password" value={password} autoComplete="current-password" required maxLength={200} onChange={(e) => setPassword(e.target.value)} /></label>
      {error && <p className="ws-error" role="alert">{error}</p>}
      <button className="ws-button" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      <p className="ws-muted">Ask your manager if you need an account.</p>
    </form></main>
}

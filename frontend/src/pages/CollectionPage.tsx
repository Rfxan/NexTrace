import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, ExternalLink, Globe, Sparkles } from 'lucide-react'
import { API_BASE_URL } from '../api/client'
import { PageHeading } from '../components/Feedback'
import { useWorkspace } from '../hooks/useWorkspace'
import './collection.css'

interface Status {
  claude_configured: boolean
  claude_model?: string | null
  live_workspace: boolean
  public_company_count: number
}

interface FactItem {
  field: string
  value: string
  quote: string
}

interface ExistingMatch {
  company_id: string
  name: string
  match_reason: string
}

interface Draft {
  token: string
  url: string
  pages_scanned?: string[]
  collected_at: string
  provider: string
  existing_match?: ExistingMatch | null
  facts: FactItem[]
}

const GROUPS: Array<{ key: string; title: string; fields: string[] }> = [
  { key: 'about', title: 'About', fields: ['description'] },
  { key: 'profile', title: 'Industry & size', fields: ['industry', 'company_size'] },
  { key: 'capabilities', title: 'Capabilities & offerings', fields: ['capability'] },
  { key: 'signals', title: 'Projects, tenders & expansion', fields: ['project', 'tender', 'expansion'] },
  { key: 'hiring', title: 'Hiring signals', fields: ['hiring'] },
]

function normalizeWebsiteUrl(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  if (/^https?:\/\//i.test(trimmed)) return trimmed
  return `https://${trimmed}`
}

async function request<T>(path: string, body?: object, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`${API_BASE_URL}/collection/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json', 'X-NexTrace-Import': '1' } : {},
    body: body ? JSON.stringify(body) : undefined,
    signal,
  })
  const data = await response.json()
  if (!response.ok) throw new Error(typeof data.detail === 'string' ? data.detail : `Request failed (${response.status})`)
  return data as T
}

export default function CollectionPage() {
  const { refresh } = useWorkspace()
  const [status, setStatus] = useState<Status | null>(null)
  const [url, setUrl] = useState('')
  const [provider, setProvider] = useState<'metadata' | 'claude'>('metadata')
  const [draft, setDraft] = useState<Draft | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [company, setCompany] = useState<string | null>(null)
  const abort = useRef<AbortController | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    request<Status>('status', undefined, controller.signal)
      .then(s => {
        setStatus(s)
        if (s.claude_configured) setProvider('claude')
      })
      .catch(e => {
        if (!controller.signal.aborted) setError(String(e.message))
      })
    return () => { controller.abort(); abort.current?.abort() }
  }, [])

  const nameFact = useMemo(() => draft?.facts.find(f => f.field === 'name')?.value || null, [draft])
  const groupedFacts = useMemo(() => {
    if (!draft) return []
    return GROUPS
      .map(g => ({
        ...g,
        items: draft.facts.filter(f => g.fields.includes(f.field)),
      }))
      .filter(g => g.items.length > 0)
  }, [draft])

  async function collect() {
    const normalized = normalizeWebsiteUrl(url)
    setUrl(normalized)
    const controller = new AbortController()
    abort.current = controller
    setBusy(true); setError(''); setDraft(null); setCompany(null)
    try {
      setDraft(await request<Draft>('preview', { url: normalized, provider }, controller.signal))
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'Collection failed')
    } finally {
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  async function save() {
    if (!draft) return
    const controller = new AbortController()
    abort.current = controller
    setBusy(true); setError('')
    try {
      const result = await request<{ company_id: string }>('import', { token: draft.token }, controller.signal)
      setCompany(result.company_id); setDraft(null); refresh()
      setStatus(await request<Status>('status', undefined, controller.signal))
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'Import failed')
    } finally {
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  return (
    <div className="collection-page">
      <PageHeading
        title="Read a website"
        description="Read a company’s public pages and pull out source-backed facts, each tied to an exact quote."
      />

      <section className="collection-panel">
        <div className="collection-status">
          <strong>{status?.live_workspace ? 'Live workspace' : 'Preview mode'}</strong>
          <span>
            {status ? `${status.public_company_count} public company accounts` : 'Checking connection…'}
            {status?.claude_configured ? ' · Claude ready' : ''}
          </span>
        </div>

        {status && !status.live_workspace && (
          <p className="collection-hint" role="status">
            You can preview any public HTTPS website right now. Importing permanently requires a separate live workspace.
          </p>
        )}

        <form onSubmit={event => { event.preventDefault(); void collect() }}>
          <div className="collection-grid">
            <div className="collection-field">
              <label htmlFor="company-website">Company website or About page</label>
              <input
                id="company-website"
                type="text"
                inputMode="url"
                required
                placeholder="https://company.com/about (or company.com)"
                value={url}
                disabled={busy}
                onChange={event => { setUrl(event.target.value); setDraft(null); setCompany(null) }}
              />
            </div>
            <div className="collection-field">
              <label htmlFor="company-extractor">Extraction method</label>
              <select
                id="company-extractor"
                value={provider}
                disabled={busy}
                onChange={event => { setProvider(event.target.value as 'metadata' | 'claude'); setDraft(null) }}
              >
                <option value="claude" disabled={!status?.claude_configured}>
                  Claude AI · {status?.claude_configured ? 'rich extraction (recommended)' : 'needs ANTHROPIC_API_KEY'}
                </option>
                <option value="metadata">Website metadata · basic name &amp; description</option>
              </select>
            </div>
          </div>

          <div className="collection-actions">
            <button type="submit" className="collection-primary" disabled={busy || !status}>
              {busy ? 'Reading website…' : 'Collect and preview'}
            </button>
            <span className="collection-meta-note">
              Reads the homepage plus up to 2 key pages (About, Products, Services) while obeying robots.txt.
            </span>
          </div>
        </form>
      </section>

      {error && (
        <div className="collection-error" role="alert">
          <strong>Could not read that website</strong>
          <p>{error}</p>
          <small>Tip: try pasting the site’s <code>/about</code> page directly, or switch between Claude AI and Website metadata.</small>
        </div>
      )}

      {company && (
        <section className="collection-panel" role="status">
          <h2><CheckCircle2 size={20} aria-hidden="true"/> Company imported</h2>
          <p>Review source evidence, business signals, and possible product matches in the account brief.</p>
          <div className="collection-actions">
            <Link className="collection-primary" to={`/accounts/${company}`}>Open account</Link>
            <Link className="collection-secondary" to={`/accounts/${company}?tab=graph`}>Explore graph</Link>
          </div>
        </section>
      )}

      {draft && (
        <section className="collection-panel collection-results">
          <div className="collection-snapshot">
            <div>
              <span className="collection-kicker">
                {draft.provider === 'claude' ? <><Sparkles size={13} aria-hidden="true"/> Extracted by Claude</> : <><Globe size={13} aria-hidden="true"/> Extracted from metadata</>}
                {' · '}Verified against source text
              </span>
              <h2>{nameFact || 'Company preview'}</h2>
              <p className="collection-url">
                <a href={draft.url} target="_blank" rel="noreferrer">
                  {draft.url} <ExternalLink size={13} aria-hidden="true"/>
                </a>
                <span>Collected {new Date(draft.collected_at).toLocaleString()}</span>
              </p>
            </div>
            <div className="collection-count">
              <strong>{draft.facts.length}</strong>
              <small>{draft.facts.length === 1 ? 'fact found' : 'facts found'}</small>
            </div>
          </div>

          {draft.pages_scanned && draft.pages_scanned.length > 0 && (
            <div className="collection-pages">
              <span>Pages read:</span>
              {draft.pages_scanned.map(pageUrl => {
                let label: string
                try { label = new URL(pageUrl).pathname || '/' } catch { label = pageUrl }
                return (
                  <a key={pageUrl} href={pageUrl} target="_blank" rel="noreferrer" className="collection-pill">
                    {label}
                  </a>
                )
              })}
            </div>
          )}

          {draft.existing_match && (
            <div className="collection-duplicate" role="status">
              <strong>Already in your workspace:</strong> {draft.existing_match.name} ({draft.existing_match.match_reason}).{' '}
              <Link to={`/customers/${draft.existing_match.company_id}`}>Open existing profile →</Link>
            </div>
          )}

          {groupedFacts.length > 0 ? (
            <div className="collection-groups">
              {groupedFacts.map(group => (
                <section key={group.key} className="collection-group">
                  <div className="collection-group-head">
                    <h3>{group.title}</h3>
                    <span>{group.items.length}</span>
                  </div>
                  <div className="collection-facts">
                    {group.items.map((fact, index) => {
                      const showQuote = fact.quote.trim().toLowerCase() !== fact.value.trim().toLowerCase()
                      return (
                        <article key={index}>
                          <span className="collection-field-tag">{fact.field.replace('_', ' ')}</span>
                          <p className="collection-fact-value">{fact.value}</p>
                          {showQuote && (
                            <details className="collection-quote">
                              <summary>Source quote</summary>
                              <blockquote>{fact.quote}</blockquote>
                            </details>
                          )}
                        </article>
                      )
                    })}
                  </div>
                </section>
              ))}
            </div>
          ) : (
            <p className="collection-hint">
              Only the company name was found on this page. Try pasting its <code>/about</code> or <code>/products</code> page for richer details.
            </p>
          )}

          <div className="collection-actions collection-footer">
            <button
              type="button"
              className="collection-primary"
              disabled={busy || !status?.live_workspace}
              onClick={() => void save()}
            >
              {busy ? 'Importing…' : 'Import reviewed facts'}
            </button>
            <button
              type="button"
              className="collection-secondary"
              disabled={busy}
              onClick={() => setDraft(null)}
            >
              Clear preview
            </button>
            {!status?.live_workspace && (
              <span className="collection-meta-note">Importing is disabled in sample/practice preview mode.</span>
            )}
          </div>
        </section>
      )}
    </div>
  )
}

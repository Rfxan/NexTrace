import { useState } from 'react'
import { CalendarClock, MapPin, Package, PhoneCall, Search } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { searchWorkspace, type SearchResult } from '../api/workspace'
import { useWorkspace } from '../hooks/useWorkspace'
import { about } from './format'

const examples = [
  { q: 'who should I call today', icon: PhoneCall },
  { q: 'customers in Pune', icon: MapPin },
  { q: 'no order in 90 days', icon: CalendarClock },
  { q: 'who bought sensors last month', icon: Package },
]

export function SearchBox({ start = '' }: { start?: string }) {
  const [query, setQuery] = useState(start)
  const [result, setResult] = useState<SearchResult | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()
  const { openEnquiry } = useWorkspace()

  async function submit() {
    const q = query.trim()
    if (!q || busy) return
    setBusy(true); setError(''); setResult(null)
    try {
      const found = await searchWorkspace(q)
      if (found.kind === 'question') navigate(`/ask?q=${encodeURIComponent(q)}`)
      else if (found.kind === 'pin') navigate(`/visits?pin=${found.pin_code}`)
      else if (found.companies.length === 1) navigate(`/customers/${found.companies[0].id}`)
      else setResult(found)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Search failed. Please try again.')
    } finally { setBusy(false) }
  }
  return (
    <div className="ws-search">
      <form role="search" onSubmit={(event) => { event.preventDefault(); void submit() }}>
        <Search size={18} aria-hidden />
        <input aria-label="Search by company, GSTIN, email, phone, PIN code or a question" value={query} maxLength={200}
          placeholder="Company, GSTIN, phone, PIN or a question"
          onChange={(event) => { setQuery(event.target.value); setResult(null); setError('') }} />
        <button className="ws-button" disabled={busy}>{busy ? 'Searching…' : 'Search'}</button>
      </form>
      {!start && (
        <div className="ws-examples" aria-label="Suggested searches">
          <span className="ws-examples-label">Try asking</span>
          {examples.map(({ q, icon: Icon }) => (
            <Link key={q} className="ws-chip" to={`/ask?q=${encodeURIComponent(q)}`}>
              <Icon size={13} aria-hidden />
              <span>{q}</span>
            </Link>
          ))}
        </div>
      )}
      <div aria-live="polite">
        {error && <p className="ws-search-note">{error}</p>}
        {result?.kind === 'pin_unknown' && <p className="ws-search-note">
          No companies on record at PIN {result.pin_code}{result.area?.place && ` (${result.area.place})`}.
          {result.area && !result.area.place && ' It does not match any Indian city or state we know, so check the number.'}
          {result.area?.near && <> Nearest: <Link to={`/visits?pin=${result.area.near.pin}`}>{result.area.near.companies} {result.area.near.companies === 1 ? 'company' : 'companies'} with PIN codes starting {result.area.near.pin}</Link></>}
          {result.suggestions.length > 0 && <> One digit away: {result.suggestions.map((pin) =>
            <Link key={pin} to={`/visits?pin=${pin}`}>{pin}</Link>)}</>}
        </p>}
        {result?.kind === 'company' && !result.companies.length &&
          (result.waiting ? <p className="ws-search-note">{result.waiting} {result.waiting === 1 ? 'record' : 'records'} under this name could not be matched to a company with confidence. <Link to="/review">Decide who it is</Link></p>
            : <p className="ws-search-note"><b>Unknown.</b> Nothing in your data matches “{query.trim()}”, so there is nothing to show yet. Check the spelling, or <button type="button" className="ws-plain" onClick={() => openEnquiry(query.trim())}>add it as an enquiry</button></p>)}
        {!!result?.companies.length && <ul className="ws-search-results">
          {result.companies.map((company) => <li key={company.id}>
            <Link to={`/customers/${company.id}`}><strong>{company.name}</strong><span>{about(company)}</span></Link>
          </li>)}
          {result.question && <li><Link to={`/ask?q=${encodeURIComponent(query.trim())}`}><strong>See all: {result.question}</strong><span>As a list, by value</span></Link></li>}
        </ul>}
      </div>
    </div>
  )
}

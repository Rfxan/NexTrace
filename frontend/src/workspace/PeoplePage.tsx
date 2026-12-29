import { useState } from 'react'
import { clearExpired, deletePerson, findPerson, loadData, type FoundPerson } from '../api/workspace'
import { useApi } from '../hooks/useApi'
import { useWorkspace } from '../hooks/useWorkspace'
import { DataTabs } from './DataTabs'
import { day, useTitle } from './format'
import { Heading, Loaded, Notice } from './parts'

export default function PeoplePage() {
  useTitle('Personal data')
  const { refreshVersion, refresh, canManage } = useWorkspace()
  const state = useApi(`data:${refreshVersion}`, loadData)
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<{ query: string; items: FoundPerson[] } | null>(null)
  const [sure, setSure] = useState(false)
  const [whole, setWhole] = useState(false)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function run<T>(job: () => Promise<T>, then: (value: T) => void) {
    setBusy(true); setError(''); setNote('')
    try { then(await job()) } catch (reason) { setError(reason instanceof Error ? reason.message : 'Nothing was changed.') } finally { setBusy(false) }
  }
  const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
  const names = (kind: FoundPerson['customer']) => [...new Map((found?.items ?? []).filter((f) => f.customer === kind).map((f) => [f.company_id ?? f.name, f.company ?? f.name])).values()]
  const theirs = names('theirs'), maybe = names('maybe')
  return <>
    <Heading title="Your data">Review personal records and when they’re due for deletion.</Heading>
    <DataTabs />
    <section className="ws-panel nx-lookup"><h2>Find a person</h2><p className="ws-muted">Enter an exact name, email, phone number, device ID or IP address.</p>
      <form className="ws-buttons" onSubmit={(event) => { event.preventDefault(); setSure(false); setWhole(false); const q = query.trim(); void run(() => findPerson(q), ({ items }) => setFound({ query: q, items })) }}>
        <input className="ws-field grow" aria-label="Full name, email, phone, device ID or IP address" disabled={busy || !canManage} placeholder="Search personal records" required minLength={3} maxLength={200} value={query} onChange={(e) => { setQuery(e.target.value); setError(''); setNote(''); setFound(null) }} />
        <button className="ws-button" disabled={busy || !canManage}>Find</button></form>
      {!canManage && <p className="ws-muted">Only a manager can look up or delete a person.</p>}
      {error && <Notice tone="bad">{error}</Notice>}{note && <Notice tone="good">{note}</Notice>}
      {found && (found.items.length ? <>
        <ul className="ws-lines">{found.items.map((f) => <li key={`${f.kind}-${f.id}`}><strong>{[f.name, f.email, f.phone].filter(Boolean).join(', ')}</strong>
          <span>{{ contact: 'Contact', record: 'On an order or account record', device: 'A device that visited your website', address: 'An IP address that visited your website' }[f.kind]}{f.company && ` at ${f.company}`}, from {f.source}. Kept to: {f.purpose.toLowerCase()}{f.keep_until && `, until ${day(f.keep_until)}`}{f.visits > 0 && `. Linked to ${count(f.visits, 'website visit', 'website visits')}`}.</span></li>)}</ul>
        {found.items.some((f) => f.kind === 'address') && <Notice tone="warn">One office can share an IP address, so this deletes every visit made from it. Use an email or device ID to be exact.</Notice>}
        {theirs.length > 1 && <Notice tone="warn">{theirs.length} customers have this name, and all of them would go. Search by phone or email to pick one.</Notice>}
        <p>Deleting removes this person's details, their website visits and any suggestion based on them. {theirs.length ? 'They trade in their own name, so the customer leaves every list too. Its order totals stay, without a name.' : "The company's orders stay."} It cannot be undone.</p>
        {maybe.length > 0 && <label className="ws-tick"><input type="checkbox" checked={whole} onChange={(e) => setWhole(e.target.checked)} /> {maybe.join(' and ')} is this person's own name, so delete that customer's name, address and GSTIN too</label>}
        {sure ? <div className="ws-buttons"><button className="ws-button danger" disabled={busy} onClick={() => void run(() => deletePerson(found.query, whole), (r) => {
          setFound(null); setQuery(''); setSure(false); setWhole(false); refresh()
          setNote(`Deleted. ${count(r.deleted_contacts, 'contact', 'contacts')} removed, ${count(r.cleaned_records, 'record', 'records')} cleaned and ${count(r.deleted_visits, 'visit', 'visits')} erased.${r.closed_customers ? ` ${count(r.closed_customers, 'customer', 'customers')} left every list.` : ''}`)
        })}>{busy ? 'Deleting…' : 'Yes, delete for good'}</button><button className="ws-button quiet" onClick={() => setSure(false)}>Cancel</button></div>
          : <button className="ws-button quiet" onClick={() => setSure(true)}>Delete this person's data</button>}
      </> : <p>No person is held under exactly that. A registered company, such as one ending in Pvt Ltd, is not a person.</p>)}</section>
    <Loaded state={state} retry={refresh}>{({ privacy }) => <section><h2 className="ws-subhead">Retention schedule</h2>
      <table className="nx-ledger"><thead><tr><th>Record type</th><th>Purpose</th><th>Records</th><th>Next deletion due</th></tr></thead>
        <tbody>{privacy.held.map(h => <tr key={h.what + h.purpose}>
          <th scope="row">{h.what}</th><td data-label="Purpose">{h.purpose}</td>
          <td data-label="Records"><strong>{h.total.toLocaleString('en-IN')}</strong></td>
          <td data-label="Deletion due">{h.expired > 0 ? <strong>{h.expired} overdue</strong> : h.next_expiry ? day(h.next_expiry) : 'No date set'}</td>
        </tr>)}</tbody></table>
      {!privacy.held.length && <p>No personal records on file.</p>}
      {privacy.held.some((h) => h.expired > 0) && canManage && <button className="ws-button quiet" disabled={busy} onClick={() => void run(clearExpired, (r) => {
        refresh(); setNote(`${count(r.deleted_contacts, 'contact', 'contacts')} and ${count(r.deleted_visits, 'visit', 'visits')} past their date were deleted.`) })}>Delete everything past its date</button>}
      <p className="ws-muted ws-after">{privacy.requests.length ? `Last deletion: ${day(privacy.requests[0].completed_at)}. The log keeps the date and counts, never who it was.` : 'No deletions yet. The log will keep the date and counts, never who it was.'}</p></section>}</Loaded>
  </>
}

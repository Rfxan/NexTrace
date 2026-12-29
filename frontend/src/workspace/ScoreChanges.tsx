import { Link } from 'react-router-dom'
import { ArrowDown, ArrowUp, Equal, Minus, Plus, X } from 'lucide-react'
import { restartPractice, loadChanges, type LeadChange, type LeadEffect, type ProductChange, type RecommendationChange } from '../api/workspace'
import { useApi } from '../hooks/useApi'
import { CHECK_SECONDS, useWorkspace } from '../hooks/useWorkspace'
import { useMemo, useState } from 'react'
import { happenedAt, moment } from './format'

const icons = { new: Plus, up: ArrowUp, down: ArrowDown, same: Equal, removed: X, unavailable: Minus }
const points = (value: number | null) => value === null ? 'none' : value.toFixed(2)
function place(p: ProductChange) {
  if (p.movement === 'new') return `Newly ranked, number ${p.rank_after}`
  if (p.movement === 'removed') return `No longer eligible. Was number ${p.rank_before}`
  if (p.movement === 'unavailable') return 'Insufficient evidence'
  return p.movement === 'same' ? `No change in place, number ${p.rank_after}` : `Moved ${p.movement} from number ${p.rank_before} to ${p.rank_after}`
}
const signed = (value: number) => `${value > 0 ? '+' : ''}${value.toFixed(2)}`
const LISTED = 6
const happened = ({ trigger: t }: RecommendationChange) => `${t.label}${t.more ? ` and ${t.more} more` : ''}`

/** Each product before and after one saved change. The numbers come from the server; nothing is worked out here. */
export function ScoreChanges({ change, title }: { change: RecommendationChange; title?: string }) {
  const all = change.products.filter((p) => p.triggered || p.score_before !== p.score_after)
  // Evidence too thin to rank a product is counted, unless it is the product the record was about.
  const thin = all.filter((p) => !p.triggered && p.movement === 'unavailable'), moved = all.filter((p) => !thin.includes(p)), rows = moved.slice(0, LISTED)
  const shifted = change.products.filter((p) => !all.includes(p) && p.rank_before !== p.rank_after).length
  return <section className="ws-calm ws-change" aria-label={`What changed for ${change.company}`}>
    <h3>{title ?? change.company}</h3>
    <p className="ws-muted">{happened(change)}{change.trigger.record_date && `, ${happenedAt(change.trigger.record_date)}`}. Saved {moment(change.saved_at)}.</p>
    {rows.length ? <ul>{rows.map((p) => { const Icon = icons[p.movement]
      return <li key={p.product_id}><Icon size={18} aria-hidden /><div><strong>{p.product}</strong><span>{place(p)}</span>
        {p.same_reason && <small>{p.same_reason}.</small>}{p.unranked_reason && !p.same_reason && <small>{p.unranked_reason}.</small>}
        {p.factors.filter((f) => f.before !== f.after).map((f) => <small key={f.key}>{f.label}: {points(f.before)} to {points(f.after)} points</small>)}</div>
        <b><span className="ws-sr">Score </span>{points(p.score_before)} <span aria-hidden>→</span><span className="ws-sr">to</span> {points(p.score_after)}{p.score_change ? <small>{signed(p.score_change)}</small> : null}</b></li> })}</ul>
      : <p>No product score changed.</p>}
    {moved.length > LISTED && <p className="ws-muted">{moved.length - LISTED} more products moved.</p>}
    {thin.length > 0 && <p className="ws-muted">{thin.length} other {thin.length === 1 ? 'product has' : 'products have'} some evidence, but not enough to rank.</p>}
    {shifted > 0 && <p className="ws-muted">{shifted} other {shifted === 1 ? 'product' : 'products'} changed place with the same score.</p>}
    {change.trigger.kind === 'order' && <p className="ws-muted">A purchase shows what suits them. It is not a reason to call today.</p>}
  </section>
}

/** After saving: the customers this change was about, then how many others it reached. */
export function SavedChanges({ result, leads }: { result?: { items: RecommendationChange[]; compared: number; not_compared: number } | null; leads?: LeadEffect }) {
  if (result === undefined) return null
  if (result === null) return <p className="ws-muted">Saved. The effect on What to sell could not be compared this time.</p>
  const direct = result.items.filter((c) => c.trigger.kind !== 'similar_customers'), others = result.items.length - direct.length
  const leadRows = leads?.items ?? []
  if (!result.items.length && !leadRows.length) return <div className="ws-changes"><h2>What changed?</h2><p className="ws-muted">No product or lead ranking moved. The records were saved, but none of them changes a score today.</p></div>
  return <div className="ws-changes"><h2>What changed?</h2>
    {direct.length > 0 && <h3 className="ws-change-kind">What to sell</h3>}
    {direct.slice(0, 3).map((c) => <div key={c.company_id}><ScoreChanges change={c} /><Link className="ws-plain" to={`/customers/${c.company_id}?show=sell`}>Open What to sell</Link></div>)}
    {direct.length > 3 && <p className="ws-muted">{direct.length - 3} more customers were compared. The latest are on Today.</p>}
    {others > 0 && <p className="ws-muted">{others}{result.items.length >= 20 ? ' or more' : ''} similar {others === 1 ? 'customer' : 'customers'} moved too.</p>}
    {result.not_compared > 0 && <p className="ws-muted">{result.not_compared.toLocaleString('en-IN')} other customers were not compared. Their lists are up to date when you open them.</p>}
    {leads && leadRows.length > 0 && <LeadChanges leads={leads} />}
  </div>
}

const leadPlace = (c: LeadChange) => c.movement === 'new' ? `Newly ranked, number ${c.rank_after}` : c.movement === 'customer' ? `Was number ${c.rank_before}. Now a customer, so no longer a lead`
  : c.movement === 'removed' ? `No longer eligible. Was number ${c.rank_before}` : c.rank_before === c.rank_after ? `No change in place, number ${c.rank_after}` : `Moved ${c.movement} from number ${c.rank_before} to ${c.rank_after}`

/** Lead Discovery before and after the same save. */
function LeadChanges({ leads }: { leads: LeadEffect }) {
  const rows = leads.items.slice(0, 3), more = leads.changed - rows.length
  return <section className="ws-calm ws-change" aria-label="What changed in Lead Discovery"><h3>Lead Discovery</h3>
    <ul>{rows.map((c) => { const Icon = icons[c.movement === 'customer' ? 'removed' : c.movement]
      return <li key={c.company_id}><Icon size={18} aria-hidden /><div><strong><Link to={`/customers/${c.company_id}`}>{c.company}</Link></strong><span>{leadPlace(c)}</span>
        {c.factors.map((f) => <small key={f.key}>{f.label}: {f.before} to {f.after} points{f.reason && `. ${f.reason}`}</small>)}</div>
        <b><span className="ws-sr">Lead score </span>{c.score_before ?? 'none'} <span aria-hidden>→</span><span className="ws-sr">to</span> {c.score_after ?? 'none'}{c.score_change ? <small>{c.score_change > 0 ? '+' : ''}{c.score_change}</small> : null}</b></li> })}</ul>
    {more > 0 && <p className="ws-muted">{more} more {more === 1 ? 'lead' : 'leads'} changed score.</p>}
    {leads.shifted > 0 && <p className="ws-muted">{leads.shifted} {leads.shifted === 1 ? 'lead' : 'leads'} changed place with the same score.</p>}
    <Link className="ws-plain" to="/prospects">Open Lead Discovery</Link>
  </section>
}

/** Today: the last few saved changes that moved a product. */
export function RecentChanges() {
  const { refreshVersion, business, canManage, refresh } = useWorkspace()
  const { data } = useApi(`changes:${refreshVersion}`, loadChanges)
  const [state, setState] = useState(''), [all, setAll] = useState(false)
  async function restart() {
    setState('Starting again…')
    try { await restartPractice(); setState('Started again. The practice copy is as it was.'); refresh() } catch (reason) { setState(reason instanceof Error ? reason.message : 'This did not work.') }
  }
  const items = data?.items ?? []
  // A change to one customer can move many others, so each saved change shows its own customer first.
  const own = items.filter((c) => c.trigger.kind !== 'similar_customers'), listed = own.length ? own : items, rows = all ? listed : listed.slice(0, 3)
  return <details className="ws-calm ws-recent" open><summary><h2>Recent changes</h2>{listed.length > 0 && <span>{listed.length}</span>}</summary>
    {!data ? <p className="ws-muted">Loading…</p> : rows.length ? <ul>{rows.map((c) => { const p = c.products[0], Icon = icons[p.movement]
      return <li key={c.id}><Link to={`/customers/${c.company_id}?show=sell&product=${p.product_id}`}><Icon size={18} aria-hidden />
        <div><strong>{c.company}</strong><span>{p.product}: {place(p).toLowerCase()}</span><span>{happened(c)}, {happenedAt(c.trigger.record_date ?? c.saved_at)}</span></div>
        <b><span className="ws-sr">Score </span>{points(p.score_before)} <span aria-hidden>→</span><span className="ws-sr">to</span> {points(p.score_after)}{p.score_change ? <small>{signed(p.score_change)}</small> : null}<em>View explanation</em></b></Link></li> })}</ul>
      : <p className="ws-muted">Nothing has moved yet. <Link className="ws-plain" to="/enquiry">Add an enquiry</Link> or <Link className="ws-plain" to="/data/orders">an order file</Link> to see its effect.</p>}
    {listed.length > 3 && <button className="ws-button quiet small" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${listed.length}`}</button>}
    <p className="ws-muted">Scores as they were when saved. This page checks for new records every {CHECK_SECONDS} seconds while it is open.</p>
    {business.data?.practice && <p className="ws-practice"><b>Practice copy.</b> Changes here never reach your saved workspace. <Link className="ws-button small" to="/live">See a change</Link>
      {canManage && <button className="ws-button quiet small" onClick={() => void restart()}>Start again</button>}</p>}
    <p role="status" className="ws-muted">{state}</p>
  </details>
}

/** What to sell: the last saved change that moved this customer's products. */
export function LastChange({ companyId }: { companyId: number }) {
  const { refreshVersion } = useWorkspace()
  const load = useMemo(() => (signal: AbortSignal) => loadChanges(signal, companyId), [companyId])
  const latest = useApi(`changes:${companyId}:${refreshVersion}`, load).data?.items[0]
  return latest ? <div className="ws-card"><ScoreChanges change={latest} title="What changed last" /></div> : null
}

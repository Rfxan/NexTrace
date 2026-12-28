import './leads.css'
import '../components/account/account.css'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowUpRight, Radar, Search, SlidersHorizontal, X } from 'lucide-react'
import { getLeadMetadata, getLeadOverview, getLeads, getLeadDetail } from '../api/leadDiscovery'
import type { LeadFilters } from '../api/leadDiscovery'
import type { LeadQuery } from '../api/leadTypes'
import { useAccountIntelligence } from '../hooks/useAccountIntelligence'
import { useWorkspace } from '../hooks/useWorkspace'
import { ErrorState, LoadingState } from '../components/Feedback'
import { EvidenceInspector } from '../components/account/EvidenceInspector'
import { exactMoney } from '../lib/territoryFormat'
import { awareUTC, utcInput } from '../lib/trajectoryFormat'
import { timestamp } from '../lib/accountFormat'
import { nextNeedHref } from '../lib/nextNeedNavigation'

const names: Record<string, string> = {
  completed_customer: 'Existing completed customer', recorded_order_only: 'Incomplete orders only',
  competitor_customer: 'Also buys from other suppliers', engagement: 'Product engagement',
  project_requirement: 'Applicable project requirements', stored_suggestion: 'Stored supplier suggestion',
  unconfirmed_customer: 'Seller attribution unconfirmed', insufficient_evidence: 'Insufficient selected-product support',
  supported: 'Supporting context found', relationship_only: 'Relationship context only',
}
const title = (value: string) => names[value] || value.replaceAll('_', ' ')

function SearchForm({ initial, apply }: { initial: string; apply: (value: string) => void }) {
  const [value, setValue] = useState(initial)
  return <form className="lead-search" onSubmit={e => { e.preventDefault(); apply(value.trim()) }}>
    <Search size={16}/><input aria-label="Search discovered companies" placeholder="Company or industry…" value={value} onChange={e => setValue(e.target.value)}/><button>Search</button>
  </form>
}

function Reference({ value, apply }: { value: string; apply: (value: string) => void }) {
  const [input, setInput] = useState(() => utcInput(value)), [error, setError] = useState('')
  return <form className="lead-reference" onSubmit={e => { e.preventDefault(); try { apply(awareUTC(input)); setError('') } catch { setError('Enter a valid UTC reference.') } }}>
    <label>As of (UTC)<input type="datetime-local" step="1" min="1990-01-01T00:00" max="2100-12-31T23:59:59" required aria-label="Lead reference UTC" value={input} onChange={e => setInput(e.target.value)}/></label><button>Use this date</button>{error && <span role="alert">{error}</span>}
  </form>
}

function LeadInspection({ id, filters, close }: { id: string; filters: LeadFilters; close: () => void }) {
  const panel = useRef<HTMLElement>(null)
  useEffect(() => { if (window.matchMedia('(max-width:1200px)').matches) panel.current?.scrollIntoView({ block: 'start' }) }, [id])
  const load = useCallback((signal: AbortSignal) => getLeadDetail(id, filters, signal), [id, filters])
  const detail = useAccountIntelligence(`lead-detail:${id}:${JSON.stringify(filters)}`, true, load)
  const [tab, setTab] = useState<'summary' | 'projects' | 'sources'>('summary')
  const [evidence, setEvidence] = useState<string>()
  const [allEv, setAllEv] = useState(false)
  const data = detail.data
  return <aside ref={panel} className="lead-inspection nx-explain-in" aria-label="Selected lead inspection" data-testid="lead-inspection">
    <div className="lead-inspection-top"><span className="eyebrow">Company details</span><button aria-label="Close lead inspection" onClick={close}><X size={17}/></button></div>
    {detail.error ? <ErrorState message={detail.error.message} onRetry={detail.retry}/> : detail.loading ? <LoadingState message="Loading account details…"/> : data && <>
      <h2>{data.company.legal_name}</h2><p>{data.company.industry || 'Industry unavailable'} · {data.company.locations.map(p => p.city || 'Unmapped').join(', ')}</p>
      <div className="lead-badges">{data.company.classifications.slice(0, 3).map(c => <span key={c}>{title(c)}</span>)}</div>
      <div className="need-detail-tabs" role="group" aria-label="Lead inspection sections">
        <button type="button" aria-pressed={tab === 'summary'} onClick={() => setTab('summary')}>Why &amp; products</button>
        <button type="button" aria-pressed={tab === 'projects'} onClick={() => setTab('projects')}>Projects &amp; news ({data.requirements.length + data.signals.length})</button>
        <button type="button" aria-pressed={tab === 'sources'} onClick={() => setTab('sources')}>Sources ({data.evidence_ids.length})</button>
      </div>
      {tab === 'summary' && <>
        <h3>Why this company is listed</h3><ul>{data.supporting_reasons.map((r, i) => <li key={i}>{r.text}</li>)}</ul>
        <h3>Products in this selection</h3>{data.company.relevant_products.length ? data.company.relevant_products.slice(0, 5).map(p => <article className="lead-product" key={p.id}><strong>{p.name}</strong><small>{p.category} · {p.event_count} site visits · {p.completed_order_count} orders</small></article>) : <p>No product interactions yet.</p>}
        <h3>Completed purchases from you</h3><p>{exactMoney(data.company.purchase_totals)}</p>
      </>}
      {tab === 'projects' && <>
        <h3>Likely requirements</h3>{data.requirements.length ? data.requirements.filter((r, i, arr) => arr.findIndex(x => x.category === r.category && x.reason === r.reason) === i).slice(0, 6).map(r => <article className="lead-product" key={`${r.id}:${r.product_id}`}><strong>{r.category}</strong><p>{r.reason}</p><small>Fit: {Math.round(r.relevance * 100)}%</small></article>) : <p>No active requirement matches.</p>}
        <h3>Public business signals</h3>{data.signals.length ? data.signals.map(s => <article className="lead-product" key={s.id}><strong>{s.title}</strong><small>{timestamp(s.published_at)} · {Math.round(s.confidence * 100)}% confidence</small></article>) : <p>No public signals.</p>}
      </>}
      {tab === 'sources' && <>
        <h3>Source evidence</h3><div className="lead-evidence-list">{(allEv ? data.evidence_ids : data.evidence_ids.slice(0, 8)).map(e => <button className="lead-evidence" key={e} onClick={() => setEvidence(e)}>Source #{e}</button>)}</div>
        {data.evidence_ids.length > 8 && !allEv && <button type="button" style={{ marginTop: 10 }} onClick={() => setAllEv(true)}>Show all {data.evidence_ids.length} sources</button>}
        {!data.evidence_ids.length && <p>No sources to show.</p>}
      </>}
      <nav className="lead-navigation" aria-label="Selected lead workspaces">{Object.entries(data.company.navigation).map(([key, href]) => <Link key={key} to={href}>{({ account: 'Account explorer', graph: 'Knowledge Graph', trajectory: 'Account history', territory: 'Territory map' })[key]} <ArrowUpRight size={13}/></Link>)}<Link to={nextNeedHref(id, data.as_of, { supplier_id: data.supplier_id || undefined, product_ids: data.effective_product_ids })}>Next needs <ArrowUpRight size={13}/></Link></nav>
      {evidence && <EvidenceInspector key={`${id}:${data.as_of}:${evidence}`} companyId={id} asOf={data.as_of} evidenceId={evidence} onClose={() => setEvidence(undefined)}/>}
    </>}
  </aside>
}

export default function LeadDiscoveryPage() {
  const [params, setParams] = useSearchParams(), { refreshVersion } = useWorkspace()
  const [moreFilters, setMoreFilters] = useState(false)
  const supplier = params.get('supplier_id') || undefined, asOf = params.get('as_of') || undefined
  const loadMetadata = useCallback((signal: AbortSignal) => getLeadMetadata({ supplier_id: supplier, as_of: asOf }, signal), [supplier, asOf])
  const meta = useAccountIntelligence(`lead-metadata:${supplier}:${asOf}:${refreshVersion}`, true, loadMetadata)
  useEffect(() => {
    if (meta.data && (!supplier || !asOf)) setParams(previous => {
      const next = new URLSearchParams(previous)
      if (!supplier && meta.data!.suppliers[0]) next.set('supplier_id', meta.data!.suppliers[0].id)
      if (!asOf) { next.set('as_of', meta.data!.as_of); next.set('reference_mode', meta.data!.reference_mode) }
      return next
    }, { replace: true })
  }, [meta.data, supplier, asOf, setParams])
  const raw = params.toString()
  const filters = useMemo<LeadFilters>(() => {
    const p = new URLSearchParams(raw)
    return { supplier_id: p.get('supplier_id') || undefined, as_of: p.get('as_of') || undefined,
      product_ids: p.getAll('product_ids'), categories: p.getAll('categories'),
      industry: p.get('industry') || undefined, state_id: p.get('state_id') || undefined,
      city_id: p.get('city_id') || undefined, q: p.get('q') || undefined,
      relationship: (p.get('relationship') || 'all') as LeadQuery['relationship'],
      population: (p.get('population') || 'relevant') as LeadQuery['population'],
      sort: (p.get('sort') || 'relevance') as LeadQuery['sort'], page: Number(p.get('page') || 1), page_size: 12 }
  }, [raw])
  const filterKey = JSON.stringify(filters)
  const load = useCallback(async (signal: AbortSignal) => {
    const [overview, results] = await Promise.all([getLeadOverview(filters, signal), getLeads(filters, signal)])
    return { overview, results }
  }, [filters])
  const result = useAccountIntelligence(`leads:${filterKey}:${refreshVersion}`, !!supplier && !!asOf && !!meta.data, load)
  const change = (values: Record<string, string | string[] | undefined>) => setParams(previous => {
    const next = new URLSearchParams(previous)
    if (!('page' in values)) next.delete('page')
    next.delete('lead')
    for (const [key, value] of Object.entries(values)) { next.delete(key); for (const v of Array.isArray(value) ? value : value ? [value] : []) next.append(key, v) }
    return next
  })
  const clear = () => setParams(previous => new URLSearchParams([...previous].filter(([k]) => ['supplier_id', 'as_of', 'reference_mode'].includes(k))))
  const selected = params.get('lead'), data = result.data, metadata = meta.data
  const selectedProductCount = filters.product_ids?.length || filters.categories?.length
    ? new Set([...(filters.product_ids || []), ...(metadata?.products.filter(p => p.category && filters.categories?.includes(p.category)).map(p => p.id) || [])]).size
    : metadata?.products.length || 0
  const select = (key: string, value: string) => setParams(previous => { const next = new URLSearchParams(previous); next.set(key, value); return next })
  return <div className="lead-workspace">
    <header className="lead-heading"><div><span className="eyebrow">Deep analysis</span><h1>Lead analysis</h1><p>Find companies that may need what you sell, with clear evidence.</p></div><span className="lead-live"><Radar size={17}/> Based on your catalogue</span></header>
    {meta.error ? <><ErrorState message={meta.error.message} onRetry={meta.retry}/><button onClick={() => setParams({})}>Reset discovery</button></> : !metadata ? <LoadingState message="Reading suppliers and catalogue choices…"/> : <>
      <section className="lead-controls">
        <div className="nx-simple-bar">
          <label>Supplier<select aria-label="Lead supplier" value={supplier || ''} onChange={e => change({ supplier_id: e.target.value, product_ids: [], categories: [] })}><option value="">Select a supplier</option>{metadata.suppliers.map(s => <option key={s.id} value={s.id}>{s.label.replace('Fictional Demo ', '')}</option>)}</select></label>
          <label>Show<select aria-label="Lead population" value={filters.population} onChange={e => change({ population: e.target.value })}><option value="relevant">Companies with a reason</option><option value="all">All companies</option></select></label>
          <label>Sort<select aria-label="Lead sort" value={filters.sort} onChange={e => change({ sort: e.target.value })}><option value="relevance">Most evidence</option><option value="name">Company name</option><option value="engagement">Most activity</option><option value="stored_score">Saved score</option></select></label>
          <SearchForm key={filters.q || ''} initial={filters.q || ''} apply={v => change({ q: v })}/>
        </div>
        <div className="nx-filter-actions">
          <button type="button" aria-expanded={moreFilters} onClick={() => setMoreFilters(v => !v)}>
            <SlidersHorizontal size={14} style={{ display: 'inline', marginRight: 6 }} />
            {moreFilters ? 'Hide filters ▲' : `Products, location & date filters (${selectedProductCount} products) ▾`}
          </button>
          <button type="button" onClick={clear}>Reset filters</button>
          <span style={{ marginLeft: 'auto', fontSize: 12 }}>As of {timestamp(asOf || metadata.as_of)}</span>
        </div>
        {moreFilters && (
          <div className="nx-more-filters nx-explain-in">
            <div className="lead-filter-grid">
              <label>Products <small>Ctrl/⌘ to pick several</small><select multiple aria-label="Lead products" value={filters.product_ids} onChange={e => change({ product_ids: [...e.target.selectedOptions].map(o => o.value) })}>{metadata.products.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}</select></label>
              <label>Categories <small>Adds to chosen products</small><select multiple aria-label="Lead categories" value={filters.categories} onChange={e => change({ categories: [...e.target.selectedOptions].map(o => o.value) })}>{metadata.categories.map(c => <option key={c}>{c}</option>)}</select></label>
              <label>Industry<select aria-label="Lead industry" value={filters.industry || ''} onChange={e => change({ industry: e.target.value })}><option value="">All industries</option>{metadata.industries.map(i => <option key={i}>{i}</option>)}</select></label>
              <label>State<select aria-label="Lead state" value={filters.state_id || ''} onChange={e => change({ state_id: e.target.value, city_id: undefined })}><option value="">All states</option>{metadata.states.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
              <label>City<select aria-label="Lead city" value={filters.city_id || ''} onChange={e => change({ city_id: e.target.value })}><option value="">All cities</option>{metadata.cities.filter(c => !filters.state_id || c.state_id === filters.state_id).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
              <label>Relationship<select aria-label="Lead relationship" value={filters.relationship} onChange={e => change({ relationship: e.target.value, ...(e.target.value === 'insufficient_evidence' ? { population: 'all' } : {}) })}><option value="all">All relationships</option>{metadata.relationships.map(r => <option key={r} value={r}>{title(r)}</option>)}</select></label>
            </div>
            <Reference key={asOf || metadata.as_of} value={asOf || metadata.as_of} apply={v => change({ as_of: v, reference_mode: 'explicit' })}/>
          </div>
        )}
      </section>
      {!metadata.suppliers.length ? <p>No catalogue suppliers are available.</p> : result.error ? <><ErrorState message={result.error.message} onRetry={result.retry}/><button onClick={clear}>Reset filters</button></> : result.loading ? <LoadingState message="Finding companies…"/> : data && <>
        <div className="ws-kpi-bar">
          <div className="ws-kpi-items">
            <span><small>With a reason</small> <b>{Number(data.overview.metrics.relevant_companies).toLocaleString()}</b></span>
            <span><small>Website interest</small> <b>{Number(data.overview.metrics.engaged_companies).toLocaleString()}</b></span>
            <span><small>Active projects</small> <b>{Number(data.overview.metrics.applicable_requirement_companies).toLocaleString()}</b></span>
            <span><small>Your customers</small> <b>{Number(data.overview.metrics.completed_customers).toLocaleString()}</b></span>
          </div>
          <span style={{ fontSize: 12, color: 'var(--nx-text-muted)' }}>Click any company to see why</span>
        </div>
        <div className={`lead-results-layout ${selected ? 'has-selection' : ''}`}><section className="lead-results-panel" aria-label="Lead results"><div className="lead-results-heading"><div><span className="eyebrow">Results</span><h2>{data.results.total} {filters.population === 'all' ? 'companies' : 'companies with a reason'}</h2></div><button onClick={result.retry}>Refresh</button></div>
          {!data.results.items.length ? <div className="lead-empty"><h3>No companies match this selection</h3><p>Try another product or clear the filters.</p><button onClick={clear}>Clear filters</button></div> : data.results.items.map(row => <article className={`lead-result ${selected === row.company_id ? 'selected' : ''}`} key={row.company_id}><div className="lead-row-title"><div><button className="lead-company-name" aria-pressed={selected === row.company_id} onClick={() => select('lead', row.company_id)}>{row.legal_name}</button><p>{row.industry || 'Industry unavailable'} · {row.locations.map(p => p.city || 'Unmapped').join(', ')}</p></div><span className={`lead-support ${row.relevance}`}>{title(row.relevance)}</span></div><div className="lead-badges">{row.classifications.slice(0, 2).map(c => <span key={c}>{title(c)}</span>)}{row.classifications.length > 2 && <span>+{row.classifications.length - 2} more</span>}</div><p>{row.reasons[0]}</p><div className="lead-row-footer"><span>{row.event_count} site visits · {row.requirement_match_count} project fits · {row.matching_completed_orders} orders</span><button onClick={() => select('lead', row.company_id)}>See why →</button></div></article>)}
          <div className="lead-pagination"><span>Page {data.results.page} of {data.results.total_pages || 1}</span><div><button disabled={data.results.page <= 1} onClick={() => change({ page: String(data.results.page - 1) })}>Previous</button><button disabled={data.results.page >= data.results.total_pages} onClick={() => change({ page: String(data.results.page + 1) })}>Next</button></div></div>
        </section>{selected && <LeadInspection key={`${selected}:${filterKey}:${refreshVersion}`} id={selected} filters={filters} close={() => change({})}/>}</div>
        <details className="lead-notes"><summary>How this list is ordered</summary><ul>{data.overview.interpretation.map(t => <li key={t}>{t}</li>)}</ul></details>
      </>}
    </>}
  </div>
}

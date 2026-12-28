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
import { pathfinderHref } from '../lib/pathfinderNavigation'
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
  const [evidence, setEvidence] = useState<string>()
  const data = detail.data
  return <aside ref={panel} className="lead-inspection" aria-label="Selected lead inspection" data-testid="lead-inspection">
    <div className="lead-inspection-top"><span className="eyebrow">Company</span><button aria-label="Close lead inspection" onClick={close}><X size={17}/></button></div>
    {detail.error ? <ErrorState message={detail.error.message} onRetry={detail.retry}/> : detail.loading ? <LoadingState message="Reading this account’s supporting observations…"/> : data && <>
      <h2>{data.company.legal_name}</h2><p>{data.company.industry || 'Industry unavailable'} · {data.company.locations.map(p => p.city || 'Unmapped').join(', ')}</p>
      <div className="lead-badges">{data.company.classifications.map(c => <span key={c}>{title(c)}</span>)}</div>
      <h3>Why this company is listed</h3><ul>{data.supporting_reasons.map((r, i) => <li key={i}>{r.text}</li>)}</ul>
      <p className="lead-caution">{data.company.ranking_method}. These observations do not confirm a purchasing commitment.</p>
      <h3>Products in this selection</h3>{data.company.relevant_products.length ? data.company.relevant_products.map(p => <article className="lead-product" key={p.id}><strong>{p.name}</strong><small>{p.category} · {p.event_count} interactions · {p.requirement_match_count} requirement matches · {p.completed_order_count} selected-supplier orders · {p.competitor_completed_order_count} other-supplier orders</small></article>) : <p>Nothing links this company to these products yet.</p>}
      <h3>Likely requirements</h3>{data.requirements.length ? data.requirements.map(r => <article className="lead-product" key={`${r.id}:${r.product_id}`}><strong>{r.category} · product #{r.product_id}</strong><p>{r.reason}</p><small>Likely fit, judged by product type {r.relevance.toLocaleString(undefined, { style: 'percent' })}</small>{r.evidence_ids.map(e => <button className="lead-evidence" key={e} onClick={() => setEvidence(e)}>Evidence #{e}</button>)}</article>) : <p>No current requirement matches. Expired or disputed projects are left out.</p>}
      <h3>Relevant business signals</h3>{data.signals.length ? data.signals.map(s => <article className="lead-product" key={s.id}><strong>{s.title}</strong><div className="lead-badges"><span>{title(s.effective_status)}</span><span>{s.eligible ? 'Eligible observation' : 'Not eligible for demand'}</span></div><small>{timestamp(s.published_at)} · source {s.source_status} · stored confidence {s.confidence.toLocaleString(undefined, { style: 'percent' })}</small>{s.evidence_ids.map(e => <button className="lead-evidence" key={e} onClick={() => setEvidence(e)}>Evidence #{e}</button>)}</article>) : <p>No relevant public signals.</p>}
      <h3>Saved suggestion for this supplier</h3>{data.company.stored_scores.length ? data.company.stored_scores.map(s => <article className="lead-product" key={s.recommendation_id}><strong>{s.score.toFixed(2)} / 100 · retained rank {s.rank}</strong><p>{s.qualification}</p><small>Request #{s.request_id} · {s.scoring_method}<br/>Data up to {timestamp(s.evaluated_as_of)}<br/>Recorded {timestamp(s.recorded_at)} · stored confidence {s.confidence.toLocaleString(undefined, { style: 'percent' })}</small></article>) : <p>No saved suggestion for this supplier.</p>}
      <h3>Completed purchases from selected supplier</h3><p>{exactMoney(data.company.purchase_totals)}</p>
      <h3>Evidence for this company</h3><div className="lead-evidence-list">{data.evidence_ids.length ? data.evidence_ids.map(e => <button className="lead-evidence" key={e} onClick={() => setEvidence(e)}>Evidence #{e}</button>) : <p>No evidence to show for this company.</p>}</div>
      <nav className="lead-navigation" aria-label="Selected lead workspaces">{Object.entries(data.company.navigation).map(([key, href]) => <Link key={key} to={href}>{({ account: 'Account explorer', graph: 'Knowledge Graph', trajectory: 'Account history', territory: 'Territory Atlas' })[key]} <ArrowUpRight size={13}/></Link>)}<Link to={nextNeedHref(id, data.as_of, { supplier_id: data.supplier_id || undefined, product_ids: data.effective_product_ids })} title={data.effective_product_ids.length > 50 ? 'Opens broader catalogue context; this product union exceeds the target selection limit.' : undefined}>Next needs <ArrowUpRight size={13}/></Link><Link to={pathfinderHref(data.as_of, data.supplier_id, data.effective_product_ids)} title={data.effective_product_ids.length > 50 ? 'Opens broader supplier catalogue scope; this product selection exceeds the target limit.' : 'Opens supplier discovery across candidates, preserving this catalogue selection and reference; not restricted to this lead.'}>Evaluate supplier opportunities <ArrowUpRight size={13}/></Link></nav>
      <details><summary>What this includes</summary><ul>{data.interpretation.map(t => <li key={t}>{t}</li>)}</ul></details>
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
        <div className="lead-metrics">{[
          ['With a reason', data.overview.metrics.relevant_companies, 'linked to these products'],
          ['Website interest', data.overview.metrics.engaged_companies, 'looked at products'],
          ['Current projects', data.overview.metrics.applicable_requirement_companies, 'likely fit'],
          ['Your customers', data.overview.metrics.completed_customers, 'completed orders'],
        ].map(([name, value, note]) => <article key={name}><span>{name}</span><strong>{Number(value).toLocaleString()}</strong><small>{note}</small></article>)}</div>
        <div className={`lead-results-layout ${selected ? 'has-selection' : ''}`}><section className="lead-results-panel" aria-label="Lead results"><div className="lead-results-heading"><div><span className="eyebrow">Results</span><h2>{data.results.total} {filters.population === 'all' ? 'companies' : 'companies with a reason'}</h2></div><button onClick={result.retry}>Refresh results</button></div>
          <p className="lead-caution">Showing {data.results.total} of {data.overview.metrics.companies_considered} accounts. Click any company name to inspect its evidence.</p>
          {!data.results.items.length ? <div className="lead-empty"><h3>No companies match this selection</h3><p>Try another product or clear the filters. No record does not mean no business.</p><button onClick={clear}>Clear filters</button></div> : data.results.items.map(row => <article className={`lead-result ${selected === row.company_id ? 'selected' : ''}`} key={row.company_id}><div className="lead-row-title"><div><button className="lead-company-name" aria-pressed={selected === row.company_id} onClick={() => select('lead', row.company_id)}>{row.legal_name}</button><p>{row.industry || 'Industry unavailable'} · {row.locations.map(p => p.city || 'Unmapped').join(', ')}</p></div><span className={`lead-support ${row.relevance}`}>{title(row.relevance)}</span></div><div className="lead-badges">{row.classifications.map(c => <span key={c}>{title(c)}</span>)}</div><p>{row.reasons[0]}</p><div className="lead-row-footer"><span>{row.event_count} interactions · {row.requirement_match_count} requirement matches · {row.matching_completed_orders} matching completed orders</span><button onClick={() => select('lead', row.company_id)}>See why →</button></div></article>)}
          <div className="lead-pagination"><span>Page {data.results.page} of {data.results.total_pages || 1}</span><div><button disabled={data.results.page <= 1} onClick={() => change({ page: String(data.results.page - 1) })}>Previous</button><button disabled={data.results.page >= data.results.total_pages} onClick={() => change({ page: String(data.results.page + 1) })}>Next</button></div></div>
        </section>{selected && <LeadInspection key={`${selected}:${filterKey}:${refreshVersion}`} id={selected} filters={filters} close={() => change({})}/>}</div>
        <details className="lead-notes"><summary>How this list is ordered</summary><ul>{data.overview.interpretation.map(t => <li key={t}>{t}</li>)}</ul></details>
      </>}
    </>}
  </div>
}

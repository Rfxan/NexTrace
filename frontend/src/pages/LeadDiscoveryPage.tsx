import './leads.css'
import './leadAnalysis.css'
import { ProductCatalogue } from './ProductCatalogue'
import { CompanyCard, SignalExplorer } from './LeadSignals'
import './advanced.css'
import '../components/account/account.css'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowUpRight, Search, X } from 'lucide-react'
import { getLeadMetadata, getLeadOverview, getLeads, getLeadDetail } from '../api/leadDiscovery'
import type { LeadFilters } from '../api/leadDiscovery'
import type { LeadQuery } from '../api/leadTypes'
import { useAccountIntelligence } from '../hooks/useAccountIntelligence'
import { useWorkspace } from '../hooks/useWorkspace'
import { ErrorState, LoadingState } from '../components/Feedback'
import { FilterBox } from '../components/FilterBox'
import { Views } from '../workspace/parts'
import { Meter } from '../workspace/charts'
import { EvidenceInspector } from '../components/account/EvidenceInspector'
import { plainReason } from '../lib/plainReasons'
import { exactMoney } from '../lib/territoryFormat'
import { awareUTC, utcInput } from '../lib/trajectoryFormat'
import { timestamp } from '../lib/accountFormat'
import { pathfinderHref } from '../lib/pathfinderNavigation'
import { nextNeedHref } from '../lib/nextNeedNavigation'

const names: Record<string, string> = {
  completed_customer: 'Already a customer', recorded_order_only: 'Incomplete orders only',
  competitor_customer: 'Also buys from other suppliers', engagement: 'Looked at these products',
  project_requirement: 'Has a matching project', stored_suggestion: 'Saved suggestion',
  unconfirmed_customer: 'Seller not recorded', insufficient_evidence: 'Not enough evidence',
  supported: 'Has a reason', relationship_only: 'Known company only',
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
    <label>Show data as of (UTC)<input type="datetime-local" step="1" min="1990-01-01T00:00" max="2100-12-31T23:59:59" required aria-label="Lead reference UTC" value={input} onChange={e => setInput(e.target.value)}/></label><button>Use this date</button>{error && <span role="alert">{error}</span>}
  </form>
}

function LeadInspection({ id, filters, close }: { id: string; filters: LeadFilters; close: () => void }) {
  const panel = useRef<HTMLElement>(null)
  useEffect(() => { panel.current?.scrollIntoView({ block: 'start' }) }, [id])
  const load = useCallback((signal: AbortSignal) => getLeadDetail(id, filters, signal), [id, filters])
  const detail = useAccountIntelligence(`lead-detail:${id}:${JSON.stringify(filters)}`, true, load)
  const [evidence, setEvidence] = useState<string>()
  const data = detail.data, [part, setPart] = useState('')
  return <aside ref={panel} className="lead-inspection" aria-label="Selected lead inspection" data-testid="lead-inspection">
    <div className="lead-inspection-top"><button aria-label="Close lead inspection" onClick={close}><X size={17}/> Back to the list</button></div>
    {detail.error ? <ErrorState message={detail.error.message} onRetry={detail.retry}/> : detail.loading ? <LoadingState message="Reading this account’s supporting observations…"/> : data && <>
      <h2>{data.company.legal_name}</h2><p>{data.company.industry || 'Industry unavailable'} · {data.company.locations.map(p => p.city || 'Unmapped').join(', ')}</p>
      <div className="lead-badges">{data.company.classifications.map(c => <span key={c}>{title(c)}</span>)}</div>
      <Views label="About this company" views={[['', 'Why listed'], ['products', 'Products'], ['projects', 'Projects and news'], ['score', 'Orders and score'], ['evidence', 'Evidence']]} value={part} onChange={setPart}/>
      {part === '' && <><h3>Why this company is listed</h3><ul>{data.supporting_reasons.map((r, i) => <li key={i}>{plainReason(r.text)}</li>)}</ul>
      <p className="lead-caution">These are reasons to call, not a promise to buy.</p></>}
      {part === 'products' && <><h3>Products in this selection</h3>{data.company.relevant_products.length ? data.company.relevant_products.map(p => <article className="lead-product" key={p.id}><strong>{p.name}</strong><small>{p.category} · {p.event_count} interactions · {p.requirement_match_count} requirement matches · {p.completed_order_count} selected-supplier orders · {p.competitor_completed_order_count} other-supplier orders</small></article>) : <p>Nothing links this company to these products yet.</p>}</>}
      {part === 'projects' && <><h3>Likely requirements</h3>{data.requirements.length ? data.requirements.map(r => <article className="lead-product" key={`${r.id}:${r.product_id}`}><strong>{r.category} · product #{r.product_id}</strong><p>{r.reason}</p><small>Likely fit, judged by product type {r.relevance.toLocaleString(undefined, { style: 'percent' })}</small>{r.evidence_ids.map(e => <button className="lead-evidence" key={e} onClick={() => setEvidence(e)}>Evidence #{e}</button>)}</article>) : <p>No current requirement matches. Expired or disputed projects are left out.</p>}
      <h3>Relevant business signals</h3>{data.signals.length ? data.signals.map(s => <article className="lead-product" key={s.id}><strong>{s.title}</strong><div className="lead-badges"><span>{title(s.effective_status)}</span><span>{s.eligible ? 'Eligible observation' : 'Not eligible for demand'}</span></div><small>{timestamp(s.published_at)} · source {s.source_status} · stored confidence {s.confidence.toLocaleString(undefined, { style: 'percent' })}</small>{s.evidence_ids.map(e => <button className="lead-evidence" key={e} onClick={() => setEvidence(e)}>Evidence #{e}</button>)}</article>) : <p>No relevant public signals.</p>}</>}
      {part === 'score' && <><h3>Saved suggestion for this supplier</h3>{data.company.stored_scores.length ? data.company.stored_scores.map(s => <article className="lead-product" key={s.recommendation_id}><strong>{s.score.toFixed(2)} / 100 · retained rank {s.rank}</strong><p>{s.qualification}</p><small>Request #{s.request_id} · {s.scoring_method}<br/>Data up to {timestamp(s.evaluated_as_of)}<br/>Recorded {timestamp(s.recorded_at)} · stored confidence {s.confidence.toLocaleString(undefined, { style: 'percent' })}</small></article>) : <p>No saved suggestion for this supplier.</p>}
      <h3>Completed purchases from selected supplier</h3><p>{exactMoney(data.company.purchase_totals)}</p></>}
      {part === 'evidence' && <><h3>Evidence for this company</h3><div className="lead-evidence-list">{data.evidence_ids.length ? data.evidence_ids.map(e => <button className="lead-evidence" key={e} onClick={() => setEvidence(e)}>Evidence #{e}</button>) : <p>No evidence to show for this company.</p>}</div></>}
      <details className="adv-more"><summary>Open this company in another tool</summary><nav className="lead-navigation" aria-label="Selected lead workspaces">{Object.entries(data.company.navigation).map(([key, href]) => <Link key={key} to={href}>{({ account: 'Account explorer', graph: 'Connections', trajectory: 'Account history', territory: 'Territory map' })[key]} <ArrowUpRight size={13}/></Link>)}<Link to={nextNeedHref(id, data.as_of, { supplier_id: data.supplier_id || undefined, product_ids: data.effective_product_ids })} title={data.effective_product_ids.length > 50 ? 'Opens broader catalogue context; this product union exceeds the target selection limit.' : undefined}>Next needs <ArrowUpRight size={13}/></Link><Link to={pathfinderHref(data.as_of, data.supplier_id, data.effective_product_ids)} title={data.effective_product_ids.length > 50 ? 'Opens broader supplier catalogue scope; this product selection exceeds the target limit.' : 'Opens supplier discovery across candidates, preserving this catalogue selection and reference; not restricted to this lead.'}>Pathfinder <ArrowUpRight size={13}/></Link></nav></details>
      <details><summary>What this includes</summary><ul>{data.interpretation.map(t => <li key={t}>{t}</li>)}</ul></details>
      {evidence && <EvidenceInspector key={`${id}:${data.as_of}:${evidence}`} companyId={id} asOf={data.as_of} evidenceId={evidence} onClose={() => setEvidence(undefined)}/>}
    </>}
  </aside>
}

export default function LeadDiscoveryPage() {
  const [params, setParams] = useSearchParams(), { refreshVersion, business, refresh } = useWorkspace()
  const demo = business.data?.sample_data
  const requested = params.get('supplier_id') || undefined
  const home = business.data?.supplier_id
  const supplier = demo || requested === home ? requested : undefined
  const asOf = params.get('as_of') || undefined
  const loadMetadata = useCallback((signal: AbortSignal) => getLeadMetadata({ supplier_id: supplier, as_of: asOf }, signal), [supplier, asOf])
  const meta = useAccountIntelligence(`lead-metadata:${supplier}:${asOf}:${refreshVersion}`, !!business.data, loadMetadata)
  const suppliers = meta.data?.suppliers
  const preferred = suppliers?.find(s => s.id === home)?.id ?? (demo ? suppliers?.[0]?.id : undefined)
  useEffect(() => {
    const metadata = meta.data
    if (!metadata || (supplier && asOf)) return
    if (!preferred && !supplier) return
    setParams(previous => {
      const next = new URLSearchParams(previous)
      if (!supplier && preferred) {
        next.set('supplier_id', preferred)
        if (requested && requested !== preferred) {
          for (const key of ['product_ids', 'categories', 'lead', 'page']) next.delete(key)
        }
      }
      if (!asOf) { next.set('as_of', metadata.as_of); next.set('reference_mode', metadata.reference_mode) }
      return next
    }, { replace: true })
  }, [meta.data, preferred, requested, supplier, asOf, setParams])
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
    const [overview, results] = await Promise.all([getLeadOverview({ ...filters, relationship: 'all' }, signal), getLeads(filters, signal)])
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
  const clear = () => setParams(previous => new URLSearchParams([...previous].filter(([k]) => ['supplier_id', 'as_of', 'reference_mode', 'view'].includes(k))))
  const selected = params.get('lead'), view = params.get('view') || '', data = result.data, metadata = meta.data
  const selectedProductCount = filters.product_ids?.length || filters.categories?.length
    ? new Set([...(filters.product_ids || []), ...(metadata?.products.filter(p => p.category && filters.categories?.includes(p.category)).map(p => p.id) || [])]).size
    : metadata?.products.length || 0
  const select = (key: string, value: string) => setParams(previous => { const next = new URLSearchParams(previous); next.set(key, value); return next })
  const jump = useRef(false)
  const panel = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!jump.current || !panel.current) return
    jump.current = false
    panel.current.focus({ preventScroll: true })
    panel.current.scrollIntoView({ block: 'start' })
  }, [data, params])
  const focusProduct = (id: string) => change({ product_ids: id ? [id] : [], categories: [] })
  function choose(relationship: string) {
    jump.current = view === 'summary' || relationship === 'all' || window.matchMedia('(max-width: 1120px)').matches
    change({ relationship, population: relationship === 'all' ? 'relevant' : 'all', view: '' })
  }
  return <div className="lead-workspace la">
    <header className="lead-heading"><div><h1>Lead analysis</h1><p>See which companies match your products and why.</p></div></header>
    {business.error ? <ErrorState message={business.error.message} onRetry={refresh}/> : meta.error ? <><ErrorState message={meta.error.message} onRetry={meta.retry}/><button onClick={() => setParams({})}>Reset discovery</button></> : !metadata || (!supplier && preferred) ? <LoadingState message="Reading suppliers and catalogue choices…"/> : !supplier ? <p>No catalogue is available for this business. Check the products in <Link to="/data">Data</Link>.</p> : <>
      <div className="la-tools">
        {demo ? <label>Demo supplier<select aria-label="Lead supplier" value={supplier} onChange={e => change({ supplier_id: e.target.value, product_ids: [], categories: [] })}>
          {metadata.suppliers.map(s => <option key={s.id} value={s.id}>{s.label.replace('Fictional Demo ', '')}</option>)}
        </select></label> : <span>{business.data?.supplier}</span>}
      </div>
      {!selected && <ProductCatalogue key={supplier} products={metadata.products} ids={filters.product_ids || []}
        categories={filters.categories || []} onChange={ids => change({ product_ids: ids, categories: [] })}/>}
      <div className="la-options">
      <Views label="What to show" views={[['', 'Companies'], ['summary', 'Summary']]} value={view} onChange={v => change({ view: v })}/>
      <FilterBox clear={clear} active={[filters.q, filters.industry, metadata.states.find(s => s.id === filters.state_id)?.name, metadata.cities.find(c => c.id === filters.city_id)?.name, filters.relationship !== 'all' && title(filters.relationship!), filters.population === 'all' && filters.relationship === 'all' && 'All companies']}>
        <div className="lead-filter-grid">
          <label>Products <small>Choose one or more; Ctrl/⌘ to select several</small><select multiple aria-label="Lead products" value={filters.product_ids} onChange={e => change({ product_ids: [...e.target.selectedOptions].map(o => o.value) })}>{metadata.products.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}</select></label>
          <label>Categories <small>Adds to the products chosen</small><select multiple aria-label="Lead categories" value={filters.categories} onChange={e => change({ categories: [...e.target.selectedOptions].map(o => o.value) })}>{metadata.categories.map(c => <option key={c}>{c}</option>)}</select></label>
          <label>Industry<select aria-label="Lead industry" value={filters.industry || ''} onChange={e => change({ industry: e.target.value })}><option value="">All industries</option>{metadata.industries.map(i => <option key={i}>{i}</option>)}</select></label>
          <label>State<select aria-label="Lead state" value={filters.state_id || ''} onChange={e => change({ state_id: e.target.value, city_id: undefined })}><option value="">All states</option>{metadata.states.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <label>City<select aria-label="Lead city" value={filters.city_id || ''} onChange={e => change({ city_id: e.target.value })}><option value="">All cities</option>{metadata.cities.filter(c => !filters.state_id || c.state_id === filters.state_id).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        </div>
        <div className="lead-result-filters"><label>Relationship<select aria-label="Lead relationship" value={filters.relationship} onChange={e => change({ relationship: e.target.value, ...(e.target.value === 'insufficient_evidence' ? { population: 'all' } : {}) })}><option value="all">All relationships</option>{metadata.relationships.map(r => <option key={r} value={r}>{title(r)}</option>)}</select></label><label>Show<select aria-label="Lead population" value={filters.population} onChange={e => change({ population: e.target.value })}><option value="relevant">Companies with a reason</option><option value="all">All companies</option></select></label><label>Sort<select aria-label="Lead sort" value={filters.sort} onChange={e => change({ sort: e.target.value })}><option value="relevance">Most evidence</option><option value="name">Company name</option><option value="engagement">Most activity</option><option value="stored_score">Saved score</option></select></label></div>
        <p className="lead-help">{selectedProductCount} catalogue products selected. Leave products and categories empty to use them all.</p>
        <Reference key={asOf || metadata.as_of} value={asOf || metadata.as_of} apply={v => change({ as_of: v, reference_mode: 'explicit' })}/>
      </FilterBox>
      </div>
      {!metadata.suppliers.length ? <p>No catalogue suppliers are available.</p> : result.error ? <><ErrorState message={result.error.message} onRetry={result.retry}/><button onClick={clear}>Reset filters</button></> : result.loading ? <LoadingState message="Finding companies…"/> : data && <>
        {!selected && <SignalExplorer metrics={data.overview.metrics} summary={view === 'summary'} active={filters.relationship || 'all'} choose={choose}/>}
        {view === 'summary' && <><h2>Product evidence across all relationships</h2><div className="lead-metrics">{[
          ['Product matches', data.overview.metrics.relevant_companies, 'with product evidence'],
          ['Relationship only', data.overview.metrics.relationship_only_companies, 'order history without a product match'],
          ['No evidence', data.overview.metrics.insufficient_evidence_companies, 'no order history or product match'],
        ].map(([name, value, note]) => <article key={name}><span>{name}</span><strong>{Number(value).toLocaleString()}</strong><Meter value={Number(value) / Math.max(1, data.overview.metrics.companies_considered)}/><small>{note}</small></article>)}</div></>}
        {view === '' && <div className={`lead-results-layout ${selected ? 'has-selection' : ''}`}>{!selected && <section ref={panel} tabIndex={-1} className="lead-results-panel" aria-label="Lead results"><div className="lead-results-heading"><div><h2>{data.results.total} {data.results.total === 1 ? 'company' : 'companies'}{filters.relationship !== 'all' ? ' · ' + title(filters.relationship!) : filters.population === 'all' ? '' : ' with product evidence'}</h2></div>
          <SearchForm key={filters.q || ''} initial={filters.q || ''} apply={v => change({ q: v })}/></div>
          {!data.results.items.length ? <div className="lead-empty"><h3>No companies match this selection</h3><p>Try another product or clear the filters. No record does not mean no business.</p><button onClick={clear}>Clear filters</button></div> : <div className="la-grid">{data.results.items.map(row =>
            <CompanyCard key={row.company_id} row={row} title={title} open={() => select('lead', row.company_id)} focusProduct={id => { jump.current = true; focusProduct(id) }}/>
          )}</div>}
          <div className="lead-pagination"><span>Page {data.results.page} of {data.results.total_pages || 1}</span><div><button disabled={data.results.page <= 1} onClick={() => change({ page: String(data.results.page - 1) })}>Previous</button><button disabled={data.results.page >= data.results.total_pages} onClick={() => change({ page: String(data.results.page + 1) })}>Next</button></div></div>
        </section>}{selected && <LeadInspection key={`${selected}:${filterKey}:${refreshVersion}`} id={selected} filters={filters} close={() => { const next = new URLSearchParams(params); next.delete('lead'); setParams(next) }}/>}</div>}
        <details className="lead-notes"><summary>How this list is ordered</summary><ul>{data.overview.interpretation.map(t => <li key={t}>{t}</li>)}</ul></details>
      </>}
    </>}
  </div>
}

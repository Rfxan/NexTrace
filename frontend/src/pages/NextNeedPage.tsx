import './leads.css'
import './next-needs.css'
import '../components/account/account.css'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowUpRight, Lightbulb, SlidersHorizontal, X } from 'lucide-react'
import { getNextNeedMetadata, getNextNeedOverview, getNextNeeds, getNextNeedDetail } from '../api/nextNeedIntelligence'
import type { NextNeedFilters } from '../api/nextNeedIntelligence'
import type { NeedCompany, NeedEvaluation, NextNeedQuery } from '../api/nextNeedTypes'
import { useAccountIntelligence } from '../hooks/useAccountIntelligence'
import { MultiChoice } from '../components/SearchableMultiChoice'
import { useWorkspace } from '../hooks/useWorkspace'
import { LoadingState, ErrorState } from '../components/Feedback'
import { EvidenceInspector } from '../components/account/EvidenceInspector'
import { timestamp } from '../lib/accountFormat'
import { exactMoney } from '../lib/territoryFormat'
import { awareUTC, utcInput } from '../lib/trajectoryFormat'

const labels: Record<string, string> = {
  repeat_purchase: 'Bought before', product_gap: 'Product gap', engagement: 'Website interest',
  project_requirement: 'Project match', stored_recommendation: 'Saved suggestion',
  competitor_purchase: 'Buys elsewhere', unattributed_purchase: 'Other seller',
  insufficient_support: 'Needs more data', at_evaluation_cutoff: 'Current',
  historical_evaluation: 'Older', future_evaluation: 'Newer', inactive: 'Inactive',
}
const label = (value: string) => labels[value] || value.replaceAll('_', ' ')

function CompanyPicker({ companies, selected, choose }: { companies: NeedCompany[]; selected: string; choose: (id: string) => void }) {
  const [search, setSearch] = useState('')
  const filtered = companies.filter(c => `${c.legal_name} ${c.industry || ''}`.toLowerCase().includes(search.toLowerCase()))
  const current = companies.find(c => c.id === selected)
  return <div className="need-company-picker"><label>Find an account<input type="search" aria-label="Search next-need companies" placeholder="Search company or industry…" value={search} onChange={e => setSearch(e.target.value)}/></label><label>Selected company<select aria-label="Next-need company" value={selected} onChange={e => choose(e.target.value)}><option value="">Choose an existing company</option>{current && !filtered.includes(current) && <option value={current.id}>{current.legal_name}</option>}{filtered.map(c => <option key={c.id} value={c.id}>{c.legal_name}</option>)}</select></label></div>
}


function CompanyBrowser({ companies, choose }: { companies: NeedCompany[]; choose: (id: string) => void }) {
  const [search, setSearch] = useState('')
  const [industry, setIndustry] = useState('')
  const [page, setPage] = useState(1)
  const PAGE_SIZE = 12

  const industries = useMemo(
    () => Array.from(new Set(companies.map(c => c.industry || 'Industrial Enterprise'))).sort(),
    [companies],
  )

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return companies.filter(c => {
      const ind = c.industry || 'Industrial Enterprise'
      if (industry && ind !== industry) return false
      if (!q) return true
      return `${c.legal_name} ${ind} ${c.id}`.toLowerCase().includes(q)
    })
  }, [companies, industry, search])

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const visible = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)

  return (
    <section className="need-showcase-panel">
      <div className="need-showcase-header">
        <div>
          <span className="eyebrow">Step 1</span>
          <h2>Choose a company</h2>
          <p>Pick an account to see what they bought, viewed, and may need next.</p>
        </div>
        <span className="need-count-pill">{filtered.length} of {companies.length} accounts</span>
      </div>

      <div className="need-browser-toolbar">
        <input
          type="search"
          aria-label="Filter company list"
          placeholder="Filter by company name or ID…"
          value={search}
          onChange={e => { setSearch(e.target.value); setPage(1) }}
        />
        <select
          aria-label="Filter by industry"
          value={industry}
          onChange={e => { setIndustry(e.target.value); setPage(1) }}
        >
          <option value="">All industries ({industries.length})</option>
          {industries.map(ind => <option key={ind} value={ind}>{ind}</option>)}
        </select>
        {(search || industry) && (
          <button type="button" onClick={() => { setSearch(''); setIndustry(''); setPage(1) }}>
            Clear
          </button>
        )}
      </div>

      {!visible.length ? (
        <div className="lead-empty">
          <h3>No matching accounts</h3>
          <p>Try another search term or switch industry back to “All industries”.</p>
        </div>
      ) : (
        <div className="need-company-list">
          {visible.map((c) => (
            <button
              key={c.id}
              type="button"
              className="need-company-row"
              onClick={() => choose(c.id)}
            >
              <span className="need-avatar">{c.legal_name.slice(0, 2).toUpperCase()}</span>
              <span className="need-row-main">
                <strong>{c.legal_name}</strong>
                <small>{c.industry || 'Industrial Enterprise'} · ID {c.id.padStart(4, '0')}</small>
              </span>
              <span className="need-row-cta">Open →</span>
            </button>
          ))}
        </div>
      )}

      <div className="lead-pagination" style={{ marginTop: 18 }}>
        <span>
          Showing {filtered.length ? (safePage - 1) * PAGE_SIZE + 1 : 0}–{Math.min(safePage * PAGE_SIZE, filtered.length)} of {filtered.length}
        </span>
        <div>
          <button type="button" disabled={safePage <= 1} onClick={() => setPage(p => Math.max(1, p - 1))}>Previous</button>
          <span style={{ fontSize: 12, padding: '0 8px' }}>Page {safePage} of {totalPages}</span>
          <button type="button" disabled={safePage >= totalPages} onClick={() => setPage(p => Math.min(totalPages, p + 1))}>Next</button>
        </div>
      </div>
    </section>
  )
}

function Reference({ asOf, apply }: { asOf: string; apply: (value: string) => void }) {
  const [value, setValue] = useState(() => utcInput(asOf)), [error, setError] = useState('')
  return <form className="lead-reference" onSubmit={e => { e.preventDefault(); try { apply(awareUTC(value)); setError('') } catch { setError('Enter a valid UTC reference.') } }}><label>As of (UTC)<input aria-label="Next-need reference UTC" type="datetime-local" step="1" min="1990-01-01T00:00" max="2100-12-31T23:59:59" required value={value} onChange={e => setValue(e.target.value)}/></label><button>Use this date</button>{error && <span role="alert">{error}</span>}</form>
}

function Evaluation({ value, title }: { value: NeedEvaluation; title: string }) {
  return <article className="need-evaluation"><h4>{title}</h4><div className="lead-badges"><span>{label(value.evaluation_state)}</span><span>Supplier not recorded</span><span>{value.category || 'Classification unavailable'}</span></div><strong>{value.score === null ? 'Score unavailable' : `${value.score.toFixed(2)} / 100`}</strong><dl className="need-facts"><div><dt>Data up to</dt><dd>{timestamp(value.evaluation_as_of)}</dd></div><div><dt>Generated</dt><dd>{value.generated_at ? timestamp(value.generated_at) : 'Not retained'}</dd></div><div><dt>Recorded</dt><dd>{value.recorded_at ? timestamp(value.recorded_at) : 'No recording timestamp on header'}{value.recorded_after_reference && <b>Recorded after reference</b>}</dd></div><div><dt>Confidence</dt><dd>{value.confidence === null ? 'Unavailable' : value.confidence.toFixed(4)}</dd></div><div><dt>Method</dt><dd>{value.scoring_method || 'Not retained — comparisons are not assumed equivalent'}</dd></div></dl><h4>What makes up the score</h4><div className="need-components">{Object.entries(value.components).map(([key, weight]) => <span key={key}>{label(key)}<strong>{weight === null ? 'Unavailable' : weight.toFixed(4)}</strong></span>)}</div><ul>{value.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul><p className="lead-caution">{value.interpretation}</p></article>
}

function ProductInspection({ companyId, productId, filters, close, changeRevision }: { companyId: string; productId: string; filters: NextNeedFilters; close: () => void; changeRevision: (page: number) => void }) {
  const load = useCallback((signal: AbortSignal) => getNextNeedDetail(companyId, productId, filters, signal), [companyId, productId, filters])
  const result = useAccountIntelligence(`need-detail:${companyId}:${productId}:${JSON.stringify(filters)}`, true, load)
  const [tab, setTab] = useState<'context' | 'history' | 'evidence'>('context'), [evidence, setEvidence] = useState<string>(), [allEv, setAllEv] = useState(false)
  const panel = useRef<HTMLElement>(null)
  useEffect(() => { if (window.matchMedia('(max-width:1200px)').matches) panel.current?.scrollIntoView({ block: 'start' }) }, [productId])
  const data = result.data
  const navigationLabels: Record<string, string> = { account: 'Account explorer', graph: 'Knowledge Graph', trajectory: 'Account history', leads: 'Lead analysis', territory: 'Territory map' }
  return <aside ref={panel} className="lead-inspection need-inspection nx-explain-in" data-testid="next-need-inspection" aria-label="Selected product inspection"><div className="lead-inspection-top"><span className="eyebrow">Product details</span><button aria-label="Close product inspection" onClick={close}><X size={17}/></button></div>
    {result.error ? <ErrorState message={result.error.message} onRetry={result.retry}/> : result.loading ? <LoadingState message="Loading product details…"/> : data && <>
      <h2>{data.product.name}</h2><p>{data.product.category} · {data.product.sku}</p><div className="lead-badges">{data.product.classifications.slice(0, 3).map(c => <span key={c}>{label(c)}</span>)}</div>
      <div className="need-detail-tabs" role="group" aria-label="Product inspection view">{(['context', 'history', 'evidence'] as const).map(t => <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>{({ context: 'Why it fits', history: 'Score history', evidence: `Sources (${data.evidence_ids.length})` })[t]}</button>)}</div>
      {tab === 'context' && <>
        <h3>Why this product appears</h3><ul>{data.product.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul><article className="need-action"><span>Suggested next step</span><p>{data.product.review_action.text}</p></article>
        <h3>Purchase history</h3><dl className="need-facts"><div><dt>Completed orders</dt><dd>{data.product.purchases.completed_order_count}</dd></div><div><dt>Quantity bought</dt><dd>{data.product.purchases.quantity}</dd></div><div><dt>Last purchased</dt><dd>{data.product.purchases.last_completed_at ? timestamp(data.product.purchases.last_completed_at) : 'Not bought from you'}</dd></div><div><dt>Other suppliers</dt><dd>{data.product.purchases.other_supplier_completed_count} orders</dd></div></dl><p>{exactMoney(data.product.purchases.purchase_totals)}</p>
        <h3>Website interest</h3><div className="lead-badges">{Object.entries(data.product.engagement.event_types).map(([kind, count]) => <span key={kind}>{label(kind)} · {count}</span>)}</div>{!data.events.length && <p>No website activity recorded.</p>}
        <h3>Project &amp; tender signals</h3>{data.requirements.map(r => <article className="lead-product" key={r.id}><strong>{r.category}</strong><p>{r.reason}</p><small>{r.eligible ? 'Active match' : 'Inactive'} · {timestamp(r.valid_from)}</small>{r.evidence_ids.slice(0, 3).map(id => <button className="lead-evidence" key={id} onClick={() => setEvidence(id)}>Source #{id}</button>)}</article>)}{!data.requirements.length && <p>No project requirements match this product.</p>}
        {data.signals.map(s => <article className="lead-product" key={s.id}><strong>{s.title}</strong><small>{timestamp(s.published_at)}</small></article>)}
      </>}
      {tab === 'history' && <section data-testid="next-need-history"><h3>Saved scores over time</h3>{data.product.latest_applicable_evaluation ? <Evaluation value={data.product.latest_applicable_evaluation} title="Latest saved score"/> : <p>No saved score at this date.</p>}<h3>Revisions · {data.revisions_total}</h3><div className="need-revision-scroll"><table><caption>Revision records</caption><thead><tr><th>Revision</th><th>Data up to</th><th>Score</th><th>State</th></tr></thead><tbody>{data.revisions.map(r => <tr key={r.id}><td>#{r.id}</td><td>{timestamp(r.evaluation_as_of)}</td><td>{r.score ?? '—'}</td><td>{label(r.evaluation_state)}</td></tr>)}</tbody></table></div><div className="lead-pagination"><span>Page {data.revision_page} of {Math.max(1, Math.ceil(data.revisions_total / data.revision_page_size))}</span><div><button aria-label="Previous revisions" disabled={data.revision_page <= 1} onClick={() => changeRevision(data.revision_page - 1)}>Previous</button><button aria-label="Next revisions" disabled={data.revision_page * data.revision_page_size >= data.revisions_total} onClick={() => changeRevision(data.revision_page + 1)}>Next</button></div></div></section>}
      {tab === 'evidence' && <><h3>Sources for this company</h3><p>{data.evidence_ids.length} inspectable sources</p><div className="lead-evidence-list">{(allEv ? data.evidence_ids : data.evidence_ids.slice(0, 8)).map(id => <button className="lead-evidence" key={id} onClick={() => setEvidence(id)}>Source #{id}</button>)}</div>{data.evidence_ids.length > 8 && !allEv && <button type="button" style={{ marginTop: 10 }} onClick={() => setAllEv(true)}>Show all {data.evidence_ids.length} sources</button>}{!data.evidence_ids.length && <p>No inspectable sources at this date.</p>}</>}
      <nav className="lead-navigation" aria-label="Next-need connected workspaces">{Object.entries(data.product.navigation).map(([key, href]) => <Link key={key} to={href}>{navigationLabels[key]} <ArrowUpRight size={13}/></Link>)}</nav>
      {evidence && <EvidenceInspector companyId={companyId} asOf={data.as_of} evidenceId={evidence} onClose={() => setEvidence(undefined)}/>}
    </>}
  </aside>
}

function ProductSearch({ initial, apply }: { initial: string; apply: (value: string) => void }) {
  const [q, setQ] = useState(initial)
  return <form className="lead-search" onSubmit={e => { e.preventDefault(); apply(q.trim()) }}><input type="search" aria-label="Search next-need products" placeholder="Search product or category…" value={q} onChange={e => setQ(e.target.value)}/><button>Search products</button></form>
}

export default function NextNeedPage() {
  const [params, setParams] = useSearchParams(), { refreshVersion } = useWorkspace()
  const [moreFilters, setMoreFilters] = useState(false)
  const cid = params.get('company_id') || '', asOf = params.get('as_of') || undefined, supplier = params.get('supplier_id') || undefined
  const loadMeta = useCallback((signal: AbortSignal) => getNextNeedMetadata({ company_id: cid || undefined, supplier_id: supplier, as_of: asOf }, signal), [cid, supplier, asOf])
  const meta = useAccountIntelligence(`next-need-meta:${cid}:${supplier}:${asOf}:${refreshVersion}`, true, loadMeta)
  useEffect(() => { if (!asOf && meta.data) setParams(previous => { const next = new URLSearchParams(previous); next.set('as_of', meta.data!.as_of); next.set('reference_mode', meta.data!.reference_mode); return next }, { replace: true }) }, [asOf, meta.data, setParams])
  const raw = params.toString()
  const filters = useMemo<NextNeedFilters>(() => { const p = new URLSearchParams(raw); return {
    as_of: p.get('as_of') || undefined, supplier_id: p.get('supplier_id') || undefined,
    product_ids: p.getAll('product_ids'), categories: p.getAll('categories'), q: p.get('q') || undefined,
    classification: (p.get('classification') || 'all') as NextNeedQuery['classification'],
    population: (p.get('population') || 'supported') as NextNeedQuery['population'], sort: (p.get('sort') || 'evidence') as NextNeedQuery['sort'],
    recording_scope: (p.get('recording_scope') || 'all') as NextNeedQuery['recording_scope'], page: Number(p.get('page') || 1), page_size: 10,
  } }, [raw])
  const filterKey = JSON.stringify(filters)
  const load = useCallback(async (signal: AbortSignal) => { const [overview, products] = await Promise.all([getNextNeedOverview(cid, filters, signal), getNextNeeds(cid, filters, signal)]); return { overview, products } }, [cid, filters])
  const result = useAccountIntelligence(`next-needs:${cid}:${filterKey}:${refreshVersion}`, !!cid && !!asOf && !!meta.data, load)
  const change = (values: Record<string, string | string[] | undefined>) => setParams(previous => { const next = new URLSearchParams(previous); next.delete('product'); next.delete('revision_page'); if (!('page' in values)) next.delete('page'); for (const [key, value] of Object.entries(values)) { next.delete(key); for (const v of Array.isArray(value) ? value : value ? [value] : []) next.append(key, v) } return next })
  const clear = () => setParams(previous => new URLSearchParams([...previous].filter(([key]) => ['company_id', 'supplier_id', 'as_of', 'reference_mode'].includes(key))))
  const selected = params.get('product'), revisionPage = params.get('revision_page') || '1'
  const detailFilters = useMemo(() => ({ ...filters, revision_page: Number(revisionPage), revision_page_size: 10 }), [filters, revisionPage])
  const select = (key: string, value: string) => setParams(previous => { const next = new URLSearchParams(previous); next.set(key, value); if (key === 'product') next.delete('revision_page'); return next })
  const metadata = meta.data, data = result.data
  return <div className="lead-workspace need-workspace"><header className="lead-heading"><div><span className="eyebrow">Deep analysis</span><h1>Next needs</h1><p>What a customer may need next, and why.</p></div><span className="lead-live"><Lightbulb size={18}/> Based on recorded activity</span></header>
    {meta.error ? <><ErrorState message={meta.error.message} onRetry={meta.retry}/><button onClick={() => setParams({})}>Reset selection</button></> : !metadata ? <LoadingState message="Reading existing accounts and catalogue options…"/> : <>
      {cid && (
        <section className="lead-controls">
          <CompanyPicker companies={metadata.companies} selected={cid} choose={id => change({ company_id: id })}/>
          <div className="nx-filter-actions">
            <button type="button" aria-expanded={moreFilters} onClick={() => setMoreFilters(v => !v)}>
              <SlidersHorizontal size={14} style={{ display: 'inline', marginRight: 6 }} />
              {moreFilters ? 'Hide catalogue & date filters ▲' : 'Catalogue & date filters ▾'}
            </button>
            <button type="button" onClick={clear}>Clear product filters</button>
            <span style={{ marginLeft: 'auto', fontSize: 12 }}>As of {timestamp(asOf || metadata.as_of)}</span>
          </div>
          {moreFilters && (
            <div className="nx-more-filters nx-explain-in">
              <div className="need-catalogue-controls">
                <label>
                  <span>Supplier (optional)</span>
                  <select aria-label="Next-need supplier" value={supplier || ''} onChange={e => change({ supplier_id: e.target.value, product_ids: [], categories: [] })}>
                    <option value="">All suppliers</option>
                    {metadata.suppliers.map(s => <option key={s.id} value={s.id}>{s.label.replace('Fictional Demo ', '')}</option>)}
                  </select>
                </label>
                <label>
                  <span>Catalogue products</span>
                  <MultiChoice key={`products:${supplier}`} title="Products" choices={metadata.products} selected={filters.product_ids || []} choose={ids => change({ product_ids: ids })}/>
                </label>
                <label>
                  <span>Product categories</span>
                  <MultiChoice key={`categories:${supplier}`} title="Categories" choices={metadata.categories.map(c => ({ id: c, label: c }))} selected={filters.categories || []} choose={ids => change({ categories: ids })}/>
                </label>
                <label>
                  <span>Records added later</span>
                  <select aria-label="Next-need recording scope" value={filters.recording_scope} onChange={e => change({ recording_scope: e.target.value })}>
                    <option value="all">Show, and label them</option>
                    <option value="at_or_before_reference">Hide</option>
                  </select>
                </label>
              </div>
              <Reference key={asOf || metadata.as_of} asOf={asOf || metadata.as_of} apply={v => change({ as_of: v, reference_mode: 'explicit' })}/>
            </div>
          )}
        </section>
      )}
      {!cid ? (
        <CompanyBrowser companies={metadata.companies} choose={id => change({ company_id: id })} />
      ) : result.error ? <><ErrorState message={result.error.message} onRetry={result.retry}/><button onClick={clear}>Reset product filters</button></> : result.loading ? <LoadingState message="Reading product observations and unchanged recommendation history…"/> : data && <>
        <div className="need-account-summary"><div><span className="eyebrow">Selected customer</span><h2>{data.overview.company?.legal_name}</h2><p>{data.overview.company?.industry || 'Industry unavailable'}</p></div><Link to={`/accounts/${cid}?${new URLSearchParams({ as_of: data.overview.as_of })}`}>Open full account <ArrowUpRight size={14}/></Link></div>
        <div className="ws-kpi-bar">
          <div className="ws-kpi-items">
            <span><small>Supported</small> <b>{data.overview.metrics.products_with_support}</b></span>
            <span><small>Website interest</small> <b>{data.overview.metrics.engaged_products}</b></span>
            <span><small>Project matches</small> <b>{data.overview.metrics.requirement_matched_products}</b></span>
            <span><small>Bought before</small> <b>{data.overview.metrics.previously_purchased_products}</b></span>
            <span><small>Gaps</small> <b>{data.overview.metrics.product_gaps}</b></span>
          </div>
          <span style={{ fontSize: 12, color: 'var(--nx-text-muted)' }}>{data.overview.metrics.products_considered} products checked</span>
        </div>
        <div className={`lead-results-layout ${selected ? 'has-selection' : ''}`}><section className="lead-results-panel" aria-label="Product opportunity results"><div className="lead-results-heading"><div><span className="eyebrow">Products</span><h2>{data.products.total} products in this view</h2></div><button onClick={result.retry}>Refresh</button></div><ProductSearch key={filters.q || ''} initial={filters.q || ''} apply={q => change({ q })}/><div className="lead-result-filters"><label>Type<select aria-label="Next-need classification" value={filters.classification} onChange={e => change({ classification: e.target.value, ...(e.target.value === 'insufficient_support' ? { population: 'all' } : {}) })}><option value="all">All types</option>{metadata.classifications.map(c => <option key={c} value={c}>{label(c)}</option>)}</select></label><label>Show<select aria-label="Next-need population" value={filters.population} onChange={e => change({ population: e.target.value })}><option value="supported">Products with a reason</option><option value="all">All products</option></select></label><label>Sort<select aria-label="Next-need sort" value={filters.sort} onChange={e => change({ sort: e.target.value })}><option value="evidence">Most evidence</option><option value="name">Product name</option><option value="stored_score">Saved score</option><option value="recent_purchase">Last purchased</option></select></label></div>
          {!data.products.items.length ? <div className="lead-empty"><h3>No products match this selection</h3><p>Try choosing “All products” in Show, or pick another company.</p></div> : data.products.items.map(p => <article className={`lead-result ${selected === p.id ? 'selected' : ''}`} key={p.id}><div className="lead-row-title"><div><button className="lead-company-name" onClick={() => select('product', p.id)}>{p.name}</button><p>{p.category} · {p.sku}</p></div><div className="need-score">{p.latest_applicable_evaluation?.score != null ? <><strong>{p.latest_applicable_evaluation.score.toFixed(1)}</strong><small>Score / 100</small></> : <small>Direct evidence</small>}</div></div><div className="lead-badges">{p.classifications.slice(0, 2).map(c => <span key={c}>{label(c)}</span>)}</div><p>{p.review_action.text}</p><div className="need-row-action"><small>{[p.purchases.completed_order_count > 0 && `Bought ${p.purchases.completed_order_count}×`, p.engagement.event_count > 0 && `${p.engagement.event_count} site visits`, p.applicable_requirement_count > 0 && `${p.applicable_requirement_count} project fits`].filter(Boolean).join(' · ') || 'No recent orders or visits'}</small><button onClick={() => select('product', p.id)}>See why →</button></div></article>)}
          <div className="lead-pagination"><span>Page {data.products.page} of {data.products.total_pages || 1}</span><div><button disabled={data.products.page <= 1} onClick={() => change({ page: String(data.products.page - 1) })}>Previous</button><button disabled={data.products.page >= data.products.total_pages} onClick={() => change({ page: String(data.products.page + 1) })}>Next</button></div></div>
        </section>{selected && <ProductInspection key={`${cid}:${selected}:${filterKey}:${refreshVersion}`} companyId={cid} productId={selected} filters={detailFilters} close={() => change({})} changeRevision={page => select('revision_page', String(page))}/>}</div><details className="lead-notes"><summary>How this works</summary><ul>{data.overview.interpretation.slice(0, 4).map(t => <li key={t}>{t}</li>)}</ul></details>
      </>}
    </>}
  </div>
}

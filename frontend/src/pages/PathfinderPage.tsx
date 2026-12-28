import './leads.css'
import './next-needs.css'
import './pathfinder.css'
import '../components/account/account.css'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowUpRight, Compass, Network, Play, X } from 'lucide-react'
import { MultiChoice } from '../components/SearchableMultiChoice'
import { EvidenceInspector } from '../components/account/EvidenceInspector'
import { ErrorState, LoadingState } from '../components/Feedback'
import { useAccountIntelligence } from '../hooks/useAccountIntelligence'
import { getPathfinderMetadata, getPathfinderHistory, getPathfinderStored, getPathfinderDetail, evaluatePathfinder } from '../api/pathfinder'
import type { PathfinderInput, PathfinderEvaluation, PathfinderCandidate, PathfinderMetadata } from '../api/pathfinderTypes'
import { timestamp } from '../lib/accountFormat'
import { utcInput, awareUTC } from '../lib/trajectoryFormat'
const IndiaMap = lazy(() => import('../components/geography/IndiaMap'))
type Input = Required<PathfinderInput>
const choices = (values: string[]) => values.map(value => ({ id: value, label: value }))
const friendly = (value: string) => {
  const text = value.replaceAll('_', ' ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}
const defaults = (pin?: string, supplier?: string): Input => ({ mode: 'existing', supplier_id: supplier || null, business_name: null, business_industry: null,
  objective: 'Find potential industrial customers', as_of: pin || null, product_ids: [], categories: [], required_capabilities: [], target_industries: [], target_regions: [], strict_required: false, min_score: 0, limit: 20, result_state_id: null, result_city_id: null })

function OpportunityInspection({ evaluation, candidate, close }: { evaluation: PathfinderEvaluation; candidate: PathfinderCandidate; close: () => void }) {
  const load = useCallback((signal: AbortSignal) => getPathfinderDetail(candidate.inspection_href, signal), [candidate.inspection_href])
  const result = useAccountIntelligence(`pf-detail:${evaluation.id}:${candidate.company_id}`, true, load)
  const [evidence, setEvidence] = useState<string>()
  const panel = useRef<HTMLElement>(null)
  useEffect(() => { if (window.matchMedia('(max-width:1200px)').matches) panel.current?.scrollIntoView({ block: 'start' }) }, [candidate.company_id])
  const data = result.data
  const names: Record<string, string> = { account: 'Account explorer', graph: 'Account Constellation', trajectory: 'Account history', next_need: 'Next needs', leads: 'Lead analysis', territory: 'Territory Atlas' }
  return <aside ref={panel} className="lead-inspection pf-inspection" data-testid="pathfinder-inspection"><div className="lead-inspection-top"><span className="eyebrow">Company</span><button aria-label="Close opportunity inspection" onClick={close}><X size={16}/></button></div><h2>{candidate.name}</h2><p>Original rank #{candidate.original_rank} · {candidate.industry || 'Industry unavailable'}</p>
    <div className="pf-score-summary"><strong>{candidate.score.toFixed(2)}<small>Score out of 100</small></strong><span>{candidate.confidence.toFixed(4)}<small>Confidence in the evidence</small></span></div><p className="lead-caution">Neither number is the chance of a sale.</p>
    <h3>Why this company is listed</h3><p>{candidate.explanation}</p><ul>{candidate.strengths.map((x, i) => <li key={i}>{x}</li>)}</ul>
    <h3>How the score adds up</h3><p className="lead-caution">{evaluation.score_formula_available ? 'Weighted mean over known factors. Contributions use the known-weight denominator; confidence is a separate multiplicative measure.' : 'The retained methodology is not recognized. Original values are preserved; additive score contributions are unavailable.'}</p><div className="need-revision-scroll"><table><caption>Parts of the score</caption><thead><tr><th>Factor</th><th>Value</th><th>Weight</th><th>Score contribution</th></tr></thead><tbody>{candidate.factors.map(f => <tr key={f.name}><td>{friendly(f.name)}</td><td>{f.value === null ? 'Unavailable' : f.value.toFixed(4)}</td><td>{f.weight.toFixed(2)}</td><td>{f.score_contribution === null ? 'Unavailable' : f.score_contribution.toFixed(2)}</td></tr>)}</tbody></table></div>
    <h3>How this result was reached</h3><div className="pf-connection" role="img" aria-label="Supplier catalogue scope leads to an inferred candidate recommendation"><div>{evaluation.supplier.name}<small>Requesting business{evaluation.supplier.hypothetical ? ' · hypothetical' : ''}</small></div><span>↓ structural scope</span><div>{evaluation.effective_product_ids.length} selected catalogue products<small>Evaluation input scope</small></div><span>↓ inferred engine recommendation</span><div>{candidate.name}<small>Original rank #{candidate.original_rank}</small></div></div><p className="lead-caution">This explains the result. It adds nothing to your data.</p>
    <h3>What we know about them</h3><div className="lead-badges">{candidate.classifications.map(x => <span key={x}>{friendly(x)}</span>)}</div><p>{candidate.completed_customer_orders} trusted completed supplier orders · {candidate.recorded_only_orders} recorded-only · {candidate.competitor_completed_orders} other-supplier completions · {candidate.unknown_seller_orders} unknown-seller records.</p>
    <h3>Selected-product observations</h3>{candidate.products.map(product => <article className="lead-product" key={product.id}><strong>{product.name}</strong><small>{product.event_count} recorded interactions · {product.requirement_match_count} applicable inferred matches</small><Link to={candidate.navigation.next_need + '&product=' + product.id}>Open in next needs ↗</Link></article>)}{!candidate.products.length && <p>No orders or visits for these products yet.</p>}
    <details><summary>Limits and missing information</summary><ul>{[...candidate.limitations, ...candidate.missing_information].map((x, i) => <li key={i}>{x}</li>)}</ul></details>
    {result.error ? <ErrorState message={result.error.message} onRetry={result.retry}/> : result.loading ? <LoadingState message="Resolving scoped authoritative supporting context…"/> : data && <>
      <article className="need-action"><span>Suggested first step</span><p>{data.review_action}</p><small>A suggestion only. Nothing has been sent.</small></article>
      <h3>Projects and public signals</h3>{data.requirements.map(r => <article className="lead-product" key={r.id + ':' + r.product_id}><strong>{r.category} · applicable inferred requirement</strong><p>{r.reason}</p><small>Confirm technical fit and current project status.</small></article>)}{data.signals.map(s => <article className="lead-product" key={s.id}><strong>{s.title}</strong><div className="lead-badges"><span>{friendly(s.effective_status)}</span><span>{s.eligible ? 'Eligible observation' : 'Not current demand support'}</span></div><small>{timestamp(s.published_at)} · source {s.source_status}</small></article>)}{!data.signals.length && <p>No project on record.</p>}
      <h3>What this company can do</h3>{data.capabilities.map((c, i) => <article className="lead-product" key={i}><strong>{c.name}</strong><small>{c.state} · original confidence {c.confidence} · last verified {timestamp(c.last_verified)}</small></article>)}{!data.capabilities.length && <p>Not recorded. That does not mean they cannot.</p>}
      <h3>Evidence</h3><p>{data.evidence_ids.length} inspectable · {data.unavailable_evidence_count} unavailable or restricted · {data.omitted_evidence_count} omitted</p><p className="lead-caution">Other customers’ orders are private and are not shown here.</p><div className="lead-evidence-list">{data.evidence_ids.map(id => <button className="lead-evidence" key={id} onClick={() => setEvidence(id)}>Evidence #{id}</button>)}</div>
      <h4>Latest record</h4>{data.sources.map(s => <p key={s.id}>{s.name} · {s.kind} · {s.status} · reliability {s.reliability}</p>)}
      {evidence && <EvidenceInspector companyId={candidate.company_id} asOf={data.as_of} evidenceId={evidence} onClose={() => setEvidence(undefined)}/>}
    </>}
    <nav className="lead-navigation" aria-label="Pathfinder connected workspaces">{Object.entries(candidate.navigation).map(([key, href]) => <Link key={key} to={href}>{names[key]} <ArrowUpRight size={13}/></Link>)}</nav><p className="lead-caution">Connected pages open broader observed context; objective, capability and regional preference weights are not transferred. Hypothetical suppliers cannot become authoritative supplier filters.</p>
  </aside>
}

function ResultGeography({ evaluation, metadata, inspect }: { evaluation: PathfinderEvaluation; metadata: PathfinderMetadata; inspect:(id:string)=>void }) {
  const [city,setCity]=useState<string>(),[state,setState]=useState<string>()
  const cities = new Map<string, { name: string; latitude: number; longitude: number; companies: Set<string> }>()
  const states = new Map<string,{name:string;companies:Set<string>}>()
  for(const company of evaluation.candidates)for(const location of company.locations)if(location.state_id){
    if(!states.has(location.state_id))states.set(location.state_id,{name:location.state||'Unknown state',companies:new Set()})
    states.get(location.state_id)!.companies.add(company.company_id)
  }
  for (const company of evaluation.candidates) for (const location of company.locations) if (location.city_id && location.latitude != null && location.longitude != null) {
    if (!cities.has(location.city_id)) cities.set(location.city_id, { name: location.city || location.name, latitude: location.latitude, longitude: location.longitude, companies: new Set() })
    cities.get(location.city_id)!.companies.add(company.company_id)
  }
  const markers = [...cities].map(([id, row]) => ({ id, name: row.name, description:evaluation.candidates.filter(c=>row.companies.has(c.company_id)).map(c=>'#'+c.original_rank+' '+c.name).join(' · '), latitude: row.latitude, longitude: row.longitude, value: row.companies.size }))
  const regions=[...states].map(([id,row])=>({id,name:row.name,value:row.companies.size,associated:true}))
  const shown=evaluation.candidates.filter(c=>(!city||c.locations.some(p=>p.city_id===city))&&(!state||c.locations.some(p=>p.state_id===state)))
  return <section className="pf-geography"><h3>Where the matches are</h3><p>Unique returned companies per city and state; counts overlap between regions. Map selections inspect this result without rerunning or changing scores.</p><Suspense fallback={<LoadingState message="Opening existing city atlas…"/>}><IndiaMap asset={metadata.map_asset} markers={markers} regions={regions} selected={city} selectedState={state} onSelect={id=>{setCity(id);setState(undefined)}} onStateSelect={id=>{setState(id);setCity(undefined)}} onNationalView={()=>{setCity(undefined);setState(undefined)}} compact metricLabel="ranked opportunities"/></Suspense>
    <div className="geo-result-regions" aria-label="Returned opportunity regions">{regions.map(r=><button key={r.id} aria-pressed={state===r.id} onClick={()=>{setState(r.id);setCity(undefined)}}>{r.name} · {r.value} unique returned companies</button>)}</div>
    <div className="geo-result-companies" aria-label="Mapped ranked opportunities">{shown.map(c=><button key={c.company_id} onClick={()=>inspect(c.company_id)}>Inspect #{c.original_rank} · {c.name}<small>Original score {c.score.toFixed(2)} · confidence weight {c.confidence.toFixed(4)}</small></button>)}</div>
    <div className="pf-city-links">{markers.map(m => <Link key={m.id} to={'/territory?' + new URLSearchParams({ city_id: m.id, as_of: evaluation.as_of, ...(evaluation.supplier.id ? { supplier_id: evaluation.supplier.id } : {}) })}>{m.name} · {m.value} returned companies ↗</Link>)}</div><p className="lead-caution">Dots show cities, not exact addresses.</p></section>
}

export default function PathfinderPage() {
  const [params] = useSearchParams()
  const initialPin = params.get('as_of') || undefined
  const loadMeta = useCallback((signal: AbortSignal) => getPathfinderMetadata(initialPin, signal), [initialPin])
  const meta = useAccountIntelligence(`pf-meta:${initialPin}`, true, loadMeta)
  const [input, setInput] = useState<Input>(() => ({ ...defaults(initialPin, params.get('supplier_id') || undefined), product_ids: params.getAll('product_ids').slice(0, 50) }))
  const [step, setStep] = useState(0), [tab, setTab] = useState<'builder' | 'stored'>('builder'), [supplierSearch, setSupplierSearch] = useState('')
  const [running, setRunning] = useState(false), [error, setError] = useState(''), [live, setLive] = useState<PathfinderEvaluation>()
  const [sessions, setSessions] = useState<Array<{ result: PathfinderEvaluation; input: Input }>>([])
  const [selected, setSelected] = useState<string>(), [sort, setSort] = useState('rank'), [resultTab, setResultTab] = useState<'list' | 'map' | 'limits'>('list'), [builderCollapsed, setBuilderCollapsed] = useState(false)
  const [historyPage, setHistoryPage] = useState(1), [storedId, setStoredId] = useState<string>()
  const controller = useRef<AbortController | null>(null), generation = useRef(0)
  useEffect(() => () => { generation.current++; controller.current?.abort() }, [])
  const cancel = () => { generation.current++; controller.current?.abort(); setRunning(false) }
  const update = (patch: Partial<Input>) => { cancel(); setInput(previous => ({ ...previous, ...patch })); setLive(undefined); setSelected(undefined); setError('') }
  const metadata = meta.data, pin = input.as_of || metadata?.as_of || ''
  const loadHistory = useCallback((signal: AbortSignal) => getPathfinderHistory(pin, historyPage, signal), [pin, historyPage])
  const history = useAccountIntelligence(`pf-history:${pin}:${historyPage}`, tab === 'stored' && !!pin, loadHistory)
  const loadStored = useCallback((signal: AbortSignal) => getPathfinderStored(storedId!, signal), [storedId])
  const stored = useAccountIntelligence(`pf-stored:${storedId}`, tab === 'stored' && !!storedId, loadStored)
  const evaluation = tab === 'stored' ? storedId ? stored.data : undefined : live
  const supplier = metadata?.businesses.find(s => s.id === input.supplier_id)
  const catalogue = input.mode === 'custom' ? metadata?.products || [] : supplier?.products || []
  const categories = [...new Set(catalogue.map(p => p.category).filter((x): x is string => !!x))].sort()
  const available = catalogue.filter(p => !input.categories.length || p.category && input.categories.includes(p.category))
  const effective = input.product_ids.length ? available.filter(p => input.product_ids.includes(p.id)) : available
  const rows = useMemo(() => [...(evaluation?.candidates || [])].sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name) : a.original_rank - b.original_rank), [evaluation, sort])
  const candidate = evaluation?.candidates.find(r => r.company_id === selected)
  const validProfile = input.mode === 'custom' ? !!input.business_name?.trim() && input.business_name.trim().length >= 2 : !!supplier
  const valid = validProfile && effective.length > 0 && input.objective.trim().length >= 4 && !!pin && input.product_ids.length <= 50 && input.required_capabilities.length <= 10 && input.target_regions.length <= 20 && Number.isFinite(input.min_score) && input.min_score >= 0 && input.min_score <= 100
  const run = async () => {
    if (!valid || running) return
    cancel(); const current = generation.current, abort = new AbortController(); controller.current = abort
    setRunning(true); setError(''); setLive(undefined); setSelected(undefined)
    const submitted = { ...input, as_of: pin }
    try {
      const result = await evaluatePathfinder(submitted, abort.signal)
      if (abort.signal.aborted || current !== generation.current) return
      setLive(result); setBuilderCollapsed(true); setSessions(previous => [{ result, input: submitted }, ...previous].slice(0, 3))
    } catch (failure) { if (!abort.signal.aborted && current === generation.current) setError(failure instanceof Error ? failure.message : 'Evaluation unavailable.') }
    finally { if (current === generation.current) setRunning(false) }
  }
  const switchTab = (value: 'builder' | 'stored') => { cancel(); setSelected(undefined); setTab(value); if (value === 'builder') setBuilderCollapsed(false) }
  return <div className="lead-workspace pf-workspace"><header className="lead-heading"><div><span className="eyebrow">Deep analysis</span><h1>Pathfinder</h1><p>Describe what you sell and see who may want it, with reasons.</p></div><span className="pf-engine"><Network size={18}/> Runs when you ask</span></header>
    <div className="pf-workspace-tabs"><button aria-pressed={tab === 'builder'} onClick={() => switchTab('builder')}><Compass size={15}/> New search</button><button aria-pressed={tab === 'stored'} onClick={() => switchTab('stored')}>Saved searches</button></div>
    {meta.error ? <ErrorState message={meta.error.message} onRetry={meta.retry}/> : !metadata ? <LoadingState message="Reading supplier profiles…"/> : <>
      {tab === 'builder' && builderCollapsed && live ? (
        <div className="ws-kpi-bar nx-explain-in">
          <div className="ws-kpi-items">
            <span><small>Search</small> <b>{live.supplier.name}</b></span>
            <span><small>Catalogue</small> <b>{live.effective_product_ids.length} products</b></span>
          </div>
          <button type="button" onClick={() => setBuilderCollapsed(false)}>Edit search criteria</button>
        </div>
      ) : tab === 'builder' && <section className="pf-builder" data-testid="pathfinder-builder"><div className="pf-builder-intro"><span className="eyebrow">Four short steps</span><h2>Tell us what you sell.</h2><p>Results are temporary and do not change your data.</p></div><nav className="pf-steps" aria-label="Evaluation builder steps">{['Business profile', 'Products & capabilities', 'Objective & preferences', 'Review & evaluate'].map((title, index) => <button key={title} aria-current={step === index ? 'step' : undefined} onClick={() => setStep(index)}><b>0{index + 1}</b>{title}</button>)}</nav>
        <div className="pf-step-content">
          {step === 0 && <><h3>Who is selling?</h3><label>Seller<select aria-label="Pathfinder business mode" value={input.mode} onChange={e => update({ mode: e.target.value as Input['mode'], supplier_id: null, business_name: null, business_industry: null, product_ids: [], categories: [] })}><option value="existing">A supplier on record</option><option value="custom">A made-up business, just to try</option></select></label>
            {input.mode === 'existing' ? <><label>Find supplier<input aria-label="Search Pathfinder suppliers" type="search" value={supplierSearch} onChange={e => setSupplierSearch(e.target.value)}/></label><label>Existing supplier<select aria-label="Pathfinder supplier" value={input.supplier_id || ''} onChange={e => update({ supplier_id: e.target.value || null, product_ids: [], categories: [] })}><option value="">Choose a supplier</option>{metadata.businesses.filter(s => s.id === input.supplier_id || s.name.toLowerCase().includes(supplierSearch.toLowerCase())).map(s => <option key={s.id} value={s.id!}>{s.name.replace('Fictional Demo ', '')}</option>)}</select></label>{supplier && <article className="pf-business"><h3>{supplier.name}</h3><p>{supplier.industry || 'Industry unavailable'} · {supplier.products.length} current offered products</p><div className="lead-badges">{supplier.capabilities.map((c, i) => <span key={i}>{c.name} · {c.state}</span>)}</div><p className="lead-caution">You choose what the customer must be able to do in the next step.</p></article>}</> : <><label>Hypothetical business name<input aria-label="Hypothetical business name" maxLength={120} value={input.business_name || ''} onChange={e => update({ business_name: e.target.value })}/></label><label>Industry · declared context<select aria-label="Hypothetical industry" value={input.business_industry || ''} onChange={e => update({ business_industry: e.target.value || null })}><option value="">Not specified</option>{metadata.industries.map(i => <option key={i}>{i}</option>)}</select></label><p className="lead-caution">An unverified, user-declared profile is created only in the temporary evaluation copy. It inherits no other company's history, customers or identity. Recognized catalogue products are required; arbitrary text does not perform semantic product matching. Your declared industry is profile context, not an additional scoring factor.</p></>}
          </>}
          {step === 1 && <><h3>Which products, and what kind of customer?</h3><p>{effective.length} effective products. No selection uses the current complete catalogue. Categories narrow the catalogue; explicit products must be inside those categories.</p><div className="pf-grid"><MultiChoice key={'cat:' + input.mode + input.supplier_id} title="Product categories" choices={choices(categories)} selected={input.categories} choose={ids => update({ categories: ids, product_ids: [] })}/><MultiChoice key={'prod:' + input.mode + input.supplier_id + input.categories.join(',')} title="Catalogue products" choices={available} selected={input.product_ids} choose={ids => update({ product_ids: ids })}/></div>{!catalogue.length && <p>Select an existing supplier or a hypothetical profile first.</p>}<div className="pf-candidate-criteria"><MultiChoice title="Required candidate capabilities" emptyLabel="No requirements" clearLabel="Clear requirements" choices={choices(metadata.capabilities)} selected={input.required_capabilities} choose={ids => update({ required_capabilities: ids })}/><label className="pf-checkbox"><input type="checkbox" checked={input.strict_required} onChange={e => update({ strict_required: e.target.checked })}/>Leave out companies where this is not confirmed</label><p className="lead-caution">These are desired customer capabilities. The original engine uses recorded substring matches; missing or conflicting information remains unknown unless strict filtering excludes it. Denied required capabilities are always excluded.</p></div></>}
          {step === 2 && <><h3>What are you looking for?</h3><label>Goal<textarea aria-label="Pathfinder objective" maxLength={500} value={input.objective} onChange={e => update({ objective: e.target.value })}/></label><p className="lead-caution">One method: {metadata.method}. Objective words refine project relevance. Existing-customer expansion is unsupported: the protected engine excludes any prior supplier order, including draft/cancelled or uncertain links.</p><div className="pf-grid"><MultiChoice title="Target industry preferences" emptyLabel="No preference" clearLabel="Clear preferences" choices={choices(metadata.industries)} selected={input.target_industries} choose={ids => update({ target_industries: ids })}/><MultiChoice title="Target region preferences" emptyLabel="No preference" clearLabel="Clear preferences" choices={choices(metadata.regions)} selected={input.target_regions} choose={ids => update({ target_regions: ids })}/></div><p className="lead-caution">Targets affect original score factors; they are not hard candidate restrictions.</p><div className="pf-grid"><label>State<select aria-label="Pathfinder result state" value={input.result_state_id || ''} onChange={e => update({ result_state_id: e.target.value || null, result_city_id: null })}><option value="">All result states</option>{metadata.states.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label><label>City<select aria-label="Pathfinder result city" value={input.result_city_id || ''} onChange={e => update({ result_city_id: e.target.value || null })}><option value="">All result cities</option>{metadata.cities.filter(c => !input.result_state_id || c.state_id === input.result_state_id).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label></div></>}
          {step === 3 && <><h3>Check, then search</h3><dl className="need-facts"><div><dt>Business</dt><dd>{input.mode === 'custom' ? input.business_name || 'Name required' : supplier?.name || 'Select a supplier'}</dd></div><div><dt>Products</dt><dd>{effective.length} products · {input.categories.join(', ') || 'All categories'}</dd></div><div><dt>Goal</dt><dd>{input.objective}</dd></div><div><dt>Customer must have</dt><dd>{input.required_capabilities.join(', ') || 'No required capabilities'}</dd></div><div><dt>Preferred customers</dt><dd>{[...input.target_industries, ...input.target_regions].join(' · ') || 'No industry/region preference'}</dd></div><div><dt>Area</dt><dd>{metadata.cities.find(c => c.id === input.result_city_id)?.name || metadata.states.find(s => s.id === input.result_state_id)?.name || 'All returned regions'} · post-filter, no rescoring</dd></div></dl><div className="pf-grid"><label>As of (UTC)<input aria-label="Pathfinder reference UTC" type="datetime-local" step="1" min="1990-01-01T00:00" max="2100-12-31T23:59:59" value={pin ? utcInput(pin) : ''} onChange={e => { try { update({ as_of: awareUTC(e.target.value) }) } catch { setError('Enter a valid UTC reference.') } }}/></label><label>Result count<select aria-label="Pathfinder result limit" value={input.limit} onChange={e => update({ limit: Number(e.target.value) })}>{[10, 20, 50].map(n => <option key={n} value={n}>{n}</option>)}</select></label><label>Lowest score to show<input aria-label="Pathfinder minimum score" type="number" min="0" max="100" value={input.min_score} onChange={e => update({ min_score: Number(e.target.value) })}/></label></div><details><summary>Products chosen</summary><ul>{effective.map(p => <li key={p.id}>{p.label}</li>)}</ul></details><p className="lead-caution">The search runs on a copy of your data. Results are kept for up to 15 minutes.</p>{!valid && <p role="status">Choose a seller, products and a goal first.</p>}</>}
        </div><div className="pf-builder-footer"><button disabled={step === 0} onClick={() => setStep(s => s - 1)}>← Back</button>{step < 3 ? <button className="pf-primary" onClick={() => setStep(s => s + 1)}>Continue →</button> : <button className="pf-primary" disabled={!valid || running} onClick={() => void run()}><Play size={15}/>{running ? 'Evaluation running…' : 'Find Opportunities'}</button>}</div>
      </section>}
      {tab === 'stored' && <section className="pf-stored" data-testid="pathfinder-history"><span className="eyebrow">Saved</span><h2>Earlier searches</h2><p>Results saved with your data, with the date of each.</p>{history.error ? <ErrorState message={history.error.message} onRetry={history.retry}/> : history.loading ? <LoadingState message="Reading retained requests and evaluations…"/> : history.data && <>{history.data.items.map(item => <button className="pf-history-item" key={item.id} onClick={() => { setStoredId(item.id); setSelected(undefined) }}><strong>{item.supplier}</strong><span>{item.objective}</span><small>Cutoff {timestamp(item.as_of)} · recorded {timestamp(item.recorded_at)} · {item.recommendation_count} ranked rows{item.recorded_after_reference && ' · RECORDED AFTER REFERENCE'}</small></button>)}{!history.data.items.length && <p>No saved searches up to this date.</p>}<div className="lead-pagination"><span>{history.data.total} stored evaluations · page {historyPage}</span><button disabled={historyPage <= 1} onClick={() => setHistoryPage(x => x - 1)}>Previous stored page</button><button disabled={historyPage * history.data.page_size >= history.data.total} onClick={() => setHistoryPage(x => x + 1)}>Next stored page</button></div></>}</section>}
      {running && <section className="pf-running" role="status"><span className="loading-indicator"/><h3>Searching…</h3><p>This runs on a copy of your data and can take a little while.</p><button onClick={cancel}>Cancel</button></section>}
      {error && <ErrorState message={error} onRetry={() => void run()}/>}
      {tab === 'stored' && storedId && (stored.error ? <ErrorState message={stored.error.message} onRetry={stored.retry}/> : stored.loading && <LoadingState message="Reading original retained ranks and scores…"/>)}
      {evaluation && <section className="pf-results" data-testid="pathfinder-results"><header className="pf-results-title"><div><span className="eyebrow">{evaluation.origin === 'session' ? 'NEW SESSION EVALUATION' : 'SAVED EVALUATION'}</span><h2>{evaluation.returned_count} opportunities to investigate</h2><p>{evaluation.supplier.name} · {evaluation.method === 'objective_rules_v1' ? 'Weighted rule scoring' : friendly(evaluation.method)}</p><small>Data up to {timestamp(evaluation.as_of)} · executed {timestamp(evaluation.executed_at)}</small></div><span className="pf-engine">Scores rank companies, not sale probability.</span></header>
        <div className="nx-domain-tabs" role="group" aria-label="Pathfinder result views">
          <button type="button" aria-pressed={resultTab === 'list'} onClick={() => setResultTab('list')}>Ranked opportunities ({rows.length})</button>
          <button type="button" aria-pressed={resultTab === 'map'} onClick={() => setResultTab('map')}>Map view</button>
          <button type="button" aria-pressed={resultTab === 'limits'} onClick={() => setResultTab('limits')}>Exclusions &amp; limits ({evaluation.exclusions.length})</button>
        </div>

        {resultTab === 'list' && (
          <div className="nx-explain-in">
            <div className="pf-result-tools"><label>Display order<select aria-label="Pathfinder display order" value={sort} onChange={e => setSort(e.target.value)}><option value="rank">Best match first</option><option value="name">Company name</option></select></label><span>{evaluation.companies_in_dataset} scanned · {evaluation.returned_count} shown</span></div>
            <div className={'lead-results-layout' + (candidate ? ' has-selection' : '')}><section className="lead-results-panel" aria-label="Ranked Pathfinder opportunities">{rows.map(row => <article className={'lead-result' + (selected === row.company_id ? ' selected' : '')} key={row.company_id}><div className="lead-row-title"><div><span className="pf-rank">RANK #{String(row.original_rank).padStart(2, '0')}</span><button className="lead-company-name" onClick={() => setSelected(row.company_id)}>{row.name}</button><p>{row.industry || 'Industry unavailable'} · {[...new Set(row.locations.map(p => p.city))].filter(Boolean).join(', ') || 'Location unavailable'}</p></div><div className="need-score"><strong>{row.score.toFixed(1)}</strong><small>Score / 100<br/>{Math.round(row.confidence * 100)}% confidence</small></div></div><div className="lead-badges">{row.classifications.slice(0, 2).map(c => <span key={c}>{friendly(c)}</span>)}</div><p>{row.strengths[0] || row.explanation}</p><div className="lead-row-footer"><span>{row.products.length} matching products · {row.evidence_total} references</span><button onClick={() => setSelected(row.company_id)}>See why →</button></div></article>)}{!rows.length && <div className="lead-empty"><h3>No matches for this search</h3><p>Try other products, a lower score or a wider area.</p></div>}</section>{candidate && <OpportunityInspection key={evaluation.id + ':' + candidate.company_id} evaluation={evaluation} candidate={candidate} close={() => setSelected(undefined)}/>}</div>
          </div>
        )}

        {resultTab === 'map' && <div className="nx-explain-in"><ResultGeography key={evaluation.id} evaluation={evaluation} metadata={metadata} inspect={(id) => { setSelected(id); setResultTab('list') }}/></div>}

        {resultTab === 'limits' && (
          <div className="nx-explain-in" style={{ display: 'grid', gap: 16 }}>
            <div className="lead-metrics"><article><span>Companies on record</span><strong>{evaluation.companies_in_dataset}</strong><small>Before any filter</small></article><article><span>Ranked</span><strong>{evaluation.ranked_pool_count}</strong><small>Best 100 at most</small></article><article><span>Shown</span><strong>{evaluation.returned_count}</strong><small>After your filters</small></article><article><span>Left out</span><strong>{evaluation.exclusions.length}</strong><small>With a stated reason</small></article></div>
            <details className="lead-notes" open><summary>Exclusion reasons · {evaluation.exclusions.length}</summary><ul>{evaluation.exclusions.map((e, i) => <li key={i}>{e.company_name}: {e.reason}</li>)}</ul></details>
            <details className="lead-notes"><summary>How this works, and its limits</summary><ul>{evaluation.interpretation.map((x, i) => <li key={i}>{x}</li>)}</ul></details>
          </div>
        )}
      </section>}
      {tab === 'builder' && sessions.length > 0 && <details className="lead-notes"><summary>Recent session evaluations · {sessions.length}/3</summary><p>Temporary session results; not saved to the authoritative database. Opening one restores its submitted inputs.</p>{sessions.map(s => <button key={s.result.id} onClick={() => { cancel(); setInput(s.input); setLive(s.result); setSelected(undefined); setStep(3) }}>{s.result.supplier.name} · {s.result.returned_count} results · {timestamp(s.result.executed_at)}</button>)}</details>}
    </>}
  </div>
}

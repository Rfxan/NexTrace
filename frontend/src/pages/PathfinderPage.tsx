import './leads.css'
import './next-needs.css'
import './pathfinder.css'
import '../components/account/account.css'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowUpRight, Compass, Copy, Check, Play, Sparkles, X } from 'lucide-react'
import { MultiChoice } from '../components/SearchableMultiChoice'
import { EvidenceInspector } from '../components/account/EvidenceInspector'
import { ErrorState, LoadingState } from '../components/Feedback'
import { useAccountIntelligence } from '../hooks/useAccountIntelligence'
import {
  getPathfinderMetadata,
  getPathfinderHistory,
  getPathfinderStored,
  getPathfinderDetail,
  evaluatePathfinder,
  getPathfinderAIStatus,
  parsePathfinderIntent,
  summarizePathfinderEvaluation,
  draftPathfinderOutreach,
} from '../api/pathfinder'
import type {
  PathfinderInput,
  PathfinderEvaluation,
  PathfinderCandidate,
  PathfinderMetadata,
  PathfinderAIParseResult,
  PathfinderAISummary,
  PathfinderAIOutreach,
} from '../api/pathfinderTypes'
import { timestamp } from '../lib/accountFormat'
import { utcInput, awareUTC } from '../lib/trajectoryFormat'
const IndiaMap = lazy(() => import('../components/geography/IndiaMap'))
type Input = Required<PathfinderInput>
const choices = (values: string[]) => values.map(value => ({ id: value, label: value }))
const friendly = (value: string) => value.replaceAll('_', ' ')
const sentence = (value: string) => {
  const s = friendly(value).trim()
  return s ? s[0].toUpperCase() + s.slice(1) : s
}

function PolicySummary({ policy }: { policy: Record<string, unknown> }) {
  const maxAge = (policy.max_age_days && typeof policy.max_age_days === 'object' ? policy.max_age_days : {}) as Record<string, unknown>
  const halfLife = (policy.half_life_days && typeof policy.half_life_days === 'object' ? policy.half_life_days : {}) as Record<string, unknown>
  const kinds = [...new Set([...Object.keys(maxAge), ...Object.keys(halfLife)])]
  const defaultsList = [
    policy.default_max_age_days != null ? `Default max age: ${String(policy.default_max_age_days)} days` : null,
    policy.default_half_life_days != null ? `Default half-life: ${String(policy.default_half_life_days)} days` : null,
    policy.confirmation_ttl_days != null ? `Confirmation TTL: ${String(policy.confirmation_ttl_days)} days` : null,
  ].filter(Boolean)
  return (
    <div className="pf-policy">
      {kinds.length > 0 && (
        <div className="pf-policy-scroll">
          <table className="pf-policy-table">
            <thead>
              <tr><th>Signal type</th><th>Max age</th><th>Half-life</th></tr>
            </thead>
            <tbody>
              {kinds.map(kind => (
                <tr key={kind}>
                  <td>{sentence(kind)}</td>
                  <td>{maxAge[kind] != null ? `${String(maxAge[kind])} days` : 'Default'}</td>
                  <td>{halfLife[kind] != null ? `${String(halfLife[kind])} days` : 'Default'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {defaultsList.length > 0 && <p className="pf-policy-defaults">{defaultsList.join(' · ')}</p>}
    </div>
  )
}

function GroupedExclusions({ exclusions }: { exclusions: Array<{ company_name: string; reason: string }> }) {
  const [filter, setFilter] = useState('')
  const term = filter.trim().toLowerCase()
  const groups = useMemo(() => {
    const map = new Map<string, string[]>()
    for (const e of exclusions) {
      if (term && !e.company_name.toLowerCase().includes(term) && !e.reason.toLowerCase().includes(term)) continue
      if (!map.has(e.reason)) map.set(e.reason, [])
      map.get(e.reason)!.push(e.company_name)
    }
    return [...map.entries()].sort((a, b) => b[1].length - a[1].length)
  }, [exclusions, term])
  return (
    <div className="pf-exclusions">
      {exclusions.length > 6 && (
        <input
          type="search"
          className="pf-exclusion-search"
          aria-label="Filter excluded companies"
          placeholder="Find an excluded company or reason…"
          value={filter}
          onChange={e => setFilter(e.target.value)}
        />
      )}
      {groups.length > 0 ? (
        <div className="pf-exclusion-groups">
          {groups.map(([reason, companies], idx) => (
            <details key={reason} className="pf-exclusion-group" open={idx === 0 || term.length > 0}>
              <summary>
                <span>{sentence(reason)}</span>
                <b>{companies.length}</b>
              </summary>
              <ul className="pf-exclusion-names">
                {companies.map((name, i) => <li key={`${name}:${i}`}>{name}</li>)}
              </ul>
            </details>
          ))}
        </div>
      ) : (
        <p className="pf-policy-defaults">No excluded companies match “{filter}”.</p>
      )}
    </div>
  )
}
const defaults = (pin?: string, supplier?: string): Input => ({ mode: 'existing', supplier_id: supplier || null, business_name: null, business_industry: null,
  objective: 'Find potential industrial customers', as_of: pin || null, product_ids: [], categories: [], required_capabilities: [], target_industries: [], target_regions: [], strict_required: false, min_score: 0, limit: 20, result_state_id: null, result_city_id: null })

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      setCopied(false)
    }
  }
  return (
    <button type="button" className="pf-copy-btn" onClick={() => void copy()}>
      {copied ? <Check size={13} aria-hidden="true"/> : <Copy size={13} aria-hidden="true"/>}
      {copied ? 'Copied' : label}
    </button>
  )
}

function OpportunityInspection({ evaluation, candidate, close, aiConfigured }: { evaluation: PathfinderEvaluation; candidate: PathfinderCandidate; close: () => void; aiConfigured: boolean }) {
  const load = useCallback((signal: AbortSignal) => getPathfinderDetail(candidate.inspection_href, signal), [candidate.inspection_href])
  const result = useAccountIntelligence(`pf-detail:${evaluation.id}:${candidate.company_id}`, true, load)
  const [evidence, setEvidence] = useState<string>()
  const [pitch, setPitch] = useState<PathfinderAIOutreach>()
  const [pitchLoading, setPitchLoading] = useState(false)
  const [pitchError, setPitchError] = useState('')
  const panel = useRef<HTMLElement>(null)
  useEffect(() => { if (window.matchMedia('(max-width:1200px)').matches) panel.current?.scrollIntoView({ block: 'start' }) }, [candidate.company_id])
  const draftPitch = async () => {
    if (pitchLoading) return
    setPitchLoading(true)
    setPitchError('')
    try {
      const out = await draftPathfinderOutreach(evaluation.origin, evaluation.id, candidate.company_id)
      setPitch(out)
    } catch (failure) {
      setPitchError(failure instanceof Error ? failure.message : 'Could not draft pitch right now.')
    } finally {
      setPitchLoading(false)
    }
  }
  const data = result.data
  const names: Record<string, string> = { account: 'Account explorer', graph: 'Account Constellation', trajectory: 'Account history', next_need: 'Next needs', leads: 'Lead analysis', territory: 'Territory Atlas' }
  return <aside ref={panel} className="lead-inspection pf-inspection" data-testid="pathfinder-inspection"><div className="lead-inspection-top"><span className="eyebrow">Company</span><button aria-label="Close opportunity inspection" onClick={close}><X size={16}/></button></div><h2>{candidate.name}</h2><p>Original rank #{candidate.original_rank} · {candidate.industry || 'Industry unavailable'}</p>
    <div className="pf-score-summary"><strong>{candidate.score.toFixed(2)}<small>Score out of 100</small></strong><span>{candidate.confidence.toFixed(4)}<small>Confidence in the evidence</small></span></div><p className="lead-caution">Neither number is the chance of a sale.</p>
    {aiConfigured && (
      <section className="pf-ai-card" aria-label="Claude call brief and outreach draft">
        <div className="pf-ai-card-head">
          <div>
            <strong><Sparkles size={14} aria-hidden="true"/> Call brief &amp; outreach draft</strong>
            <small>Grounded only in verified records below. Nothing is sent.</small>
          </div>
          <button type="button" className="pf-ai-action" disabled={pitchLoading} onClick={() => void draftPitch()}>
            {pitchLoading ? 'Drafting…' : pitch ? 'Refresh draft' : 'Draft pitch'}
          </button>
        </div>
        {pitchError && <p className="pf-ai-error" role="alert">{pitchError}</p>}
        {pitch && (
          <div className="pf-ai-body">
            <div>
              <span className="pf-ai-label">Why call now</span>
              <p>{pitch.reason_to_call}</p>
            </div>
            {pitch.discovery_questions.length > 0 && (
              <div>
                <span className="pf-ai-label">Questions to verify</span>
                <ul className="pf-ai-list">{pitch.discovery_questions.map((q, i) => <li key={i}>{q}</li>)}</ul>
              </div>
            )}
            <div className="pf-ai-draft">
              <div className="pf-ai-draft-head">
                <span className="pf-ai-label">Email draft · {pitch.email_subject}</span>
                <CopyButton text={`Subject: ${pitch.email_subject}\n\n${pitch.email_body}`} label="Copy email"/>
              </div>
              <p className="pf-ai-pre">{pitch.email_body}</p>
            </div>
            <div className="pf-ai-draft">
              <div className="pf-ai-draft-head">
                <span className="pf-ai-label">WhatsApp draft</span>
                <CopyButton text={pitch.whatsapp_draft} label="Copy message"/>
              </div>
              <p className="pf-ai-pre">{pitch.whatsapp_draft}</p>
            </div>
            <small className="pf-ai-note">{pitch.grounding_note}</small>
          </div>
        )}
      </section>
    )}
    <h3>Why this company is listed</h3><p>{candidate.explanation}</p><ul>{candidate.strengths.map((x, i) => <li key={i}>{x}</li>)}</ul>
    <h3>How the score adds up</h3><p className="lead-caution">{evaluation.score_formula_available ? 'Weighted mean over known factors. Contributions use the known-weight denominator; confidence is a separate multiplicative measure.' : 'The retained methodology is not recognized. Original values are preserved; additive score contributions are unavailable.'}</p><div className="need-revision-scroll"><table><caption>Parts of the score</caption><thead><tr><th>Factor</th><th>Value</th><th>Weight</th><th>Score contribution</th></tr></thead><tbody>{candidate.factors.map(f => <tr key={f.name}><td>{friendly(f.name)}</td><td>{f.value === null ? 'Unavailable' : f.value.toFixed(4)}</td><td>{f.weight.toFixed(2)}</td><td>{f.score_contribution === null ? 'Unavailable' : f.score_contribution.toFixed(2)}</td></tr>)}</tbody></table></div>
    <h3>How this result was reached</h3><div className="pf-connection" role="img" aria-label="Supplier catalogue scope leads to an inferred candidate recommendation"><div>{evaluation.supplier.name}<small>Requesting business{evaluation.supplier.hypothetical ? ' · hypothetical' : ''}</small></div><span>↓ structural scope</span><div>{evaluation.effective_product_ids.length} selected catalogue products<small>Evaluation input scope</small></div><span>↓ inferred engine recommendation</span><div>{candidate.name}<small>Original rank #{candidate.original_rank}</small></div></div><p className="lead-caution">This explains the result. It adds nothing to your data.</p>
    <h3>What we know about them</h3><div className="lead-badges">{candidate.classifications.map(x => <span key={x}>{friendly(x)}</span>)}</div><p>{candidate.completed_customer_orders} trusted completed supplier orders · {candidate.recorded_only_orders} recorded-only · {candidate.competitor_completed_orders} other-supplier completions · {candidate.unknown_seller_orders} unknown-seller records.</p>
    <h3>Selected-product observations</h3>{candidate.products.map(product => <article className="lead-product" key={product.id}><strong>{product.name}</strong><small>{product.event_count} recorded interactions · {product.requirement_match_count} applicable inferred matches</small><Link to={candidate.navigation.next_need + '&product=' + product.id}>Open in next needs ↗</Link></article>)}{!candidate.products.length && <p>No orders or visits for these products yet.</p>}
    <details><summary>Limits and missing information</summary><ul>{[...candidate.limitations, ...candidate.missing_information].map((x, i) => <li key={i}>{x}</li>)}</ul></details>
    {result.error ? <ErrorState message={result.error.message} onRetry={result.retry}/> : result.loading ? <LoadingState message="Resolving scoped authoritative supporting context…"/> : data && <>
      <article className="need-action"><span>Suggested first step</span><p>{data.review_action}</p><small>A suggestion only. Nothing has been sent.</small></article>
      <h3>Projects and public signals</h3>{data.requirements.map(r => <article className="lead-product" key={r.id + ':' + r.product_id}><strong>{r.category} · applicable inferred requirement</strong><p>{r.reason}</p><small>Confirm technical fit and current project status.</small></article>)}{!!data.signals.length && <table className="nx-ledger"><thead><tr><th>Signal</th><th>Published</th><th>Status</th><th>Evidence</th></tr></thead>
        <tbody>{data.signals.map(s => {
          const ids = s.evidence_ids.filter(id => data.evidence_ids.includes(id))
          return <tr key={s.id}><th scope="row">{s.title}<small>Source · {friendly(s.source_status)}</small></th>
            <td data-label="Published">{timestamp(s.published_at)}</td>
            <td data-label="Status">{friendly(s.effective_status)}<small>{s.eligible ? 'Eligible observation' : 'Excluded from current demand'}</small></td>
            <td data-label="Evidence">{ids.length ? ids.map(id => <button key={id} className="lead-evidence" onClick={() => setEvidence(id)}>View #{id}</button>) : 'None available'}</td>
          </tr>
        })}</tbody></table>}{!data.signals.length && <p>No project on record.</p>}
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
  const [selected, setSelected] = useState<string>(), [sort, setSort] = useState('rank'), [showMap, setShowMap] = useState(false)
  const [historyPage, setHistoryPage] = useState(1), [storedId, setStoredId] = useState<string>()
  const loadAIStatus = useCallback((signal: AbortSignal) => getPathfinderAIStatus(signal), [])
  const aiStatus = useAccountIntelligence('pf-ai-status', true, loadAIStatus)
  const aiConfigured = Boolean(aiStatus.data?.configured)
  const [aiQuery, setAiQuery] = useState('')
  const [aiParsing, setAiParsing] = useState(false)
  const [aiParseError, setAiParseError] = useState('')
  const [aiParsed, setAiParsed] = useState<PathfinderAIParseResult>()
  const [summary, setSummary] = useState<PathfinderAISummary>()
  const [summaryLoading, setSummaryLoading] = useState(false)
  const [summaryError, setSummaryError] = useState('')
  const controller = useRef<AbortController | null>(null), generation = useRef(0)
  useEffect(() => () => { generation.current++; controller.current?.abort() }, [])
  const cancel = () => { generation.current++; controller.current?.abort(); setRunning(false) }
  const update = (patch: Partial<Input>) => { cancel(); setInput(previous => ({ ...previous, ...patch })); setLive(undefined); setSelected(undefined); setSummary(undefined); setSummaryError(''); setError('') }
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
  const fillWithClaude = async () => {
    const q = aiQuery.trim()
    if (q.length < 4 || aiParsing) return
    setAiParsing(true)
    setAiParseError('')
    setAiParsed(undefined)
    try {
      const res = await parsePathfinderIntent(q, input.mode === 'existing' ? input.supplier_id : null, pin || null)
      const a = res.applied
      update({
        ...(a.supplier_id ? { mode: 'existing' as const, supplier_id: a.supplier_id } : {}),
        objective: a.objective,
        categories: a.categories,
        product_ids: a.product_ids,
        required_capabilities: a.required_capabilities,
        strict_required: a.strict_required,
        target_industries: a.target_industries,
        target_regions: a.target_regions,
        result_state_id: a.result_state_id,
        result_city_id: a.result_city_id,
        min_score: a.min_score,
        limit: a.limit,
      })
      setAiParsed(res)
      if (a.supplier_id || input.mode === 'custom') setStep(3)
    } catch (failure) {
      setAiParseError(failure instanceof Error ? failure.message : 'Could not parse your request.')
    } finally {
      setAiParsing(false)
    }
  }
  const summarizeResults = async () => {
    if (!evaluation || summaryLoading) return
    setSummaryLoading(true)
    setSummaryError('')
    try {
      const res = await summarizePathfinderEvaluation(evaluation.origin, evaluation.id)
      setSummary(res)
    } catch (failure) {
      setSummaryError(failure instanceof Error ? failure.message : 'Could not summarize results.')
    } finally {
      setSummaryLoading(false)
    }
  }
  const run = async () => {
    if (!valid || running) return
    cancel(); const current = generation.current, abort = new AbortController(); controller.current = abort
    setRunning(true); setError(''); setLive(undefined); setSelected(undefined); setSummary(undefined); setSummaryError('')
    const submitted = { ...input, as_of: pin }
    try {
      const result = await evaluatePathfinder(submitted, abort.signal)
      if (abort.signal.aborted || current !== generation.current) return
      setLive(result); setSessions(previous => [{ result, input: submitted }, ...previous].slice(0, 3))
    } catch (failure) { if (!abort.signal.aborted && current === generation.current) setError(failure instanceof Error ? failure.message : 'Evaluation unavailable.') }
    finally { if (current === generation.current) setRunning(false) }
  }
  const switchTab = (value: 'builder' | 'stored') => { cancel(); setSelected(undefined); setTab(value) }
  return <div className="lead-workspace pf-workspace"><header className="lead-heading"><div><h1>Pathfinder</h1><p>Describe what you sell and see who may want it, with reasons.</p></div></header>
    <div className="pf-workspace-tabs"><button aria-pressed={tab === 'builder'} onClick={() => switchTab('builder')}><Compass size={15}/> New search</button><button aria-pressed={tab === 'stored'} onClick={() => switchTab('stored')}>Saved searches</button></div>
    {meta.error ? <ErrorState message={meta.error.message} onRetry={meta.retry}/> : !metadata ? <LoadingState message="Reading actual supplier profiles and supported engine inputs…"/> : <>
      {tab === 'builder' && <section className="pf-builder" data-testid="pathfinder-builder"><div className="pf-builder-intro"><span className="eyebrow">Four short steps</span><h2>Tell us what you sell.</h2><p>Results are temporary and do not change your data.</p>
        {aiConfigured && (
          <div className="pf-ai-bar" role="region" aria-label="Describe search in plain English">
            <div className="pf-ai-bar-row">
              <Sparkles className="pf-ai-icon" size={16} aria-hidden="true"/>
              <input
                type="text"
                aria-label="Describe your Pathfinder search in plain English"
                maxLength={600}
                placeholder="Describe who you want to find (e.g. robotics buyers in Bengaluru needing controllers integration)…"
                value={aiQuery}
                onChange={e => setAiQuery(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void fillWithClaude() } }}
              />
              <button type="button" className="pf-ai-action" disabled={aiParsing || aiQuery.trim().length < 4} onClick={() => void fillWithClaude()}>
                {aiParsing ? 'Filling…' : 'Fill with Claude'}
              </button>
            </div>
            {aiParseError && <p className="pf-ai-error" role="alert">{aiParseError}</p>}
            {aiParsed && (
              <div className="pf-ai-feedback" role="status">
                <strong>{aiParsed.explanation}</strong>
                {aiParsed.unmatched.length > 0 && <span>Could not match: {aiParsed.unmatched.join(', ')}.</span>}
                <small>{aiParsed.grounding_note} · Review the steps below before running.</small>
              </div>
            )}
          </div>
        )}
      </div><nav className="pf-steps" aria-label="Evaluation builder steps">{['Business profile', 'Products & capabilities', 'Objective & preferences', 'Review & evaluate'].map((title, index) => <button key={title} aria-current={step === index ? 'step' : undefined} onClick={() => setStep(index)}><b>0{index + 1}</b>{title}</button>)}</nav>
        <div className="pf-step-content">
          {step === 0 && <><h3>Who is selling?</h3><label>Seller<select aria-label="Pathfinder business mode" value={input.mode} onChange={e => update({ mode: e.target.value as Input['mode'], supplier_id: null, business_name: null, business_industry: null, product_ids: [], categories: [] })}><option value="existing">A supplier on record</option><option value="custom">A made-up business, just to try</option></select></label>
            {input.mode === 'existing' ? <><label>Find supplier<input aria-label="Search Pathfinder suppliers" type="search" value={supplierSearch} onChange={e => setSupplierSearch(e.target.value)}/></label><label>Existing supplier<select aria-label="Pathfinder supplier" value={input.supplier_id || ''} onChange={e => update({ supplier_id: e.target.value || null, product_ids: [], categories: [] })}><option value="">Choose a supplier</option>{metadata.businesses.filter(s => s.id === input.supplier_id || s.name.toLowerCase().includes(supplierSearch.toLowerCase())).map(s => <option key={s.id} value={s.id!}>{s.name.replace('Fictional Demo ', '')}</option>)}</select></label>{supplier && <article className="pf-business"><h3>{supplier.name}</h3><p>{supplier.industry || 'Industry unavailable'} · {supplier.products.length} current offered products</p><div className="lead-badges">{supplier.capabilities.map((c, i) => <span key={i}>{c.name} · {c.state}</span>)}</div><p className="lead-caution">You choose what the customer must be able to do in the next step.</p></article>}</> : <><label>Hypothetical business name<input aria-label="Hypothetical business name" maxLength={120} value={input.business_name || ''} onChange={e => update({ business_name: e.target.value })}/></label><label>Industry · declared context<select aria-label="Hypothetical industry" value={input.business_industry || ''} onChange={e => update({ business_industry: e.target.value || null })}><option value="">Not specified</option>{metadata.industries.map(i => <option key={i}>{i}</option>)}</select></label><p className="lead-caution">An unverified, user-declared profile is created only in the temporary evaluation copy. It inherits no other company's history, customers or identity. Recognized catalogue products are required; arbitrary text does not perform semantic product matching. Your declared industry is profile context, not an additional scoring factor.</p></>}
          </>}
          {step === 1 && <>
            <h3>Which products, and what kind of customer?</h3>
            <p>{effective.length} effective products. No selection uses the current complete catalogue. Categories narrow the catalogue; explicit products must be inside those categories.</p>
            <div className="pf-block">
              <div className="pf-block-head">
                <h4>Product scope</h4>
                <p>Narrow by category, pick specific products, or leave empty to search everything you offer.</p>
              </div>
              <div className="pf-grid">
                <div className="pf-field">
                  <span className="pf-field-label">Product categories</span>
                  <MultiChoice key={'cat:' + input.mode + input.supplier_id} title="Product categories" choices={choices(categories)} selected={input.categories} choose={ids => update({ categories: ids, product_ids: [] })}/>
                  {input.categories.length > 0 && <div className="pf-chips" aria-label="Selected categories">{input.categories.map(cat => <button key={cat} type="button" className="pf-chip" onClick={() => update({ categories: input.categories.filter(x => x !== cat), product_ids: [] })}>{cat} <X size={12} aria-hidden="true"/></button>)}</div>}
                </div>
                <div className="pf-field">
                  <span className="pf-field-label">Catalogue products</span>
                  <MultiChoice key={'prod:' + input.mode + input.supplier_id + input.categories.join(',')} title="Catalogue products" choices={available} selected={input.product_ids} choose={ids => update({ product_ids: ids })}/>
                  {input.product_ids.length > 0 && <div className="pf-chips" aria-label="Selected products">{input.product_ids.map(pid => { const label = available.find(p => p.id === pid)?.label || pid; return <button key={pid} type="button" className="pf-chip" onClick={() => update({ product_ids: input.product_ids.filter(x => x !== pid) })}>{label} <X size={12} aria-hidden="true"/></button> })}</div>}
                </div>
              </div>
              {!catalogue.length && <p className="lead-caution">Select an existing supplier or a hypothetical profile first.</p>}
            </div>
            <div className="pf-block">
              <div className="pf-block-head">
                <h4>Customer requirements</h4>
                <p>Optional capabilities the target customer should have on record.</p>
              </div>
              <div className="pf-candidate-criteria">
                <div className="pf-field">
                  <span className="pf-field-label">Required capabilities</span>
                  <MultiChoice title="Required candidate capabilities" emptyLabel="No requirements" clearLabel="Clear requirements" choices={choices(metadata.capabilities)} selected={input.required_capabilities} choose={ids => update({ required_capabilities: ids })}/>
                  {input.required_capabilities.length > 0 && <div className="pf-chips" aria-label="Selected required capabilities">{input.required_capabilities.map(cap => <button key={cap} type="button" className="pf-chip" onClick={() => update({ required_capabilities: input.required_capabilities.filter(x => x !== cap) })}>{cap} <X size={12} aria-hidden="true"/></button>)}</div>}
                </div>
                <label className="pf-checkbox"><input type="checkbox" checked={input.strict_required} onChange={e => update({ strict_required: e.target.checked })}/>Leave out companies where this is not confirmed</label>
                <p className="lead-caution">These are desired customer capabilities. The original engine uses recorded substring matches; missing or conflicting information remains unknown unless strict filtering excludes it. Denied required capabilities are always excluded.</p>
              </div>
            </div>
          </>}
          {step === 2 && <>
            <h3>What are you looking for?</h3>
            <label>Goal<textarea aria-label="Pathfinder objective" maxLength={500} value={input.objective} onChange={e => update({ objective: e.target.value })}/></label>
            <p className="lead-caution">One method: {metadata.method}. Objective words refine project relevance. Existing-customer expansion is unsupported: the protected engine excludes any prior supplier order, including draft/cancelled or uncertain links.</p>
            <div className="pf-block">
              <div className="pf-block-head">
                <h4>Scoring preferences</h4>
                <p>Targets affect score factors; they are not hard restrictions.</p>
              </div>
              <div className="pf-grid">
                <div className="pf-field"><span className="pf-field-label">Target industries</span><MultiChoice title="Target industry preferences" emptyLabel="No preference" clearLabel="Clear preferences" choices={choices(metadata.industries)} selected={input.target_industries} choose={ids => update({ target_industries: ids })}/></div>
                <div className="pf-field"><span className="pf-field-label">Target regions</span><MultiChoice title="Target region preferences" emptyLabel="No preference" clearLabel="Clear preferences" choices={choices(metadata.regions)} selected={input.target_regions} choose={ids => update({ target_regions: ids })}/></div>
              </div>
            </div>
            <div className="pf-block">
              <div className="pf-block-head">
                <h4>Filter results by area</h4>
                <p>Limits displayed companies without changing their scores.</p>
              </div>
              <div className="pf-grid">
                <label>State<select aria-label="Pathfinder result state" value={input.result_state_id || ''} onChange={e => update({ result_state_id: e.target.value || null, result_city_id: null })}><option value="">All result states</option>{metadata.states.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
                <label>City<select aria-label="Pathfinder result city" value={input.result_city_id || ''} onChange={e => update({ result_city_id: e.target.value || null })}><option value="">All result cities</option>{metadata.cities.filter(c => !input.result_state_id || c.state_id === input.result_state_id).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
              </div>
            </div>
          </>}
          {step === 3 && <>
            <h3>Check, then search</h3>
            <div className="pf-block">
              <dl className="need-facts"><div><dt>Business</dt><dd>{input.mode === 'custom' ? input.business_name || 'Name required' : supplier?.name || 'Select a supplier'}</dd></div><div><dt>Products</dt><dd>{effective.length} products · {input.categories.join(', ') || 'All categories'}</dd></div><div><dt>Goal</dt><dd>{input.objective}</dd></div><div><dt>Customer must have</dt><dd>{input.required_capabilities.join(', ') || 'No required capabilities'}</dd></div><div><dt>Preferred customers</dt><dd>{[...input.target_industries, ...input.target_regions].join(' · ') || 'No industry/region preference'}</dd></div><div><dt>Area</dt><dd>{metadata.cities.find(c => c.id === input.result_city_id)?.name || metadata.states.find(s => s.id === input.result_state_id)?.name || 'All returned regions'} · post-filter, no rescoring</dd></div></dl>
            </div>
            <div className="pf-block">
              <div className="pf-block-head">
                <h4>Search settings</h4>
              </div>
              <div className="pf-grid-3"><label>As of (UTC)<input aria-label="Pathfinder reference UTC" type="datetime-local" step="1" min="1990-01-01T00:00" max="2100-12-31T23:59:59" value={pin ? utcInput(pin) : ''} onChange={e => { try { update({ as_of: awareUTC(e.target.value) }) } catch { setError('Enter a valid UTC reference.') } }}/></label><label>Result count<select aria-label="Pathfinder result limit" value={input.limit} onChange={e => update({ limit: Number(e.target.value) })}>{[10, 20, 50].map(n => <option key={n} value={n}>{n}</option>)}</select></label><label>Lowest score to show<input aria-label="Pathfinder minimum score" type="number" min="0" max="100" value={input.min_score} onChange={e => update({ min_score: Number(e.target.value) })}/></label></div>
            </div>
            <details><summary>Products chosen ({effective.length})</summary><ul>{effective.map(p => <li key={p.id}>{p.label}</li>)}</ul></details>
            <p className="lead-caution">The search runs on a copy of your data. Results are kept for up to 15 minutes.</p>
            {!valid && <p role="status">Choose a seller, products and a goal first.</p>}
          </>}
        </div><div className="pf-builder-footer"><button disabled={step === 0} onClick={() => setStep(s => s - 1)}>← Back</button>{step < 3 ? <button className="pf-primary" onClick={() => setStep(s => s + 1)}>Continue →</button> : <button className="pf-primary" disabled={!valid || running} onClick={() => void run()}><Play size={15}/>{running ? 'Evaluation running…' : 'Find Opportunities'}</button>}</div>
      </section>}
      {tab === 'stored' && <section className="pf-stored" data-testid="pathfinder-history"><span className="eyebrow">Saved</span><h2>Earlier searches</h2><p>Results saved with your data, with the date of each.</p>{history.error ? <ErrorState message={history.error.message} onRetry={history.retry}/> : history.loading ? <LoadingState message="Reading retained requests and evaluations…"/> : history.data && <>{history.data.items.map(item => <button className="pf-history-item" key={item.id} onClick={() => { setStoredId(item.id); setSelected(undefined) }}><strong>{item.supplier}</strong><span>{item.objective}</span><small>Cutoff {timestamp(item.as_of)} · recorded {timestamp(item.recorded_at)} · {item.recommendation_count} ranked rows{item.recorded_after_reference && ' · RECORDED AFTER REFERENCE'}</small></button>)}{!history.data.items.length && <p>No saved searches up to this date.</p>}<div className="lead-pagination"><span>{history.data.total} stored evaluations · page {historyPage}</span><button disabled={historyPage <= 1} onClick={() => setHistoryPage(x => x - 1)}>Previous stored page</button><button disabled={historyPage * history.data.page_size >= history.data.total} onClick={() => setHistoryPage(x => x + 1)}>Next stored page</button></div></>}</section>}
      {running && <section className="pf-running" role="status"><span className="loading-indicator"/><h3>Searching…</h3><p>This runs on a copy of your data and can take a little while.</p><button onClick={cancel}>Cancel</button></section>}
      {error && <ErrorState message={error} onRetry={() => void run()}/>}
      {tab === 'stored' && storedId && (stored.error ? <ErrorState message={stored.error.message} onRetry={stored.retry}/> : stored.loading && <LoadingState message="Reading original retained ranks and scores…"/>)}
      {evaluation && <section className="pf-results" data-testid="pathfinder-results">
        <header className="pf-results-title">
          <div>
            <span className="eyebrow">{evaluation.origin === 'session' ? 'NEW SESSION EVALUATION · TRANSIENT' : 'STORED AUTHORITATIVE EVALUATION'}</span>
            <h2>{evaluation.returned_count} opportunities to investigate</h2>
            <div className="pf-results-meta">
              <span>{evaluation.supplier.name}</span>
              <span className="pf-meta-pill">{evaluation.method}</span>
              {evaluation.recorded_after_reference && <span className="pf-meta-pill">Recorded after reference</span>}
            </div>
            <small>Data up to {timestamp(evaluation.as_of)} · Run at {timestamp(evaluation.executed_at)}</small>
          </div>
          <span className="pf-score-note">Scores rank companies — they are not the chance of a sale.</span>
        </header>
        <div className="lead-metrics"><article><span>Companies on record</span><strong>{evaluation.companies_in_dataset}</strong><small>Before any filter</small></article><article><span>Ranked</span><strong>{evaluation.ranked_pool_count}</strong><small>Best 100 at most</small></article><article><span>Shown</span><strong>{evaluation.returned_count}</strong><small>After your filters</small></article><article><span>Left out</span><strong>{evaluation.exclusions.length}</strong><small>With a stated reason</small></article></div>
        <div className="pf-result-tools">
          <div className="pf-result-tools-left">
            <label className="pf-sort-control"><span>Display order</span><select aria-label="Pathfinder display order" value={sort} onChange={e => setSort(e.target.value)}><option value="rank">Best match first</option><option value="name">Company name</option></select></label>
            <button type="button" onClick={() => setShowMap(x => !x)}>{showMap ? 'Hide' : 'Explore'} geographic results</button>
            {aiConfigured && evaluation.returned_count > 0 && (
              <button type="button" className="pf-ai-action" disabled={summaryLoading} onClick={() => void summarizeResults()}>
                <Sparkles size={14} aria-hidden="true"/> {summaryLoading ? 'Summarizing…' : summary ? 'Refresh summary' : 'Summarize results'}
              </button>
            )}
          </div>
          <span className="pf-result-meta-stat">{evaluation.post_filter_excluded_count} outside area filter{evaluation.elapsed_ms != null && ` · ${(evaluation.elapsed_ms / 1000).toFixed(2)} s evaluation`}</span>
        </div>
        {summaryError && <p className="pf-ai-error pf-ai-banner" role="alert">{summaryError}</p>}
        {summary && (
          <section className="pf-ai-card pf-ai-brief" aria-label="Claude results summary">
            <div className="pf-ai-card-head">
              <div>
                <strong><Sparkles size={14} aria-hidden="true"/> {summary.headline}</strong>
                <small>{summary.grounding_note}</small>
              </div>
              <button type="button" className="pf-copy-btn" onClick={() => setSummary(undefined)}>Hide</button>
            </div>
            <div className="pf-ai-body">
              {summary.takeaways.length > 0 && (
                <div>
                  <span className="pf-ai-label">Key takeaways</span>
                  <ul className="pf-ai-list">{summary.takeaways.map((t, i) => <li key={i}>{t}</li>)}</ul>
                </div>
              )}
              {summary.top_comparison && (
                <div>
                  <span className="pf-ai-label">Why the top matches stand out</span>
                  <p>{summary.top_comparison}</p>
                </div>
              )}
              {summary.exclusions_summary && (
                <div>
                  <span className="pf-ai-label">Why others were left out</span>
                  <p>{summary.exclusions_summary}</p>
                </div>
              )}
              {summary.confidence_caveats.length > 0 && (
                <div>
                  <span className="pf-ai-label">Double-check before calling</span>
                  <ul className="pf-ai-list">{summary.confidence_caveats.map((c, i) => <li key={i}>{c}</li>)}</ul>
                </div>
              )}
            </div>
          </section>
        )}
        {showMap && <ResultGeography key={evaluation.id} evaluation={evaluation} metadata={metadata} inspect={setSelected}/>}
        <div className={'lead-results-layout' + (candidate ? ' has-selection' : '')}>
          <section className="lead-results-panel pf-results-list" aria-label="Ranked Pathfinder opportunities">
            {rows.map(row => (
              <article className={'lead-result pf-result-card' + (selected === row.company_id ? ' selected' : '') + (row.original_rank === 1 ? ' is-top' : '')} key={row.company_id}>
                <div className="lead-row-title pf-card-head">
                  <div className="pf-card-id">
                    <span className="pf-rank">ORIGINAL RANK {String(row.original_rank).padStart(2, '0')}</span>
                    <button className="lead-company-name" onClick={() => setSelected(row.company_id)}>{row.name}</button>
                    <p>{row.industry || 'Industry unavailable'} · {[...new Set(row.locations.map(p => p.city))].filter(Boolean).join(', ') || 'Location unavailable'}</p>
                  </div>
                  <div className="need-score pf-card-score">
                    <strong>{row.score.toFixed(2)}</strong>
                    <small>Score out of 100 · Confidence {row.confidence.toFixed(4)}</small>
                  </div>
                </div>
                <div className="pf-score-bar" aria-hidden="true"><i style={{ width: `${Math.max(0, Math.min(100, row.score))}%` }}/></div>
                <div className="lead-badges pf-card-badges">{row.classifications.map(c => <span key={c}>{sentence(c)}</span>)}</div>
                <p className="pf-card-reason">{sentence(row.strengths[0] || row.explanation)}</p>
                <div className="lead-row-footer pf-card-footer">
                  <span>{row.products.length} {row.products.length === 1 ? 'product' : 'products'} with context · {row.evidence_total} support references</span>
                  <button type="button" onClick={() => setSelected(row.company_id)}>See why →</button>
                </div>
              </article>
            ))}
            {!rows.length && <div className="lead-empty"><h3>No matches for this search</h3><p>Try other products, a lower score or a wider area.</p></div>}
          </section>
          {candidate && <OpportunityInspection key={evaluation.id + ':' + candidate.company_id} evaluation={evaluation} candidate={candidate} close={() => setSelected(undefined)} aiConfigured={aiConfigured}/>}
        </div>
        <details className="lead-notes pf-notes-panel">
          <summary>What was searched</summary>
          <div className="pf-notes-body">
            <dl className="pf-scope-grid">
              <div><dt>Strict required capabilities</dt><dd>{evaluation.request_scope.strict_required ? 'Yes' : 'No'}</dd></div>
              <div><dt>Minimum score</dt><dd>{evaluation.request_scope.minimum_score}</dd></div>
              <div><dt>Engine result limit</dt><dd>{evaluation.request_scope.engine_result_limit}</dd></div>
              <div><dt>Reference customers</dt><dd>{evaluation.request_scope.reference_customer_count} (identities withheld)</dd></div>
              <div><dt>Desired roles</dt><dd>{evaluation.request_scope.desired_roles.join(', ') || 'None'}</dd></div>
              <div><dt>Desired company sizes</dt><dd>{evaluation.request_scope.desired_company_sizes.join(', ') || 'None'}</dd></div>
              <div><dt>Candidate restriction count</dt><dd>{evaluation.request_scope.candidate_restriction_count ?? 'No explicit restriction'}</dd></div>
              <div><dt>Explicitly excluded IDs</dt><dd>{evaluation.request_scope.explicitly_excluded_company_ids.join(', ') || 'None'}</dd></div>
            </dl>
            {evaluation.request_scope.excluded_criteria.length > 0 && (
              <ul className="pf-notes-list">{evaluation.request_scope.excluded_criteria.map((c, i) => <li key={i}><strong>{sentence(c.field)}:</strong> {c.value}</li>)}</ul>
            )}
            <PolicySummary policy={evaluation.request_scope.freshness_policy as unknown as Record<string, unknown>} />
          </div>
        </details>
        <details className="lead-notes pf-notes-panel">
          <summary>Original exclusion explanations · {evaluation.exclusions.length}</summary>
          <div className="pf-notes-body">
            <GroupedExclusions exclusions={evaluation.exclusions} />
          </div>
        </details>
        <details className="lead-notes pf-notes-panel">
          <summary>How this works, and its limits</summary>
          <div className="pf-notes-body">
            <ul className="pf-notes-list">{evaluation.interpretation.map((x, i) => <li key={i}>{x}</li>)}</ul>
          </div>
        </details>
      </section>}
      {tab === 'builder' && sessions.length > 0 && <details className="lead-notes pf-notes-panel"><summary>Recent session evaluations · {sessions.length}/3</summary><div className="pf-notes-body"><p className="pf-policy-defaults">Temporary session results; not saved to the database. Opening one restores its submitted inputs.</p><div className="pf-session-list">{sessions.map(s => <button key={s.result.id} type="button" className="pf-session-item" onClick={() => { cancel(); setInput(s.input); setLive(s.result); setSelected(undefined); setStep(3) }}><strong>{s.result.supplier.name}</strong><span>{s.result.returned_count} results · {timestamp(s.result.executed_at)}</span></button>)}</div></div></details>}
    </>}
  </div>
}

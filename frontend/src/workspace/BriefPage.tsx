import { useMemo, useState } from 'react'
import { ArrowLeft, ArrowUpRight, ChevronDown, Clock, HelpCircle, Mail, Phone, RotateCcw, Sparkles } from 'lucide-react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { compare, saveDecision, type Comparison } from '../api/recordReview'
import { loadBrief, recordAnswer, type Brief, type Fact, type LinkedRecord, type RankedProduct, type SellSort } from '../api/workspace'
import { useApi } from '../hooks/useApi'
import { useWorkspace } from '../hooks/useWorkspace'
import { ago, day, industryOf, moment, place, rupees, useTitle } from './format'
import { Card, Donut, MonthBars, ReorderLine, Split, StarGraph, StageTrack } from './charts'
import { Heading, Loaded, Notice, Tag } from './parts'
import { EvaluationPanel } from './EvaluationPanel'
import { LastChange } from './ScoreChanges'
import type { Tone } from './shares'
import './sell.css'

const verbs: Record<string, string> = {
  search: 'Searched for', view: 'Viewed', download: 'Downloaded details for', enquiry: 'Enquired about',
  add_to_cart: 'Added to cart:', quote_request: 'Asked for a quote:',
}
const percent = (value: number) => `${Math.round(value * 100)}%`

export default function BriefPage() {
  const { companyId = '' } = useParams()
  const [params] = useSearchParams()
  const rawSort = params.get('sell_sort')
  const sellSort: SellSort = rawSort === 'intent' || rawSort === 'spend' ? rawSort : 'score'
  const { refreshVersion, refresh } = useWorkspace()
  const load = useMemo(() => loadBrief(companyId, sellSort), [companyId, sellSort])
  const state = useApi(`brief:${companyId}:${sellSort}:${refreshVersion}`, load)
  useTitle(state.data?.company.name ?? 'Customer')
  // Kept here because the page below is rebuilt after every change.
  const [note, setNote] = useState({ company: '', text: '' })
  return <>
    <Link className="ws-back" to="/customers"><ArrowLeft size={16} aria-hidden /> Customers</Link>
    {note.text && note.company === companyId && <Notice tone="good">{note.text}</Notice>}
    <Loaded state={state} retry={refresh}>{(data) => <BriefBody data={data} sellSort={sellSort} done={(text) => setNote({ company: companyId, text })} />}</Loaded>
  </>
}

const tabs = [['', 'Before you call'], ['sell', 'What to sell'], ['orders', 'Orders'], ['facts', 'What we know'], ['records', 'Joined records']] as const
function BriefBody({ data, sellSort, done }: { data: Brief; sellSort: SellSort; done: (text: string) => void }) {
  const c = data.company, p = data.pitch
  const [params, setParams] = useSearchParams()
  const tab = params.get('show') ?? ''
  const contact = data.contacts.find((x) => x.phone || x.email)
  const phone = contact?.phone ?? data.records.find((r) => r.phone)?.phone, email = contact?.email ?? data.records.find((r) => r.email)?.email
  const setSellSort = (nextSort: SellSort) => {
    const next = new URLSearchParams(params)
    next.set('show', 'sell')
    if (nextSort === 'score') next.delete('sell_sort')
    else next.set('sell_sort', nextSort)
    setParams(next, { replace: true, preventScrollReset: true })
  }
  return <>
    <Heading title={c.name} action={<span className={tab === '' || tab === 'sell' ? 'ws-calm' : ''}><Tag>{c.status}</Tag></span>}>
      {[industryOf(c), [place(c), c.pin_code].filter(Boolean).join(' ')].filter(Boolean).join(' · ')}
    </Heading>
    <div className="ws-tabs" role="group" aria-label="More about this company">{tabs.map(([id, name]) => <button key={id} aria-pressed={tab === id}
      onClick={() => setParams(id ? { show: id, ...(id === 'sell' && sellSort !== 'score' ? { sell_sort: sellSort } : {}) } : {}, { replace: true, preventScrollReset: true })}>{name}{id === 'records' && ` (${data.records.length})`}</button>)}</div>
    {tab === 'facts' ? <Facts data={data} done={done} /> : tab === 'records' ? <Records data={data} done={done} /> : tab === 'orders' ? <Orders data={data} /> : tab === 'sell' ? <Selling data={data} sellSort={sellSort} onSort={setSellSort} /> : <>
    <div className="ws-calm"><dl className="ws-now">
      <div><dt>Why now</dt><dd>{p.why}</dd></div>
      <div><dt>Stage</dt><dd className="ws-stage-row"><StageTrack step={data.stage.step} name={data.stage.name} />{data.stage.confidence !== null && <small>{data.stage.step === 1 ? `From ${data.stage.source}` : `${percent(data.stage.confidence)} sure it was them`}</small>}</dd></div>
      <div><dt>Offer</dt><dd>{p.offer ?? data.ranking.empty_reason}{p.offer_note && <small className="ws-offer-note">{p.offer_note}</small>}</dd></div>
      <div><dt>Ask</dt><dd>{p.ask}</dd></div>
      {p.careful && <div className="careful"><dt>Check first</dt><dd>{p.careful}</dd></div>}
    </dl>
    {(phone || email) && <p className="ws-contact">{phone && <a href={`tel:${phone.replace(/[^+\d]/g, '')}`}><Phone size={16} aria-hidden />{phone}</a>}
      {email && <a href={`mailto:${email}`}><Mail size={16} aria-hidden />{email}</a>}</p>}
    {c.usual_gap_days !== null && c.days_since_order !== null && <Card title={c.days_since_order > c.usual_gap_days ? `${c.days_since_order - c.usual_gap_days} days past the usual order date` : 'The next order is not due yet'} className="wide"><ReorderLine since={c.days_since_order} gap={c.usual_gap_days} /></Card>}</div>
    </>}
  </>
}

function Orders({ data }: { data: Brief }) {
  const c = data.company, rest = Number(data.products_total_paise) - data.products.reduce((sum, p) => sum + Number(p.value_paise), 0)
  if (!data.products.length) return <p className="ws-muted">No orders from you on record.</p>
  return <>
    <dl className="ws-facts tight">
      <div><dt>Bought from you</dt><dd>{c.order_count ? rupees(c.value_paise) : 'Nothing yet'}</dd></div>
      <div><dt>Orders</dt><dd>{c.order_count}</dd></div>
      <div><dt>Last order</dt><dd>{c.last_order ? day(c.last_order) : 'None'}</dd></div>
      <div><dt>Usually orders</dt><dd>{c.usual_gap_days ? `Every ${c.usual_gap_days} days` : 'Not enough orders'}</dd></div>
    </dl>
    <div className="ws-charts two" role="group" aria-label="Charts" tabIndex={0}>
      <Card title="Orders, last 12 months"><MonthBars months={data.months} label="Orders by month" /></Card>
      <Card title="What they spend on"><Donut middle={rupees(data.products_total_paise)} unit="all time" parts={[
        ...data.products.map((p, i) => ({ name: p.name, value: Number(p.value_paise), tone: `c${i + 1}` as Tone })), ...(rest > 0 ? [{ name: 'Others', value: rest, tone: 'rest' as const }] : [])]} /></Card>
    </div>
    <details><summary>Quantities and last order dates</summary><ul className="ws-lines">{data.products.map((p) => <li key={p.name}><strong>{p.name}</strong>
      <span>{p.quantity} units in {p.orders} {p.orders === 1 ? 'order' : 'orders'}, last on {day(p.last_order)}</span></li>)}</ul></details>
  </>
}

const recordWords = { order: 'Order', website_action: 'Website', public_signal: 'Public record', project: 'Project' }
const signed = (value: number) => `${value > 0 ? '+' : ''}${value.toFixed(1)}`
function WhyProduct({ pitch, company }: { pitch: RankedProduct; company: number }) {
  const taken = pitch.score - pitch.points_before_confidence
  return <details className="nx-sell-why">
    <summary><ChevronDown size={15} aria-hidden /> Why this product?</summary>
    <div className="nx-sell-why-body">
      <div className="nx-sell-calc"><strong>How the score adds up</strong>
        <span>Evidence <b>{pitch.points_before_confidence.toFixed(1)}</b> points, {Math.abs(taken) < .05 ? 'nothing taken off' : <><b>{taken.toFixed(1)}</b></>} because we are {percent(pitch.identity_confidence)} sure whose records these are. Score <b>{pitch.score.toFixed(1)}</b> out of 100.</span></div>
      <div className="nx-sell-factors">{pitch.factors.map((f) => <div key={f.key} className={`nx-sell-factor${f.value ? '' : ' missing'}`}>
        <div className="nx-sell-factor-head"><strong>{f.label}</strong><b>{f.earned_points.toFixed(1)} / {Math.round(f.max_points)}</b></div>
        <span className={`nx-sell-track${f.value ? '' : ' muted'}`} aria-hidden><i style={{ width: `${f.value * 100}%` }} /></span>
        <span className="nx-sell-factor-meta">{f.basis ?? pitch.missing.find((m) => m.factor === f.key)?.reason}{f.halved_by_conflict && ' Halved, because sources disagree.'}</span>
        {f.evidence.length > 0 && <div className="nx-sell-rec-links">{f.evidence.map((r) => <Link key={`${r.kind}-${r.record_id}`} to={`/accounts/${company}?tab=evidence`}>
          <span>{recordWords[r.kind]}: {r.detail}, {r.source}</span><span>{day(r.date)} <ArrowUpRight size={12} aria-hidden style={{ display: 'inline', verticalAlign: '-2px' }} /></span></Link>)}</div>}
      </div>)}</div>
    </div>
  </details>
}

function PitchBadges({ pitch, position }: { pitch: RankedProduct; position: number }) {
  const isNew = pitch.purchase_type === 'new', urgent = pitch.urgency.label === 'Immediate' || pitch.urgency.label === 'Due now'
  return <div className="nx-sell-badges">
    <span className={`nx-rank-pill${position === 1 ? ' first' : ''}`}>#{position}</span>
    {pitch.rank !== position && <span className="nx-rank-pill orig">Best fit #{pitch.rank}</span>}
    <span className={`nx-type-pill ${pitch.purchase_type}`}>{isNew ? <Sparkles size={12} aria-hidden /> : <RotateCcw size={12} aria-hidden />}{isNew ? 'New product idea' : 'Repeat purchase'}</span>
    <span className={`nx-urgency-pill${urgent ? ' active' : ''}`}><Clock size={12} aria-hidden />{pitch.urgency.label}</span>
  </div>
}

/** The same facts for the first product and the rest, so the two never disagree. */
function PitchFacts({ pitch, sort }: { pitch: RankedProduct; sort: SellSort }) {
  const intent = pitch.factors.find((f) => f.key === 'browsing')!
  return <>
    <p className="nx-sell-reason">Based on {pitch.because.join(', ').toLowerCase()}.{pitch.purchases.last_order && ` Last bought from you ${ago(pitch.purchases.days_since!)}.`} {pitch.urgency.detail}.</p>
    {sort === 'spend' && <p className="nx-sell-split-meta"><span><strong>Spent on it with you:</strong> {rupees(pitch.past_spend_paise)}</span></p>}
    {sort === 'intent' && <p className="nx-sell-split-meta"><span><strong>{intent.label}:</strong> {intent.earned_points.toFixed(1)} of {Math.round(intent.max_points)} points</span></p>}
    {pitch.availability.available !== true && <p className="ws-stock">{pitch.availability.label}. Check before you offer it.</p>}
    <p className="nx-sell-action"><strong>Next:</strong> {pitch.next_action}</p>
  </>
}

function HowRanked({ data }: { data: Brief }) {
  const [showEval, setShowEval] = useState(false)
  const { ranking, pitches } = data, factors = pitches[0].factors, gap = ranking.comparison
  return <><details className="nx-sell-how"><summary><HelpCircle size={15} aria-hidden /> How we rank these products</summary>
    <div className="nx-sell-how-body">
      <p>Each kind of evidence can earn a fixed number of points, 100 in all. People chose these weights. The score is not a chance of buying.</p>
      <div className="nx-sell-weights" role="img" aria-label={factors.map((f) => `${f.label} ${Math.round(f.max_points)}`).join(', ')}>{factors.map((f, i) =>
        <span key={f.key} data-tier={i + 1} style={{ width: `${f.max_points}%` }} title={`${f.label}: up to ${Math.round(f.max_points)} points`}>{Math.round(f.max_points)}</span>)}</div>
      <ul className="nx-sell-weight-list">{factors.map((f) => <li key={f.key}><strong><span>{f.label}</span><span>up to {Math.round(f.max_points)}</span></strong></li>)}</ul>
      {gap && <div className="nx-sell-diff-box"><strong>{gap.tied ? `${gap.first} and ${gap.second} have the same score` : `Why ${gap.first} is ahead of ${gap.second}`}</strong>
        <p>{gap.tied ? 'The lower product ID is listed first.' : `It leads by ${gap.difference.toFixed(1)} points.`}</p>
        <div className="nx-sell-diff-chips">{gap.factors.map((f) => <span key={f.key} className={f.difference > 0 ? 'up' : f.difference < 0 ? 'down' : ''}>{f.label}: {signed(f.difference)}</span>)}</div></div>}
      <p className="nx-sell-caveat">Worked out {moment(ranking.calculated_at)} from your sales and this customer’s activity up to {day(ranking.input_cutoff)}.</p>
      <div className="nx-eval-trigger-row"><span className="nx-sell-caveat">How did this ranking do on past purchases?</span>
        <button type="button" className="nx-eval-btn" aria-expanded={showEval} onClick={() => setShowEval((v) => !v)}>{showEval ? 'Hide the test' : 'See the test on past orders'}</button></div>
    </div></details>
    {showEval && <EvaluationPanel close={() => setShowEval(false)} />}</>
}

const FEW = 3
function Selling({ data, sellSort, onSort }: { data: Brief; sellSort: SellSort; onSort: (sort: SellSort) => void }) {
  const { canChange } = useWorkspace()
  const [all, setAll] = useState(false)
  const live = data.signals.filter((s) => s.current), old = data.signals.filter((s) => !s.current)
  const { ranking, pitches } = data, [best, ...rest] = pitches, more = pitches.length - FEW
  const { offer_basis: basis, offer_note: note } = data.pitch, override = basis === 'request' || basis === 'reorder'
  const score = best ? Math.round(best.score) : 0
  return <div className="nx-sell">
    <div className="nx-sell-toolbar"><h2 className="nx-sell-title">What they may need next</h2>
      {pitches.length > 1 && <div className="nx-sell-sort"><label htmlFor="nx-sell-sort-select">Sort by</label>
        <select id="nx-sell-sort-select" value={sellSort} onChange={(e) => onSort(e.target.value as SellSort)}>{ranking.sorts.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select></div>}
      {canChange && <Link className="ws-button quiet small" to={`/enquiry?customer=${data.company.id}`}>Add a quote request</Link>}</div>
    {override && note && <div className="ws-calm ws-pitch"><p className="ws-override"><b>Offer first: {data.pitch.offer}</b> {note}</p></div>}
    {!best ? <div className="nx-sell-empty"><strong>No product to suggest yet</strong><p>{ranking.empty_reason}</p></div> : <>
      <article className="nx-score-card" aria-label={`Top recommendation: ${best.product}`}>
        <div className="nx-score-ring" style={{ backgroundImage: `conic-gradient(var(--ws-accent) ${best.score}%, var(--ws-line) 0)` }} role="img" aria-label={`Score ${score} out of 100`}>
          <div><strong>{score}</strong><span>out of 100</span></div></div>
        <div className="nx-sell-card-body"><PitchBadges pitch={best} position={1} />
          <div className="nx-sell-top-row"><h3 className="nx-sell-title" data-product>{best.product}</h3><span className="nx-sell-price">{rupees(best.price_paise)} each</span></div>
          <PitchFacts pitch={best} sort={sellSort} /></div>
        <WhyProduct pitch={best} company={data.company.id} />
      </article>
      {rest.length > 0 && <section aria-label="Next recommended products"><ol className="nx-sell-list">{(all ? rest : rest.slice(0, FEW - 1)).map((item, i) => <li key={item.product_id} className="nx-sell-item">
        <PitchBadges pitch={item} position={i + 2} />
        <div className="nx-sell-top-row"><h3 className="nx-sell-item-title" data-product>{item.product}</h3><span className="nx-sell-price">{rupees(item.price_paise)} each</span></div>
        <div className="nx-sell-meter-row"><span className="nx-sell-track" aria-hidden><i style={{ width: `${item.score}%` }} /></span><span><strong>{Math.round(item.score)}</strong> out of 100</span></div>
        <PitchFacts pitch={item} sort={sellSort} /><WhyProduct pitch={item} company={data.company.id} /></li>)}</ol>
        {more > 0 && <button className="ws-button quiet small" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show ${more} more`}</button>}</section>}
      <HowRanked data={data} />
    </>}
    <LastChange companyId={data.company.id} />
    <div className="nx-sell-extra">
      <details><summary>What they are looking at ({data.browsing.length})</summary>
        {data.browsing.length ? <ul>{data.browsing.map((b, i) => <li key={i}><strong>{verbs[b.event_type] ?? b.event_type} {b.product}</strong>
          <span>{day(b.event_time)}, {b.source}. {b.how}, so {percent(b.sure)} sure it was them</span></li>)}</ul> : <p className="ws-muted">No website visits in the last 90 days.</p>}
        <p className="ws-inferred"><b>Buying stage: {data.stage.name ?? 'Unknown'}.</b> {data.stage.why}{data.stage.seen && ` on ${day(data.stage.seen)}`}{data.stage.source && `, from ${data.stage.source}`}.</p>
      </details>
      <details><summary>News about them ({live.length})</summary>
        {live.length ? <ul>{live.map((s, i) => <li key={i}><strong>{s.title}</strong>
          <span>{s.source}, last seen {day(s.last_seen)}</span></li>)}</ul> : <p className="ws-muted">Nothing current from public sources.</p>}
        {old.length > 0 && <><p className="ws-muted">{old.length} older or disputed</p><ul>{old.map((s, i) => <li key={i}>
          <strong>{s.title}</strong><span>{s.status === 'conflicting' ? 'Sources disagree' : `No longer current (${s.status})`} · {s.source}, {day(s.last_seen)}</span></li>)}</ul></>}
      </details>
    </div>
  </div>
}

const states: Record<Fact['state'], [string, string]> = {
  confirmed: ['Confirmed', 'good'], single: ['One source', ''], disputed: ['Sources disagree', 'warn'],
  guess: ['Our guess', 'warn'], old: ['May be out of date', 'warn'], weak: ['Weak', 'warn'], unknown: ['Unknown', ''],
}
const answerable: Record<string, string> = { industry: 'What do they make or do?', company_size: 'How many people work there?' }
function AnswerForm({ company, fact, done }: { company: number; fact: Fact; done: (text: string) => void }) {
  const { refresh } = useWorkspace()
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  if (!open) return <button className="ws-button quiet small" onClick={() => setOpen(true)}>{fact.state === 'unknown' ? 'Add the answer' : 'Update'}</button>
  async function save() {
    setBusy(true); setError('')
    try { const saved = await recordAnswer(company, fact.attribute, value); done(`${fact.label} saved as “${saved.value}”, told to your sales team.`); refresh() }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'This was not saved.'); setBusy(false) }
  }
  return <form className="ws-buttons" onSubmit={(event) => { event.preventDefault(); void save() }}>
    <input className="ws-field grow" autoFocus required maxLength={80} aria-label={answerable[fact.attribute]} placeholder={answerable[fact.attribute]} value={value} onChange={(event) => setValue(event.target.value)} />
    <button className="ws-button small" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button><button type="button" className="ws-button quiet small" onClick={() => setOpen(false)}>Cancel</button>
    {error && <span className="ws-error" role="alert">{error}</span>}</form>
}
function Facts({ data, done }: { data: Brief; done: (text: string) => void }) {
  const { canChange } = useWorkspace()
  const count = (...names: Fact['state'][]) => data.facts.filter((f) => names.includes(f.state)).length
  return <>
    <Card title="How sure are we?" className="wide"><Split label="Facts by how sure we are" parts={[
      { name: 'Confirmed', value: count('confirmed'), tone: 'good' }, { name: 'One source', value: count('single'), tone: 'c1' },
      { name: 'Doubtful', value: count('disputed', 'old', 'weak', 'guess'), tone: 'warn' }, { name: 'Unknown', value: count('unknown'), tone: 'rest' }]} /></Card>
    {data.warnings.length > 0 && <section className="ws-checks"><h2>Check before you rely on this</h2><ul>{data.warnings.map((w, i) => <li key={i}>{w.text}{['join', 'waiting', 'related'].includes(w.kind) && <> <Link to="/review">Decide</Link></>}</li>)}</ul></section>}
    <ul className="ws-known">{data.facts.map((f) => <li key={f.attribute}>
      <div className="ws-known-top"><h2>{f.label}</h2><span className={`ws-tag ${states[f.state][1]}`}>{states[f.state][0]}</span></div>
      {f.values.map((v) => <div key={v.value} className="ws-value"><div><strong>{v.value}</strong>
        <span>{v.sources.map((s) => `${s.name}, ${day(s.last_seen)}${s.status === 'available' ? '' : ' (source not reachable)'}`).join(' · ')}</span></div>
        <div className="ws-sure"><b>{percent(v.confidence)} sure</b><i aria-hidden><i style={{ width: percent(v.confidence) }} /></i></div></div>)}
      <p className="ws-muted">{f.note}.</p>{canChange && answerable[f.attribute] && f.state !== 'confirmed' && <AnswerForm company={data.company.id} fact={f} done={done} />}</li>)}</ul>
    <p className="ws-muted">Independent sources that agree raise confidence. Sources that disagree, are old or cannot be reached lower it.</p>
    <p className="ws-links ws-after"><Link to={`/accounts/${data.company.id}?tab=evidence`}>See every source</Link><Link to={`/accounts/${data.company.id}?tab=graph`}>See the connections</Link></p>
  </>
}

function Records({ data, done }: { data: Brief; done: (text: string) => void }) {
  return <section>
    <p>{data.records.length === 1 ? 'This page is built from one record.' : `These ${data.records.length} records were joined because they describe the same company.`}
      {data.possible_records.length > 0 && <> {data.possible_records.length} more might belong here. <Link className="ws-plain" to="/review">Decide</Link></>}</p>
    <Card title="How the records connect" className="wide" note="Thicker lines are surer matches. Dashed lines are waiting for a decision.">
      <StarGraph centre={String(data.records.length)} under={data.records.length === 1 ? 'record' : 'records'} label={`Records joined into ${data.company.name}`} spokes={[
        ...data.records.map((r) => ({ id: r.id, name: r.name, note: `${r.source}, ${percent(r.confidence)}`, strength: r.confidence, state: r.status === 'uncertain' ? 'maybe' as const : 'on' as const })),
        ...data.possible_records.map((r) => ({ id: r.id, name: r.name, note: `${r.source}, maybe`, strength: .2, state: 'maybe' as const }))]} /></Card>
    <ul className="ws-rows">{data.records.map((r) => <RecordRow key={r.id} record={r} peer={data.records.find(x=>x.id!==r.id)?.id} only={data.records.length === 1} done={done} />)}</ul>
  </section>
}

function RecordRow({ record: r, peer, only, done }: { record: LinkedRecord; peer?: number; only: boolean; done: (text: string) => void }) {
  const { canChange, refresh } = useWorkspace()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState(false)
  const [preview,setPreview]=useState<Comparison>()
  async function checkSplit(){
    if(!peer)return
    setBusy(true);setError('');setPreview(undefined)
    try{
      const view=await compare(r.id,peer,new AbortController().signal)
      if(!view.actions.includes('split'))throw new Error('This record changed. Reload the profile.')
      setPreview(view);setAsking(true)
    }catch(err){setError(err instanceof Error?err.message:'Preview unavailable')}
    finally{setBusy(false)}
  }
  async function split() {
    if(!preview)return
    setBusy(true); setError('')
    try {
      await saveDecision(preview, 'split', 'Does not belong to this company')
      done(`${r.name} from ${r.source} was separated and now has its own page.`); refresh()
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'This was not saved.'); setBusy(false) }
  }
  return <li><div className="ws-row-main"><strong>{r.name}</strong>
    <span>{[r.source, r.gstin, r.phone, r.email, r.pin_code && `PIN ${r.pin_code}`].filter(Boolean).join(' · ')}</span>
    {peer&&<Link className="ws-plain" to={'/review?tab=1&a='+r.id+'&b='+peer}>Compare source records</Link>}
    {asking&&preview&&<span>This opens a separate profile for {r.name} with {preview.subject.orders} completed orders worth {rupees(preview.subject.paise)}. Other records stay here.</span>}
    <span>{r.reason}.{r.orders > 0 && ` Brought ${r.orders} ${r.orders === 1 ? 'order' : 'orders'} worth ${rupees(r.value_paise)}.`}</span>
    {error && <span className="ws-error" role="alert">{error}</span>}</div>
    {canChange && !only ? asking ? <span className="ws-buttons"><button className="ws-button small" disabled={busy} onClick={() => void split()}>{busy ? 'Separating…' : 'Separate it'}</button>
      <button className="ws-button quiet small" onClick={() => setAsking(false)}>Cancel</button></span> : <button className="ws-button quiet small" disabled={busy} onClick={() => void checkSplit()}>Not theirs?</button> : <span />}
    <div className="ws-row-value"><strong>{percent(r.confidence)}</strong><span>{r.status === 'verified' ? 'checked by a person' : r.status === 'uncertain' ? 'needs checking' : 'match confidence'}</span></div></li>
}

import { useMemo, useState } from 'react'
import { ArrowLeft, ArrowUpRight, ChevronDown, Clock, HelpCircle, Mail, Phone, RotateCcw, Sparkles } from 'lucide-react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { decide, loadBrief, recordAnswer, type Brief, type Fact, type LinkedRecord, type PitchItem, type PitchMeta } from '../api/workspace'
import { useApi } from '../hooks/useApi'
import { useWorkspace } from '../hooks/useWorkspace'
import { day, industryOf, place, rupees, useTitle } from './format'
import { Card, Donut, MonthBars, ReorderLine, Split, StarGraph, StageTrack } from './charts'
import { Heading, Loaded, Notice, Tag } from './parts'
import { EvaluationPanel } from './EvaluationPanel'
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
  const sellSort: 'score' | 'intent' | 'spend' = rawSort === 'intent' || rawSort === 'spend' ? rawSort : 'score'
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
function BriefBody({ data, sellSort, done }: { data: Brief; sellSort: 'score' | 'intent' | 'spend'; done: (text: string) => void }) {
  const c = data.company, p = data.pitch
  const [params, setParams] = useSearchParams()
  const tab = params.get('show') ?? ''
  const contact = data.contacts.find((x) => x.phone || x.email)
  const phone = contact?.phone ?? data.records.find((r) => r.phone)?.phone, email = contact?.email ?? data.records.find((r) => r.email)?.email
  const setSellSort = (nextSort: 'score' | 'intent' | 'spend') => {
    const next = new URLSearchParams(params)
    next.set('show', 'sell')
    if (nextSort === 'score') next.delete('sell_sort')
    else next.set('sell_sort', nextSort)
    setParams(next, { replace: true, preventScrollReset: true })
  }
  return <>
    <Heading title={c.name} action={<Tag>{c.status}</Tag>}>
      {[industryOf(c), [place(c), c.pin_code].filter(Boolean).join(' ')].filter(Boolean).join(' · ')}
    </Heading>
    <div className="ws-tabs" role="group" aria-label="More about this company">{tabs.map(([id, name]) => <button key={id} aria-pressed={tab === id}
      onClick={() => setParams(id ? { show: id, ...(id === 'sell' && sellSort !== 'score' ? { sell_sort: sellSort } : {}) } : {}, { replace: true, preventScrollReset: true })}>{name}{id === 'records' && ` (${data.records.length})`}</button>)}</div>
    {tab === 'facts' ? <Facts data={data} done={done} /> : tab === 'records' ? <Records data={data} done={done} /> : tab === 'orders' ? <Orders data={data} /> : tab === 'sell' ? <Selling data={data} sellSort={sellSort} onSort={setSellSort} /> : <>
    <dl className="ws-now">
      <div><dt>Why now</dt><dd>{p.why}</dd></div>
      <div><dt>Stage</dt><dd className="ws-stage-row"><StageTrack step={data.stage.step} name={data.stage.name} />{data.stage.confidence !== null && <small>{data.stage.step === 1 ? `From ${data.stage.source}` : `${percent(data.stage.confidence)} sure it was them`}</small>}</dd></div>
      <div><dt>Offer</dt><dd>{p.offer ?? 'Unknown. There is not enough evidence to suggest a product.'}</dd></div>
      <div><dt>Ask</dt><dd>{p.ask}</dd></div>
      {p.careful && <div className="careful"><dt>Check first</dt><dd>{p.careful}</dd></div>}
    </dl>
    {(phone || email) && <p className="ws-contact">{phone && <a href={`tel:${phone.replace(/[^+\d]/g, '')}`}><Phone size={16} aria-hidden />{phone}</a>}
      {email && <a href={`mailto:${email}`}><Mail size={16} aria-hidden />{email}</a>}</p>}
    {c.usual_gap_days !== null && c.days_since_order !== null && <Card title={c.days_since_order > c.usual_gap_days ? `${c.days_since_order - c.usual_gap_days} days past the usual order date` : 'The next order is not due yet'} className="wide"><ReorderLine since={c.days_since_order} gap={c.usual_gap_days} /></Card>}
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

function WhyProduct({ pitch, meta }: { pitch: PitchItem; meta?: PitchMeta }) {
  const factors = pitch.factors ?? []
  const missing = pitch.missing_evidence ?? []
  const score = pitch.score ?? 0
  const rawSum = pitch.raw_weighted_score ?? score
  const idPct = Math.round((pitch.identity_confidence ?? meta?.identity_confidence ?? 1) * 100)
  const idAdj = pitch.identity_adjustment ?? 0
  const rounded = pitch.score_rounded ?? Math.round(score)
  return (
    <details className="nx-sell-why">
      <summary><ChevronDown size={15} aria-hidden /> Why this product?</summary>
      <div className="nx-sell-why-body">
        <div className="nx-sell-calc">
          <strong>Score calculation (out of 100)</strong>
          <span>
            Weighted evidence sum: <b>{rawSum.toFixed(1)}</b> pts · Identity confidence ({idPct}%):{' '}
            <b>{idAdj === 0 ? 'no adjustment (0.0)' : `${idAdj > 0 ? '+' : ''}${idAdj.toFixed(1)} pts`}</b> → Final{' '}
            <b>{score.toFixed(1)}</b> (rounded <b>{rounded}/100</b>).
          </span>
          {pitch.as_of && (
            <small className="ws-muted">
              Evaluated as of {day(pitch.as_of)}
              {pitch.generated_at ? ` · Updated ${day(pitch.generated_at)}` : ''} · Heuristic weights, not purchase probability.
            </small>
          )}
        </div>
        {factors.length > 0 && (
          <div className="nx-sell-factors">
            {factors.map((f) => {
              const barPct = f.max_points > 0 ? Math.max(0, Math.min(100, (f.earned_points / f.max_points) * 100)) : 0
              return (
                <div key={f.key} className={`nx-sell-factor${f.missing ? ' missing' : ''}`}>
                  <div className="nx-sell-factor-head">
                    <strong>{f.name}</strong>
                    <b>{f.earned_points.toFixed(1)} / {f.max_points} pts</b>
                  </div>
                  <span className={`nx-sell-track${f.missing ? ' muted' : ''}`} aria-hidden>
                    <i style={{ width: `${barPct}%` }} />
                  </span>
                  <span className="nx-sell-factor-meta">
                    {f.missing
                      ? '0 pts — no supporting evidence recorded.'
                      : `${f.earned_before_identity.toFixed(1)} pts before identity adjustment${f.latest_date ? ` · latest ${day(f.latest_date)}` : ''}.`}
                  </span>
                  {f.records.length > 0 && (
                    <div className="nx-sell-rec-links">
                      {f.records.map((rec) => (
                        <Link key={`${f.key}-${rec.evidence_id}`} to={rec.href}>
                          <span>{rec.source}: {rec.text}</span>
                          <span>{day(rec.date)} <ArrowUpRight size={12} aria-hidden style={{ display: 'inline', verticalAlign: '-2px' }} /></span>
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
        {missing.length > 0 && (
          <div>
            <strong style={{ fontSize: 13 }}>Missing evidence</strong>
            <ul className="nx-sell-missing">
              {missing.map((m) => <li key={m}>{m}</li>)}
            </ul>
          </div>
        )}
      </div>
    </details>
  )
}

function PitchBadges({ pitch, displayPos, sortedBy }: { pitch: PitchItem; displayPos: number; sortedBy: 'score' | 'intent' | 'spend' }) {
  const origRank = pitch.rank ?? displayPos
  const isNew = pitch.purchase_type === 'new' || pitch.is_product_gap === true
  const isUrgent = pitch.urgency_label === 'Immediate' || pitch.urgency_label === 'Due now'
  return (
    <div className="nx-sell-badges">
      <span className={`nx-rank-pill${displayPos === 1 ? ' first' : ''}`}>#{displayPos}</span>
      {sortedBy !== 'score' && origRank !== displayPos && (
        <span className="nx-rank-pill orig">Original #{origRank}</span>
      )}
      {pitch.purchase_type && (
        <span className={`nx-type-pill ${isNew ? 'new' : 'repeat'}`}>
          {isNew ? <Sparkles size={12} aria-hidden /> : <RotateCcw size={12} aria-hidden />}
          {isNew ? 'New product idea' : 'Repeat purchase'}
        </span>
      )}
      {pitch.urgency_label && (
        <span className={`nx-urgency-pill${isUrgent ? ' active' : ''}`}>
          <Clock size={12} aria-hidden />
          {pitch.urgency_label}
        </span>
      )}
    </div>
  )
}

function Selling({ data, sellSort, onSort }: { data: Brief; sellSort: 'score' | 'intent' | 'spend'; onSort: (sort: 'score' | 'intent' | 'spend') => void }) {
  const [showEval, setShowEval] = useState(false)
  const live = data.signals.filter((s) => s.current), old = data.signals.filter((s) => !s.current)
  const meta = data.pitch_meta
  const items = data.pitches
  const activeSort = meta?.active_sort ?? sellSort
  const sortOptions = meta?.sorts ?? [
    { id: 'score', label: 'Opportunity score', tie_break: 'then original recommendation ID' },
    { id: 'intent', label: 'Buying intent', tie_break: 'then latest intent date, score, and original rank' },
    { id: 'spend', label: 'Past spending', tie_break: 'then opportunity score and original rank' },
  ]
  const activeOpt = sortOptions.find((o) => o.id === activeSort) ?? sortOptions[0]
  const best = items[0]
  const rest = items.slice(1)
  return (
    <div className="nx-sell">
      {items.length > 0 && (
        <div className="nx-sell-toolbar">
          <div className="nx-sell-sort">
            <label htmlFor="nx-sell-sort-select">Sort by</label>
            <select
              id="nx-sell-sort-select"
              value={activeSort}
              onChange={(e) => onSort(e.target.value as 'score' | 'intent' | 'spend')}
            >
              {sortOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>{opt.label}</option>
              ))}
            </select>
            <span className="nx-sell-tiebreak">
              Sorted by <strong>{activeOpt.label}</strong> ({activeOpt.tie_break})
            </span>
          </div>
          <div className="nx-sell-meta-right">
            <span>{items.length} eligible {items.length === 1 ? 'product' : 'products'}</span>
          </div>
        </div>
      )}

      {meta && items.length > 0 && (
        <details className="nx-sell-how">
          <summary><HelpCircle size={15} aria-hidden /> How we rank these products</summary>
          <div className="nx-sell-how-body">
            <p>
              <strong>{meta.formula_label}.</strong> {meta.disclaimer}
            </p>
            <div className="nx-sell-weights" role="img" aria-label="Heuristic maximum points per factor totalling 100">
              {meta.weights.map((w, i) => (
                <span key={w.key} data-tier={i + 1} style={{ width: `${w.max_points}%` }} title={`${w.name}: ${w.max_points} max pts`}>
                  {w.max_points}
                </span>
              ))}
            </div>
            <ul className="nx-sell-weight-list">
              {meta.weights.map((w) => (
                <li key={w.key}>
                  <strong><span>{w.name}</span><span>{w.max_points} pts max</span></strong>
                  <small>{w.rule}</small>
                </li>
              ))}
            </ul>
            <p className="nx-sell-caveat">
              Current identity confidence for {data.company.name}: <strong>{percent(meta.identity_confidence)}</strong>.
              Low identity confidence scales all factor points down proportionally until records are verified.
              Heuristic weights are set by design — they are not statistically fitted purchase probabilities.
            </p>
            {meta.top_comparison && (
              <div className="nx-sell-diff-box">
                <strong>
                  {meta.top_comparison.tied
                    ? `Why #1 and #2 tie: ${meta.top_comparison.first_product} vs ${meta.top_comparison.second_product}`
                    : `What puts #1 ahead of #2: ${meta.top_comparison.first_product} vs ${meta.top_comparison.second_product}`}
                </strong>
                <p>{meta.top_comparison.summary}</p>
                <div className="nx-sell-diff-chips">
                  {meta.top_comparison.factor_diffs.map((d) => (
                    <span key={d.key} className={d.diff > 0 ? 'up' : d.diff < 0 ? 'down' : ''}>
                      {d.name}: {d.diff > 0 ? `+${d.diff.toFixed(1)}` : d.diff.toFixed(1)}
                    </span>
                  ))}
                </div>
              </div>
            )}
            <div className="nx-eval-trigger-row">
              <span className="nx-sell-caveat">Want to see how these weights performed historically against simple baselines?</span>
              <button type="button" className="nx-eval-btn" aria-expanded={showEval} onClick={() => setShowEval((v) => !v)}>
                {showEval ? 'Hide historical evaluation' : 'View historical evaluation →'}
              </button>
            </div>
          </div>
        </details>
      )}

      {showEval && <EvaluationPanel close={() => setShowEval(false)} />}

      {!best ? (
        <div className="nx-sell-empty">
          <strong>No product recommendations yet</strong>
          <p>There isn’t enough completed order history, browsing, peer buying, or public signals to rank a product for {data.company.name}.</p>
          <div className="nx-sell-empty-links">
            <Link to={`/customers/${data.company.id}?show=orders`}>Check orders</Link>
            <Link to={`/customers/${data.company.id}?show=facts`}>Check what we know</Link>
          </div>
        </div>
      ) : (
        <>
          <article className="nx-score-card" aria-label={`Top recommendation: ${best.product}`}>
            <div
              className="nx-score-ring"
              style={{ backgroundImage: `conic-gradient(var(--ws-accent) ${Math.max(0, Math.min(100, best.score ?? 0))}%, var(--ws-line) 0)` }}
              role="img"
              aria-label={`Opportunity score ${(best.score_rounded ?? Math.round(best.score ?? 0))} out of 100`}
            >
              <div>
                <strong>{best.score_rounded ?? Math.round(best.score ?? 0)}</strong>
                <span>out of 100</span>
              </div>
            </div>
            <div className="nx-sell-card-body">
              <PitchBadges pitch={best} displayPos={1} sortedBy={activeSort} />
              <div className="nx-sell-top-row">
                <h2 className="nx-sell-title">{best.product}</h2>
                <span className="nx-sell-price">{rupees(best.price_paise)} each</span>
              </div>
              <div className="nx-sell-split-meta">
                <span><strong>Relevance:</strong> {(best.score ?? 0).toFixed(1)}/100 ({best.evidence_summary?.label ?? `${best.because.length} reasons`})</span>
                <span><strong>Urgency:</strong> {best.urgency_label ?? 'Not assessed'}{best.urgency_detail ? ` — ${best.urgency_detail}` : ''}</span>
                {activeSort === 'spend' && <span><strong>Past spend:</strong> {rupees(best.past_spend_paise ?? '0')}</span>}
                {activeSort === 'intent' && <span><strong>Intent points:</strong> {(best.intent_points ?? 0).toFixed(1)}/25</span>}
              </div>
              <p className="nx-sell-reason">{best.reason_line ?? `Based on ${best.because.join(', ').toLowerCase()}.`}</p>
              {best.next_action && <p className="nx-sell-action"><strong>Next action:</strong> {best.next_action}</p>}
              <div className="nx-sell-meter-row">
                <span className="nx-sell-track" aria-hidden>
                  <i style={{ width: `${Math.max(0, Math.min(100, best.score ?? 0))}%` }} />
                </span>
                <span>{(best.score ?? 0).toFixed(1)} / 100 · not probability</span>
              </div>
            </div>
            <WhyProduct pitch={best} meta={meta} />
          </article>

          {rest.length > 0 && (
            <section aria-label="Next recommended products">
              <h2 className="ws-subhead" style={{ marginTop: 6 }}>Other ranked options ({rest.length})</h2>
              <ol className="nx-sell-list">
                {rest.map((item, idx) => {
                  const displayPos = idx + 2
                  const sc = item.score ?? 0
                  return (
                    <li key={item.product_id ?? item.product} className="nx-sell-item">
                      <PitchBadges pitch={item} displayPos={displayPos} sortedBy={activeSort} />
                      <div className="nx-sell-top-row">
                        <h3 className="nx-sell-item-title">{item.product}</h3>
                        <span className="nx-sell-price">{rupees(item.price_paise)} each</span>
                      </div>
                      <div className="nx-sell-meter-row">
                        <span className="nx-sell-track" aria-hidden>
                          <i style={{ width: `${Math.max(0, Math.min(100, sc))}%` }} />
                        </span>
                        <span><strong>{item.score_rounded ?? Math.round(sc)}/100</strong> ({sc.toFixed(1)})</span>
                      </div>
                      <div className="nx-sell-split-meta">
                        <span><strong>Evidence:</strong> {item.evidence_summary?.label ?? `${item.because.length} reasons`}</span>
                        <span><strong>Urgency:</strong> {item.urgency_label ?? 'Not assessed'}{item.urgency_detail ? ` — ${item.urgency_detail}` : ''}</span>
                        {activeSort === 'spend' && <span><strong>Past spend:</strong> {rupees(item.past_spend_paise ?? '0')}</span>}
                        {activeSort === 'intent' && <span><strong>Intent points:</strong> {(item.intent_points ?? 0).toFixed(1)}/25</span>}
                      </div>
                      <p className="nx-sell-reason">{item.reason_line ?? `Based on ${item.because.join(', ').toLowerCase()}.`}</p>
                      {item.next_action && <p className="nx-sell-action"><strong>Next action:</strong> {item.next_action}</p>}
                      <WhyProduct pitch={item} meta={meta} />
                    </li>
                  )
                })}
              </ol>
            </section>
          )}
        </>
      )}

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
  )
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
    <ul className="ws-rows">{data.records.map((r) => <RecordRow key={r.id} record={r} only={data.records.length === 1} done={done} />)}</ul>
  </section>
}

function RecordRow({ record: r, only, done }: { record: LinkedRecord; only: boolean; done: (text: string) => void }) {
  const { canChange, refresh } = useWorkspace()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState(false)
  async function split() {
    setBusy(true); setError('')
    try {
      await decide(r.id, 'split', null, 'Does not belong to this company')
      done(`${r.name} from ${r.source} was separated and now has its own page.`); refresh()
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'This was not saved.'); setBusy(false) }
  }
  return <li><div className="ws-row-main"><strong>{r.name}</strong>
    <span>{[r.source, r.gstin, r.phone, r.email, r.pin_code && `PIN ${r.pin_code}`].filter(Boolean).join(' · ')}</span>
    <span>{r.reason}.{r.orders > 0 && ` Brought ${r.orders} ${r.orders === 1 ? 'order' : 'orders'} worth ${rupees(r.value_paise)}.`}</span>
    {error && <span className="ws-error" role="alert">{error}</span>}</div>
    {canChange && !only ? asking ? <span className="ws-buttons"><button className="ws-button small" disabled={busy} onClick={() => void split()}>{busy ? 'Separating…' : 'Separate it'}</button>
      <button className="ws-button quiet small" onClick={() => setAsking(false)}>Cancel</button></span> : <button className="ws-button quiet small" onClick={() => setAsking(true)}>Not theirs?</button> : <span />}
    <div className="ws-row-value"><strong>{percent(r.confidence)}</strong><span>{r.status === 'verified' ? 'checked by a person' : r.status === 'uncertain' ? 'needs checking' : 'match confidence'}</span></div></li>
}

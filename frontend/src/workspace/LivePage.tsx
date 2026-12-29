import { useMemo, useState } from 'react'
import { ArrowRight, FileText, MessageSquare, MousePointerClick, ReceiptText, RotateCcw, Tag as Price, Landmark } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { loadBrief, loadCustomers, loadProducts, loadStanding, restartPractice, undoImport, type Brief, type ProductChange, type ProductStanding, type RecommendationChange } from '../api/workspace'
import { useApi } from '../hooks/useApi'
import { useWorkspace } from '../hooks/useWorkspace'
import { events, saveEvent, type Details, type EventId, type Saved } from './events'
import { happenedAt, moment, useTitle } from './format'
import { Heading, Loaded, Notice } from './parts'
import './sell.css'
import './live.css'

const icons = { quote: ReceiptText, enquiry: MessageSquare, view: MousePointerClick, order: FileText, record: Landmark, price: Price }
const customersOnce = loadCustomers('')
const points = (value: number | null) => value === null ? 'None' : value.toFixed(2)
const place = (rank: number | null) => rank === null ? 'Not listed' : `Number ${rank}`
const signed = (value: number) => `${value > 0 ? '+' : ''}${value.toFixed(2)}`

/** Save one real record and see which scores it moves. Works only in the practice copy. */
export default function LivePage() {
  useTitle('See a change')
  const { business, refresh, canManage } = useWorkspace()
  const [params, setParams] = useSearchParams(), customer = params.get('customer') ?? '', product = params.get('product') ?? ''
  const customers = useApi('live-customers', customersOnce).data?.items ?? [], products = useApi('ws-products', loadProducts).data?.items ?? []
  const [turn, setTurn] = useState(0), [state, setState] = useState('')
  const choose = (key: string, value: string) => { const next = new URLSearchParams(params); if (value) next.set(key, value); else next.delete(key); setParams(next, { replace: true }); setState('') }
  async function restart() {
    setState('Starting again…')
    try { await restartPractice(); setState('Started again. The practice copy is as it was.'); setTurn(turn + 1); refresh() } catch (reason) { setState(reason instanceof Error ? reason.message : 'This did not work.') }
  }
  if (business.data && !business.data.practice) return <><Heading title="See a change">Save one record and watch the ranking respond.</Heading>
    <section className="ws-panel"><h2>Open a practice copy first</h2><p>This page adds records, so it only works on a throwaway copy. Close NexTrace, then start it with:</p><p><code>python start.py --practice</code></p></section></>
  return <div className="lv">
    <Heading title="See a change" action={canManage && <button className="ws-button quiet small" onClick={() => void restart()}><RotateCcw size={15} aria-hidden /> Start again</button>}>Save one record and watch the ranking respond.</Heading>
    <p role="status" className="ws-muted">{state}</p>
    <div className="lv-pick">
      <label>Customer<select value={customer} onChange={(e) => choose('customer', e.target.value)}><option value="">Choose a customer</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <label>Product<select value={product} onChange={(e) => choose('product', e.target.value)}><option value="">Choose a product</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
    </div>
    {customer && product ? <Chosen key={`${customer}-${product}-${turn}`} customer={customer} product={product} /> : <p className="ws-muted">Choose both to see today’s score.</p>}
  </div>
}

function Chosen({ customer, product }: { customer: string; product: string }) {
  const [saves, setSaves] = useState(0)
  const load = useMemo(() => async (signal: AbortSignal) => { const [brief, now] = await Promise.all([loadBrief(customer)(signal), loadStanding(customer, product)(signal)]); return { brief, now } }, [customer, product])
  const state = useApi(`live:${customer}:${product}:${saves}`, load)
  const [last, setLast] = useState<{ before: ProductStanding; saved: Saved; event: EventId } | null>(null)
  const [undone, setUndone] = useState(false)
  return <Loaded state={state} retry={() => setSaves(saves + 1)}>{({ brief, now }) => <>
    {last ? <Result {...last} now={now} brief={brief} undone={() => { setLast(null); setUndone(true); setSaves(saves + 1) }} /> : <Now now={now} />}
    {undone && !last && <Notice tone="good">Undone. The record and its effect are gone.</Notice>}
    <EventForm key={saves} brief={brief} now={now} again={!!last} undoable={!!last?.saved.undo} saved={(event, saved) => { setLast({ before: now, saved, event }); setUndone(false); setSaves(saves + 1) }} />
  </>}</Loaded>
}

function Now({ now }: { now: ProductStanding }) {
  return <section className="lv-now" aria-label="Today"><div className="lv-big"><small>Today</small><strong>{place(now.rank)}</strong><b>{now.score === null ? 'No score' : `${points(now.score)} of 100`}</b></div>
    <Bars rows={now.factors.map((f) => ({ key: f.key, label: f.label, most: f.most, before: f.points, after: f.points }))} />
    {now.reason && <p className="ws-muted">{now.reason}.</p>}</section>
}

function Bars({ rows, compared }: { rows: { key: string; label: string; most: number; before: number; after: number }[]; compared?: boolean }) {
  const width = (value: number, most: number) => `${most ? Math.min(100, value / most * 100) : 0}%`
  return <ul className="lv-bars">{rows.map((r) => { const moved = Math.abs(r.after - r.before) >= .005
    return <li key={r.key} className={moved ? 'moved' : ''}><span>{r.label}</span>
      <span className="lv-track" aria-hidden><i style={{ width: width(r.after, r.most) }} />{compared && moved && <em style={{ left: width(r.before, r.most) }} />}</span>
      <b>{compared && moved ? <>{points(r.before)} <ArrowRight size={13} aria-label="to" /> {points(r.after)}</> : points(r.after)}<small> of {r.most.toFixed(1)}</small></b></li> })}</ul>
}

function EventForm({ brief, now, again, undoable, saved }: { brief: Brief; now: ProductStanding; again: boolean; undoable: boolean; saved: (event: EventId, result: Saved) => void }) {
  const { canManage, canChange, refresh } = useWorkspace()
  const [event, setEvent] = useState<EventId>('quote')
  const [d, setD] = useState<Details>({ number: 'DEMO-1', quantity: '2', title: '', type: 'Tender', source: '', price: String(Number(now.price_paise) / 100) })
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const input = (key: keyof Details, label: string, extra = {}) => <label>{label}<input required value={d[key]} maxLength={120} onChange={(e) => setD({ ...d, [key]: e.target.value })} {...extra} /></label>
  const allowed = event === 'quote' ? canChange : canManage
  async function submit() {
    setBusy(true); setError('')
    try { const result = await saveEvent(event, brief, now, d); saved(event, result); refresh() } catch (reason) { setError(reason instanceof Error ? reason.message : 'This was not saved.'); setBusy(false) }
  }
  return <form className="lv-form" onSubmit={(e) => { e.preventDefault(); void submit() }}>
    <h2>{again ? 'Add another' : 'What happened?'}</h2>
    <div className="lv-events" role="group" aria-label="What happened">{events.map(({ id, name }) => { const Icon = icons[id]
      return <button key={id} type="button" aria-pressed={event === id} onClick={() => { setEvent(id); setError('') }}><Icon size={17} aria-hidden />{name}</button> })}</div>
    <p className="ws-muted">{events.find((x) => x.id === event)!.help}</p>
    {event === 'order' && <div className="lv-fields">{input('number', 'Invoice number')}{input('quantity', 'Quantity', { type: 'number', min: 1 })}</div>}
    {event === 'record' && <div className="lv-fields"><label>Type<select value={d.type} onChange={(e) => setD({ ...d, type: e.target.value })}>{['Tender', 'Project', 'Import', 'Hiring', 'News'].map((t) => <option key={t}>{t}</option>)}</select></label>
      {input('title', 'Title')}{input('source', 'Where it was published')}</div>}
    {event === 'price' && <div className="lv-fields">{input('price', 'New price in rupees', { type: 'number', min: 1, step: 'any' })}</div>}
    {error && <Notice tone="bad">{error}</Notice>}
    <button className="ws-button" disabled={busy || !allowed}>{busy ? 'Saving…' : 'Save and compare'}</button>
    {undoable && <p className="ws-muted">Saving this ends the option to undo the record before it.</p>}
    {!allowed && <p className="ws-muted">Your account cannot add this kind of record.</p>}
  </form>
}

/** Both sides come from the server: the state before the record was saved, and the state after, at one moment in time. */
function Result({ before, now, saved, event, brief, undone }: { before: ProductStanding; now: ProductStanding; saved: Saved; event: EventId; brief: Brief; undone: () => void }) {
  const { refresh, canManage } = useWorkspace(), [error, setError] = useState('')
  const change: RecommendationChange | undefined = saved.effect?.items.find((c) => c.company_id === brief.company.id), p: ProductChange | undefined = change?.products.find((x) => x.product_id === now.product_id)
  const old = p ? { rank: p.rank_before, score: p.score_before } : before, next = p ? { rank: p.rank_after, score: p.score_after } : now
  const others = saved.effect?.items.filter((c) => c.company_id !== brief.company.id).length ?? 0, same = old.score === next.score
  const rows = now.factors.map((f) => { const x = p?.factors.find((y) => y.key === f.key); return { key: f.key, label: f.label, most: f.most, before: p ? x?.before ?? 0 : f.points, after: p ? x?.after ?? 0 : f.points } })
  const reason = saved.note || (saved.effect === null ? 'Saved, but the two sides could not be compared this time.' : p?.same_reason ? `${p.same_reason}.` : event === 'record' ? 'This record gives no extra support to this product. Its type, date and source decide that.' : 'Nothing that counts for this product changed.')
  async function undo() { try { await undoImport(); undone(); refresh() } catch (problem) { setError(problem instanceof Error ? problem.message : 'This could not be undone.') } }
  return <section className="lv-result" aria-label="Before and after" role="status">
    <div className="lv-sides"><div className="lv-big"><small>Before</small><strong>{place(old.rank)}</strong><b>{points(old.score)}</b></div><ArrowRight size={26} aria-hidden />
      <div className="lv-big after"><small>After</small><strong>{place(next.rank)}</strong><b>{points(next.score)}</b></div>
      <p className="lv-diff"><strong>{same ? 'No change' : old.score === null ? 'First score' : signed(p?.score_change ?? 0)}</strong><small>{same ? 'in score' : old.score === null ? 'no evidence before' : 'points'}</small></p></div>
    {same && <p className="lv-reason">{reason}</p>}
    <Bars rows={rows} compared />
    <dl className="lv-proof">
      {change && <div><dt>Evidence</dt><dd>{change.trigger.label}{change.trigger.record_id && ` · record ${change.trigger.record_id}`}</dd></div>}
      <div><dt>Happened</dt><dd>{happenedAt(change?.trigger.record_date ?? saved.when)}</dd></div>
      {change && <div><dt>Saved</dt><dd>{moment(change.saved_at)}</dd></div>}
      {others > 0 && <div><dt>Also moved</dt><dd>{others}{(saved.effect?.items.length ?? 0) >= 20 ? ' or more' : ''} similar {others === 1 ? 'customer' : 'customers'}</dd></div>}
    </dl>
    {error && <Notice tone="bad">{error}</Notice>}
    <div className="ws-buttons"><Link className="ws-button small" to={`/customers/${brief.company.id}?show=sell&product=${now.product_id}`}>See the explanation</Link>
      {saved.undo && canManage && <button className="ws-button quiet small" onClick={() => void undo()}>Undo this record</button>}</div>
  </section>
}

import { useState } from 'react'
import { Link } from 'react-router-dom'
import { decide, keepApart, loadReview, type RecordDetails, type ReviewItem } from '../api/workspace'
import { useApi } from '../hooks/useApi'
import { useWorkspace } from '../hooks/useWorkspace'
import { DataTabs } from './DataTabs'
import { rupees, useTitle } from './format'
import { Empty, ExplainBox, Heading, Loaded, Notice } from './parts'
import { Meter } from './charts'

const details: [keyof RecordDetails, string][] = [['name', 'Name'], ['gstin', 'GSTIN'], ['phone', 'Phone'], ['email', 'Email'], ['address', 'Address'], ['pin_code', 'PIN code'], ['source', 'Came from']]
const matches: Partial<Record<keyof RecordDetails, string[]>> = { gstin: ['gstin'], phone: ['phone'], email: ['mailbox', 'domain'], address: ['address'], pin_code: ['pin'] }
const inCommon: Record<string, string> = { gstin: 'GSTIN', phone: 'phone', mailbox: 'email', domain: 'website', address: 'address', pin: 'PIN code' }
const common = (item: ReviewItem) => {
  const c = item.candidates[0], found = c.same.map((k) => inCommon[k]).filter(Boolean)
  const all = [...(c.name_match === 'same' ? ['name'] : c.name_match === 'different' ? [] : ['similar name']), ...found].join(', ')
  return all.charAt(0).toUpperCase() + all.slice(1)
}
// One record can resemble two companies, so a pair is named by both sides.
const pairKey = (i: ReviewItem) => `${i.record.id}-${i.candidates[0].company_id}`
const PAGE = 25
type View = 'all' | 'first' | 'related'

export default function ReviewPage() {
  useTitle('Review matches')
  const { refreshVersion, refresh } = useWorkspace()
  const [note, setNote] = useState('')
  const [shown, setShown] = useState(5)
  const [view, setView] = useState<View>('all')
  const [find, setFind] = useState('')
  const state = useApi(`review:${refreshVersion}`, loadReview)
  const done = (text: string) => { setNote(text); refresh() }
  return <>
    <Heading title="Review matches">NexTrace joins records only when the evidence is clear. You decide the rest.</Heading>
    <DataTabs />
    <ExplainBox title="Why these records are waiting here">
      NexTrace auto-joins records only when independent evidence (GSTIN, phone, email, address, folded spelling) reaches <b>80% confidence</b> with no conflicting PANs or sister-firm numbers.
      Anything below 80%—or any conflict—waits safely for your team here. <Link className="ws-plain" to="/how-it-works">Try the fuzzy match simulator →</Link>
    </ExplainBox>
    {note && <Notice tone="good">{note}</Notice>}
    <Loaded state={state} retry={refresh}>{({ items: every, kept_apart: apart, value_waiting_paise: waiting }) => {
      const wanted = find.trim().toLowerCase()
      const items = every.filter((i) => !wanted || [i.record, ...i.candidates.map((c) => c.record)].some((r) => `${r.name} ${r.phone ?? ''} ${r.gstin ?? ''} ${r.pin_code ?? ''}`.toLowerCase().includes(wanted)))
      const first = items.filter((i) => i.kind !== 'related'), related = items.filter((i) => i.kind === 'related'), long = every.length > 5
      const urgent = every.filter((i) => i.kind !== 'related').length
      const listed = related.length > 5, cards = [...(view === 'related' ? [] : first), ...(view === 'first' || listed ? [] : related)]
      return <>
        {every.length ? <>
          <p className="ws-count">{urgent > 0 ? `${urgent} ${urgent === 1 ? 'match needs' : 'matches need'} a decision.` : 'No orders are held back.'}
            {every.length > urgent && ` ${every.length - urgent} possible ${every.length - urgent === 1 ? 'duplicate' : 'duplicates'} to check when you have time.`}{Number(waiting) > 0 && ` ${rupees(waiting)} of orders is not counted for any customer until then.`}</p>
          {long && <div className="ws-queue"><div className="ws-filters">{([['all', 'All', items.length], ['first', 'Answer these first', first.length], ['related', 'Possible duplicates', related.length]] as [View, string, number][])
            .map(([key, label, n]) => <button key={key} aria-pressed={view === key} onClick={() => { setView(key); setShown(5) }}>{label}<span>{n}</span></button>)}</div>
            <input className="ws-field" type="search" aria-label="Find in this list" placeholder="Find a name, phone or PIN" value={find} onChange={(e) => setFind(e.target.value)} /></div>}
          <div className="ws-reviews">{cards.slice(0, shown).map((item) => <Card key={`${item.kind}-${pairKey(item)}`} item={item} done={done} />)}</div>
          {cards.length > shown && <button className="ws-button quiet" onClick={() => setShown(shown + 5)}>Show more ({cards.length - shown} left)</button>}
          {listed && view !== 'first' && <Duplicates key={wanted} items={related} done={done} />}
          {!items.length && <Empty title="No match">Nothing in this list fits “{find.trim()}”.</Empty>}
        </> : <Empty title="Nothing to decide">Every record is either clearly joined or clearly separate.</Empty>}
        {apart.length > 0 && <KeptApart items={apart} />}
      </>
    }}</Loaded>
  </>
}

/** Pages that already exist and look alike. Nothing is held back, so many can be answered at once. */
function Duplicates({ items, done }: { items: ReviewItem[]; done: (text: string) => void }) {
  const { canChange } = useWorkspace()
  const [page, setPage] = useState(0)
  const [picked, setPicked] = useState<string[]>([])
  const [open, setOpen] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const last = Math.ceil(items.length / PAGE) - 1, now = Math.min(page, last), rows = items.slice(now * PAGE, now * PAGE + PAGE)
  const chosen = rows.filter((i) => picked.includes(pairKey(i))), all = chosen.length === rows.length
  const turn = (to: number) => { setPage(to); setPicked([]); setOpen(null) }
  async function keep() {
    setBusy(true); setError('')
    try {
      const result = await keepApart(chosen.map((i) => ({ record_id: i.record.id, company_id: i.candidates[0].company_id })))
      done(`${result.settled} ${result.settled === 1 ? 'pair stays' : 'pairs stay'} separate. NexTrace will not ask again.`)
    } catch (problem) { setError(problem instanceof Error ? problem.message : 'This was not saved.') }
    setPicked([]); setBusy(false)
  }
  return <section className="ws-duplicates"><h2>Possible duplicates</h2>
    <p>These customers already have their own pages and their orders are counted. Compare any that might be one business.</p>
    {error && <p className="ws-error" role="alert">{error}</p>}
    {canChange && <div className="ws-bulk"><label><input type="checkbox" checked={all} onChange={() => setPicked(all ? [] : rows.map(pairKey))} /> Select these {rows.length}</label>
      <button className="ws-button" disabled={busy || !chosen.length} onClick={() => void keep()}>{busy ? 'Saving…' : `Different, keep ${chosen.length || ''} separate`.replace('  ', ' ')}</button></div>}
    <ul>{rows.map((item) => { const id = pairKey(item), other = item.candidates[0]; return <li key={id}>
      <div className="ws-pair">{canChange && <input type="checkbox" aria-label={`Select ${item.record.name} and ${other.record.name}`} checked={picked.includes(id)} onChange={() => setPicked(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id])} />}
        {[item.record, other.record].map((r, n) => <div key={n}><strong>{r.name}</strong><span>{[r.phone, r.address ?? r.pin_code].filter(Boolean).join(' · ')}</span></div>)}
        <em>{common(item)}</em><button className="ws-button quiet" aria-expanded={open === id} onClick={() => setOpen(open === id ? null : id)}>{open === id ? 'Close' : 'Compare'}</button></div>
      {open === id && <Card item={item} done={done} />}</li> })}</ul>
    {last > 0 && <p className="ws-turn"><button className="ws-button quiet" disabled={now === 0} onClick={() => turn(now - 1)}>Previous</button> {now * PAGE + 1} to {now * PAGE + rows.length} of {items.length} <button className="ws-button quiet" disabled={now === last} onClick={() => turn(now + 1)}>Next</button></p>}
  </section>
}

function KeptApart({ items }: { items: ReviewItem[] }) {
  const [every, setEvery] = useState(false)
  return <section className="ws-apart"><h2>Kept apart on purpose</h2>
    <p>{items.length === 1 ? 'This pair looks' : `These ${items.length} pairs look`} alike, but their GSTINs belong to different businesses, so NexTrace never joins them. There is nothing to do.</p>
    <table className="ws-table"><thead><tr><th scope="col">Company</th><th scope="col">Looks like</th><th scope="col">In common</th></tr></thead>
      <tbody>{(every ? items : items.slice(0, 5)).map((i) => <tr key={pairKey(i)}><td><Link to={`/customers/${i.current?.company_id}`}>{i.record.name}</Link><small>{i.record.gstin}</small></td>
        <td><Link to={`/customers/${i.candidates[0].company_id}`}>{i.candidates[0].record.name}</Link><small>{i.candidates[0].record.gstin}</small></td><td>{common(i)}</td></tr>)}</tbody></table>
    {items.length > 5 && !every && <button className="ws-button quiet" onClick={() => setEvery(true)}>Show all {items.length}</button>}</section>
}

function Card({ item, done }: { item: ReviewItem; done: (text: string) => void }) {
  const { canChange } = useWorkspace()
  const [pick, setPick] = useState(0)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const other = item.candidates[pick], a = item.record, b = other.record
  async function act(action: 'join' | 'separate' | 'move', text: string) {
    setBusy(true); setError('')
    try {
      const result = await decide(a.id, action, other.company_id, reason.trim().length >= 3 ? reason.trim() : text)
      done(action === 'separate' ? `${a.name} stays separate${item.kind === 'unplaced' && result.company ? ' and now has its own page' : ''}. NexTrace will not ask again.`
        : action === 'move' ? `Moved from ${item.current?.company ?? 'the old account'} to ${other.company}${b.gstin ? `, GSTIN ${b.gstin}` : ''}. Its orders moved too.`
          : `${a.name} now belongs to ${other.company}. Its orders were moved too.`)
    } catch (problem) { setError(problem instanceof Error ? problem.message : 'This was not saved.'); setBusy(false) }
  }
  const same = (key: keyof RecordDetails) => key === 'name' ? ['same', 'close'].includes(other.name_match) : (matches[key] ?? []).some((m) => other.same.includes(m))
  return <article className="ws-review">
    <header><div><h2>{item.kind === 'wrong_join' ? `Is ${a.name} in the wrong account?` : item.question}</h2>
      <p>{item.kind === 'wrong_join' ? `It is in the account of ${item.current?.company ?? 'another company'} now. A newer record with a different GSTIN fits it better.` : `${other.rule}.`}
        {Number(a.value_paise) > 0 && item.kind !== 'related' && ` ${rupees(a.value_paise)} of orders depends on this.`}</p></div>
      <div className="ws-review-score">
        <span>Match score: <b>{Math.round(other.confidence * 100)}%</b> <small>(auto-join ≥ 80%)</small></span>
        <Meter value={other.confidence} tone={other.gstin_conflict ? 'bad' : other.confidence >= 0.65 ? 'warn' : 'rest'} />
      </div>
    </header>
    {item.candidates.length > 1 && <label className="ws-pick">Compare with <select value={pick} onChange={(e) => setPick(Number(e.target.value))}>{item.candidates.map((c, i) => <option key={c.company_id} value={i}>{c.company}</option>)}</select></label>}
    <table><thead><tr><th scope="col"><span className="ws-hidden">Detail</span></th><th scope="col">{item.kind === 'related' ? <Link to={`/customers/${item.current?.company_id}`}>First company</Link> : 'This record'}</th>
      <th scope="col"><Link to={`/customers/${other.company_id}`}>{item.kind === 'related' ? 'Second company' : 'Possible match'}</Link></th></tr></thead>
      <tbody>{details.filter(([key]) => a[key] || b[key]).map(([key, label]) => <tr key={key} className={key !== 'source' && same(key) ? 'same' : undefined}><th scope="row">{label}</th>
        <td>{a[key] || <i>Not given</i>}</td><td>{b[key] || <i>Not given</i>}{key !== 'source' && same(key) && <b>Matches</b>}</td></tr>)}</tbody></table>
    {error && <p className="ws-error" role="alert">{error}</p>}
    {canChange && <div className="ws-buttons">
      {item.kind === 'wrong_join' ? <button className="ws-button" disabled={busy} onClick={() => void act('move', 'Fits the other company better')}>Move it to the other account</button>
        : !other.gstin_conflict && <button className="ws-button" disabled={busy} onClick={() => void act('join', 'Confirmed as the same company')}>Same company, join them</button>}
      <button className="ws-button quiet" disabled={busy} onClick={() => void act('separate', 'Confirmed as different companies')}>{item.kind === 'wrong_join' ? 'No, leave it where it is' : 'Different, keep separate'}</button>
      <input className="ws-field" aria-label="Reason (optional)" placeholder="Reason (optional)" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></div>}
  </article>
}

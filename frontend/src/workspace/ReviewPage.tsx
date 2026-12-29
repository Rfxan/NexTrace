import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { keepApart, loadReview, type ReviewItem } from '../api/workspace'
import { useApi } from '../hooks/useApi'
import { useWorkspace } from '../hooks/useWorkspace'
import { DataTabs } from './DataTabs'
import { money } from '../lib/accountFormat'
import { useTitle } from './format'
import { Empty, Heading, Loaded, Notice } from './parts'

import { Columns2, ScanSearch, UserCheck } from 'lucide-react'
import type { DecisionResult } from '../api/recordReview'
import { Pair, DecisionReceipt, type Done } from './RecordComparison'
import { History, Joined, Manual, Playground } from './ReviewTools'
import './recordReview.css'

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
  const [receipt,setReceipt]=useState<DecisionResult>()
  const done:Done = (text,result) => { setReceipt(result);setNote(text); refresh() }
  const [params,setParams]=useSearchParams()
  const tabs=['Suggested matches','Compare manually','Joined records','Decision history','Try matching']
  const active=Number(params.get('tab'))||0
  const a=Number(params.get('a')),b=Number(params.get('b'))
  const data=state.data
  return <div className="jm">
    <Heading title="Join & Review Records">Find customer records that may belong to the same business.</Heading>
    <DataTabs />
    <details className="jm-guide"><summary>How it works</summary>
      <p>Different systems may spell one buyer’s name differently. NexTrace links clear matches automatically and flags ambiguous cases for you.</p>
      <div><span><Columns2/>Compare records<small>Check the two original sources.</small></span>
        <span><ScanSearch/>Check evidence<small>Shared details support a match. Conflicting GSTINs block it.</small></span>
        <span><UserCheck/>Confirm identity<small>Join, correct or keep separate. Leave uncertain cases open.</small></span></div>
    </details>
    {active===0&&data&&<div className="jm-stats">{[
      ['Awaiting review',data.items.filter(i=>i.kind!=='related').length],
      ['Possible duplicates',data.items.filter(i=>i.kind==='related').length],
      ['Accepted pairs',data.confirmed],['GSTIN conflicts',data.kept_apart.length]
    ].map(([label,n])=><div key={label}><small>{label}</small><strong>{n.toLocaleString('en-IN')}</strong></div>)}</div>}
    <div className="ws-filters" role="group" aria-label="Review tools">{tabs.map((title,i)=>
      <button key={title} aria-pressed={active===i} onClick={()=>{setReceipt(undefined);setNote('');setParams(i?{tab:String(i)}:{})}}>{title}</button>)}</div>
    {note && <Notice>{note}</Notice>}
    {receipt&&<DecisionReceipt result={receipt}/>}
    {active===1?<Manual initial={a&&b?[a,b]:undefined} done={(text,result)=>{setParams({tab:'1'});done(text,result)}}/>:
      active===2?<Joined/>:active===3?<History/>:active===4?<Playground/>:
    <Loaded state={state} retry={refresh}>{({ items: every, kept_apart: apart, value_waiting_paise: waiting }) => {
      const wanted = find.trim().toLowerCase()
      const items = every.filter((i) => !wanted || [i.record, ...i.candidates.map((c) => c.record)].some((r) => `${r.name} ${r.phone ?? ''} ${r.gstin ?? ''} ${r.pin_code ?? ''}`.toLowerCase().includes(wanted)))
      const first = items.filter((i) => i.kind !== 'related'), related = items.filter((i) => i.kind === 'related'), long = every.length > 5
      const listed = related.length > 5, cards = [...(view === 'related' ? [] : first), ...(view === 'first' || listed ? [] : related)]
      return <>
        {every.length ? <>
          {Number(waiting)>0&&<p className="ws-count">Orders awaiting a customer match · {money(waiting,'INR')}</p>}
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
    }}</Loaded>}
  </div>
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
    <p>{items.length === 1 ? 'This pair looks' : `These ${items.length} pairs look`} alike, but their GSTINs belong to different businesses, so NexTrace never joins them. Compare the evidence without changing either account.</p>
    <table className="ws-table"><thead><tr><th scope="col">Company</th><th scope="col">Looks like</th><th scope="col">In common</th></tr></thead>
      <tbody>{(every ? items : items.slice(0, 5)).map((i) => <tr key={pairKey(i)}><td><Link to={`/customers/${i.current?.company_id}`}>{i.record.name}</Link><small>{i.record.gstin}</small></td>
        <td><Link to={`/customers/${i.candidates[0].company_id}`}>{i.candidates[0].record.name}</Link><small>{i.candidates[0].record.gstin}</small><Link to={'/review?tab=1&a='+i.record.id+'&b='+i.candidates[0].record.id}>Compare</Link></td><td>{common(i)}</td></tr>)}</tbody></table>
    {items.length > 5 && !every && <button className="ws-button quiet" onClick={() => setEvery(true)}>Show all {items.length}</button>}</section>
}

function Card({item,done}:{item:ReviewItem;done:Done}) {
  const [pick,setPick]=useState(0)
  const other=item.candidates[pick]
  return <article className="ws-panel">
    <h2>{item.kind==='wrong_join'?'Is '+item.record.name+' in the wrong account?':item.question}</h2>
    {item.kind==='wrong_join'&&<p>Currently in {item.current?.company}. A different record here has a conflicting GSTIN. Check the individual record before moving it.</p>}
    {item.candidates.length>1&&<label>Compare with <select className="ws-field" value={pick} onChange={e=>setPick(Number(e.target.value))}>
      {item.candidates.map((c,i)=><option key={c.company_id} value={i}>{c.company}</option>)}</select></label>}
    <Pair a={item.record.id} b={other.record.id} done={done}/>
  </article>
}

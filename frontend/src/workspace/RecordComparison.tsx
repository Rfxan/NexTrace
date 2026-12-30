import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Check, EqualNot, ShieldAlert, Minus, Waves } from 'lucide-react'
import { fields, compare, saveDecision, type Action, type DecisionResult, type Comparison, type Evidence, type Example, type Key, type Row } from '../api/recordReview'
import { useApi } from '../hooks/useApi'
import { useWorkspace } from '../hooks/useWorkspace'
import { money } from '../lib/accountFormat'
import { SavedChanges } from './ScoreChanges'
import { Loaded } from './parts'

const labels = {...fields,city:'City',industry:'Industry'}
type Field = keyof typeof labels
const keys = Object.keys(labels) as Field[]
const pct = (n:number) => Number((n*100).toFixed(2))+'%'
const fmt = (n:string) => money(n,'INR').replace(/\.00$/,'')
const keyOf = (k:Field) => k==='email'?'mailbox':k
const messages:Record<string,string> = {
  same_pan:'Same PAN',typo:'Possible typo',conflict:'Blocked',close:'Similar',initials:'Initials',related:'Related',sister:'Sister firms',
}
function signal(k:Field,a:string|null,b:string|null,e:Evidence){
  if(!a||!b)return 'Missing'
  if(k==='gstin' && messages[e.reasons.gstin_match])return messages[e.reasons.gstin_match]
  if(k==='name' && messages[e.reasons.name_match])return messages[e.reasons.name_match]
  if(a.trim().toLowerCase()===b.trim().toLowerCase())return 'Exact'
  if(k==='phone'&&e.reasons.components.phone)return 'Same digits'
  return e.reasons.components[keyOf(k)]?'Similar':'Different'
}

export function SideBySide({rows,e}:{rows:(Row|Example)[]; e:Evidence}) {
  const {reasons:r,trace:t}=e
  const [a,b]=rows
  const parts=Object.values(r.components).filter(Boolean)
  const status=r.gstin_conflict?'Join blocked':e.status==='accepted'?'Matching signals':e.status==='rejected'?'Weak match':'Needs review'
  function value(row:Row|Example,k:Field){return k in row ? (row as Row)[k] : null}
  function line(k:Field){
    const left=value(a,k), right=value(b,k)
    const text=signal(k,left,right,e)
    const Icon=text==='Blocked'?ShieldAlert:text==='Missing'?Minus:text==='Different'?EqualNot:text==='Exact'?Check:Waves
    return <div key={k} className="jm-line">
      <div><small>{labels[k]}</small>{left||'Not supplied'}</div>
      <span className={r.components[keyOf(k)]?'jm-agree':text==='Blocked'?'jm-block':''}><Icon size={15}/>{text}</span>
      <div><small>{labels[k]}</small>{right||'Not supplied'}</div>
    </div>
  }
  const visible=keys.filter(k=>k!=='name'&&k!=='city'&&k!=='industry'&&(value(a,k)||value(b,k)))
  const extra=keys.filter(k=>k!=='name'&&!visible.includes(k)&&k in a)
  function heading(row:Row|Example,id:string){
    return <div><small>Record {id}{'id' in row?' · #'+row.id:''}</small>
      <strong>{row.name||'Name missing'}</strong>
      {'source' in row&&<><small>{row.source}</small>{row.company_id&&<Link to={'/customers/'+row.company_id}>{row.company}</Link>}</>}
    </div>
  }
  return <>
    <div className="jm-line jm-head">
      {heading(a,'A')}
      <div><strong>{pct(e.score)}</strong><small>Match confidence</small></div>
      {heading(b,'B')}
    </div>
    <div className="jm-reason"><b>{status}</b> · {r.rule}</div>
    {visible.map(line)}
    {!!extra.length&&<details><summary>More fields ({extra.length})</summary>
      <p>City and industry describe the current account. They carry no matching weight.</p>{extra.map(line)}</details>}
    <details className="jm-why"><summary>Why these records match</summary>
      <p>Each signal reduces the doubt left by the previous one. Confidence describes this comparison, not measured accuracy.</p>
      {keys.slice(0,7).map(k=>{
        const id=keyOf(k), weight=r.components[id]
        const norm=e.normalized.map(n=>n[id]||'—')
        const rule=k==='name'?r.name_match+(r.common_name?' · common name, half weight':''):k==='gstin'?r.gstin_match.replaceAll('_',' '):
          k==='domain'&&r.components.mailbox?'Email already counted':k==='domain'?'Public mail providers excluded':
          k==='address'?'Unit numbers must agree':k==='pin'?'Location clue only':'Compared after normalisation'
        return <div key={k} className="jm-weight"><span><b>{labels[k]}</b> · {signal(k,value(a,k),value(b,k),e)} · {rule}
          <small>{norm[0]} ↔ {norm[1]}</small></span><b>{pct(weight)}</b></div>
      })}
      <div className="jm-math">1 − ({parts.map(n=>'(1 − '+n+')').join(' × ')||'1'}) → {pct(t.base)} after the 99% cap
        <br/>{pct(t.base)} × {t.multiplier} · {t.floor?'minimum':'maximum'} {pct(t.limit)}
        {t.conflict_cap!==null&&' · GSTIN cap '+pct(t.conflict_cap)} → <strong>{pct(e.score)}</strong>
      </div>
      <p><b>What would change it?</b> {r.gstin_conflict?'Nothing else counts until the GSTINs are checked at the source.':(()=>{
        const open=(['gstin','phone','email','address'] as Key[]).filter(k=>!r.components[keyOf(k)]).map(k=>labels[k])
        return (open.length?'A match on '+open.join(', ')+' would raise it. ':'')+'A confirmed different GSTIN would block the join.'})()}</p>
      <p>Rules decide first. Accepted matches have a confidence floor. Other decisions have a ceiling. A shared address alone cannot prove identity.</p>
    </details>
  </>
}

export type Done=(message:string,result?:DecisionResult)=>void

export function DecisionReceipt({result}:{result:DecisionResult}){
  return <section className="ws-panel jm-receipt" aria-label="Saved decision">
    {result.companies.map(c=><div key={c.id}>
      <Link className="ws-plain" to={'/customers/'+c.id}>{c.name}</Link>
      <div>{c.before ? c.before.orders+' orders, '+fmt(c.before.value_paise) : 'New profile'} &rarr; {c.orders} orders, {fmt(c.value_paise)}</div>
    </div>)}
    <details><summary>View product and lead changes</summary>
      <SavedChanges result={result.recommendations} leads={result.leads}/>
    </details>
  </section>
}
export function Pair({a,b,done}:{a:number;b:number;done:Done}){
  const {refresh,refreshVersion}=useWorkspace()
  const load=useMemo(()=>(signal:AbortSignal)=>compare(a,b,signal),[a,b])
  const state=useApi('pair:'+a+':'+b+':'+refreshVersion,load)
  return <Loaded state={state} retry={refresh}>{v=><Decision key={v.token} v={v} done={done}/>}</Loaded>
}

const actions:Record<Action,string>={join:'Join records',move:'Move it to the other account',separate:'Keep separate',split:'Separate into own profile'}
function Decision({v,done}:{v:Comparison;done:Done}){
  const {canChange}=useWorkspace()
  const [pending,confirm]=useState<Action>()
  const [reason,setReason]=useState('')
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [a,b]=v.records
  const eligible=v.actions.includes('join')||v.actions.includes('move')
  const subject=v.subject.orders+' completed '+(v.subject.orders===1?'order':'orders')+' · '+fmt(v.subject.paise)
  async function act(action:Action){
    setBusy(true);setError('')
    try{
      const result=await saveDecision(v,action,reason.trim()||actions[action])
      const message=action==='move'?'Moved from '+a.company+' to '+result.company+(b.gstin?', GSTIN '+b.gstin:''):
        action==='separate'?'Kept separate':action==='split'?'Opened a separate profile for '+result.company:'Joined to '+result.company
      done(message+'.',result)
    }catch(err){setError(err instanceof Error?err.message:'Could not save.');setBusy(false)}
  }
  return <>
    <SideBySide rows={v.records} e={v}/>
    <details><summary>Source orders and saved matching evidence</summary>
      <small>The score above is a fresh comparison. These are completed INR invoices for this supplier.</small>
      {v.records.map((r,i)=>{
        const sales=i?v.peer_sales:v.subject
        return <p key={r.id}><b>{i?'B':'A'} / {r.source}</b> &middot; {sales.orders} invoices &middot; {fmt(sales.paise)}
          <small>{r.explanation || 'No saved link explanation.'}</small></p>
      })}
    </details>
    {v.paired&&<p>Recorded pair · {v.paired==='accepted'?'Matched':v.paired==='rejected'?'Kept separate':'Awaiting review'}</p>}
    {v.block&&<p className="jm-alert">{v.block}</p>}
    {eligible&&<section className="jm-preview">
      <small>Projected profile · {v.moving?'Move record A only':'Join into B'}</small>
      <h3>{b.company}</h3>
      <div className="jm-numbers"><span>{v.combined.records} source records</span><span>{v.target.orders} → {v.combined.orders} invoices</span>
        <strong>{fmt(v.target.paise)} → {fmt(v.combined.paise)}</strong></div>
      <small>Completed INR orders for this supplier. Each stored invoice counts once.</small>
      <details><summary>Retained details by source</summary>
        {keys.slice(0,7).map(k=>{
          const entries=v.retained.filter(row=>row[k])
          if(!entries.length)return null
          const added=entries.every(row=>v.incoming.includes(row.id))
          const conflict=new Set(entries.map(row=>row[k])).size>1
          return <div key={k} className="jm-data"><b>{labels[k]}{added?' · Added':''}{conflict?' · Check differences':''}</b>
            {entries.map(row=><small key={row.id}>{row[k]} · {row.source} #{row.id}</small>)}</div>
        })}
      </details>
    </section>}
    {v.actions.includes('split')&&<p>Separate A into a new profile with {subject}. The other records stay here.</p>}
    {v.moving&&eligible&&<p>Moving A transfers {subject} from {a.company}. Its other records stay there.</p>}
    {v.actions.includes('separate')&&<small>Keep separate leaves B unchanged. {a.company?'A stays in its current profile.':'A can receive its own profile.'}</small>}
    {!canChange?<p>Read-only workspace</p>:v.actions.length>0&&<>
      {pending?<section className="jm-confirm" aria-label="Confirm decision">
        <h3>{actions[pending]}?</h3>
        <p>{a.name || 'Record A'} {pending==='split'?'will have a new profile.':pending==='separate'?'will stay separate from '+b.company+'.':'will be linked to '+b.company+'.'}
          {pending!=='separate'&&' Record A carries '+subject+'.'}
          {(pending==='move'||pending==='split')&&' Existing invoices move with the record. No new sale is created.'}</p>
        <div className="ws-buttons">
          <button className="ws-button quiet" disabled={busy} onClick={()=>confirm(undefined)}>Cancel</button>
          <button className="ws-button" disabled={busy} onClick={()=>void act(pending)}>Confirm decision</button>
        </div>
      </section>:<>
      <input className="ws-field" aria-label="Decision reason" placeholder="Optional reason for the history" maxLength={300} value={reason} onChange={event=>setReason(event.target.value)}/>
      <div className="ws-buttons">
        {v.same&&<button className="ws-button" onClick={()=>done('Kept together. No records changed.')} disabled={busy}>Keep together</button>}
        {v.actions.map(action=><button key={action} disabled={busy||!!reason.trim()&&reason.trim().length<3}
          className={'ws-button'+(action==='separate'||action==='split'?' quiet':'')} onClick={()=>confirm(action)}>
          {actions[action]} <ArrowRight size={15}/></button>)}
      </div>
      {reason.trim()&&reason.trim().length<3&&<small>Use at least three characters.</small>}
      </>}
    </>}
    {error&&<p role="alert">{error}</p>}
  </>
}

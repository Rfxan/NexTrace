import { Fragment, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeftRight, ChevronDown, Link2, RotateCcw, Unlink2 } from 'lucide-react'
import { fields, historyPage, lookup, simulate, type Example, type Key, type Row } from '../api/recordReview'
import { useApi } from '../hooks/useApi'
import { useWorkspace } from '../hooks/useWorkspace'
import { Pair, SideBySide, type Done } from './RecordComparison'
import { Loaded } from './parts'

function Pages({offset,size,more,move}:{offset:number;size:number;more:boolean;move:(n:number)=>void}){
  if(!offset&&!more)return null
  return <div className="jm-pages"><button disabled={!offset} onClick={()=>move(offset-size)}>Previous</button>
    <span>Page {1+offset/size}</span><button disabled={!more} onClick={()=>move(offset+size)}>Next</button></div>
}

function Finder({title,exclude,joined=false,pick}:{title:string;exclude?:number;joined?:boolean;pick?:(r:Row)=>void}){
  const [query,setQuery]=useState('')
  const [offset,move]=useState(0)
  const {refreshVersion,refresh}=useWorkspace()
  const load=useMemo(()=>()=>lookup(query,joined,offset),[query,joined,offset])
  const state=useApi(JSON.stringify([query,joined,offset,refreshVersion]),load)
  return <div><label>{title}<input className="ws-field" type="search" placeholder="Name, GSTIN, phone, email or PIN" value={query} maxLength={200}
    onChange={e=>{setQuery(e.target.value);move(0)}}/></label>
    <Loaded state={state} retry={refresh}>{data=><>
      <div className="jm-results" role="group" aria-label={title+" results"}>
        {!data.items.length&&<p>No matching records</p>}
        {data.items.map(r=>{
          const content=<><strong>{r.name||'Unnamed record'}</strong><small>#{r.id} · {r.source} · {r.company||'Unassigned'}</small>
            {joined&&<small>{r.explanation}</small>}</>
          return pick?<button disabled={exclude===r.id} key={r.id} onClick={()=>pick(r)}>{content}</button>:
            <Link key={r.id} to={'/customers/'+r.company_id+'?show=records'}>{content}</Link>
        })}
      </div>
      <Pages offset={offset} move={move} size={20} more={data.more}/>
    </>}</Loaded>
  </div>
}

export function Manual({done,initial}:{done:Done;initial?:[number,number]}){
  const [pair,setPair]=useState<(Row|null)[]>([null,null])
  const [seed,setSeed]=useState(initial)
  const ids=seed||pair.map(r=>r?.id)
  function clear(){setPair([null,null]);setSeed(undefined)}
  return <section className="ws-panel">
    <div className="jm-bar"><h2>Compare two sources</h2>
      <button onClick={clear}>Start over</button>
      {ids[0]&&ids[1]&&<button onClick={()=>seed?setSeed([seed[1],seed[0]]):setPair([...pair].reverse())}><ArrowLeftRight size={16}/> Swap sides</button>}
    </div>
    {!seed&&<div className="jm-two">{pair.map((r,i)=>r?
      <button key={i} className="jm-pick" onClick={()=>setPair(pair.map((x,j)=>i===j?null:x))}>
        <strong>{r.name}</strong> · {r.source} #{r.id} · Change</button>:
      <Finder key={i} title={i?'B · Destination record':'A · Record to check'} exclude={ids[1-i]}
        pick={row=>setPair(pair.map((x,j)=>j===i?row:x))}/>)}</div>}
    {ids[0]&&ids[1]&&<Pair a={ids[0]} b={ids[1]} done={text=>{clear();done(text)}}/>}
  </section>
}

export function Joined(){
  return <section className="ws-panel"><h2>Joined records</h2>
    <p>Open a customer to see its sources, compare records or separate an incorrect link.</p>
    <Finder title="Find a linked record" joined/></section>
}

export function History(){
  const [offset,move]=useState(0)
  const {refreshVersion,refresh}=useWorkspace()
  const [filter,setFilter]=useState('')
  const load=useMemo(()=>(signal:AbortSignal)=>historyPage(offset,filter,signal),[offset,filter])
  const state=useApi('history:'+filter+':'+offset+':'+refreshVersion,load)
  const actions: Record<string, [string, typeof Link2]> = {
    join: ['Joined', Link2], split: ['Split', Unlink2], accepted: ['Matched', Link2],
    rejected: ['Kept apart', Unlink2], separate: ['Kept separate', Unlink2],
    move: ['Moved', ArrowLeftRight],
    canonical_company: ['Reassigned', ArrowLeftRight],
  }
  const day = (at:string) => new Date(at).toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric'})
  return <section className="ws-panel jm-history"><h2>Decision history</h2>
    <div className="jm-history-filters" role="group" aria-label="Filter by decision">
      {['', ...Object.keys(actions)].map(key=>
        <button type="button" key={key} aria-pressed={filter===key}
          onClick={()=>{setFilter(key); move(0)}}>
          {key ? actions[key][0] : 'All'}
        </button>
      )}
    </div>
    <Loaded state={state} retry={refresh}>{data=><>
      {!data.items.length&&<p role="status">{filter ? 'No decisions in this category yet.' : 'No decisions recorded.'}</p>}
      {data.items.map((item,i)=>{
        const [label, Icon] = actions[item.action] ?? [item.action, ArrowLeftRight]
        const names = [...new Set(item.records.map(r=>r.name?.trim() || 'Record #'+r.id))]
        const date = new Date(item.at)
        return <Fragment key={[offset,item.original,item.at,i].join('-')}>
          {(!i || day(data.items[i-1].at)!==day(item.at)) && <h3>{day(item.at)}</h3>}
          <details>
            <summary>
              <span className="jm-outcome" data-manual={item.manual}><Icon size={16} aria-hidden/>{label}</span>
              <span className="jm-parties">{names.map(name=><span key={name}>{name}</span>)}</span>
              <small>{item.manual?'Manual':'Automatic'}</small>
              <ChevronDown size={17} aria-hidden/>
            </summary>
            <div className="jm-entry">
              <small>{date.toLocaleTimeString('en-IN')} {item.result ? ' \u00b7 Saved profile #'+item.result : ''}</small>
              {item.reason&&<p>{item.reason}</p>}
              {item.rule&&item.rule!==item.reason&&<small>{item.rule}</small>}
              <div className="jm-sources">
                {item.records.map(r=><div key={r.id}>
                  <small>{r.source} #{r.id}</small>
                  <strong>{r.name}</strong>
                  {r.company_id&&<small>Now in <Link to={'/customers/'+r.company_id}>{r.company}</Link></small>}
                </div>)}
              </div>
            </div>
          </details>
        </Fragment>
      })}
      <Pages offset={offset} move={move} size={30} more={data.more}/>
    </>}</Loaded>
  </section>
}

const first:Example={name:'Lakshmi Automation',phone:'9999911000',email:'sales@lakshmi.example',domain:'',address:'3 Park Road',gstin:'',pin:'560001'}
const other={...first,name:'Laxmi Automation Pvt Ltd',phone:'+91 99999 11000'}
const scenarios=[
  {title:'Spelling variation', rows:[first,other]},
  {title:'GSTIN conflict', rows:[{...first,gstin:'29ABCDE1234F1ZW'},{...other,gstin:'29ZYXWV4321K1ZE'}]},
  {title:'Shared office', rows:[first,{...other,name:'Sunray Foods',phone:'9999922000',email:'info@sunray.example'}]},
]
export function Playground(){
  const [n,setN]=useState(0)
  const [rows,setRows]=useState(scenarios[0].rows)
  const load=useMemo(()=>()=>simulate(rows),[rows])
  const state=useApi(JSON.stringify(rows),load)
  function reset(index:number){setN(index);setRows(scenarios[index].rows)}
  return <section className="ws-panel"><div className="jm-bar"><h2>Try matching · Sample only</h2>
    <button onClick={()=>reset(n)}><RotateCcw size={16}/> Reset</button></div>
    <p>Edit either example to run the same matching rules. Nothing is saved.</p>
    <div className="ws-filters">{scenarios.map((scenario,i)=><button key={i} aria-pressed={n===i} onClick={()=>reset(i)}>{scenario.title}</button>)}</div>
    <div className="jm-two">{rows.map((r,i)=><fieldset key={i}><legend>Record {i?'B':'A'}</legend>
      {(Object.keys(fields) as Key[]).map(k=><label key={k}>{fields[k]}<input className="ws-field" maxLength={160} value={r[k]}
        onChange={e=>setRows(rows.map((x,j)=>i===j?{...x,[k]:e.target.value}:x))}/></label>)}
    </fieldset>)}</div>
    <Loaded state={state} retry={()=>reset(n)}>{e=><SideBySide rows={rows} e={e}/>}</Loaded>
  </section>
}

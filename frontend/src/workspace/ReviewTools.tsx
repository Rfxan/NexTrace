import { Fragment, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeftRight, ChevronDown, Filter, Link2, RotateCcw, Unlink2 } from 'lucide-react'
import { fields, joinedGroups, historyPage, lookup, simulate, type Example, type JoinedCountFilter, type Key, type Row } from '../api/recordReview'
import { useApi } from '../hooks/useApi'
import { useWorkspace } from '../hooks/useWorkspace'
import { Pair, SideBySide, type Done } from './RecordComparison'
import { Loaded } from './parts'

function Pages({offset,size,more,move}:{offset:number;size:number;more:boolean;move:(n:number)=>void}){
  if(!offset&&!more)return null
  return <div className="jm-pages"><button disabled={!offset} onClick={()=>move(offset-size)}>Previous</button>
    <span>Page {1+offset/size}</span><button disabled={!more} onClick={()=>move(offset+size)}>Next</button></div>
}

function Finder({title,exclude,pick}:{title:string;exclude?:number;pick:(r:Row)=>void}){
  const [query,setQuery]=useState('')
  const [offset,move]=useState(0)
  const {refreshVersion,refresh}=useWorkspace()
  const load=useMemo(()=>()=>lookup(query,false,offset),[query,offset])
  const state=useApi(JSON.stringify([query,offset,refreshVersion]),load)
  return <div><label>{title}<input className="ws-field" type="search" placeholder="Name, GSTIN, phone, email or PIN" value={query} maxLength={200}
    onChange={e=>{setQuery(e.target.value);move(0)}}/></label>
    <Loaded state={state} retry={refresh}>{data=><>
      <div className="jm-results" role="group" aria-label={title+" results"}>
        {!data.items.length&&<p>No matching records</p>}
        {data.items.map(r=>{
          const content=<><strong>{r.name||'Unnamed record'}</strong><small>#{r.id} · {r.source} · {r.company||'Unassigned'}</small>
            </>
          return <button disabled={exclude===r.id} key={r.id} onClick={()=>pick(r)}>{content}</button>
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
    {ids[0]&&ids[1]&&<Pair a={ids[0]} b={ids[1]} done={(text,result)=>{clear();done(text,result)}}/>}
  </section>
}

export function Joined(){
  const [query,setQuery]=useState('')
  const [countFilter,setCountFilter]=useState<JoinedCountFilter>('all')
  const [offset,move]=useState(0)
  const {refreshVersion,refresh}=useWorkspace()
  const load=useMemo(()=>()=>joinedGroups(query,countFilter,offset),[query,countFilter,offset])
  const state=useApi(JSON.stringify(['joined-groups',query,countFilter,offset,refreshVersion]),load)
  const filters:[JoinedCountFilter,string,keyof NonNullable<typeof state.data>['counts']][]=[
    ['all','All joined','all'],
    ['2','2 records','two'],
    ['3plus','3+ records','three_plus'],
    ['review','Needs review','review'],
  ]
  return <section className="ws-panel jm-joined">
    <div className="jm-bar">
      <h2>Joined records</h2>
      <small>Grouped by customer so each business appears once.</small>
    </div>
    <label className="jm-search-label">Find a joined customer or identifier
      <input className="ws-field" type="search" placeholder="Company name, GSTIN, phone, email, domain or PIN" value={query} maxLength={200}
        onChange={e=>{setQuery(e.target.value);move(0)}}/>
    </label>
    <div className="jm-history-filters" role="group" aria-label="Filter joined customers">
      {filters.map(([key,label,countKey])=>(
        <button type="button" key={key} aria-pressed={countFilter===key} onClick={()=>{setCountFilter(key);move(0)}}>
          {label}{state.data && <span className="jm-count-chip">{state.data.counts[countKey]}</span>}
        </button>
      ))}
    </div>
    <Loaded state={state} retry={refresh}>{data=><>
      {!data.items.length ? <p role="status" className="ws-muted">No joined customers match these filters.</p> : (
        <div className="jm-groups">
          {data.items.map(g=>(
            <article key={g.company_id} className="jm-group-card">
              <div className="jm-group-head">
                <div>
                  <h3><Link to={'/customers/'+g.company_id+'?show=records'}>{g.company}</Link></h3>
                  <small>{[g.city, g.industry].filter(Boolean).join(' · ') || 'Location unavailable'}</small>
                </div>
                <div className="jm-group-meta">
                  <span className={`jm-outcome${g.needs_review?' is-review':''}`}>{g.verification_status}</span>
                  <span className="jm-count-pill">{g.record_count} records · {g.source_count} {g.source_count===1?'source':'sources'}</span>
                </div>
              </div>
              <div className="jm-group-actions">
                <Link className="ws-button quiet small" to={'/customers/'+g.company_id+'?show=records'}>
                  View &amp; compare records
                </Link>
                {g.record_count===2 && (
                  <Link className="ws-plain" to={`/review?tab=1&a=${g.records[0].id}&b=${g.records[1].id}`}>
                    Compare pair directly
                  </Link>
                )}
              </div>
              <details className="jm-group-details">
                <summary>Show {g.record_count} source {g.record_count===1?'record':'records'}</summary>
                <div className="jm-sources">
                  {g.records.map(r=>(
                    <div key={r.id}>
                      <small>{r.source} · #{r.id}</small>
                      <strong>{r.name || 'Unnamed record'}</strong>
                      <small>{[r.gstin, r.phone, r.email, r.pin && 'PIN '+r.pin].filter(Boolean).join(' · ') || 'No identifier listed'}</small>
                    </div>
                  ))}
                </div>
              </details>
            </article>
          ))}
        </div>
      )}
      <Pages offset={offset} move={move} size={20} more={data.more}/>
    </>}</Loaded>
  </section>
}

export function History(){
  const [offset,move]=useState(0)
  const {refreshVersion,refresh}=useWorkspace()
  const [filter,setFilter]=useState('')
  const [moreOpen,setMoreOpen]=useState(false)
  const [showFilters,setShowFilters]=useState(false)
  const [q,setQ]=useState('')
  const [origin,setOrigin]=useState<''|'manual'|'automatic'>('')
  const [dateFrom,setDateFrom]=useState('')
  const [dateTo,setDateTo]=useState('')
  const load=useMemo(()=>(signal:AbortSignal)=>historyPage(offset,filter,signal,{q,origin,date_from:dateFrom,date_to:dateTo}),[offset,filter,q,origin,dateFrom,dateTo])
  const state=useApi(JSON.stringify(['history',filter,offset,q,origin,dateFrom,dateTo,refreshVersion]),load)
  const actions: Record<string, [string, typeof Link2]> = {
    join: ['Joined', Link2], split: ['Split', Unlink2], accepted: ['Matched', Link2],
    rejected: ['Kept apart', Unlink2], separate: ['Kept separate', Unlink2],
    move: ['Moved', ArrowLeftRight],
    canonical_company: ['Reassigned', ArrowLeftRight],
  }
  const primaryKeys = ['', 'join', 'split', 'separate']
  const moreKeys = ['accepted', 'move', 'canonical_company', 'rejected']
  const activeMore = moreKeys.includes(filter)
  const extraCount = [q.trim(), origin, dateFrom, dateTo].filter(Boolean).length
  const counts = state.data?.counts ?? {}
  const instant=(at:string)=>new Date(/(Z|[+-]\d\d:\d\d)$/.test(at)?at:at.replace(' ','T')+'Z')
  const day = (at:string) => instant(at).toLocaleDateString('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',year:'numeric'})

  function applyFilter(key:string){ setFilter(key); setMoreOpen(false); move(0) }
  function clearExtra(){ applyFilter(''); setQ(''); setOrigin(''); setDateFrom(''); setDateTo('') }
  return <section className="ws-panel jm-history">
    <div className="jm-bar">
      <h2>Decision history</h2>
      <button type="button" className="ws-button quiet small" aria-expanded={showFilters} onClick={()=>setShowFilters(v=>!v)}>
        <Filter size={14} aria-hidden/> Filters{extraCount ? ` (${extraCount})` : ''}
      </button>
    </div>
    <div className="jm-history-filters" role="group" aria-label="Filter by decision">
      {primaryKeys.map(key=>(
        <button type="button" key={key||'all'} aria-pressed={filter===key} onClick={()=>applyFilter(key)}>
          {key ? actions[key][0] : 'All'}
          {state.data && <span className="jm-count-chip">{counts[key||'all'] ?? 0}</span>}
        </button>
      ))}
      <div className="jm-more-wrap" onKeyDown={e=>{if(e.key==='Escape'){setMoreOpen(false);e.currentTarget.querySelector('button')?.focus()}}} onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setMoreOpen(false)}}>
        <button type="button" aria-expanded={moreOpen} aria-pressed={activeMore} onClick={()=>setMoreOpen(v=>!v)}>
          {activeMore ? actions[filter][0] : 'More'} <ChevronDown size={14} aria-hidden/>
          {activeMore && state.data && <span className="jm-count-chip">{counts[filter] ?? 0}</span>}
        </button>
        {moreOpen && (
          <div className="jm-more-menu" role="menu" aria-label="More decision types">
            {moreKeys.map(key=>(
              <button type="button" role="menuitem" key={key} aria-pressed={filter===key} onClick={()=>applyFilter(key)}>
                <span>{actions[key][0]}</span>
                <small>{counts[key] ?? 0}</small>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
    {showFilters && (
      <div className="jm-hist-filters">
        <label>Company or record<input className="ws-field" type="search" maxLength={200} placeholder="Name, source or GSTIN" value={q} onChange={e=>{setQ(e.target.value);move(0)}}/></label>
        <label>Decision type<select aria-label="Decision type" className="ws-field" value={origin} onChange={e=>{setOrigin(e.target.value as ''|'manual'|'automatic');move(0)}}>
          <option value="">All decisions</option>
          <option value="manual">Manual only</option>
          <option value="automatic">Automatic only</option>
        </select></label>
        <label>From date (IST)<input max={dateTo} className="ws-field" type="date" value={dateFrom} onChange={e=>{setDateFrom(e.target.value);move(0)}}/></label>
        <label>To date (IST)<input min={dateFrom} className="ws-field" type="date" value={dateTo} onChange={e=>{setDateTo(e.target.value);move(0)}}/></label>
        <button type="button" className="ws-button quiet small" onClick={clearExtra}>Clear filters</button>
      </div>
    )}
    <small className="jm-hist-note">Includes saved corrections and the latest decision for each pair.</small>
    <Loaded state={state} retry={refresh}>{data=><>
      {!data.items.length&&<p role="status" className="ws-muted">{filter||extraCount ? 'No decisions match these filters.' : 'No decisions recorded.'}</p>}
      {data.items.map((item,i)=>{
        const [label, Icon] = actions[item.action] ?? [item.action, ArrowLeftRight]
        const names = [...new Set(item.records.map(r=>r.name?.trim() || 'Record #'+r.id))]
        const date = instant(item.at)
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
              <small>{date.toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata'})+' IST'}{item.result ? ' · Resulting profile #'+item.result : ''}{item.reviewer ? ' · Reviewer: '+item.reviewer : ' · Reviewer not recorded'}</small>
              {item.reason&&<p>{item.reason}</p>}
              {item.rule&&item.rule!==item.reason&&<small>{item.rule}</small>}
              <small>Source details reflect current records. Earlier values may be unavailable.</small>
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

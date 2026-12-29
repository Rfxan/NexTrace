import './heat.css'
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Users, Target, IndianRupee, PackageSearch, Compass, Maximize, Minimize, PanelRight, Columns2 } from 'lucide-react'
import { apiRequest } from '../api/client'
import { territoryQuery, type TerritoryFilters } from '../api/territoryIntelligence'
import type { TerritoryMetadata } from '../api/territoryTypes'
import { useAccountIntelligence } from '../hooks/useAccountIntelligence'
import { ErrorState, LoadingState } from '../components/Feedback'
import { heatColour } from '../lib/heatColour'
import IndiaMap from '../components/geography/IndiaMap'
import { day, rupees } from '../workspace/format'

const modes = [
  ['leads','Lead opportunities',Target,'potential leads','Companies with product activity or a recorded opportunity and no completed purchase from this supplier.'],
  ['customers','Customer density',Users,'buyers','Distinct buyers with paid or fulfilled orders by delivery city.'],
  ['revenue','Sales revenue',IndianRupee,'sales','Completed INR sales by delivery city. Product filters count matching line items only.'],
  ['demand','Product demand',PackageSearch,'web actions','Website actions linked to catalogue products. Activity indicates interest only.'],
  ['gap','Untapped markets',Compass,'potential leads','Potential leads where web activity is recorded and leads outnumber buyers. India counts distinct leads in qualifying states.']
] as const
type Metric = typeof modes[number][0]
type Account = {id:string; name:string; status:string|null}
type Area = Record<Metric,number> & {
  id:string; name:string; level:string; state:string|null; lat:number|null; lon:number|null
  bought:[string,number][]; interested:[string,number][]; follow:Account[]; opportunities:Account[]
}
type Report = {areas:Area[]; seller:string|null; supplier_id:string|null}
type Props = {filters:TerritoryFilters; metadata:TerritoryMetadata; change:(values:Record<string,string|undefined>)=>void; refresh:number}
const format = (metric:Metric, value:number) => metric==='revenue'?rupees(value):value.toLocaleString('en-IN')
const stats = (a:Area) => a.customers+' buyers · '+a.leads+' potential leads · '+rupees(a.revenue)

export default function TerritoryHeat({filters,metadata,change,refresh}:Props) {
  const [metric,setMetric]=useState<Metric>('leads')
  const [days,setDays]=useState('0')
  const [open,setOpen]=useState(true)
  const [full,setFull]=useState(false)
  const [compare,setCompare]=useState(false)
  const [pair,setPair]=useState(['',''])
  const [grid,setGrid]=useState(false)
  useEffect(()=>{
    if(!full)return
    const escape=(e:KeyboardEvent)=>{if(e.key==='Escape')setFull(false)}
    window.addEventListener('keydown',escape)
    return ()=>window.removeEventListener('keydown',escape)
  },[full])
  const query=territoryQuery({...filters,state_id:null,city_id:null})
  const url='/territories/heat/'+days+'?'+query
  const load=useCallback((signal:AbortSignal)=>apiRequest<Report>(url,signal),[url])
  const result=useAccountIntelligence(url+':'+refresh,true,load)
  const data=result.data
  const areas=data?.areas??[]
  const sort=(a:Area,b:Area)=>b[metric]-a[metric]||a.name.localeCompare(b.name)
  const states=areas.filter(a=>a.level==='state').sort(sort)
  const cities=areas.filter(a=>a.level==='city').sort(sort)
  const selected=filters.city_id||filters.state_id||'IN'
  const current=areas.find(a=>a.id===selected)
  const state=filters.state_id||cities.find(c=>c.id===filters.city_id)?.state
  const local=cities.filter(c=>!state||c.state===state)
  const top=state?local:states
  const [,title,,unit,help]=modes.find(m=>m[0]===metric)!
  const pick=(a?:Area)=>{
    change({state_id:a?.level==='state'?a.id:a?.state||undefined,city_id:a?.level==='city'?a.id:undefined})
    setOpen(true)
    setGrid(false)
  }
  const marker=(a:Area,point:Area|undefined)=>point?.lat!=null&&point.lon!=null?
    [{id:a.id,name:a.name,latitude:point.lat,longitude:point.lon,value:a[metric],description:stats(a)+' · '+a.demand+' web actions'}]:[]
  const stateDots=states.flatMap(a=>marker(a,cities.find(c=>c.state===a.id&&c.lat!=null&&c.lon!=null)))
  const maximum=states[0]?.[metric]||1
  const first=states.find(a=>a.id===pair[0])??states[0]
  const chosen=[first,states.find(a=>a.id===pair[1]&&a!==first)??states.find(a=>a!==first)!]
  const list=(heading:string,rows:[string,number][],suffix:string)=><section><h4>{heading}</h4>{rows.length?rows.map(([name,count])=><div className="ht-line" key={name}><span>{name}</span><b>{count} {suffix}</b></div>):<small>No matching records</small>}</section>
  const accounts=(heading:string,rows:Account[])=><section><h4>{heading}</h4>{rows.length?rows.map(a=><Link className="ht-line" key={a.id} to={'/customers/'+a.id}>{a.name.replace('Fictional Demo ','')} <b>{a.status||'Review'} ↗</b></Link>):<small>None recorded</small>}</section>
  const visit=current?.level==='city'?current:state?local[0]:undefined
  return <div className={'ht'+(full?' ht-full':'')}>
    <div className="ht-modes">{modes.map(([key,name,Icon])=><button key={key} aria-pressed={metric===key} onClick={()=>setMetric(key)}>
      <Icon size={18}/>{name}<strong>{current?format(key,current[key]):'—'}</strong>
    </button>)}</div>
    <div className="ht-tools">
      <select aria-label="Heat map product" value={filters.product_id||''} onChange={e=>change({product_id:e.target.value||undefined})}>
        <option value="">All products</option>{metadata.products.filter(p=>!filters.category||p.category===filters.category).map(p=><option key={p.id} value={p.id}>{p.label}</option>)}
      </select>
      <select aria-label="Date range" value={days} onChange={e=>setDays(e.target.value)}>
        <option value="0">All dates</option>{[7,30,90,365].map(n=><option key={n} value={n}>Last {n} days</option>)}
      </select>
      <button aria-pressed={grid} onClick={()=>setGrid(!grid)}>{grid?'Show map':'State grid'}</button>
      <button aria-pressed={compare} onClick={()=>{setCompare(!compare);setPair([state||states[0]?.id||'',states.find(s=>s.id!==(state||states[0]?.id))?.id||''])}}><Columns2 size={16}/> Compare</button>
      <button aria-expanded={open} onClick={()=>setOpen(!open)}><PanelRight size={16}/> Insights</button>
      <button aria-label={full?'Exit full screen':'Full screen'} onClick={()=>setFull(!full)}>{full?<Minimize size={17}/>:<Maximize size={17}/>}</button>
    </div>
    {result.error?<ErrorState message={result.error.message} onRetry={result.retry}/>:!data?<LoadingState message="Reading regional sales…"/>:<>
    {compare&&<section className="ht-compare">{states.length<2?'Two states with records are needed.':<>
      <b>Compare states</b>{chosen.map((a,i)=><select aria-label={'Compare state '+(i+1)} key={i} value={a.id} onChange={e=>setPair(chosen.map((x,j)=>i===j?e.target.value:x.id))}>{states.map(s=><option disabled={s.id===chosen[1-i].id} key={s.id} value={s.id}>{s.name}</option>)}</select>)}
      {modes.map(([key,name])=><div key={key}><span>{name}</span>{chosen.map(a=><b key={a.id}>{format(key,a[key])}</b>)}</div>)}
    </>}</section>}
    <div className={open?'ht-layout':'ht-single'}>
      <div className="ht-map">
        <h3>{title} · {current?.name||'No matching area'}</h3><p>{help}</p>
        {grid?<div className="ht-grid">{states.map(a=><button key={a.id} title={stats(a)} style={{background:heatColour(a[metric],maximum),color:a[metric]/maximum>=.6?'white':'#231915'}} onClick={()=>pick(a)}>{a.name}<strong>{format(metric,a[metric])}</strong></button>)}</div>:
        <IndiaMap key={state||"india"} asset={metadata.map_asset} heat={{states:stateDots,label:unit,format:v=>format(metric,v)}} metricLabel={unit}
          regions={states.map(a=>({id:a.id,name:a.name,value:a[metric],metrics:{Buyers:a.customers,Leads:a.leads}}))}
          selected={filters.city_id||undefined} selectedState={state||undefined} markers={local.flatMap(a=>marker(a,a))}
          onStateSelect={id=>pick(states.find(a=>a.id===id))} onSelect={id=>pick(cities.find(a=>a.id===id))} onNationalView={()=>pick()}/>}
        {!metadata.map_asset.available&&<p>For local demo use, start NexTrace with the --local-map option to display the India outline.</p>}
        <p>State totals sit at each state’s highest-ranked mapped city. Zoom in or choose a state for city hotspots. Grey means zero recorded. Colours scale to the current view.</p>
        <small>{data.seller?.replace('Fictional Demo ','')||'No supplier selected'} · Through {day(metadata.as_of)} · Accounts count once per area. Website activity and leads use company locations.</small>
      </div>
      {open&&<aside aria-label="Regional insights">
        <h3>Regional insights</h3>
        {selected!=='IN'&&<button onClick={()=>pick()}>← All India</button>}
        {current?<><h4>{current.name}</h4><p>{stats(current)}</p>
        <div className="ht-actions"><Link to={'/visits'+(visit?'?city='+encodeURIComponent(visit.name):'')} title={visit?.name}>Plan visit{visit?' · '+visit.name:''}</Link>
        <button onClick={()=>change({view:'companies',supplier_id:data.supplier_id||undefined})}>Explore companies</button></div>
        <section><h4>{state?'Top cities':'Top states'} · {unit}</h4>{top.slice(0,5).map(a=><button key={a.id} className="ht-rank" onClick={()=>pick(a)}>
          {a.name}<b>{format(metric,a[metric])}</b><i style={{width:100*a[metric]/(top[0][metric]||1)+'%'}}/></button>)}</section>
        {accounts('Potential leads',current.opportunities)}
        {accounts('Customers to follow up',current.follow)}
        {list('Most purchased',current.bought,'orders')}
        {list('Product interest',current.interested,'actions')}
        </>:<p>No records for these filters.</p>}
      </aside>}
    </div></>}
  </div>
}

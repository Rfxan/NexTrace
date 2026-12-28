import { Building2, MapPin, ShoppingBag, Radar, ChevronRight, ArrowUpRight, Network } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { GeographicEntity } from '../../api/territoryTypes'
import type { GraphEdge, GraphNode } from '../../api/graphTypes'
import { recordTitle } from '../graph/recordTitle'
import { day } from '../../workspace/format'
import './places.css'

export function AccountPlaces({entities,edges,nodes,asOf,selected,select,inspect,missing,city,setCity}:{
  entities:GeographicEntity[]
  edges:GraphEdge[]
  nodes:GraphNode[]
  asOf:string
  selected:string
  select:(id:string)=>void
  inspect:(id:string)=>void
  missing:number
  city:string
  setCity:(id:string)=>void
}){
  const [links,setLinks]=useState(false)
  const cities=new Map(entities.flatMap(e=>e.places.map(p=>[p.id,p.name] as const)))
  const filter=cities.has(city)?city:''
  const rows=entities.filter(e=>!filter||e.places.some(p=>p.id===filter))
  const ids=new Set(rows.map(e=>e.graph_node_id))
  const connections=edges.filter(e=>ids.has(e.source)||ids.has(e.target))
  const index=new Map(nodes.map(n=>[n.id,n]))
  const title=(id:string)=>{
    const n=index.get(id)
    return n?recordTitle(n):'Record'
  }
  return <aside className="geographic-details ap" aria-label="Places and connections">
    <header><h3>Places on the map</h3><small>{day(asOf)} · {cities.size} {cities.size===1?'city':'cities'}</small></header>
    <label className="ap-picker"><MapPin size={16}/><select aria-label="Filter records by city" value={filter} onChange={e=>setCity(e.target.value)}>
      <option value="">All cities</option>{[...cities].sort((a,b)=>a[1].localeCompare(b[1])).map(([id,name])=><option key={id} value={id}>{name}</option>)}
    </select></label>
    <div className="ap-tabs"><button aria-pressed={!links} onClick={()=>setLinks(false)}>Records <b>{rows.length}</b></button>
      <button aria-pressed={links} onClick={()=>setLinks(true)}>Links <b>{connections.length}</b></button></div>
    <div className="ap-list">
      {!links?rows.map(e=>{
        const location=e.entity_kind==='locations'
        const order=e.entity_kind==='orders'
        const Icon=location?MapPin:order?ShoppingBag:e.entity_kind==='companies'?Building2:Radar
        const label=location?e.places[0].name:title(e.graph_node_id)
        const sub=location?e.places[0].state:[...new Set(e.places.map(p=>p.name))].join(', ')
        return <button className="ap-card" key={e.graph_node_id} aria-label={label} aria-pressed={selected===e.graph_node_id} onClick={()=>select(e.graph_node_id)}>
          <i data-kind={e.entity_kind}><Icon size={17}/></i>
          <span><strong>{label}</strong><small>{order?'Order · ':location?'Location · ':''}{sub}</small></span><ChevronRight size={16}/>
        </button>
      }):connections.map(e=><button className="ap-card" key={e.id} onClick={()=>inspect(e.id)}>
        <i><Network size={16}/></i><span><strong>{title(e.source)} → {title(e.target)}</strong>
        <small>{e.relationship_type.replaceAll('_',' ').toLowerCase()} · {e.relationship_nature}</small></span><ChevronRight size={16}/>
      </button>)}
      {!(links?connections.length:rows.length)&&<p>{links?'No links for this selection.':'No matching records have a map location.'}</p>}
    </div>
    <details><summary>How locations are chosen</summary>
      <p>City markers show approximate locations. Orders use the shipping address, or the billing address when shipping is missing. A signal may use the company’s city.</p>
      <p>{missing} {missing===1?'record has':'records have'} no map location across this account. Use the constellation to look for them.</p>
    </details>
    <Link to={'/territory?'+new URLSearchParams({as_of:asOf,view:'heat'})}>Open territory map <ArrowUpRight size={15}/></Link>
  </aside>
}

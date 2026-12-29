import { AccountPlaces } from './AccountPlaces'
import { lazy, Suspense, useCallback, useLayoutEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { getAccountGeography } from '../../api/territoryIntelligence'
import type { GraphResponse } from '../../api/graphTypes'
import { useTrajectoryIntelligence } from '../../hooks/useTrajectoryIntelligence'
import type { CancelRegistration } from '../../hooks/useTrajectoryIntelligence'
import { EvidenceButtons, Resource, StatusBadge } from '../account/Shared'
import { LoadingState } from '../Feedback'
import { timestamp } from '../../lib/accountFormat'
import type { MapConnection, MapMarker, MapRegion } from './IndiaMap'
const IndiaMap=lazy(()=>import('./IndiaMap'))

export default function AccountGeographicView({companyId,asOf,active,scope,graph,selectGraph,navigate,register,registerCancellation}:{
  companyId:string;asOf:string;active:boolean;scope:'graph'|'trajectory';graph?:Pick<GraphResponse,'nodes'|'edges'>;
  selectGraph?:(value:{kind:'node'|'edge';id:string})=>void;navigate:(section:string)=>void;register?:CancelRegistration;registerCancellation?:(cancel:(()=>void)|null)=>void
}) {
  const load=useCallback((signal:AbortSignal)=>getAccountGeography(companyId,asOf,scope,signal),[companyId,asOf,scope])
  const result=useTrajectoryIntelligence(`geographic:${scope}:${companyId}:${asOf}`,active,load,register)
  useLayoutEffect(()=>{registerCancellation?.(result.cancel);return()=>registerCancellation?.(null)},[registerCancellation,result.cancel])
  const [selected,setSelected]=useState('')
  const [city,setCity]=useState('')
  const [kind,setKind]=useState('all')
  const data=result.data
  const entities=useMemo(()=>data?.entities.filter(e=>scope!=='graph'||graph?.nodes.some(n=>n.id===e.graph_node_id))||[],[data,scope,graph])
  const observations=data?.observations.filter(o=>kind==='all'||o.kind===kind)||[]
  const markers:MapMarker[]=scope==='graph'?entities.flatMap(e=>e.places.flatMap(p=>p.latitude!=null&&p.longitude!=null?[{id:e.graph_node_id,name:p.name,cityId:p.id,description:e.label,stateId:p.state_id||undefined,latitude:p.latitude,longitude:p.longitude,value:1,tone:e.entity_kind==='companies'?'teal':'blue'}]:[])):
    observations.flatMap(o=>o.places.flatMap(p=>p.latitude!=null&&p.longitude!=null?[{id:o.id,name:p.name,description:o.title+' · '+timestamp(o.occurred_at)+' · '+o.attribution,stateId:p.state_id||undefined,latitude:p.latitude,longitude:p.longitude,value:1,tone:o.nature==='inferred'?'violet':o.status==='conflicting'?'amber':'teal'}]:[]))
  const stateGroups=new Map<string,{name:string;ids:Set<string>}>()
  for(const row of scope==='graph'?entities:observations)for(const p of row.places)if(p.state_id){
    if(!stateGroups.has(p.state_id))stateGroups.set(p.state_id,{name:p.state||'Unknown state',ids:new Set()})
    stateGroups.get(p.state_id)!.ids.add('graph_node_id' in row?row.graph_node_id:row.id)
  }
  const regions:MapRegion[]=[...stateGroups].map(([id,row])=>({id,name:row.name,value:row.ids.size,associated:true}))
  const byNode=new Map(entities.map(e=>[e.graph_node_id,e]))
  const visibleEdges=scope==='graph'?(graph?.edges||[]).filter(e=>byNode.has(e.source)&&byNode.has(e.target)):[]
  const connections:MapConnection[]=[]
  for(const e of visibleEdges)for(const a of byNode.get(e.source)!.places)for(const b of byNode.get(e.target)!.places){
    if(a.longitude==null||a.latitude==null||b.longitude==null||b.latitude==null||a.longitude===b.longitude&&a.latitude===b.latitude)continue
    if(connections.length>=400)break
    connections.push({id:e.id+':'+connections.length,source:[a.longitude,a.latitude],target:[b.longitude,b.latitude],nature:e.relationship_nature,label:e.relationship_type})
  }
  const select=(id:string)=>{setSelected(id);if(scope==='graph')selectGraph?.({kind:'node',id})}
  return <Resource result={result}>{loaded=><div className="geographic-workspace" data-testid={`${scope}-geographic-view`}>
    <div><Suspense fallback={<LoadingState message="Opening geographic view…"/>}><IndiaMap asset={loaded.map_asset} markers={markers} regions={regions} selected={selected} onSelect={select} city={city} onCity={scope==='graph'?id=>{setCity(id);setSelected('')}:undefined} metricLabel={scope==='graph'?'linked records':'attributable observations'} connections={connections} onConnectionSelect={id=>selectGraph?.({kind:'edge',id:id.slice(0,id.lastIndexOf(':'))})}/></Suspense>
      <p className="geographic-caption">{scope==='graph'?'Choose a city or a record to see its details. Lines show business connections, not travel routes.':'Orders use shipping or billing locations. Signals may use the company’s city.'}</p>
    </div>
    {scope==='graph'?<AccountPlaces city={city} setCity={id=>{setCity(id);setSelected('')}} entities={entities} edges={visibleEdges} nodes={graph?.nodes||[]} asOf={asOf} selected={selected} select={select} inspect={id=>selectGraph?.({kind:'edge',id})} missing={loaded.unavailable_entity_count}/>:<aside className="geographic-details"><h3>Activity by location</h3><p>Showing records with a known location as of {timestamp(asOf)}.</p><Link to={'/territory?'+new URLSearchParams({as_of:asOf})}>Open Territory Atlas ↗</Link>
      {scope==='trajectory'&&<label>Observation type<select aria-label="Geographic observation type" value={kind} onChange={e=>setKind(e.target.value)}><option value="all">All geographic observations</option>{[...new Set(loaded.observations.map(o=>o.kind))].map(k=><option key={k} value={k}>{k.replaceAll('_',' ')}</option>)}</select></label>}

        {observations.map(o=><article className="geographic-record" key={o.id}><button onClick={()=>setSelected(o.id)}><strong>{o.title}</strong></button><small>{timestamp(o.occurred_at)} · {o.kind.replaceAll('_',' ')}</small><div><StatusBadge value={o.nature}/><StatusBadge value={o.status}/></div><small>{[...new Set(o.places.map(p=>p.name))].join(', ')}</small><small>{o.attribution}</small><EvidenceButtons ids={o.evidence_ids}/><button onClick={()=>navigate(o.account_section)}>Open account {o.account_section} ↗</button></article>)}
        {!observations.length&&<p>No geographically attributable observations at this reference/filter. Unknown geography is not fabricated.</p>}
    </aside>}
  </div>}</Resource>
}

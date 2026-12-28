import './territory.css'
import './advanced.css'
import '../components/geography/geography.css'
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowUpRight, Building2, Compass, Flame, IndianRupee, MapPin, PackageCheck, Radio, Search, ShoppingBag, Sparkles, Users } from 'lucide-react'
import { getTerritoryMetadata, getTerritoryWorkspace } from '../api/territoryIntelligence'
import type { TerritoryFilters } from '../api/territoryIntelligence'
import type { TerritoryMetrics, TerritoryQuery } from '../api/territoryTypes'
import { useAccountIntelligence } from '../hooks/useAccountIntelligence'
import { useWorkspace } from '../hooks/useWorkspace'
import { ErrorState, LoadingState } from '../components/Feedback'
import { FilterBox } from '../components/FilterBox'
import { Views } from '../workspace/parts'
import { utcInput, awareUTC } from '../lib/trajectoryFormat'
import { label } from '../lib/format'
import { exactMoney } from '../lib/territoryFormat'
import { nextNeedHref } from '../lib/nextNeedNavigation'
import { INDIA_STATES } from '../lib/indiaStates'
import { heatColor, scaleHeat } from '../lib/geography'
import type { HeatScale, MapRegion, MapViewMode } from '../components/geography/IndiaMap'
const IndiaMap=lazy(()=>import('../components/geography/IndiaMap'))
type Layer='accounts'|'coverage'|'orders'|'revenue'|'leads'|'engagement'|'signals'|'other'
const kinds:Record<string,string>={all:'All companies',completed_customer:'Customers',recorded_order_only:'Incomplete orders only',stored_suggestion:'Suggested leads',other_supplier_customer:'Buys from other suppliers',unattributed_orders:'Seller not recorded',no_observed_relationship:'No orders yet'}
const layers=[
  {id:'accounts',label:'Companies',icon:Building2},
  {id:'coverage',label:'Your customers',icon:ShoppingBag},
  {id:'orders',label:'Orders',icon:PackageCheck},
  {id:'revenue',label:'Order value (₹)',icon:IndianRupee},
  {id:'leads',label:'Suggested leads',icon:Sparkles},
  {id:'engagement',label:'Website interest',icon:Compass},
  {id:'signals',label:'Public signals',icon:Radio},
  {id:'other',label:'Other / unknown',icon:Users},
] as const
const n=(value:number|undefined)=>value??0
function inrValue(m:TerritoryMetrics):number {
  const total=(m.purchase_totals||[]).find(p=>p.currency==='INR')
  if(!total)return 0
  try{return Number(BigInt(total.completed_value_paise))/100}catch{return 0}
}
function fmtInr(val:number):string {
  if(val>=1e7)return `₹${(val/1e7).toFixed(2)} Cr`
  if(val>=1e5)return `₹${(val/1e5).toFixed(1)} L`
  return `₹${Math.round(val).toLocaleString('en-IN')}`
}
const metric=(m:TerritoryMetrics,layer:Layer)=>{
  if(layer==='coverage')return n(m.completed_customers)
  if(layer==='orders')return n(m.completed_order_count)
  if(layer==='revenue')return inrValue(m)
  if(layer==='leads')return n(m.stored_suggestion_companies)
  if(layer==='engagement')return n(m.event_count)
  if(layer==='signals')return n(m.eligible_signal_count)
  if(layer==='other')return n(m.other_supplier_customers)+n(m.unattributed_order_companies)
  return n(m.company_count)
}
const formatMetric=(value:number,layer:Layer)=>layer==='revenue'?fmtInr(value):Math.round(value).toLocaleString('en-IN')
const metricLabels:Record<Layer,string>={
  accounts:'companies',
  coverage:'customers',
  orders:'completed orders',
  revenue:'order value',
  leads:'suggested leads',
  engagement:'website visits',
  signals:'public signals',
  other:'other / unattributed',
}
const views=[['','Map'],['states','States and cities'],['companies','Companies'],['products','Products']] as const

function ReferenceEditor({asOf,apply}:{asOf:string;apply:(value:string)=>void}) {
  const [value,setValue]=useState(()=>utcInput(asOf)),[error,setError]=useState('')
  return <form className="territory-reference" onSubmit={e=>{e.preventDefault();try{const next=awareUTC(value);if(Date.parse(next)<Date.parse('1990-01-01T00:00:00Z')||Date.parse(next)>Date.parse('2100-12-31T23:59:59Z'))throw new Error('Choose a reference between 1990 and 2100 UTC.');apply(next);setError('')}catch(reason){setError(reason instanceof Error?reason.message:'Invalid reference')}}}>
    <label>Show data as of (UTC)<input aria-label="Territory reference UTC" type="datetime-local" step="1" required value={value} min="1990-01-01T00:00" max="2100-12-31T23:59:59" onChange={e=>setValue(e.target.value)}/></label><button className="button secondary">Use this date</button>{error&&<span role="alert">{error}</span>}
  </form>
}

export default function TerritoryPage() {
  const [params,setParams]=useSearchParams();const raw=params.toString();const asOf=params.get('as_of')||undefined
  const {refreshVersion}=useWorkspace()
  const loadMetadata=useCallback((signal:AbortSignal)=>getTerritoryMetadata({as_of:asOf},signal),[asOf])
  const meta=useAccountIntelligence(`territory-options:${asOf}:${refreshVersion}`,true,loadMetadata)
  useEffect(()=>{if(!asOf&&meta.data)setParams(previous=>{const next=new URLSearchParams(previous);next.set('as_of',meta.data!.as_of);next.set('reference_mode',meta.data!.reference_mode);return next},{replace:true})},[asOf,meta.data,setParams])
  const filters=useMemo(()=>{
    const p=new URLSearchParams(raw);const f:TerritoryFilters={as_of:p.get('as_of')||undefined,page:Number(p.get('page')||1),page_size:10,group_by:'city'}
    for(const key of ['supplier_id','state_id','city_id','pin_code','country_id','industry','role','product_id','category','q'] as const){const v=p.get(key);if(v)f[key]=v}
    const relation=p.get('relationship');if(relation)f.relationship=relation as TerritoryQuery['relationship']
    return f
  },[raw])
  const change=(values:Record<string,string|undefined>)=>setParams(()=>{const next=new URLSearchParams(window.location.search);if(!('page' in values))next.delete('page');for(const[k,v]of Object.entries(values)){next.delete(k);if(v)next.set(k,v)}return next})
  const layer=(layers.some(x=>x.id===params.get('layer'))?params.get('layer'):'accounts') as Layer
  const view=params.get('view')||''
  const [viewMode,setViewMode]=useState<MapViewMode>('both')
  const [heatScale,setHeatScale]=useState<HeatScale>('sqrt')
  const [heatRadius,setHeatRadius]=useState(76)
  const load=useCallback((signal:AbortSignal)=>getTerritoryWorkspace(filters,signal),[filters])
  const result=useAccountIntelligence(`territory:${JSON.stringify(filters)}:${refreshVersion}`,!!asOf,load)
  const data=result.data,metadata=meta.data
  const selected=data?.regions.items.find(r=>r.region.id===filters.city_id)
  const stateRegions:MapRegion[]=INDIA_STATES.map(state=>{
    const row=data?.states.items.find(r=>r.region.id===state.id)
    const excluded=!!filters.state_id&&filters.state_id!==state.id
    return{id:state.id,name:state.name,value:data?metric(row?.metrics||{},layer):null,excluded,
      metrics:data?{'Companies':n(row?.metrics.company_count),'Customers':n(row?.metrics.completed_customers),'Orders':n(row?.metrics.completed_order_count),'Suggested leads':n(row?.metrics.stored_suggestion_companies),'Website actions':n(row?.metrics.event_count),'Public signals':n(row?.metrics.eligible_signal_count)}:undefined}
  })
  const selectState=(id:string)=>change({state_id:id,city_id:undefined})
  const [search,setSearch]=useState(()=>params.get('q')||'')
  const clear=()=>setParams(previous=>{const next=new URLSearchParams();for(const k of ['as_of','reference_mode','layer','view']){const v=previous.get(k);if(v)next.set(k,v)}return next})
  const filterSelect=(title:string,key:string,options:Array<{id:string;label:string}>,extra?:Record<string,string|undefined>)=><label>{title}<select aria-label={`Territory ${title.toLowerCase()}`} value={params.get(key)||''} onChange={e=>change({[key]:e.target.value,...extra})}><option value="">All {title.toLowerCase().replace(/y$/,"ie")}s</option>{options.map(o=><option key={o.id} value={o.id}>{o.label}</option>)}</select></label>
  return <div className="territory-workspace">
    <header className="territory-header"><div><h1>Territory map</h1><p>See where your customers and leads are.</p></div></header>
    {meta.error?<ErrorState message={meta.error.message} onRetry={meta.retry}/>:!metadata?<LoadingState message="Loading the map and filters…"/>:<>
      <Views label="What to show" views={views} value={view} onChange={id=>change({view:id||undefined})}/>
      <FilterBox clear={()=>{setSearch('');clear()}} active={[metadata.suppliers.find(s=>s.id===filters.supplier_id)?.label.replace('Fictional Demo ',''),INDIA_STATES.find(s=>s.id===filters.state_id)?.name,metadata.cities.find(c=>c.id===filters.city_id)?.name,filters.pin_code&&`PIN ${filters.pin_code}`,filters.industry,filters.category,metadata.products.find(p=>p.id===filters.product_id)?.label]}>
        <form className="territory-pin" key={filters.pin_code || 'empty'} onSubmit={event=>{
          event.preventDefault()
          const value = new FormData(event.currentTarget).get('pin_code')
          change({pin_code: value ? String(value) : undefined})
        }}>
          <label htmlFor="territory-pin">PIN code</label>
          <input id="territory-pin" name="pin_code" inputMode="numeric" maxLength={6} pattern="[1-9][0-9]{5}" title="Enter a six-digit Indian PIN starting with 1-9" placeholder="6 digits" defaultValue={filters.pin_code || ''}/>
          <button type="submit">Apply PIN</button>
          {filters.pin_code && <button type="button" onClick={()=>change({pin_code:undefined})}>Clear PIN</button>}
        </form>
        <div className="territory-filters">
          {filterSelect('Supplier','supplier_id',metadata.suppliers.map(s=>({id:s.id,label:s.label.replace('Fictional Demo ','')})))}
          {filterSelect('State','state_id',INDIA_STATES.map(s=>({id:s.id,label:s.name})),{city_id:undefined})}
          {filterSelect('City','city_id',metadata.cities.filter(c=>!filters.state_id||c.state_id===filters.state_id).map(c=>({id:c.id,label:c.name})))}
          {filterSelect('Industry','industry',metadata.industries.map(v=>({id:v,label:v})))}
          {filterSelect('Category','category',metadata.categories.map(v=>({id:v,label:v})),{product_id:undefined})}
          {filterSelect('Product','product_id',metadata.products.filter(p=>!filters.category||p.category===filters.category).map(p=>({id:p.id,label:p.label})))}
        </div>
        <ReferenceEditor key={asOf||metadata.as_of} asOf={asOf||metadata.as_of} apply={value=>change({as_of:value,reference_mode:'explicit'})}/>
      </FilterBox>
      {result.error?<><ErrorState message={result.error.message} onRetry={result.retry}/><button className="button secondary" onClick={clear}>Reset territory filters</button></>:result.loading?<LoadingState message="Reading regional accounts and stored commercial observations…"/>:data&&<>
        {view===''&&<section className="territory-atlas-panel">
          <div className="territory-layers" role="group" aria-label="Map intelligence layer">{layers.map(({id,label:heading,icon:Icon})=><button key={id} aria-pressed={layer===id} onClick={()=>change({layer:id,...(id==='coverage'&&!filters.supplier_id?{supplier_id:metadata.suppliers[0]?.id}:{})})}><Icon size={14}/>{heading}</button>)}</div>
          <div className="heat-toolbar" role="group" aria-label="Heat map display controls">
            <div className="heat-seg">
              <Flame size={14} aria-hidden />
              {([['both','Heat + dots'],['heatmap','Heat map'],['dots','Dots only']] as const).map(([m,lbl])=>(
                <button key={m} type="button" aria-pressed={viewMode===m} onClick={()=>setViewMode(m)}>{lbl}</button>
              ))}
            </div>
            {viewMode!=='dots'&&(
              <>
                <div className="heat-seg" title="Exact compares raw numbers; Balanced (√) makes mid-size cities easier to spot">
                  {([['linear','Exact'],['sqrt','Balanced (√)']] as const).map(([s,lbl])=>(
                    <button key={s} type="button" aria-pressed={heatScale===s} onClick={()=>setHeatScale(s)}>{lbl}</button>
                  ))}
                </div>
                <label className="heat-slider">
                  <span>Spread</span>
                  <input type="range" min={38} max={120} step={2} value={heatRadius} aria-label="Heat map radius" onChange={e=>setHeatRadius(Number(e.target.value))}/>
                </label>
              </>
            )}
            <span className="heat-coverage" title="Companies without a stored location are never given fake coordinates">
              <MapPin size={13} aria-hidden />
              {n(data.overview.metrics.mapped_company_count)} mapped
              {n(data.overview.metrics.unmapped_company_count)>0?` · ${n(data.overview.metrics.unmapped_company_count)} no location`:''}
            </span>
          </div>
          <div className="territory-atlas-grid"><div>
            <Suspense fallback={<LoadingState message="Opening geographic map…"/>}>
              <IndiaMap
                asset={metadata.map_asset}
                metricLabel={metricLabels[layer]}
                selected={filters.city_id||undefined}
                selectedState={filters.state_id||undefined}
                regions={stateRegions}
                onStateSelect={selectState}
                onNationalView={()=>change({state_id:undefined,city_id:undefined})}
                viewMode={viewMode}
                heatScale={heatScale}
                heatRadius={heatRadius}
                formatValue={v=>formatMetric(v,layer)}
                markers={data.regions.items.flatMap(r=>{
                  if(r.region.latitude==null||r.region.longitude==null)return[]
                  const val=metric(r.metrics,layer)
                  return[{
                    id:r.region.id,
                    name:r.region.name,
                    latitude:r.region.latitude,
                    longitude:r.region.longitude,
                    value:val,
                    description:`${n(r.metrics.company_count)} companies · ${n(r.metrics.completed_customers)} customers · ${n(r.metrics.event_count)} visits`,
                    detailLines:[
                      `${n(r.metrics.company_count)} companies · ${n(r.metrics.completed_customers)} customers`,
                      `${n(r.metrics.completed_order_count)} orders · ${fmtInr(inrValue(r.metrics))}`,
                      `${n(r.metrics.stored_suggestion_companies)} leads · ${n(r.metrics.event_count)} web visits · ${n(r.metrics.eligible_signal_count)} signals`,
                    ],
                    tone:layer==='signals'?'amber':layer==='engagement'?'violet':layer==='revenue'?'teal':layer==='coverage'?(n(r.metrics.completed_customers)>0?'teal':n(r.metrics.stored_suggestion_companies)>0?'violet':n(r.metrics.recorded_only_customers)>0?'amber':'blue'):'teal',
                  }]
                })}
                onSelect={id=>change({city_id:id})}
              />
            </Suspense>
            <p className="territory-map-note">{layer==='coverage'?'Heat & dots count customers with completed orders in each city.':layer==='orders'?'Heat & dots count completed orders by delivery place.':layer==='revenue'?'Heat & dots show exact INR value of completed orders by delivery place.':layer==='leads'?'Heat & dots count suggested leads in each city.':layer==='engagement'?'Heat & dots count website actions by companies in each city.':layer==='signals'?'Heat & dots count current public signals (old/disputed left out).':layer==='other'?'Heat & dots count companies buying from other or unknown sellers.':'Heat & dots count companies in each city. Companies with multiple addresses appear in each.'}</p>
          </div><aside className="territory-region-panel" aria-label="Regional analysis">
            <span className="eyebrow">By region</span><h3>{selected?.region.name||INDIA_STATES.find(s=>s.id===filters.state_id)?.name||'India · all regions'}</h3>
            <p>{selected?.region.state||'Click a city hotspot to inspect its breakdown.'}</p>
            {filters.city_id&&<button className="territory-clear" onClick={()=>change({city_id:undefined})}>← All cities in this selection</button>}
            <div className="territory-kpi-grid">{[
              ['Companies',data.overview.metrics.company_count],['Cities',data.overview.city_count],
              filters.supplier_id?['Customers',data.overview.metrics.completed_customers]:['Orders',data.overview.metrics.completed_order_count],['Signals',data.overview.metrics.eligible_signal_count],
            ].map(([heading,value])=><article className="territory-kpi" key={String(heading)}><span>{heading}</span><strong>{n(value as number|undefined).toLocaleString('en-IN')}</strong></article>)}</div>
            <div className="territory-revenue-box">
              <small>Completed orders (by delivery place)</small>
              <strong>{fmtInr(inrValue(data.overview.metrics))}</strong>
            </div>
            {(()=>{
              const ranked=data.regions.items.filter(r=>r.region.latitude!=null&&metric(r.metrics,layer)>0).map(r=>({r,v:metric(r.metrics,layer)})).sort((a,b)=>b.v-a.v)
              const maxV=ranked[0]?.v||1
              const sumV=ranked.reduce((s,x)=>s+x.v,0)||1
              if(!ranked.length)return null
              return <div className="heat-top-list" aria-label="Top hotspots">
                <h4>Top 5 hotspots · {metricLabels[layer]}</h4>
                {ranked.slice(0,5).map(({r,v},idx)=>{
                  const t=scaleHeat(v,maxV,heatScale)
                  const pct=((v/sumV)*100).toFixed(0)
                  return <button key={r.region.id} type="button" className={filters.city_id===r.region.id?'active':''} onClick={()=>change({city_id:r.region.id})}>
                    <div className="heat-top-row"><span><b>#{idx+1}</b> {r.region.name}</span><small>{formatMetric(v,layer)} · {pct}%</small></div>
                    <div className="heat-top-track"><i style={{width:`${Math.max(8,t*100)}%`,background:heatColor(t)}}/></div>
                  </button>
                })}
              </div>
            })()}
            {layer==='coverage'&&<div className="coverage-key"><span><i/>Customer</span><span><i/>Incomplete orders only</span><span><i/>Suggested lead</span><span><i/>Other</span></div>}
          </aside></div>
        </section>}
        {view==='states'&&<><section className="geo-state-panel" aria-label="State and union territory analysis"><h2>States & union territories</h2><p className="adv-count">Number of {metricLabels[layer]} in each. Click one to filter by it.</p>
          <div className="geo-state-cards">{stateRegions.filter(r=>!r.excluded&&(r.value||0)>0).sort((a,b)=>(b.value||0)-(a.value||0)).map(region=><button key={region.id} aria-pressed={filters.state_id===region.id} onClick={()=>selectState(region.id)} title={Object.entries(region.metrics||{}).map(([key,value])=>key+': '+value).join('\n')}><span>{region.name}</span><strong>{region.value}</strong><small>{metricLabels[layer]}</small></button>)}</div>
          <details><summary>All 36 states and union territories</summary><div className="geo-state-cards">{stateRegions.map(region=><button key={region.id} disabled={region.excluded} aria-pressed={filters.state_id===region.id} onClick={()=>selectState(region.id)}><span>{region.name}</span><strong>{region.excluded?'—':region.value??'Unavailable'}</strong><small>{region.excluded?'Excluded by geographic filter':region.value===0?'Zero recorded observations':metricLabels[layer]}</small></button>)}</div></details>
        </section>
        <section className="territory-city-directory"><h2>Cities</h2><div>{data.regions.items.map(r=><button key={r.region.id} aria-pressed={r.region.id===filters.city_id} onClick={()=>change({city_id:r.region.id})}><span>{r.region.name}</span><strong>{metric(r.metrics,layer)}</strong><small>{metricLabels[layer]}</small></button>)}</div></section></>}
        {view==='companies'&&<section className="territory-bottom-grid"><div className="territory-company-panel panel"><div className="territory-panel-heading"><div><h2>Companies in this area <small>{data.companies.total}</small></h2></div><select aria-label="Territory relationship" value={filters.relationship||'all'} onChange={e=>change({relationship:e.target.value})}>{['all','completed_customer','recorded_order_only','stored_suggestion','other_supplier_customer','unattributed_orders','no_observed_relationship'].map(v=><option key={v} value={v}>{kinds[v]}</option>)}</select></div>
          <form className="territory-search" onSubmit={e=>{e.preventDefault();change({q:search.trim()||undefined})}}><Search size={15}/><input aria-label="Search territory companies" placeholder="Search companies or industries…" value={search} onChange={e=>setSearch(e.target.value)}/><button>Search</button></form>
          {!data.companies.items.length?<p className="territory-empty">No accounts match these filters.{filters.pin_code && ' Locations without a recorded PIN are excluded.'} Missing observations do not establish absence of business activity.</p>:data.companies.items.map(c=><article className="territory-company" key={c.id}><div><Link to={c.account_href}>{c.legal_name}<ArrowUpRight size={13}/></Link><p>{c.industry||'Industry unknown'} · {[...new Set(c.locations.map(l=>l.city||'Unknown city'))].join(', ')||'Location unavailable'}</p><p>{kinds[c.relationship_states[0]]??label(c.relationship_states[0]||'no_observed_relationship')}</p></div><div><strong>{c.completed_order_count} {c.completed_order_count===1?'order':'orders'}</strong><Link to={nextNeedHref(c.id, data.overview.as_of, { supplier_id: filters.supplier_id || undefined, product_ids: filters.product_id ? [filters.product_id] : undefined, categories: filters.category ? [filters.category] : undefined })} title="Review this account's product context at the same reference; geographic filters are not applied to its history.">Product needs</Link></div></article>)}
          <div className="territory-pagination"><span>Page {data.companies.page} of {data.companies.total_pages||1} · {data.companies.total} accounts</span><div><button disabled={data.companies.page<=1} onClick={()=>change({page:String(data.companies.page-1)})}>Previous</button><button disabled={data.companies.page>=data.companies.total_pages} onClick={()=>change({page:String(data.companies.page+1)})}>Next</button></div></div>
        </div></section>}
        {view==='products'&&<section className="territory-bottom-grid"><div className="territory-product-panel panel"><h2>What sells here</h2>{data.products.items.map(p=><article key={p.id}><button onClick={()=>change({product_id:p.id})}>{p.name}</button><small>{p.category}</small><div><span>{p.completed_order_count} orders</span><span>{p.event_count} website visits</span><span>{exactMoney(p.purchase_totals)}</span></div></article>)}</div></section>}
        {view===''&&<details className="territory-semantics"><summary>About this map</summary><ul>{data.overview.interpretation.map(note=><li key={note}>{note}</li>)}</ul><p>{metadata.map_asset.terms} State and city filters use administrative identifiers and stored membership. {metadata.map_asset.state_polygons?'State polygons follow the local asset review manifest.':'ADM1 geometry is withheld pending boundary compatibility review; state summaries remain available.'}</p><a href="https://www.geoboundaries.org/api/current/gbOpen/IND/ADM1/" target="_blank" rel="noreferrer">Boundary source metadata ↗</a><button className="button secondary" onClick={result.retry}>Refresh territory</button></details>}
      </>}
    </>}
  </div>
}

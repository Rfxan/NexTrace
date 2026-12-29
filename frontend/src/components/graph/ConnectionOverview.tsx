import { recordTitle, orderItems } from './recordTitle'
import { useRef, useState, type CSSProperties } from 'react'
import { Building2, Users, MapPin, ShoppingBag, Box, Globe, Radar, BriefcaseBusiness, Files, ChevronDown, ChevronRight, PanelRight, Plus, Minus, Scan, CircleHelp, X } from 'lucide-react'
import type { GraphMetadata, GraphNode } from '../../api/graphTypes'
import type { GraphView } from '../../lib/graphMerge'
import type { GraphSelection } from './ConstellationCanvas'
import { edgeCaution, NATURE_VISUALS } from '../../lib/graphMapping'
import './overview.css'

const branches = [
  ['Contacts', Users, 'var(--ws-accent)', ['contacts']],
  ['Orders', ShoppingBag, 'var(--ws-accent)', ['orders']],
  ['Products', Box, 'var(--ws-accent)', ['products','product_categories']],
  ['Website', Globe, 'var(--ws-accent)', ['sessions','activity_events']],
  ['Signals', Radar, 'var(--ws-accent)', ['business_signals','project_requirements']],
  ['Companies', BriefcaseBusiness, 'var(--ws-accent)', ['companies']],
  ['Locations', MapPin, 'var(--ws-accent)', ['locations']],
  ['Profile', Files, 'var(--ws-accent)', ['company_records','company_capabilities']],
] as const

const home={x:0,y:0,zoom:1}
const tone=(color:string)=>({'--branch':color} as CSSProperties)
const clean=(label:string)=>label.replace(/^demo_city_marker\s*·\s*/i,'').replace(/^Fictional Demo /,'')
const guideKey='nx-connection-guide-v1'

export function ConnectionOverview({view,metadata,select,selection,explore,limited}:{
  view:GraphView
  metadata:GraphMetadata
  select:(selection:GraphSelection)=>void
  selection:GraphSelection
  explore:()=>void
  limited:boolean
}){
  const root=view.nodes.find(n=>n.id===view.root_node_id)!
  const [open,setOpen]=useState<string[]>([])
  const [directory,setDirectory]=useState(true)
  const [panel,setPanel]=useState(true)
  const [hover,setHover]=useState('')
  const [guide,setGuide]=useState(()=>localStorage.getItem(guideKey)!=='done')
  const [camera,setCamera]=useState(home)
  const [located,setLocated]=useState(selection?.id)
  if(selection?.id!==located){
    setLocated(selection?.id)
    if(selection)setCamera(home)
  }
  const pan=useRef<{x:number;y:number}|null>(null)
  const side=useRef<HTMLElement>(null)
  const groups=branches.map(([name,Icon,color,kinds])=>{
    const nodes=view.nodes.filter(n=>!n.is_root && kinds.some(k=>n.entity_kind===k))
    const ids=new Set(nodes.map(n=>n.id))
    const edges=view.edges.filter(e=>(e.source===root.id&&ids.has(e.target))||(e.target===root.id&&ids.has(e.source)))
    const types=[...new Set(edges.map(e=>e.relationship_nature))]
    return {name,Icon,color,nodes,nature:types.length===1?types[0]:null}
  }).filter(g=>g.nodes.length)
  const selected=groups.find(g=>selection?.kind==='node'&&g.nodes.some(n=>n.id===selection.id))
  const focus=selected?.name||hover||(open.length===1?open[0]:'')
  const points=groups.map((g,i)=>{
    const angle=2*Math.PI*i/groups.length-Math.PI/2+(groups.length===2?Math.PI/2:0)
    return {...g,x:50+35*Math.cos(angle),y:50+34*Math.sin(angle)}
  })
  const toggle=(name:string)=>{
    const closing=panel&&!selection&&open.includes(name)
    setHover("")
    select(null)
    setPanel(true)
    setOpen(closing?open.filter(n=>n!==name):[name,...open.filter(n=>n!==name)])
    requestAnimationFrame(()=>{
      const list=side.current
      if(!list)return
      list.scrollTop=0
      if(!closing&&list.getBoundingClientRect().top>window.innerHeight*.67)list.scrollIntoView({block:'nearest'})
    })
  }
  const zoom=(by:number)=>setCamera(c=>({...c,zoom:Math.min(2.5,Math.max(.65,c.zoom+by))}))
  const inspect=(node:GraphNode)=>{setHover("");setPanel(true);select({kind:'node',id:node.id})}
  const describe=(node:GraphNode)=>{
    const edges=view.edges.filter(e=>e.source===node.id||e.target===node.id)
    const edge=edges.find(e=>e.source===root.id||e.target===root.id)??edges[0]
    if(!edge)return 'View details'
    const name=metadata.relationship_types.find(t=>t.relationship_type===edge.relationship_type)?.label??edge.relationship_type.replaceAll('_',' ').toLowerCase()
    const other=view.nodes.find(n=>n.id===(edge.source===node.id?edge.target:edge.source))
    return (other?.is_root?'':clean(other?.label??'')+' · ')+name+' · '+NATURE_VISUALS[edge.relationship_nature].label+(edgeCaution(edge)?' · Check evidence':'')
  }
  const expanded=groups.length>0&&open.length===groups.length
  return <div className="co">
    <div className="nx-period"><div>
      <button aria-pressed={directory} onClick={()=>setDirectory(true)}>Grouped records</button>
      <button aria-pressed={!directory} onClick={()=>setDirectory(false)}>Connection map</button>
    </div></div>
    {directory ? <section className="nx-directory" aria-label="Grouped connections">
      <button className="nx-root" onClick={()=>inspect(root)}>{clean(root.label)}</button>
      <p>{view.nodes.length-1} linked records loaded{limited?' · Partial view':''}</p>
      {groups.map(({name,Icon,nodes})=><details key={name}>
        <summary><Icon size={18} aria-hidden/>{name}<b>{nodes.length}</b></summary>
        {nodes.map(node=><button key={node.id} aria-pressed={selection?.id===node.id} onClick={()=>inspect(node)}>
          <span>{recordTitle(node)}</span><small>{describe(node)}</small><ChevronRight size={16}/>
        </button>)}
      </details>)}
      <button className="co-more" onClick={explore}>Explore individual links <ChevronRight size={15}/></button>
    </section> : <>
    <div className="co-tools">
      <button onClick={()=>{select(null);setPanel(true);setOpen(expanded?[]:groups.map(g=>g.name))}} disabled={!groups.length}>{expanded?'Collapse all':'Expand all'}</button>
      <button aria-expanded={guide} onClick={()=>setGuide(!guide)}><CircleHelp size={15}/> Guide</button>
      <button aria-expanded={!!selection||panel} onClick={()=>{setPanel(!selection&&!panel);select(null)}}><PanelRight size={15}/> Insights</button>
    </div>
    {guide&&<div className="co-guide"><span><strong>Start at the centre.</strong> Choose a diamond to see its records. Select a record for evidence, or use Explore to trace individual links.</span>
      <button aria-label="Dismiss guide" onClick={()=>{setGuide(false);localStorage.setItem(guideKey,'done')}}><X size={16}/></button></div>}
    <div className={'co-layout'+(panel||selection?' with-side':'')}>
      <div className="co-map">
        <div className="co-window" data-testid="constellation-canvas" role="region" aria-label="Customer connection overview" tabIndex={0}
          onKeyDown={e=>{
            if(e.key==='+'||e.key==='=')zoom(.2)
            if(e.key==='-')zoom(-.2)
            if(e.key==='0')setCamera(home)
            if(e.key.startsWith('Arrow')){
              e.preventDefault()
              setCamera(c=>({...c,x:c.x+(e.key==='ArrowLeft'?30:e.key==='ArrowRight'?-30:0),y:c.y+(e.key==='ArrowUp'?30:e.key==='ArrowDown'?-30:0)}))
            }
          }}
          onPointerDown={e=>{
            if((e.target as Element).closest('button'))return
            pan.current={x:e.clientX-camera.x,y:e.clientY-camera.y}
            e.currentTarget.setPointerCapture(e.pointerId)
          }}
          onPointerMove={e=>{if(pan.current)setCamera({...camera,x:e.clientX-pan.current.x,y:e.clientY-pan.current.y})}}
          onLostPointerCapture={()=>{pan.current=null}}>
          <div className="co-web" style={{transform:'translate('+camera.x+'px,'+camera.y+'px) scale('+camera.zoom+')'}}>
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              {groups.length>2&&[.38,.68,1,1.29].map(r=>{
                const ring=points.map(p=>[50+(p.x-50)*r,50+(p.y-50)*r])
                const path=ring.map(([x,y],i)=>{
                  const [nx,ny]=ring[(i+1)%ring.length]
                  return 'Q'+(50+((x+nx)/2-50)*.83)+' '+(50+((y+ny)/2-50)*.83)+' '+nx+' '+ny
                }).join(' ')
                return <path key={r} d={'M'+ring[0].join(' ')+path+'Z'} fill="none" stroke="currentColor" opacity={r===1 ? .32 : .21} strokeDasharray={r>1?'4 5':undefined} vectorEffect="non-scaling-stroke"/>
              })}
              {points.map(p=><g key={p.name}>
                <line x1="50" y1="50" x2={p.x} y2={p.y} stroke={p.color} opacity=".09" strokeWidth="9" vectorEffect="non-scaling-stroke"/>
                {[.38,.68,1.29].map(r=><ellipse key={r} cx={50+(p.x-50)*r} cy={50+(p.y-50)*r} rx=".42" ry=".61" fill={p.color} opacity=".72"/>)}
              </g>)}
              {points.map(p=><line key={p.name} x1="50" y1="50" x2={p.x} y2={p.y} stroke={p.color} strokeWidth={focus===p.name?3:1.7} opacity={focus&&focus!==p.name ? .16:.78} strokeDasharray={p.nature?NATURE_VISUALS[p.nature].dash:undefined} vectorEffect="non-scaling-stroke"/>)}
            </svg>
            <button className="co-hub" onClick={()=>inspect(root)} title={root.label}>
              <span className="co-gem"><Building2 size={22}/></span>
              <strong>{clean(root.label)}</strong><small>{root.status?.replaceAll('_',' ')||'Company'}</small>
            </button>
            {points.map(({name,Icon,color,nodes,x,y})=>{
              const active=selection?selected?.name===name:open.includes(name)&&panel
              return <div key={name} className={'co-point'+(focus&&focus!==name?' quiet':'')} style={{...tone(color),left:x+'%',top:y+'%'}}
                onMouseEnter={()=>setHover(name)} onMouseLeave={()=>setHover('')} onFocus={()=>setHover(name)} onBlur={()=>setHover('')}>
                <button className={y>57&&active?"co-branch co-above":"co-branch"} aria-expanded={active} onClick={()=>toggle(name)}>
                  <span className="co-gem"><Icon size={18}/></span>
                  <span className="co-name">{name} <b>{nodes.length}</b></span>
                </button>
                {active&&<svg className="co-stems" aria-hidden="true" viewBox="-60 -60 120 120">
                  {nodes.slice(0,3).map((n,i)=><line key={n.id} x1="0" y1="0" x2={(i-(Math.min(3,nodes.length)-1)/2)*37} y2={y>57?55:-55} stroke="var(--branch)" opacity=".48"/>)}
                </svg>}
                {active&&nodes.slice(0,3).map((n,i)=>{
                  const dx=(i-(Math.min(3,nodes.length)-1)/2)*37
                  const dy=y>57?55:-55
                  return <button className="co-leaf" key={n.id} data-preview={recordTitle(n)} aria-label={'Inspect '+recordTitle(n)} onClick={()=>inspect(n)} style={{left:dx,top:dy}}><Icon size={13}/></button>
                })}
              </div>
            })}
          </div>
        </div>
        <div className="co-footer"><span>{view.nodes.length-1} linked records loaded{limited?' · Partial view':''}</span>
          <button aria-label="Zoom out overview" onClick={()=>zoom(-.2)}><Minus size={16}/></button>
          <button aria-label="Zoom in overview" onClick={()=>zoom(.2)}><Plus size={16}/></button>
          <button aria-label="Reset overview" onClick={()=>setCamera(home)}><Scan size={16}/></button>
        </div>
      </div>
      {panel&&!selection&&<aside ref={side} className="co-side" aria-label="Connection insights">
        <h3>Account insights</h3>
        <p>{open.length?'Select a record to see the connection and its evidence.':'Select a branch to see all its loaded records.'}</p>
        {[...groups].sort((a,b)=>(open.indexOf(a.name)+1||99)-(open.indexOf(b.name)+1||99)).map(({name,Icon,nodes,color})=>{
          const shown=open.includes(name)
          return <section key={name} style={tone(color)} onMouseEnter={()=>setHover(name)} onMouseLeave={()=>setHover('')}>
            <button className="co-row" aria-expanded={shown} onClick={()=>toggle(name)}><Icon size={16}/>{name}<b>{nodes.length}</b>{shown?<ChevronDown size={15}/>:<ChevronRight size={15}/>}</button>
            {!shown?<small>{recordTitle(nodes[0])}</small>:nodes.map(node=><button key={node.id} className="co-record" onClick={()=>inspect(node)}>
              <Icon size={15}/><span>{recordTitle(node)}{node.entity_kind==='orders'?<>
                {orderItems(view,node)&&<em>{orderItems(view,node)}</em>}
                <small>{node.label} · {node.status||'Status unknown'}</small>
              </>:<small>{describe(node)}</small>}</span>
            </button>)}
          </section>
        })}
        <button className="co-more" onClick={explore}>Explore individual links <ChevronRight size={15}/></button>
      </aside>}
    </div>
    </>}
  </div>
}

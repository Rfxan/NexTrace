import { useEffect, useRef, useState } from 'react'
import { ArrowRight, FileSpreadsheet, IndianRupee, ShoppingBag, Users, CheckCircle2 } from 'lucide-react'
import type { FileInputTrace, FileReceipt, ImportSales, FileKind } from '../api/workspace'
import { money } from '../lib/accountFormat'
import { FileLines } from './FileLines'
import './receipt.css'

type Kind = FileKind | 'orders'
const titles = {orders:'Orders', visits:'Website visits', records:'Public records', products:'Product catalogue'}
const rules = {
  orders: 'Lines with one invoice number form one order. A bad item blocks the entire invoice. When a price is missing, NexTrace uses the catalogue price.',
  visits: 'Actions with one visit ID form a visit. If an action fails validation, the whole visit is held back.',
  records: 'The company, type, title and source identify a record. An older or identical observation is skipped.',
  products: 'Products match by SKU, or by name when there is no SKU. Price changes apply to future orders only.',
}
const computed = {
  orders: 'Invoice totals, customer matches and changes to completed sales and industry ranks.',
  visits: 'Visits grouped by ID, company matches and changes in buying stage.',
  records: 'Company matches and changes in buying stage.',
  products: 'New catalogue entries and updates to existing products.',
}
const amount = (v:string) => money(v,'INR').replace(/\.00$/, '')
const count = (n:number, noun:string) => n+' '+noun+(n===1?'':'s')
const signed = (v:number) => (v>0?'+':'')+v.toLocaleString('en-IN')
const cash = (v:string) => (BigInt(v)>0n?'+':'')+amount(v)
const instant = (v:string) => new Date(v).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'})+' IST'
const rank = (n:number|null) => n===null?'Unranked':'#'+n
const field = (s:string) => ({gstin:'GSTIN',sku:'SKU',hsn_code:'HSN code',pin_code:'PIN code',visit_id:'Visit ID',ip:'IP address'} as Record<string,string>)[s] ?? s.replaceAll('_',' ').replace(/^./,l=>l.toUpperCase())

function Counts({input,kind}:{input:FileInputTrace;kind:Kind}) {
  const counts = [
    ['Rows read',input.read], [kind==='orders'?'Accepted items':kind==='visits'?'Accepted actions':'Accepted rows',input.accepted],
    ['Rejected',input.rejected],['Duplicates',input.duplicates],['Other skipped',input.skipped],
  ] as const
  return <dl className="ir-counts">{counts.map(([label,n])=>
    <div key={label}><dt>{label}</dt><dd>{n.toLocaleString('en-IN')}</dd></div>)}</dl>
}

function Mapping({input,kind}:{input:FileInputTrace;kind:Kind}) {
  const [index,setIndex] = useState(0)
  const row = input.preview[index] ?? input.preview[0]
  const ignored = input.columns.filter(c=>!c.fields.length).length
  const columns = input.columns.map((column,i)=>({...column,value:row?.values[i]}))
  const visible = columns.filter(c=>c.fields.length && c.value && c.value!=='Hidden')
  return <>
    <div className="ir-intro">
      <b><FileSpreadsheet size={17}/>File preview</b>
      {input.preview.length>1 && <select aria-label="Preview row" value={row.line}
        onChange={e=>setIndex(input.preview.findIndex(p=>p.line===Number(e.target.value)))}>
        {input.preview.map(p=><option key={p.line} value={p.line}>Row {p.line}</option>)}
      </select>}
    </div>
    <div role="region" aria-label="Source columns and field mapping">
      {visible.length>0 && <dl className="ir-fields">{visible.map((c,i)=>
        <div key={i}><dt>{c.source}{c.source.toLowerCase()!==field(c.fields[0]).toLowerCase()&&<> → {field(c.fields[0])}</>}</dt>
          <dd>{c.value}</dd></div>)}</dl>}
      <details className="ir-fold">
        <summary>All {input.columns.length} columns &amp; field mapping{ignored>0 && ' · '+ignored+' ignored'}</summary>
        <small>Header on row {input.header}. Private fields are hidden. Unmapped fields, including scores and ranks, are ignored.</small>
        <div className="ir-scroll" tabIndex={0} role="region" aria-label="Mapping table">
          <table><thead><tr><th>Source</th><th>NexTrace field</th><th>{row?'Row '+row.line:'Value'}</th></tr></thead>
          <tbody>{columns.map((c,i)=><tr key={i}><th scope="row">{c.source}</th>
            <td>{c.fields.map(field).join(' / ')||'Ignored'}</td><td>{c.value||'—'}</td></tr>)}</tbody></table>
        </div>
      </details>
    </div>
    <details className="ir-fold"><summary>How NexTrace reads this file</summary>
      <Counts input={input} kind={kind}/>
      {input.skipped>0&&<p>Other skipped rows can include report headings, totals, adjustments or non-sale entries.</p>}
      <p><strong>Calculated by NexTrace</strong> · {computed[kind]}</p>
      <p><strong>Fixed rule</strong> · {rules[kind]}</p>
    </details>
  </>
}

export function FilePreview({input,kind}:{input:FileInputTrace;kind:Kind}){
  return <div className="ir"><dl className="ir-kinds">
    <div><dt>Source data</dt><dd>The columns your file gives us. Any score or rank column is ignored.</dd></div>
    <div><dt>Calculated results</dt><dd>{computed[kind]}</dd></div>
    <div><dt>Business rules</dt><dd>Fixed points and limits we set. A file cannot change them.</dd></div></dl>
    <Mapping input={input} kind={kind}/></div>
}

function Sales({sales,cutoff}:{sales:ImportSales;cutoff:string}){
  const {before,after,delta}=sales.completed
  const totals=[
    {icon:IndianRupee,label:'Completed sales',from:amount(before.sales_paise),to:amount(after.sales_paise),value:cash(delta.sales_paise)},
    {icon:ShoppingBag,label:'Orders',from:before.orders,to:after.orders,value:signed(delta.orders)},
    {icon:Users,label:'Distinct buyers',from:before.buyers,to:after.buyers,value:signed(delta.buyers)},
  ]
  return <>
    <div className="ir-metrics" role="group" aria-label="Supplier sales comparison">
      {totals.map(({icon:Icon,label,from,to,value})=><div key={label}>
        <span><Icon size={16}/>{label}</span>
        <strong>{value}</strong>
        <small><span aria-label="Before">{from}</span><ArrowRight aria-label="to" size={14}/><span aria-label="After">{to}</span></small>
      </div>)}
    </div>
    <div className="ir-intro"><b>Industry ranking</b></div>
    {!sales.industries.length&&<p>No industry totals or ranks changed.</p>}
    {sales.industries.map(r=>{
      const shift=r.rank_change
      const change=shift===0?'Unchanged':shift===null?(r.before.rank?'Left top '+sales.top:r.after.rank?'Entered top '+sales.top:'Unranked'):shift>0?'Up '+shift:'Down '+Math.abs(shift)
      return <details className="ir-fold ir-rank" key={r.industry}>
        <summary><span>{r.industry}</span><strong>{rank(r.after.rank)}</strong>
          <span>{change}</span></summary>
        <dl className="ir-counts">{[['Rank',rank(r.before.rank),rank(r.after.rank)],
          ['Sales',amount(r.before.sales_paise),amount(r.after.sales_paise)],
          ['Sales change','',cash(r.delta.sales_paise)],['Orders',r.before.orders,r.after.orders],['Buyers',r.before.buyers,r.after.buyers]].map(([k,a,b])=>
          <div key={k}><dt>{k}</dt><dd>{a!==''&&<>{a} → </>}{b}</dd></div>)}</dl>
      </details>
    })}
    {[...new Set(sales.exclusions.map(e=>e.reason))].map(reason=><p key={reason}>Excluded from industry sales · {reason}</p>)}
    <details className="ir-fold"><summary>How sales and ranks are calculated</summary>
      <p>Sales include completed INR orders linked to this supplier’s customers. Both totals use the same cutoff of {instant(cutoff)}.</p>
      <p>We rank the top {sales.top} industries by eligible sales. Only supported industries count. A top-{sales.top} industry needs {sales.min_customers} distinct buyers to earn lead points.</p>
    </details>
  </>
}

export function AnalysisReceipt({receipt:r,name}:{receipt:FileReceipt;name:string}){
  const [raw,setRaw]=useState(false)
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    title.current?.focus({preventScroll:true})
    title.current?.scrollIntoView({block:'start'})
  }, [])
  const m=r.matches
  return <section className="ws-panel ir" aria-label="Import receipt">
    <div className="ir-title"><CheckCircle2 size={22}/><div><h2 tabIndex={-1} ref={title}>Import receipt</h2><small>{titles[r.kind]} · {name} · {instant(r.at)}</small></div></div>
    <div className="ir-tabs" role="group" aria-label="Receipt view">
      <button aria-pressed={!raw} onClick={()=>setRaw(false)}>Calculated results</button>
      <button aria-pressed={raw} onClick={()=>setRaw(true)}>Raw input</button>
    </div>
    {raw?<Mapping input={r.input} kind={r.kind}/>:<>
      <div className="ir-summary">
        {r.invoices!==undefined&&<span>{count(r.invoices,'distinct invoice')} · {count(r.input.accepted,'line item')}</span>}
        {r.visits&&<span>{count(r.visits.count,'visit')} · {count(r.visits.actions,'action')} · {count(r.visits.unknown,'unidentified visit')}</span>}
        {r.catalogue&&<span>{count(r.catalogue.added,'new product')} · {count(r.catalogue.updated,'updated product')}</span>}
        {!!r.input.rejected&&<strong>{r.input.rejected} rejected</strong>}
        {!!r.input.duplicates&&<strong>{count(r.input.duplicates,'duplicate')}</strong>}
        {!!r.input.skipped&&<strong>{r.input.skipped} skipped</strong>}
      </div>
      {!!r.unresolved_orders&&<p>{count(r.unresolved_orders,'invoice')} awaiting a match, excluded from sales.</p>}
      {r.sales?<Sales sales={r.sales} cutoff={r.cutoff}/>:r.kind==='orders'&&<p>No supplier available for comparison.</p>}
      <details className="ir-fold"><summary>Import breakdown{!r.catalogue&&' · '+count(r.affected_ids.length,'affected account')}</summary>
        <Counts input={r.input} kind={r.kind}/>
        {r.invoice_paise!==undefined&&<p>Invoice total · {amount(r.invoice_paise)}</p>}
        {m&&<p>Customers · {m.matched} matched · {m.new} new · {m.unresolved} unresolved</p>}
        {r.catalogue&&<p>Past order prices are unchanged.</p>}
      </details>
    </>}
    {(r.problem_count>0||r.warnings.length>0)&&<details className="ir-fold"><summary>Validation notes · {count(r.problem_count,'issue')}</summary><FileLines checked={{...r,problem_kinds:[]}}/></details>}
  </section>
}

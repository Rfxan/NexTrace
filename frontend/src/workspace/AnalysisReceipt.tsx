import { useEffect, useRef, useState } from 'react'
import { ArrowRight, FileSpreadsheet, Calculator, ListChecks, CheckCircle2 } from 'lucide-react'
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
const instant = (v:string) => new Date(v).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'})+' IST'
const rank = (n:number|null) => n===null?'Unranked':'#'+n
const field = (s:string) => ({gstin:'GSTIN',sku:'SKU',hsn_code:'HSN code',pin_code:'PIN code',visit_id:'Visit ID',ip:'IP address'} as Record<string,string>)[s] ?? s.replaceAll('_',' ').replace(/^./,l=>l.toUpperCase())

function Counts({input,kind}:{input:FileInputTrace;kind:Kind}) {
  const counts = [['Rows read',input.read], [kind==='orders'?'Accepted items':kind==='visits'?'Accepted actions':'Accepted rows',input.accepted],
    ['Rejected rows',input.rejected],['Duplicate rows',input.duplicates],['Other skipped',input.skipped]] as const
  return <><dl className="ir-counts">{counts.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v.toLocaleString('en-IN')}</dd></div>)}</dl>
    {input.skipped>0&&<p>Other skipped rows can include report headings below the column names, totals, adjustments or non-sale entries.</p>}</>
}

function Mapping({input,kind}:{input:FileInputTrace;kind:Kind}) {
  const ignored=input.columns.filter(c=>!c.fields.length)
  return <>
    <div className="ir-intro"><b><FileSpreadsheet size={17}/>Source columns</b><small>Header on row {input.header} · {input.preview.length===1?'1 non-empty row shown':'First '+input.preview.length+' non-empty rows'}</small></div>
    {input.preview.length>1&&<small className="ir-hint">Scroll across the table to see more rows.</small>}
    <div className="ir-scroll" tabIndex={0} role="region" aria-label="Source columns and field mapping">
      <table><thead><tr><th>File column</th><th>NexTrace field</th>{input.preview.map(p=><th key={p.line}>Row {p.line}</th>)}</tr></thead>
        <tbody>{input.columns.map((c,i)=><tr key={i}><th scope="row">{c.source}</th><td>{c.fields.map(field).join(' / ')||'Ignored'}</td>
          {input.preview.map(p=><td key={p.line}>{p.values[i]||'—'}</td>)}</tr>)}</tbody></table>
    </div>
    <p>Names of customers, contact details and identifiers are hidden in this preview. {ignored.length>0&&<strong>{ignored.length} unmapped {ignored.length===1?'column is':'columns are'} marked as ignored. </strong>}{!ignored.length&&'Unmapped columns are skipped. '}Uploaded scores, ranks and benchmarks never set NexTrace results.</p>
    <div className="ir-notes"><div><b><Calculator size={16}/>Calculated by NexTrace</b>{computed[kind]}</div>
      <div><b><ListChecks size={16}/>Fixed rule</b>{rules[kind]}</div></div>
  </>
}

export function FilePreview({input,kind}:{input:FileInputTrace;kind:Kind}){
  return <div className="ir"><Counts input={input} kind={kind}/><Mapping input={input} kind={kind}/></div>
}

function Sales({sales}:{sales:ImportSales}){
  const {before,after,delta}=sales.completed
  const totals=[
    ['Completed sales',amount(before.sales_paise),amount(after.sales_paise),cash(delta.sales_paise)],
    ['Orders',before.orders,after.orders,signed(delta.orders)],
    ['Distinct buyers',before.buyers,after.buyers,signed(delta.buyers)],
  ]
  return <>
    <div className="ir-intro"><b>Supplier sales</b><small>Completed INR orders linked to a customer</small></div>
    <div className="ir-scroll" tabIndex={0} role="region" aria-label="Supplier sales comparison"><table className="ir-sales">
      <thead><tr><th>Measure</th><th>Before</th><th>After</th><th>Change</th></tr></thead>
      <tbody>{totals.map(([label,a,b,c])=><tr key={label}><th scope="row">{label}</th><td data-label="Before">{a}</td><td data-label="After">{b}</td><td data-label="Change"><strong>{c}</strong></td></tr>)}</tbody>
    </table></div>
    <div className="ir-intro"><b>Industry ranking</b><small>Top {sales.top} by eligible sales</small></div>
    {sales.industries.length===0?<p>No industry totals or ranks changed.</p>:sales.industries.map(r=>{
      const shift=r.rank_change
      const change=shift===0?'No rank change':shift===null?(r.before.rank?'Left top '+sales.top:r.after.rank?'Entered top '+sales.top:'Outside top '+sales.top):shift>0?'Up '+shift:'Down '+Math.abs(shift)
      return <article className="ir-industry" key={r.industry}><div><b>{r.industry}</b><span>{rank(r.before.rank)} <ArrowRight size={14}/> {rank(r.after.rank)} · {change}</span></div>
        <p>{amount(r.before.sales_paise)} → {amount(r.after.sales_paise)} <strong className="ir-delta">({cash(r.delta.sales_paise)})</strong> · {r.before.orders} → {r.after.orders} orders · {r.before.buyers} → {r.after.buyers} buyers</p>
      </article>
    })}
    <p><strong>Fixed rule.</strong> The top {sales.top} industries are sorted by completed INR sales to customers with a verified industry. Only a top-{sales.top} industry with at least {sales.min_customers} distinct buyers earns lead points. A sale can increase revenue without changing the rank.</p>
    {[...new Set(sales.exclusions.map(e=>e.reason))].map(reason=><p key={reason}>Excluded from industry sales · {reason}</p>)}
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
    <Counts input={r.input} kind={r.kind}/>
    {raw?<Mapping input={r.input} kind={r.kind}/>:<>
      {r.invoices!==undefined&&<p><strong>{r.invoices} distinct {r.invoices===1?'invoice':'invoices'} added · {amount(r.invoice_paise!)}</strong>
        {!!r.unresolved_orders&&<> · {count(r.unresolved_orders,'invoice')} awaiting a customer match, excluded from completed sales.</>}</p>}
      {m&&<p>Customer records · {m.matched} matched · {m.new} new · {m.unresolved} unresolved</p>}
      {r.visits&&<p>{count(r.visits.count,'visit')} · {count(r.visits.actions,'action')} · {count(r.visits.unknown,'unidentified visit')}</p>}
      {r.catalogue?<p>{count(r.catalogue.added,'new product')} · {count(r.catalogue.updated,'updated product')}. Past order prices are unchanged.</p>:<p>{r.affected_ids.length} affected {r.affected_ids.length===1?'account':'accounts'} · Details below</p>}
      {r.sales?<><Sales sales={r.sales}/><small>Both snapshots use records available through {instant(r.cutoff)}.</small></>:r.kind==='orders'&&<p>Sales comparison unavailable because no supplier was identified.</p>}
    </>}
    {(r.problem_count>0||r.warnings.length>0)&&<details><summary>Validation notes · {count(r.problem_count,'issue')}</summary><FileLines checked={{...r,problem_kinds:[]}}/></details>}
  </section>
}

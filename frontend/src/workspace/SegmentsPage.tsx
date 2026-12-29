import { useMemo, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ChevronRight, Download, Search, X } from 'lucide-react'
import { loadVisits, type Visits } from '../api/workspace'
import { useApi } from '../hooks/useApi'
import { useWorkspace } from '../hooks/useWorkspace'
import { ago, rupees, useTitle } from './format'
import { Empty, Loaded, Tag, Views } from './parts'
import { saveList } from './files'
import { TerritoryHeading } from './TerritoryHeading'

type Company = Visits['items'][number]
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
type By = 'city' | 'industry' | 'category'
const kinds: { id: By; name: string; one: string; all: string; of: (c: Company) => string[] }[] = [
  { id: 'city', name: 'City', one: 'City', all: 'All cities', of: (c) => c.cities },
  { id: 'industry', name: 'Industry', one: 'Industry', all: 'All industries', of: (c) => c.industry ? [c.industry] : [] },
  { id: 'category', name: 'Product type', one: 'Product type', all: 'All product types', of: (c) => c.categories },
]
const sales = (rows: Company[]) => rows.reduce((sum, r) => sum + Number(r.value_paise), 0)
const days = (rows: Company[]) => Math.min(...rows.map((r) => r.days_since_order ?? Infinity))
const groupOrders = { value: 'Highest sales', recent: 'Most recent order', leads: 'Most leads' }
const companyOrders = { value: 'Highest sales', recent: 'Most recent order', quiet: 'Longest since an order', first: 'Who to visit first' }

export default function SegmentsPage() {
  useTitle('Territory & Segments')
  const [params, setParams] = useSearchParams()
  const { refreshVersion, refresh } = useWorkspace()
  const query = params.toString()
  const filters = useMemo(() => { const next = new URLSearchParams(query); next.delete('sort'); next.delete('by'); next.delete('show'); return next.toString() }, [query])
  const load = useMemo(() => loadVisits(filters), [filters])
  const state = useApi(`segments:${filters}:${refreshVersion}`, load)
  const set = (part: Record<string, string>) => setParams((old) => {
    const next = new URLSearchParams(old)
    for (const [name, value] of Object.entries(part)) if (value) next.set(name, value); else next.delete(name)
    return next
  })
  const kind = kinds.find((k) => k.id === params.get('by')) ?? kinds.find((k) => params.get(k.id)) ?? kinds[0]
  const chosen = params.get(kind.id), pin = params.get('pin')
  const title = chosen ?? (pin ? `PIN ${pin}` : null)
  return <>
    <TerritoryHeading />
    <Loaded state={state} retry={refresh}>{({ items, options }) => <>
      <Tools params={params} options={options} set={set} clear={() => setParams({})} />
      {title ? <Group key={query} title={title} items={items} params={params} set={set}
        back={<button className="ws-plain sg-back" onClick={() => set({ [kind.id]: '', pin: '', sort: '', show: '', by: kind.id })}><ArrowLeft size={16} aria-hidden /> {kind.all}</button>} />
        : <Groups items={items} kind={kind} sort={params.get('sort') ?? ''} set={set} />}
    </>}</Loaded>
  </>
}

function Tools({ params, options, set, clear }: { params: URLSearchParams; options: Visits['options']; set: (part: Record<string, string>) => void; clear: () => void }) {
  const [text, setText] = useState('')
  const [problem, setProblem] = useState('')
  const extra = [['industry', 'Industry', 'industries'], ['category', 'Product type', 'categories'], ['district', 'District', 'districts'], ['stage', 'Buying stage', 'stages']] as const
  const used = [...params].filter(([name]) => !['by', 'sort', 'show'].includes(name))
  function find() {
    const typed = text.trim(), city = options.cities.find((c) => c.toLowerCase() === typed.toLowerCase())
    if (/^[1-9]\d{1,5}$/.test(typed)) set({ pin: typed, city: '', sort: '', show: '' })
    else if (city) set({ city, pin: '', by: 'city', sort: '', show: '' })
    else { setProblem(typed ? `No city called “${typed}” is on record. Try a PIN code.` : 'Type a city or a PIN code.'); return }
    setText(''); setProblem('')
  }
  return <section className="sg-tools" aria-label="Find a group">
    <form onSubmit={(event) => { event.preventDefault(); find() }}><Search size={17} aria-hidden />
      <input aria-label="City or PIN code" list="sg-cities" placeholder="City or PIN code, such as Pune or 560" value={text} onChange={(event) => setText(event.target.value)} />
      <datalist id="sg-cities">{options.cities.map((c) => <option key={c} value={c} />)}</datalist><button>Find</button></form>
    <details><summary>More filters</summary><div>{extra.map(([name, label, list]) => <label key={name}>{label}
      <select value={params.get(name) ?? ''} onChange={(event) => set({ [name]: event.target.value })}><option value="">Any</option>{options[list].map((v) => <option key={v}>{v}</option>)}</select></label>)}</div></details>
    {used.length > 0 && <div className="sg-chips">{used.map(([name, value]) => <button key={name} aria-label={`Remove ${value}`} onClick={() => set({ [name]: '' })}>{name === 'pin' ? `PIN ${value}` : value}<X size={14} aria-hidden /></button>)}
      <button className="ws-plain" onClick={clear}>Clear all</button></div>}
    {problem && <p role="alert">{problem}</p>}
  </section>
}

function Numbers({ items }: { items: Company[] }) {
  const customers = items.filter((c) => c.order_count).length, leads = items.filter((c) => c.lead_score).length
  return <dl className="sg-numbers">{[['Companies', items.length], ['Customers', customers], ['Leads', leads], ['Past sales', rupees(String(sales(items)))]].map(([name, value]) =>
    <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
}

function Order({ value, options, set }: { value: string; options: Record<string, string>; set: (part: Record<string, string>) => void }) {
  return <label className="sg-order">Order by <select value={value} onChange={(event) => set({ sort: event.target.value === 'value' ? '' : event.target.value })}>
    {Object.entries(options).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
}

function Groups({ items, kind, sort, set }: { items: Company[]; kind: (typeof kinds)[number]; sort: string; set: (part: Record<string, string>) => void }) {
  const order = sort in groupOrders ? sort : 'value'
  const groups: Record<string, Company[]> = {}
  for (const c of items) for (const name of kind.of(c)) (groups[name] ??= []).push(c)
  const rows = Object.entries(groups).map(([name, all]) => ({ name, all, sales: sales(all), days: days(all),
    customers: all.filter((c) => c.order_count).length, leads: all.filter((c) => c.lead_score).length, now: all.filter((c) => c.action).length }))
    .sort((a, b) => (order === 'recent' ? a.days - b.days || 0 : order === 'leads' ? b.leads - a.leads : 0) || b.sales - a.sales || a.name.localeCompare(b.name))
  const most = Math.max(...rows.map((r) => r.sales), 1), widest = Math.max(...rows.map((r) => r.all.length), 1)
  const missing = items.filter((c) => !kind.of(c).length).length
  return <>
    <Numbers items={items} />
    <div className="sg-bar"><div className="sg-by" role="group" aria-label="Group by">{kinds.map((k) => <button key={k.id} aria-pressed={k === kind} onClick={() => set({ by: k.id, sort })}>{k.name}</button>)}</div>
      <Order value={order} options={groupOrders} set={set} /></div>
    {!rows.length ? <Empty title="No companies match">Clear a filter to see more.</Empty> : <div className="sg-table groups">
      <div className="sg-row head" aria-hidden><span /><span>{kind.one}</span><span>Companies <small><i className="c" /> Customers <i className="l" /> Leads <i /> Others</small></span><span>Past sales</span><span>Contact now</span><span /></div>
      <ol>{rows.map((r, i) => <li key={r.name}><button className="sg-row" onClick={() => set({ by: kind.id, [kind.id]: r.name, sort: '', show: '' })}
        aria-label={`${r.name}: ${count(r.all.length, 'company', 'companies')}, ${count(r.customers, 'customer', 'customers')}, ${count(r.leads, 'lead', 'leads')}, ${rupees(String(r.sales))} past sales, ${r.now} to contact now`}>
        <span className="sg-rank">{i + 1}</span><strong>{r.name}</strong>
        <span className="sg-mix"><span style={{ width: 78 * r.all.length / widest + '%' }}>{r.customers > 0 && <i className="c" style={{ flexGrow: r.customers }}>{r.customers}</i>}{r.leads > 0 && <i className="l" style={{ flexGrow: r.leads }}>{r.leads}</i>}
          {r.all.length > r.customers + r.leads && <i style={{ flexGrow: r.all.length - r.customers - r.leads }}>{r.all.length - r.customers - r.leads}</i>}</span></span>
        <span className="sg-sales"><b>{rupees(String(r.sales))}</b><span><i style={{ width: 100 * r.sales / most + '%' }} /></span></span>
        <span className="sg-now">{r.now ? <b>{r.now}</b> : 'None'}</span><ChevronRight size={17} aria-hidden /></button></li>)}</ol></div>}
    <p className="ws-muted sg-note">{kind.id === 'industry' ? '' : `A company ${kind.id === 'city' ? 'with offices in two cities' : 'interested in two product types'} is counted in both. `}{missing > 0 && `${count(missing, 'company has', 'companies have')} no ${kind.name.toLowerCase()} on record.`}</p>
  </>
}

function Group({ title, items, params, set, back }: { title: string; items: Company[]; params: URLSearchParams; set: (part: Record<string, string>) => void; back: ReactNode }) {
  const [limit, setLimit] = useState(12)
  const show = params.get('show') ?? '', sort = params.get('sort') ?? '', order = sort in companyOrders ? sort : 'value'
  const customers = items.filter((c) => c.order_count), leads = items.filter((c) => c.lead_score)
  const gap = (c: Company) => c.days_since_order ?? (order === 'quiet' ? -1 : 1e9)
  const rows = [...(show === 'customers' ? customers : show === 'leads' ? leads : items)]
  if (order === 'recent' || order === 'quiet') rows.sort((a, b) => order === 'quiet' ? gap(b) - gap(a) : gap(a) - gap(b))
  // The same order as the Today page, then the strongest leads, then the biggest customers.
  if (order === 'first') rows.sort((a, b) => (a.action?.rank ?? 1e6) - (b.action?.rank ?? 1e6) || (b.lead_score ?? 0) - (a.lead_score ?? 0))
  if (order === 'value' && show === 'leads') rows.sort((a, b) => b.lead_score! - a.lead_score!)
  const most = Math.max(...rows.map((c) => Number(c.value_paise)), 1)
  return <>
    {back}<h2 className="sg-title">{title}</h2>
    <Numbers items={items} />
    {!items.length ? <Empty title="No companies match">Try a shorter PIN, such as the first three digits, or clear a filter.</Empty> : <>
      <Views label="Which companies" views={[['', `All (${items.length})`], ['customers', `Customers (${customers.length})`], ['leads', `Leads (${leads.length})`]]} value={show} onChange={(id) => set({ show: id })} />
      <div className="sg-bar"><Order value={order} options={show === 'leads' ? { value: 'Highest lead score', first: companyOrders.first } : companyOrders} set={set} />
        {rows.length > 0 && <button className="ws-button quiet small" onClick={() => saveList(rows)}><Download size={16} aria-hidden /> Download list</button>}</div>
      {!rows.length ? <Empty title={`No ${show} here`}>Choose All to see every company.</Empty> : <div className="sg-table companies">
        <div className="sg-row head" aria-hidden><span>Company</span><span>Status</span><span>Why now</span><span>Past sales</span><span /></div>
        <ul>{rows.slice(0, limit).map((c) => <li key={c.id}><Link className="sg-row" to={`/customers/${c.id}`}>
          <span className="sg-name"><strong>{c.name}</strong><small>{[c.industry, c.city, c.pin_code].filter(Boolean).join(' · ') || 'Location unknown'}</small></span>
          <span>{c.order_count ? <Tag>{c.status}</Tag> : c.lead_score ? <span className="ws-tag sg-lead">Lead · {c.lead_score}/100</span> : <span className="ws-tag">Not a customer</span>}</span>
          <span className="sg-why">{c.doubt ?? (c.action ? <><b>{c.action.kind}</b> {c.action.reason}</> : c.context)}{c.stage && <small>{c.stage}</small>}</span>
          <span className="sg-sales">{c.order_count ? <><b>{rupees(c.value_paise)}</b><span><i style={{ width: 100 * Number(c.value_paise) / most + '%' }} /></span><small>Last order {ago(c.days_since_order!)}</small></> : <small>No orders yet</small>}</span>
          <ChevronRight size={17} aria-hidden /></Link></li>)}</ul></div>}
      {rows.length > limit && <button className="ws-button quiet" onClick={() => setLimit(limit + 20)}>Show more ({rows.length - limit} left)</button>}
    </>}
  </>
}

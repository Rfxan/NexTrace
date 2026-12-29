import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowUpRight, CalendarCheck, CheckCircle2, ChevronRight, Clock3, LayoutGrid, List, Moon, Plus, Search, SlidersHorizontal, Users } from 'lucide-react'
import { loadCustomers, type CustomerRow } from '../api/workspace'
import { useApi } from '../hooks/useApi'
import { useWorkspace } from '../hooks/useWorkspace'
import { Bars, Donut } from './charts'
import { about, ago, isoDay, rupees, useTitle } from './format'
import { Empty, Heading, Loaded, Tag } from './parts'
import { SearchBox } from './SearchBox'
import { shares } from './shares'
import { CustomerDrawer } from './CustomerDrawer'
import './customers.css'

const groups = [
  ['', 'All customers', Users, 'At least one purchase'],
  ['Active', 'Active', CheckCircle2, 'No reorder alert'],
  ['Reorder due', 'Reorder due', Clock3, 'Past the usual cycle'],
  ['Gone quiet', 'Gone quiet', Moon, 'Long gap in orders'],
] as const
const blank = { industry: '', state: '', city: '', product: '', min: '', max: '', since: '', until: '' }
const delay = (r: CustomerRow) => r.usual_gap_days ? (r.days_since_order ?? 0) - r.usual_gap_days : -Infinity
const ls = loadCustomers('')

export default function CustomersPage() {
  useTitle('Customers')
  const { refreshVersion, refresh } = useWorkspace()
  const state = useApi('customers:' + refreshVersion, ls)
  return <div className="cu">
    <Heading title="Customers" action={<Link className="ws-button" to="/enquiry"><Plus size={16}/> Add enquiry</Link>}>
      Track repeat orders and decide who needs a follow-up.
    </Heading>
    <Loaded state={state} retry={refresh}>{data => <Directory key={refreshVersion} items={data.items} today={isoDay(data.as_of)}/>}</Loaded>
  </div>
}

function Directory({ items, today }: { items: CustomerRow[]; today: string }) {
  const [params, setParams] = useSearchParams()
  const status = params.get('status') || '', grid = params.get('show') === 'grid'
  const [query, search] = useState(''), [sort, order] = useState('value')
  const [filters, setFilters] = useState(blank), [more, expand] = useState(false)
  const [limit, show] = useState(12), [selected, select] = useState<number>()
  const [dates, save] = useState<Record<number, string | null>>({})
  const f = filters
  const count = Object.values(f).filter(Boolean).length
  const filtered = items.filter(r => (!query.trim() || [r.name, r.city, r.industry, r.pin_code].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
    && (!f.industry || r.industry === f.industry) && (!f.state || r.state === f.state) && (!f.city || r.city === f.city)
    && (!f.product || r.purchased.includes(f.product)) && (!f.min || Number(r.value_paise) >= Number(f.min) * 100)
    && (!f.max || Number(r.value_paise) <= Number(f.max) * 100)
    && (!f.since || isoDay(r.last_order) >= f.since) && (!f.until || isoDay(r.last_order) <= f.until))
  const rows = filtered.filter(r => !status || r.status === status)
  if (sort === 'late') rows.sort((a,b) => delay(b) - delay(a) || (b.days_since_order ?? 0) - (a.days_since_order ?? 0))
  if (sort === 'recent') rows.sort((a,b) => (a.days_since_order ?? 0) - (b.days_since_order ?? 0))
  if (sort === 'name') rows.sort((a,b) => a.name.localeCompare(b.name))
  const date = (r: CustomerRow) => r.id in dates ? dates[r.id] : r.follow_up
  const active = items.find(r => r.id === selected)
  const focus = rows.filter(r => r.status !== 'Active' && !date(r)).sort((a,b) => Number(b.value_paise) - Number(a.value_paise))[0]
  const products = useMemo(() => [...new Set(items.flatMap(r => r.purchased))].sort(), [items])
  function pick(key: 'industry' | 'state' | 'city' | 'product', label: string) {
    const options = key === 'product' ? products : [...new Set(items.filter(r => key !== 'city' || !f.state || r.state === f.state)
      .map(r => r[key]).filter((x): x is string => !!x))].sort()
    return <label>{label}<select value={f[key]} onChange={e => setFilters({ ...f, [key]: e.target.value, ...(key === 'state' ? { city: '' } : {}) })}>
      <option value="">All</option>{options.map(x => <option key={x}>{x}</option>)}</select></label>
  }
  const values = (key: 'industry' | 'city') => rows.map(r => ({ name: r[key] || 'Unknown', value: Number(r.value_paise) }))
  const cities = shares(values('city').filter(r => r.name !== 'Unknown'), 4).filter(p => p.tone !== 'rest')
  const total = rows.reduce((sum,r) => sum + Number(r.value_paise), 0)
  function setView(key: string, value: string) {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next)
    show(12)
  }
  function reset() { setFilters(blank); search(''); setView('status', '') }
  return <>
    <div role="group" aria-label="Filter by status" className="cu-groups">
      {groups.map(([key, label, Icon, hint]) => <button key={key} aria-pressed={status === key} onClick={() => setView('status', status === key ? '' : key)}>
        <span><Icon size={18}/>{label}</span><b>{key ? filtered.filter(r => r.status === key).length : filtered.length}</b><small>{hint}</small>
      </button>)}
    </div>
    <div className="cu-toolbar">
      <label className="cu-find"><Search size={17}/><input type="search" aria-label="Find customers" placeholder="Name, city, industry or PIN" value={query} onChange={e => search(e.target.value)}/></label>
      <select aria-label="Sort customers" value={sort} onChange={e => order(e.target.value)}>
        <option value="value">Highest sales</option><option value="late">Most overdue</option>
        <option value="recent">Recent orders</option><option value="name">Company name</option>
      </select>
      <button aria-expanded={more} onClick={() => expand(!more)}><SlidersHorizontal size={16}/> Filters{count ? ' (' + count + ')' : ''}</button>
      <div className="cu-toggle">{[List, LayoutGrid].map((Icon, i) => <button key={i} aria-pressed={grid === !!i} aria-label={i ? 'Grid' : 'List'} onClick={() => setView('show', i ? 'grid' : '')}><Icon size={18}/></button>)}</div>
    </div>
    {more && <div className="cu-fields">{pick('industry','Industry')}{pick('state','State')}{pick('city','City')}{pick('product','Product purchased')}
      {(['min','max','since','until'] as const).map((k,i) => <label key={k}>{['Minimum sales (₹)','Maximum sales (₹)','Last order from','Last order through'][i]}
        <input type={i < 2 ? 'number' : 'date'} min={i < 2 ? 0 : undefined} value={f[k]} onChange={e => setFilters({ ...f, [k]: e.target.value })}/></label>)}
    </div>}
    <div className="cu-caption"><b aria-live="polite">{rows.length} {rows.length === 1 ? 'customer' : 'customers'} · {rupees(total)} lifetime sales</b>
      {!!(status || count || query) && <button onClick={reset}>Clear filters</button>}</div>
    {rows.length ? <>
      <div className="cu-summary">
        <section><h2>Sales by industry</h2>
          {total ? <Donut middle={rupees(total)} unit="all time" parts={shares(values('industry'), 3)}/> : <p>No sales value recorded.</p>}
          {rows.some(r => r.industry_guessed) && <small>Includes industries inferred from company names.</small>}
        </section>
        <section><h2>Top cities by sales</h2>
          {cities.length ? <Bars rows={cities.map(c => ({ name: c.name, value: c.value, text: rupees(c.value) }))}/> : <p>No city recorded.</p>}
        </section>
        {focus && <section className="cu-focus"><h2><CalendarCheck size={17}/> Needs attention</h2>
          <b>{focus.name}</b><p>{rupees(focus.value_paise)} in lifetime sales. Last order {ago(focus.days_since_order!)}.
            {focus.usual_gap_days && ' Usually orders every ' + focus.usual_gap_days + ' days.'}</p>
          <button onClick={() => select(focus.id)}>{focus.status === 'Gone quiet' ? 'Plan a check-in' : 'Review reorder'} <ArrowUpRight size={16}/></button>
        </section>}
      </div>
      <div className={'cu-results ' + (grid ? 'is-grid' : 'is-list')}>
        {!grid && <div className="cu-head" aria-hidden><span>Company</span><span>Status</span><span>Orders</span><span>Lifetime sales</span><span>Last order</span></div>}
        {rows.slice(0, limit).map(r => <button className="cu-row" data-status={r.status} key={r.id} onClick={() => select(r.id)} aria-label={'Review ' + r.name}>
          <span className="cu-name"><b>{r.name}</b><small>{about(r)}</small>{date(r) && <small className="cu-date"><CalendarCheck size={13}/> Follow-up · {date(r)}</small>}</span>
          <Tag>{r.status}</Tag>
          <span><small>Orders</small>{r.order_count}</span>
          <span><small>Lifetime sales</small><b>{rupees(r.value_paise)}</b></span>
          <span><small>Last order</small>{ago(r.days_since_order!)}{delay(r) > 0 && <em>{delay(r)} days past usual</em>}</span>
          {grid && <span className="cu-cycle">{r.usual_gap_days ? <>
            <span>Usual cycle · {r.usual_gap_days} days</span>
            <span>{r.days_since_order} days since order</span>
            <i><i style={{ width: Math.min(100, 100 * (r.days_since_order ?? 0) / r.usual_gap_days) + '%' }}/></i>
          </> : 'No established reorder cycle yet'}</span>}
          <ChevronRight size={17}/>
        </button>)}
      </div>
      {limit < rows.length && <button className="ws-button quiet cu-more" onClick={() => show(limit + 12)}>Show more ({rows.length - limit} left)</button>}
    </> : <Empty title="No matching customers">{items.length ? 'Try another name or clear the filters.' : <Link to="/data">Connect completed orders</Link>}</Empty>}
    <details className="cu-extra"><summary>Search by GSTIN, email or phone, or ask a question</summary><SearchBox/></details>
    {active && <CustomerDrawer key={active.id} row={active} today={today} follow={date(active)} close={() => select(undefined)}
      saved={value => save(old => ({ ...old, [active.id]: value }))}/>}
  </>
}

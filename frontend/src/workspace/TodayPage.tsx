import { useState } from 'react'
import { ArrowUpRight, CalendarDays, CheckCheck, ChevronRight, ClipboardCheck, PanelRightClose, PanelRightOpen, Phone, Plus, RotateCw, Target, Users } from 'lucide-react'
import { Link } from 'react-router-dom'
import { loadToday, type Action, type Today } from '../api/workspace'
import { useApi } from '../hooks/useApi'
import { useWorkspace } from '../hooks/useWorkspace'
import { Donut, Split } from './charts'
import { day, isoDay, rupees, useTitle } from './format'
import { Loaded } from './parts'
import { SearchBox } from './SearchBox'
import { RecentChanges } from './ScoreChanges'
import './today.css'

function taskLabel(action: Action) {
  if (action.kind !== 'Buying now') return action.kind
  return action.reason.startsWith('Asked for a quote') ? 'Quote request' : 'Enquiry'
}

const periods = ['Daily', 'Weekly', 'Monthly', 'Yearly'] as const
type Period = typeof periods[number]

function Trend({ data }: { data: Today }) {
  const [orders, setOrders] = useState(false)
  const [period, setPeriod] = useState<Period>('Weekly')
  const [picked, setPicked] = useState<number>()
  const series = period === 'Monthly' ? data.months.map(m => ({ ...m, start: m.month + '-01' })) : data.sales_periods[period]
  const index = picked ?? series.length - 1
  const current = series[index]
  if (!current) return null
  const value = (m: typeof current) => orders ? m.orders : Number(m.value_paise)
  const peak = Math.max(1, ...series.map(value))
  function label(start: string, full = false) {
    const date = new Date(start + 'T00:00:00Z')
    if (period === 'Yearly') return start.slice(0, 4)
    if (period === 'Monthly') return date.toLocaleDateString('en-IN', { timeZone: 'UTC', month: full ? 'long' : 'short', year: full ? 'numeric' : undefined })
    const short = date.toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' })
    if (!full) return short
    if (period === 'Daily') return day(start)
    date.setUTCDate(date.getUTCDate() + 6)
    const end = date.toISOString().slice(0, 10)
    const until = end > isoDay(data.as_of) ? isoDay(data.as_of) : end
    return (start.slice(0, 4) === until.slice(0, 4) ? short : day(start)) + ' – ' + day(until)
  }
  const count = (n: number) => n + (n === 1 ? ' order' : ' orders')
  return <section className="td-panel td-trend">
    <header><h2>Sales performance</h2>
      <div className="td-toggle" role="group" aria-label="Time period">{periods.map(name =>
        <button key={name} aria-pressed={period === name} onClick={() => { setPeriod(name); setPicked(undefined) }}>{name}</button>)}</div>
    </header>
    <div className="td-chart-caption">
      <p aria-live="polite"><b>{label(current.start, true)}</b>{index === series.length - 1 && ' to date'}<br/>
        {rupees(current.value_paise)} · {count(current.orders)}</p>
      <div className="td-toggle" role="group" aria-label="Chart measure">{['Sales', 'Orders'].map((name, i) =>
        <button key={name} aria-pressed={orders === !!i} onClick={() => setOrders(!!i)}>{name}</button>)}</div>
    </div>
    <div className="td-bars">{series.map((m, i) => {
      const summary = label(m.start, true) + ' · ' + rupees(m.value_paise) + ' · ' + count(m.orders)
      return <button key={m.start} aria-pressed={i === index} title={summary} aria-label={summary}
        onClick={() => setPicked(i)} onFocus={() => setPicked(i)}>
        <span><i style={{ height: value(m) / peak * 100 + '%' }}/></span>{label(m.start)}
      </button>
    })}</div>
    <small>{period === 'Weekly' ? 'Weeks start on Monday. ' : ''}Select a bar to see sales and orders.</small>
  </section>
}

function readTasks(key: string, date: string): number[] {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || 'null')
    if (saved?.date === date && Array.isArray(saved.ids)) return saved.ids.filter(Number.isInteger)
  } catch { /* A private window can block storage. */ }
  return []
}

function Dashboard({ data, storageKey, date }: { data: Today; storageKey: string; date: string }) {
  const { actions, metrics: m, statuses, lead_priority: fit } = data
  const [checked, setChecked] = useState(() => readTasks(storageKey, date))
  const [temporary, setTemporary] = useState(false)
  const [collapsed, collapse] = useState(false)
  const [all, setAll] = useState(false)
  const remaining = actions.filter(a => !checked.includes(a.company_id))
  const next = remaining[0]
  const done = actions.length - remaining.length
  const before = Number(m.previous_90_days_paise)
  const change = before ? Math.round((Number(m.sales_90_days_paise) / before - 1) * 100) : null
  function toggle(id: number) {
    const ids = checked.includes(id) ? checked.filter(i => i !== id) : [...checked, id]
    setChecked(ids)
    if (!all && actions.slice(0, 5).every(a => ids.includes(a.company_id))) setAll(true)
    try {
      localStorage.setItem(storageKey, JSON.stringify({ date, ids }))
      setTemporary(false)
    } catch { setTemporary(true) }
  }
  const stats = [
    { label: 'Sales · last 90 days', amount: rupees(m.sales_90_days_paise), Icon: CalendarDays,
      note: change === null ? 'No prior sales to compare' : (change > 0 ? '+' : '') + change + '% vs prior 90 days' },
    { label: 'Reorders due', amount: m.reorder_due, Icon: RotateCw, note: 'View customers', to: '/customers?status=Reorder+due' },
    { label: 'High priority leads', amount: m.high_priority_leads, Icon: Target, note: 'Of ' + m.leads + ' prospects', to: '/prospects' },
  ]
  return <div className={collapsed ? "td-board td-collapsed" : "td-board"}>
    <div className="td-main">
      <header className="td-title"><div><h1>Today</h1><p>{new Date(data.as_of).toLocaleDateString('en-IN', { weekday: 'long', timeZone: 'Asia/Kolkata' })}, {day(data.as_of)}</p></div>
        <Link className="ws-button" to="/enquiry"><Plus size={17}/> Add enquiry</Link></header>
      <SearchBox/>
      <a className="td-jump" href="#today-calls" onClick={() => collapse(false)}>Go to call list · {remaining.length} left</a>
      <div className="td-stats">{stats.map(({ label, Icon, amount, note, to }) => {
        const content = <><span><Icon size={16}/>{label}</span><b>{amount}</b><small>{note}{to && <ChevronRight size={14}/>}</small></>
        return to ? <Link key={label} to={to}>{content}</Link> : <div key={label}>{content}</div>
      })}</div>
      <Trend data={data}/>
      <section className="td-focus">
        {next ? <>
          <div className="td-caption"><Phone size={16}/> Next contact <span>{taskLabel(next)}</span></div>
          <h2>{next.company}</h2><p>{next.reason}</p>
          <footer><strong>{next.next_step}</strong><Link to={'/customers/' + next.company_id}>Open brief <ArrowUpRight size={16}/></Link></footer>
        </> : actions.length ? <><div className="td-caption"><CheckCheck size={18}/> All done</div><h2>Today’s calls are complete</h2><p>You can reopen a task by clearing its checkmark.</p></> :
          <><h2>No calls to suggest yet</h2><p>Connect orders or website visits to get suggestions.</p><Link to="/data">Review data <ArrowUpRight size={16}/></Link></>}
      </section>
      <div className="td-bottom">
        <section className="td-panel"><h2><Users size={17}/> Customer activity</h2>
          <Donut middle={String(m.customers)} unit="customers" parts={[
            { name: 'Active', value: statuses.Active, tone: 'good', text: String(statuses.Active), to: '/customers?status=Active' },
            { name: 'Reorder due', value: m.reorder_due, tone: 'warn', text: String(m.reorder_due), to: '/customers?status=Reorder+due' },
            { name: 'Gone quiet', value: m.gone_quiet, tone: 'bad', text: String(m.gone_quiet), to: '/customers?status=Gone+quiet' }]}/>
        </section>
        <section className="td-panel"><h2><Target size={17}/> Leads by priority</h2>
          <Split label="Leads by priority" parts={[
            { name: 'High', value: fit['High Priority'], tone: 'tier1' }, { name: 'Medium', value: fit['Medium Priority'], tone: 'tier2' },
            { name: 'Low', value: fit['Low Priority'], tone: 'tier3' }, { name: 'Limited evidence', value: fit['Limited Evidence'], tone: 'tier4' }]}/>
        </section>
      </div>
      <Link className="td-help" to="/how">See how NexTrace works in one picture <ArrowUpRight size={15}/></Link>
    </div>
    <aside className="td-list" id="today-calls" aria-labelledby="td-calls-title">
      <header><div className="td-call-head">
          <h2 id="td-calls-title"><ClipboardCheck size={21}/> Who to call today</h2>
          <button aria-expanded={!collapsed} aria-controls="td-tasks" onClick={() => collapse(!collapsed)}
            aria-label={collapsed ? 'Expand call list' : 'Collapse call list'} title={collapsed ? 'Expand call list' : 'Collapse call list'}>
            {collapsed ? <PanelRightOpen size={19}/> : <PanelRightClose size={19}/>}
            {collapsed && <span>{remaining.length} left</span>}
          </button>
        </div>
        <div role="status"><b>{done} of {actions.length} done</b><span>{remaining.length} left</span></div>
        <div className="td-progress"><i style={{ width: done / Math.max(1, actions.length) * 100 + '%' }}/></div>
      </header>
      <div id="td-tasks" hidden={collapsed}>
      {actions.length ? <>
        <ol className="ws-calls">{actions.slice(0, all ? undefined : 5).map(a => {
          const complete = checked.includes(a.company_id)
          return <li key={a.company_id} className={complete ? 'td-complete' : ''}>
            <label><input type="checkbox" aria-label={'Complete contact with ' + a.company} checked={complete} onChange={() => toggle(a.company_id)}/></label>
            <div><div className="td-kind"><span data-kind={a.kind}>{taskLabel(a)}</span>{!complete && next === a && <b>{done ? 'Up next' : 'Call first'}</b>}</div>
              <Link to={'/customers/' + a.company_id}>{a.company} <ArrowUpRight size={15}/></Link>
              {a.city && <small>{a.city}</small>}<p>{a.reason}</p>
              {!complete && <strong>{a.next_step}</strong>}
            </div>
          </li>
        })}</ol>
        {actions.length > 5 && <button className="td-more" onClick={() => setAll(!all)}>{all ? 'Show fewer' : 'Show ' + (actions.length - 5) + ' more'}</button>}
        <p className="td-save">{temporary ? 'Storage unavailable. Checks will clear on reload.' : 'Checks stay in this browser for the day. They don’t change lead stages.'}</p>
      </> : <p className="td-save">No follow-ups or suggested calls for this date.</p>}
      </div>
    </aside>
  </div>
}

export default function TodayPage() {
  useTitle('Today')
  const { refreshVersion, refresh, person, business } = useWorkspace()
  const state = useApi('today:' + refreshVersion, loadToday)
  return <><Loaded state={state} retry={refresh}>{data => {
    const date = isoDay(data.as_of)
    const key = JSON.stringify(['nx-today', person, data.sample_data, data.supplier, business.data?.supplier_id])
    return business.loading ? <p>Loading your day…</p> : <Dashboard key={key + date} data={data} storageKey={key} date={date}/>
  }}</Loaded>
  <div className="td-recent"><RecentChanges /></div></>
}

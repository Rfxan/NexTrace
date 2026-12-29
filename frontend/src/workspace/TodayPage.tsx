import { useState } from 'react'
import { ArrowRight, CalendarClock, Megaphone, ShoppingCart } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { loadToday } from '../api/workspace'
import { useApi } from '../hooks/useApi'
import { useWorkspace } from '../hooks/useWorkspace'
import { Card, Donut, MonthBars, Split } from './charts'
import { rupees, useTitle } from './format'
import { Empty, Heading, Loaded, Tag, Views } from './parts'
import { SearchBox } from './SearchBox'
import { RecentChanges } from './ScoreChanges'

const icons = { 'Buying now': ShoppingCart, 'Reorder due': CalendarClock }
export default function TodayPage() {
  useTitle('Today')
  const { refreshVersion, refresh } = useWorkspace()
  const [params, setParams] = useSearchParams()
  const view = params.get('show') === 'sales' ? 'sales' : '', [all, setAll] = useState(false)
  const state = useApi(`today:${refreshVersion}`, loadToday)
  return <>
    <Heading title="Who to call today" action={<Link className="ws-button" to="/enquiry">Add enquiry</Link>}>Ranked by how soon they are likely to buy.</Heading>
    <SearchBox />
    <Views label="What to show" views={[['', 'Calls'], ['sales', 'Sales at a glance']]} value={view} onChange={(id) => setParams(id ? { show: id } : {})} />
    <Loaded state={state} retry={refresh}>{({ actions, metrics: m, months, statuses, lead_priority: fit }) => {
      const now = Number(m.sales_90_days_paise), before = Number(m.previous_90_days_paise)
      const change = before ? Math.round((now / before - 1) * 100) : null
      return <div className="ws-today">
        {view === 'sales' ? <div className="ws-charts" role="group" aria-label="Charts" tabIndex={0}>
          <Card title={change === null ? 'Sales, last 90 days' : change < 0 ? 'Sales are down' : change ? 'Sales are up' : 'Sales are steady'} big={<>{rupees(now)}{change !== null && <small className={change < 0 ? 'down' : 'up'}>{change < 0 ? '▼' : '▲'} {Math.abs(change)}%</small>}</>}
            note={change === null ? 'No earlier sales to compare' : 'last 90 days, against the 90 before'}><MonthBars months={months} label="Sales by month" /></Card>
          <Card title={m.reorder_due ? `${m.reorder_due} ${m.reorder_due === 1 ? 'customer is' : 'customers are'} due to reorder` : 'Your customers'}><Donut middle={String(m.customers)} unit="customers" parts={[
            { name: 'Active', value: statuses.Active, tone: 'good', text: String(statuses.Active), to: '/customers?status=Active' },
            { name: 'Reorder due', value: m.reorder_due, tone: 'warn', text: String(m.reorder_due), to: '/customers?status=Reorder+due' },
            { name: 'Gone quiet', value: m.gone_quiet, tone: 'bad', text: String(m.gone_quiet), to: '/customers?status=Gone+quiet' }]} /></Card>
          <Card title="Lead Discovery" big={<Link to="/prospects">{m.leads}</Link>} note="prospects with supporting evidence"><Split label="Leads by priority" parts={[
            { name: 'High Priority', value: fit['High Priority'], tone: 'good' }, { name: 'Medium Priority', value: fit['Medium Priority'], tone: 'warn' },
            { name: 'Low Priority', value: fit['Low Priority'], tone: 'accent' }, { name: 'Limited Evidence', value: fit['Limited Evidence'], tone: 'bad' }]} /></Card>
        </div> : actions.length ? <>
          <ol className="ws-actions ws-calls">
            {actions.slice(0, all ? undefined : 5).map((action, i) => <li key={action.company_id} className={i ? '' : 'first'}>
              <Link to={`/customers/${action.company_id}`}>
                <b className="ws-number" aria-hidden>{i + 1}</b>
                <div><strong>{action.company}</strong><span className="ws-muted">{action.city}</span><p>{action.reason}</p></div>
                {i === 0 && <em>Call first</em>}
                <Tag icon={icons[action.kind as keyof typeof icons] ?? Megaphone}>{action.kind}</Tag>
                <ArrowRight size={18} aria-hidden />
              </Link>
            </li>)}
          </ol>
          {actions.length > 5 && !all && <button className="ws-button quiet" onClick={() => setAll(true)}>Show {actions.length - 5} more</button>}
          <p className="ws-new">New here? <Link to="/how">See how NexTrace works in one picture</Link></p>
        </> : <Empty title="No calls to suggest yet">
          NexTrace needs orders or website visits to suggest calls. <Link to="/data">See your connected data</Link>
        </Empty>}
      </div>
    }}</Loaded>
    {view !== 'sales' && <RecentChanges />}
  </>
}

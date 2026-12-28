import { useState } from 'react'
import { ArrowRight, BarChart3 } from 'lucide-react'
import { Link } from 'react-router-dom'
import { loadToday } from '../api/workspace'
import { useApi } from '../hooks/useApi'
import { useWorkspace } from '../hooks/useWorkspace'
import { Card, Donut, MonthBars, Split } from './charts'
import { rupees, useTitle } from './format'
import { Empty, ExplainBox, Heading, Loaded, Tag } from './parts'
import { SearchBox } from './SearchBox'

export default function TodayPage() {
  useTitle('Today')
  const [showCharts, setShowCharts] = useState(false)
  const { refreshVersion, refresh, openEnquiry } = useWorkspace()
  const state = useApi(`today:${refreshVersion}`, loadToday)
  return <>
    <Heading title="Who to call today" action={<button type="button" className="ws-button" onClick={() => openEnquiry()}>Add enquiry</button>}>
      Ranked by how soon they are likely to buy.
    </Heading>
    <SearchBox />
    <ExplainBox title="How Today ranks your calls">
      NexTrace prioritizes companies by urgency: <b>Buying now</b> (quote request = 3.0, enquiry = 2.5) → <b>Reorder due</b> (2.0, past 1.25× usual order gap) → <b>New tender/project</b> (1.0), then breaks ties by total lifetime order value (max 3 per type for variety).
    </ExplainBox>
    <Loaded state={state} retry={refresh}>{({ actions, metrics: m, months, statuses, lead_fit: fit }) => {
      const now = Number(m.sales_90_days_paise), before = Number(m.previous_90_days_paise)
      const change = before ? Math.round((now / before - 1) * 100) : null
      return <div className="ws-today">
        <div className="ws-kpi-bar">
          <div className="ws-kpi-items">
            <span><small>Sales (90d)</small> <b>{rupees(now)}</b> {change !== null && <em className={change < 0 ? 'down' : 'up'}>{change < 0 ? '▼' : '▲'} {Math.abs(change)}%</em>}</span>
            <Link to="/customers?status=Reorder+due"><small>Customers</small> <b>{m.customers}</b> ({m.reorder_due} reorder due)</Link>
            <Link to="/prospects"><small>New leads</small> <b>{m.leads}</b> ({fit.Strong} strong)</Link>
          </div>
          <button type="button" className="ws-chip" aria-expanded={showCharts} onClick={() => setShowCharts((v) => !v)}>
            <BarChart3 size={14} aria-hidden />
            <span>{showCharts ? 'Hide charts' : 'Show charts'}</span>
          </button>
        </div>

        {showCharts && (
          <div className="ws-charts nx-explain-in" role="group" aria-label="Charts" tabIndex={0}>
            <Card title="Sales, last 90 days" big={<>{rupees(now)}{change !== null && <small className={change < 0 ? 'down' : 'up'}>{change < 0 ? '▼' : '▲'} {Math.abs(change)}%</small>}</>}
              note={change === null ? 'No earlier sales to compare' : 'compared with the 90 days before'}><MonthBars months={months} label="Sales by month" /></Card>
            <Card title="Your customers"><Donut middle={String(m.customers)} unit="customers" parts={[
              { name: 'Active', value: statuses.Active, tone: 'good', text: String(statuses.Active), to: '/customers?status=Active' },
              { name: 'Reorder due', value: m.reorder_due, tone: 'warn', text: String(m.reorder_due), to: '/customers?status=Reorder+due' },
              { name: 'Gone quiet', value: m.gone_quiet, tone: 'bad', text: String(m.gone_quiet), to: '/customers?status=Gone+quiet' }]} /></Card>
            <Card title="New leads" big={<Link to="/prospects">{m.leads}</Link>} note="companies that have never ordered"><Split label="Leads by strength of evidence" parts={[
              { name: 'Strong', value: fit.Strong, tone: 'c1' }, { name: 'Good', value: fit.Good, tone: 'c3' }, { name: 'Early', value: fit.Early, tone: 'rest' }]} /></Card>
          </div>
        )}

        {actions.length ? <ol className="ws-actions">
          {actions.map((action) => <li key={action.company_id}>
            <Link to={`/customers/${action.company_id}`}>
              <Tag>{action.kind}</Tag>
              <div><strong>{action.company}</strong><span className="ws-muted">{action.city}</span>
                <p>{action.reason}</p><p className="ws-next">{action.next_step}</p></div>
              <ArrowRight size={18} aria-hidden />
            </Link>
          </li>)}
        </ol> : <Empty title="No calls to suggest yet">
          NexTrace needs orders or website visits to suggest calls. <Link to="/data">See your connected data</Link>
        </Empty>}
      </div>
    }}</Loaded>
  </>
}

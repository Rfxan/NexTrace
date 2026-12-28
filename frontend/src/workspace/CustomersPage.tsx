import { useMemo, useState } from 'react'
import { BarChart3 } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { loadCustomers, type Status } from '../api/workspace'
import { useApi } from '../hooks/useApi'
import { useWorkspace } from '../hooks/useWorkspace'
import { Bars, Card, Donut } from './charts'
import { about, rupees, useTitle } from './format'
import { Empty, ExplainBox, Heading, Loaded } from './parts'
import { CompanyRows } from './CompanyRows'
import { SearchBox } from './SearchBox'
import { shares } from './shares'

const statuses: Status[] = ['Active', 'Reorder due', 'Gone quiet']
type CustomerSort = 'value' | 'overdue' | 'recent'

export default function CustomersPage() {
  useTitle('Customers')
  const [params, setParams] = useSearchParams()
  const status = params.get('status') ?? ''
  const [sort, setSort] = useState<CustomerSort>('value')
  const [showCharts, setShowCharts] = useState(false)
  const { refreshVersion, refresh } = useWorkspace()
  const load = useMemo(() => loadCustomers(''), [])
  const state = useApi(`customers:${refreshVersion}`, load)
  return <>
    <Heading title="Customers">Everyone who has bought from you, highest value first.</Heading>
    <SearchBox />
    <ExplainBox title="How customers are sorted &amp; labelled">
      Rows default to <b>highest lifetime completed revenue</b> (paid/fulfilled orders). Status uses median gap across ≥3 orders:
      <b> Reorder due</b> when <code>days_since_order &gt; 1.25 × usual_gap</code>, and <b>Gone quiet</b> when <code>&gt; max(180d, 3 × usual_gap)</code>.
    </ExplainBox>
    <Loaded state={state} retry={refresh}>{({ items, counts }) => {
      const filtered = items.filter((row) => !status || row.status === status)
      const rows = sort === 'value'
        ? filtered
        : [...filtered].sort((a, b) => {
            if (sort === 'recent') return (a.days_since_order ?? 1e9) - (b.days_since_order ?? 1e9)
            const ratio = (r: typeof a) => (r.usual_gap_days && r.days_since_order !== null ? r.days_since_order / r.usual_gap_days : -1)
            return ratio(b) - ratio(a)
          })
      const value = (of: 'industry' | 'city') => filtered.map((row) => ({ name: row[of] ?? 'Unknown', value: Number(row.value_paise) }))
      const total = filtered.reduce((sum, row) => sum + Number(row.value_paise), 0), cities = shares(value('city').filter((c) => c.name !== 'Unknown'), 5).filter((p) => p.tone !== 'rest')
      return <>
        {filtered.length > 0 && (
          <div className="ws-kpi-bar">
            <div className="ws-kpi-items">
              <span><small>Total sales</small> <b>{rupees(total)}</b></span>
              <span><small>Shown</small> <b>{filtered.length}</b> customers</span>
              {cities[0] && <span><small>Top city</small> <b>{cities[0].name}</b> ({rupees(cities[0].value)})</span>}
            </div>
            <button type="button" className="ws-chip" aria-expanded={showCharts} onClick={() => setShowCharts((v) => !v)}>
              <BarChart3 size={14} aria-hidden />
              <span>{showCharts ? 'Hide charts' : 'Show charts'}</span>
            </button>
          </div>
        )}
        {filtered.length > 0 && showCharts && <div className="ws-charts two nx-explain-in" role="group" aria-label="Charts" tabIndex={0}>
          {filtered.some((row) => row.industry) ? <Card title="Sales by industry" note={filtered.some((row) => row.industry_guessed) && "Includes industries guessed from company names."}><Donut middle={rupees(total)} unit="all time" parts={shares(value('industry'))} /></Card>
            : <Card title="Customers by status" note="No industry is known yet. Add one on a customer's page, under What we know."><Donut middle={String(filtered.length)} unit="customers" parts={statuses.map((name, i) => ({ name, value: filtered.filter((row) => row.status === name).length, tone: (['good', 'warn', 'rest'] as const)[i] })).filter((part) => part.value)} /></Card>}
          <Card title="Top cities by sales"><Bars rows={cities.map((c) => ({ name: c.name, value: c.value, text: rupees(c.value) }))} /></Card>
        </div>}
        <div className="ws-queue">
          <div className="ws-filters" role="group" aria-label="Filter by status">
            {['', ...statuses].map((name) => <button key={name} aria-pressed={status === name}
              onClick={() => setParams(name ? { status: name } : {})}>
              {name || 'All'} <span>{name ? counts[name as Status] ?? 0 : items.length}</span></button>)}
          </div>
          <label className="ws-sort">Order by
            <select value={sort} onChange={(e) => setSort(e.target.value as CustomerSort)}>
              <option value="value">Highest value</option>
              <option value="overdue">Most overdue (gap ratio)</option>
              <option value="recent">Ordered most recently</option>
            </select>
          </label>
        </div>
        {rows.length ? <CompanyRows rows={rows.map((row) => ({ ...row, line: about(row), amount: rupees(row.value_paise) }))} />
          : <Empty title="No customers here">
            {items.length ? 'No customer has this status right now.' : <>Customers appear once orders are loaded. <Link to="/data">See your connected data</Link></>}
          </Empty>}
      </>
    }}</Loaded>
  </>
}

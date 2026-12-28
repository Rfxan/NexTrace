import { useMemo } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { loadCustomers, type Status } from '../api/workspace'
import { useApi } from '../hooks/useApi'
import { useWorkspace } from '../hooks/useWorkspace'
import { Bars, Card, Donut } from './charts'
import { about, rupees, useTitle } from './format'
import { Empty, Heading, Loaded, Views } from './parts'
import { CompanyRows } from './CompanyRows'
import { SearchBox } from './SearchBox'
import { shares } from './shares'

const statuses: Status[] = ['Active', 'Reorder due', 'Gone quiet']
export default function CustomersPage() {
  useTitle('Customers')
  const [params, setParams] = useSearchParams()
  const status = params.get('status') ?? '', charts = params.get('show') === 'charts'
  const { refreshVersion, refresh } = useWorkspace()
  const load = useMemo(() => loadCustomers(''), [])
  const state = useApi(`customers:${refreshVersion}`, load)
  return <>
    <Heading title="Customers">Everyone who has bought from you, highest value first.</Heading>
    <SearchBox />
    <Loaded state={state} retry={refresh}>{({ items, counts }) => {
      const rows = items.filter((row) => !status || row.status === status)
      const value = (of: 'industry' | 'city') => rows.map((row) => ({ name: row[of] ?? 'Unknown', value: Number(row.value_paise) }))
      const total = rows.reduce((sum, row) => sum + Number(row.value_paise), 0), cities = shares(value('city').filter((c) => c.name !== 'Unknown'), 5).filter((p) => p.tone !== 'rest')
      return <>
        <Views label="What to show" views={[['', 'List'], ['charts', 'Charts']]} value={charts ? 'charts' : ''} onChange={(id) => setParams({ ...(status && { status }), ...(id && { show: id }) })} />
        {charts && rows.length > 0 && <div className="ws-charts two" role="group" aria-label="Charts" tabIndex={0}>
          {rows.some((row) => row.industry) ? <Card title="Sales by industry" note={rows.some((row) => row.industry_guessed) && "Includes industries guessed from company names."}><Donut middle={rupees(total)} unit="all time" parts={shares(value('industry'))} /></Card>
            : <Card title="Customers by status" note="No industry is known yet. Add one on a customer's page, under What we know."><Donut middle={String(rows.length)} unit="customers" parts={statuses.map((name, i) => ({ name, value: rows.filter((row) => row.status === name).length, tone: (['good', 'warn', 'rest'] as const)[i] })).filter((part) => part.value)} /></Card>}
          <Card title="Top cities by sales"><Bars rows={cities.map((c) => ({ name: c.name, value: c.value, text: rupees(c.value) }))} /></Card>
        </div>}
        <div className="ws-filters" role="group" aria-label="Filter by status">
          {['', ...statuses].map((name) => <button key={name} aria-pressed={status === name}
            onClick={() => setParams({ ...(name && { status: name }), ...(charts && { show: 'charts' }) })}>
            {name || 'All'} <span>{name ? counts[name as Status] ?? 0 : items.length}</span></button>)}
        </div>
        {charts && rows.length ? null : rows.length ? <CompanyRows rows={rows.map((row) => ({ ...row, line: about(row), amount: rupees(row.value_paise) }))} />
          : <Empty title="No customers here">
            {items.length ? 'No customer has this status right now.' : <>Customers appear once orders are loaded. <Link to="/data">See your connected data</Link></>}
          </Empty>}
      </>
    }}</Loaded>
  </>
}

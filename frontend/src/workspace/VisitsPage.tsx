import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { loadVisits } from '../api/workspace'
import { useApi } from '../hooks/useApi'
import { useWorkspace } from '../hooks/useWorkspace'
import { rupees, useTitle } from './format'
import { Empty, Heading, Loaded } from './parts'
import { CompanyRows } from './CompanyRows'
import { saveList } from './files'

const orders = [['value', 'Highest value'], ['recent', 'Ordered most recently'], ['quiet', 'Longest since an order']] as const
const selects = [['stage', 'Buying stage', 'stages'], ['city', 'City', 'cities'], ['district', 'District', 'districts'], ['industry', 'Industry', 'industries'], ['category', 'Product type', 'categories']] as const
export default function VisitsPage() {
  useTitle('Plan visits')
  const [params, setParams] = useSearchParams()
  const query = params.toString()
  const { refreshVersion, refresh } = useWorkspace()
  const filters = useMemo(() => { const next = new URLSearchParams(query); next.delete('sort'); return next.toString() }, [query])
  const load = useMemo(() => loadVisits(filters), [filters])
  const state = useApi(`visits:${filters}:${refreshVersion}`, load)
  const sort = params.get('sort') ?? 'value'
  const set = (name: string, value: string) => setParams((old) => {
    const next = new URLSearchParams(old)
    if (value) next.set(name, value); else next.delete(name)
    return next
  })
  const pick = (options: Awaited<ReturnType<typeof load>>['options']) => ([name, title, list]: (typeof selects)[number]) => <label key={name}>{title}
    <select value={params.get(name) ?? ''} onChange={(event) => set(name, event.target.value)}>
      <option value="">Any</option>{options[list].map((value) => <option key={value}>{value}</option>)}</select></label>
  return <>
    <Heading title="Plan visits" action={<Link className="ws-plain" to="/territory">Open the map</Link>}>
      Pick an area, an industry or a buying stage, and see who to visit.</Heading>
    <PinForm key={params.get('pin') ?? ''} value={params.get('pin') ?? ''} apply={(pin) => set('pin', pin)} />
    <Loaded state={state} retry={refresh}>{({ items: found, options }) => {
      const gap = (row: (typeof found)[number]) => row.days_since_order ?? (sort === 'quiet' ? -1 : 1e9)
      const items = sort === 'value' ? found : [...found].sort((a, b) => sort === 'quiet' ? gap(b) - gap(a) : gap(a) - gap(b))
      return <>
      <div className="ws-selects">{selects.slice(0, 2).map(pick(options))}</div>
      <details className="ws-more" open={selects.slice(2).some(([name]) => params.get(name))}><summary>More filters</summary><div className="ws-selects">{selects.slice(2).map(pick(options))}</div></details>
      <div className="ws-sort"><label>Order by <select value={sort} onChange={(event) => set('sort', event.target.value === 'value' ? '' : event.target.value)}>
        {orders.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
        <span>{filters && <button className="ws-plain" onClick={() => setParams({})}>Clear all</button>}{items.length > 0 && <button className="ws-plain" onClick={() => saveList(items)}>Download list</button>}</span></div>
      <p className="ws-count">{items.length} {items.length === 1 ? 'company' : 'companies'}, {items.filter((r) => r.order_count).length} already buying from you</p>
      {items.length ? <CompanyRows key={query} rows={items.map((row) => ({ ...row, line: `${row.city ?? 'Location unknown'}${row.pin_code ? ` ${row.pin_code}` : ''}${row.stage ? ` · ${row.stage}` : ''} · ${row.context}`, amount: rupees(row.value_paise) }))} />
        : <Empty title="No companies match">Try a shorter PIN, such as the first three digits, or clear a filter.</Empty>}
      </>
    }}</Loaded>
  </>
}
function PinForm({ value, apply }: { value: string; apply: (pin: string) => void }) {
  const [pin, setPin] = useState(value)
  return <form className="ws-pin" onSubmit={(event) => { event.preventDefault(); apply(pin.trim()) }}>
    <label htmlFor="visit-pin">PIN code, or its first few digits</label>
    <div><input id="visit-pin" inputMode="numeric" maxLength={6} pattern="[1-9][0-9]{1,5}" title="Enter 2 to 6 digits"
      placeholder="560001 or 560" value={pin} onChange={(event) => setPin(event.target.value)} />
      <button className="ws-button">Show companies</button></div>
  </form>
}

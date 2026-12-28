import { Fragment, useCallback, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, ChevronDown, ChevronUp } from 'lucide-react'
import { loadIndustryOrders, type Benchmark, type Discovery, type IndustryCustomer } from '../api/workspace'
import { useApi } from '../hooks/useApi'
import { useWorkspace } from '../hooks/useWorkspace'
import { day, exact } from './format'
import { Metrics, Money } from './IndustryValues'

type Context = { data: Discovery; benchmark: Benchmark }
const pageSize = 5

function OrderHistory({ data, benchmark, customer }: Context & { customer: IndustryCustomer }) {
  const [offset, setOffset] = useState(0)
  const { refresh } = useWorkspace()
  const params = new URLSearchParams({
    industry: benchmark.industry, as_of: data.as_of, supplier_id: String(data.supplier_id),
    company_id: String(customer.customer_id), offset: String(offset), limit: String(pageSize),
  }).toString()
  const load = useCallback((signal: AbortSignal) => loadIndustryOrders(params, signal), [params])
  const { data: page, error } = useApi(params, load)
  const end = Math.min(offset + pageSize, customer.orders)
  if (error || (page && (page.customer.customer_id !== customer.customer_id ||
    page.industry !== benchmark.industry || page.industry_sales_paise !== benchmark.sales_paise ||
    page.industry_orders !== benchmark.orders || page.customer.sales_paise !== customer.sales_paise ||
    page.customer.orders !== customer.orders || page.items.length !== end - offset))) {
    return <div role="alert">These records may have changed. <button className="ld-text" onClick={refresh}>Refresh Lead Discovery</button></div>
  }
  return <div className="ir-history">
    <div className="ir-toolbar">
      <strong role="status">{page ? 'Orders ' + (offset + 1) + '–' + end + ' of ' + customer.orders : 'Loading orders…'}</strong>
      {customer.orders > pageSize && <div className="ld-controls">
        <button className="ld-btn" disabled={!offset} onClick={() => setOffset(offset - pageSize)}>Previous</button>
        <button className="ld-btn" disabled={end === customer.orders} onClick={() => setOffset(end)}>Next</button>
      </div>}
    </div>
    {page && <table className="ir-stack" aria-label={'Completed orders for ' + customer.customer}>
      <thead><tr><th>Order reference</th><th>Order date</th><th>Products</th><th>Status</th><th>Source</th><th className="ir-num">Order value</th></tr></thead>
      <tbody>{page.items.map((o, i) => <tr key={i}>
        <th scope="row">{o.reference || 'No reference'}</th><td data-label="Date">{day(o.date)}</td>
        <td data-label="Products">{o.products.length ? o.products.map((p,j) => <div key={j}>{p.name} × {p.quantity}</div>) : 'Unavailable'}</td>
        <td data-label="Status">{o.status}</td><td data-label="Source">{o.source}</td>
        <td data-label="Order value" className="ir-num">{exact(o.paise)}</td>
      </tr>)}</tbody>
    </table>}
    <div className="ld-line ir-final">Customer subtotal · all {customer.orders} orders<b>{exact(customer.sales_paise)}</b></div>
  </div>
}

export function IndustryRecords({ data, benchmark }: Context) {
  const [query, search] = useState('')
  const [sort, order] = useState('sales')
  const [shown, show] = useState(10)
  const [expanded, expand] = useState<number>()
  const rows = benchmark.customer_summaries.filter(c => c.customer.toLowerCase().includes(query.trim().toLowerCase()))
  // Summaries arrive in descending sales order, with company ID as the tie-break.
  if (sort === 'latest') rows.sort((a, b) => b.latest.localeCompare(a.latest))
  if (sort === 'orders') rows.sort((a, b) => b.orders - a.orders)
  function update(value: string) { search(value); show(10); expand(undefined) }
  return <>
    <Metrics items={[
      ['Historical completed sales', exact(benchmark.sales_paise)],
      ['Distinct customers', benchmark.customers],
      ['Completed orders', benchmark.orders, 'The full industry total includes all customers and all order pages.'],
    ]} />
    <div className="ir-toolbar">
      <div className="ld-controls">
        <input type="search" aria-label="Search customers" placeholder="Search customers" value={query} onChange={e => update(e.target.value)} />
        {query && <button className="ld-text" onClick={() => update('')}>Clear search</button>}
        <span role="status">{rows.length} of {benchmark.customers} customers</span>
      </div>
      <label>Sort by<select value={sort} onChange={e => { order(e.target.value); update(query) }}>
        <option value="sales">Highest sales</option><option value="orders">Most orders</option><option value="latest">Latest purchase</option>
      </select></label>
    </div>
    {!rows.length ? <p className="ir-empty">No matching customers. Clear the search to see all records.</p> :
      <table className="ir-stack ir-customers" aria-label="Supporting customers">
        <thead><tr><th>Customer</th><th className="ir-num">Orders</th><th>First purchase</th><th>Latest purchase</th><th className="ir-num">Total sales</th><th>History</th></tr></thead>
        <tbody>{rows.slice(0, shown).map(c => {
          const open = expanded === c.customer_id
          return <Fragment key={c.customer_id}><tr className={open ? 'ir-selected' : undefined}>
            <th scope="row"><Link to={'/customers/' + c.customer_id} target="_blank" rel="noopener" title="Open customer profile in a new tab">{c.customer}<ArrowUpRight size={14} /></Link></th>
            <td className="ir-num" data-label="Orders">{c.orders}</td><td data-label="First purchase">{day(c.first)}</td>
            <td data-label="Latest purchase">{day(c.latest)}</td><td className="ir-num" data-label="Total sales"><Money value={c.sales_paise} label={c.customer} /></td>
            <td><button className="ld-text" aria-expanded={open} onClick={() => expand(open ? undefined : c.customer_id)}>
              {open ? <>Hide orders<ChevronUp size={15} /></> : <>View orders<ChevronDown size={15} /></>}</button></td>
          </tr>
          {open && <tr className="ir-detail"><td colSpan={6}><OrderHistory data={data} benchmark={benchmark} customer={c} /></td></tr>}
          </Fragment>
        })}</tbody>
      </table>}
    {rows.length > shown && <button className="ld-btn ld-more" onClick={() => show(shown + 10)}>Show more customers</button>}
  </>
}

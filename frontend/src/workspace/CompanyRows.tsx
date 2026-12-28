import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { Customer } from '../api/workspace'
import { ago } from './format'
import { Meter } from './charts'
import { Tag } from './parts'

type Row = Customer & { line: string; amount: string }
export function CompanyRows({ rows }: { rows: Row[] }) {
  const [shown, setShown] = useState(20)
  const top = Math.max(...rows.map((row) => Number(row.value_paise)), 1)
  return <>
    <ul className="ws-rows">
      {rows.slice(0, shown).map((row) => <li key={row.id}><Link to={`/customers/${row.id}`}>
        <div className="ws-row-main"><strong>{row.name}</strong><span>{row.line}</span></div>
        <Tag>{row.status}</Tag>
        <div className="ws-row-value"><strong>{row.order_count ? row.amount : 'No orders'}</strong>{row.order_count > 0 && <Meter value={Number(row.value_paise) / top} />}
          <span>{row.days_since_order === null ? 'Not a customer yet' : `Last order ${ago(row.days_since_order)}`}</span></div>
      </Link></li>)}
    </ul>
    {rows.length > shown && <button className="ws-button quiet" onClick={() => setShown(shown + 20)}>Show more ({rows.length - shown} left)</button>}
  </>
}

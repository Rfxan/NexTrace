import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { ImportResult } from '../api/workspace'
import { rupees } from './format'

const labels = { joined: ['Added to a customer', 'good'], opened: ['New company', ''], review: ['Needs a decision', 'warn'], unknown: ['Not enough details', 'warn'] } as const
/** What happened to each customer in an import, and what changed because of it. */
export function Outcome({ result }: { result: ImportResult }) {
  const [all, setAll] = useState(false)
  const rows = result.customers, many = rows.length > 30
  const total = (kinds: (keyof typeof labels)[]) => rows.filter((c) => kinds.includes(c.outcome)).length
  return <>
    {many && <dl className="ws-facts tight">{([['Joined to a customer', ['joined']], ['New companies', ['opened']], ['Need a decision', ['review']], ['Not enough details', ['unknown']]] as [string, (keyof typeof labels)[]][])
      .map(([name, kinds]) => <div key={name}><dt>{name}</dt><dd>{total(kinds).toLocaleString('en-IN')}</dd></div>)}</dl>}
    <ul className="ws-rows ws-outcome">{(all ? rows : rows.slice(0, 30)).map((c, i) => <li key={i}>
    <div className="ws-row-main"><strong>{c.written_as}</strong>
      {c.outcome === 'joined' && <span>Joined to <Link to={`/customers/${c.company_id}`}>{c.company}</Link>, {Math.round((c.confidence ?? 0) * 100)}% sure. {c.reason}.</span>}
      {c.outcome === 'opened' && <span>Nothing on record looked like this company. <Link to={`/customers/${c.company_id}`}>Open its page</Link></span>}
      {c.outcome === 'review' && <span>It looks like an existing customer, but not clearly enough. <Link to="/review">Decide now</Link></span>}
      {c.outcome === 'unknown' && <span>Add a phone, email or GSTIN so it can be matched.</span>}
      {(c as { added?: string[] }).added?.map((text) => <span key={text}>{text}</span>)}
      {c.before && c.after && c.after.orders !== c.before.orders && <span>{c.before.orders} orders before, {c.after.orders} now. {c.before.status !== c.after.status && `Was “${c.before.status}”, now “${c.after.status}”.`}</span>}</div>
    <span className={`ws-tag ${labels[c.outcome][1]}`}>{labels[c.outcome][0]}</span>
    <div className="ws-row-value">{c.orders > 0 && <><strong>{rupees(c.value_paise)}</strong><span>{c.orders} {c.orders === 1 ? 'order' : 'orders'}</span></>}</div></li>)}</ul>
    {many && !all && <p className="ws-after"><button className="ws-button quiet" onClick={() => setAll(true)}>Show all {rows.length.toLocaleString('en-IN')} customers</button></p>}
  </>
}

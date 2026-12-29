import { useMemo, useState } from 'react'
import { ArrowUpRight, CalendarPlus, Link2, Mail, Phone } from 'lucide-react'
import { Link } from 'react-router-dom'
import { loadBrief, scheduleCustomer, type CustomerRow } from '../api/workspace'
import { useApi } from '../hooks/useApi'
import { useWorkspace } from '../hooks/useWorkspace'
import { about, day, rupees } from './format'
import { MonthBars } from './charts'
import { Overlay } from './LeadInfo'
import { Loaded } from './parts'
import './discovery.css'

export function CustomerDrawer({ row, today, follow, saved, close }: {
  row: CustomerRow; today: string; follow: string | null; saved: (date: string | null) => void; close: () => void
}) {
  const { canChange, refreshVersion, refresh } = useWorkspace()
  const load = useMemo(() => loadBrief(String(row.id)), [row.id])
  const state = useApi('customer:' + row.id + ':' + refreshVersion, load)
  const [date, setDate] = useState(follow && follow > today ? follow : today)
  const [busy, setBusy] = useState(false), [message, setMessage] = useState(''), [error, setError] = useState('')
  async function schedule(value: string | null) {
    setBusy(true); setError(''); setMessage('')
    try {
      const result = await scheduleCustomer(row.id, value)
      saved(result.follow_up)
      setMessage(!value ? 'Follow-up removed.' : value === today ? 'Added to today’s call list.' : 'Follow-up saved.')
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save this follow-up.') }
    finally { setBusy(false) }
  }
  return <Overlay title={row.name} subtitle={about(row)} close={close} variant="drawer cu-drawer">
    <Loaded state={state} retry={refresh}>{data => {
      const c = data.company, gap = c.usual_gap_days, since = c.days_since_order
      const contact = data.contacts.find(x => x.phone) || data.contacts[0]
      const phone = contact?.phone || data.records.find(r => r.phone)?.phone
      const email = contact?.email || data.records.find(r => r.email)?.email
      return <>
        <div className="cu-facts">
          <div><small>Status</small><b>{c.status}</b></div>
          <div><small>Orders</small><b>{c.order_count}</b></div>
          <div><small>Lifetime sales</small><b>{rupees(c.value_paise)}</b></div>
        </div>
        <div className="cu-actions">
          <Link to={'/customers/' + c.id}>View full profile <ArrowUpRight size={15}/></Link>
          {data.records.length > 1 && <Link to={'/customers/' + c.id + '?show=records'}>
            <Link2 size={16}/>{data.records.length} joined records</Link>}
        </div>
        <section className="cu-contact">
          <div>
            <h3>{contact?.name || 'Contact'}</h3>
            {contact?.role && <small>{contact.role}</small>}
          </div>
          {phone && <a className="ws-button" href={'tel:' + phone.replace(/[^+0-9]/g,'')}><Phone size={15}/> Call</a>}
          <div className="cu-address">
            <span>{phone || 'No phone on file'}</span>
            {email && <a href={'mailto:' + email}><Mail size={15}/>{email}</a>}
          </div>
        </section>
        {canChange && <form className="cu-schedule" onSubmit={e => { e.preventDefault(); void schedule(date) }}>
          <label>Follow-up date<input type="date" required min={today} value={date} onChange={e => { setDate(e.target.value); setMessage('') }}/></label>
          <button className="ws-button" disabled={busy}><CalendarPlus size={16}/>{follow ? 'Reschedule' : 'Schedule follow-up'}</button>
          {follow && <div>Scheduled for {day(follow)}
            <button type="button" disabled={busy} onClick={() => void schedule(null)}>Remove</button></div>}
          {error && <div role="alert">{error}</div>}
          {message && <div role="status">{message} {follow === today && <Link to="/today">Open Today</Link>}</div>}
        </form>}
        <section className="cu-timing">
          <h3>Reorder timeline</h3>
          {gap && since !== null ? <>
            <div className="cu-track" role="img" aria-label={`Last order ${since} days ago. Usually orders every ${gap} days.`}>
              <i style={{width:Math.min(100, Math.max(0, since / gap * 100))+'%'}}/>
            </div>
            <div className="cu-dates">
              <span>Last order<b>{day(c.last_order)}</b></span>
              <span>Usual cycle<b>{gap} days</b></span>
              <span>Next order (est.)<b>{since===gap?'Today':Math.abs(gap-since)+(Math.abs(gap-since)===1?' day':' days')+(since>gap?' late':' left')}</b></span>
            </div>
            <details><summary>How is this estimated?</summary>
              <p>We use the median gap between order dates. A reorder is flagged when the wait exceeds the usual cycle by more than 25%.</p>
            </details>
          </> : <p>{c.last_order && 'Last order on '+day(c.last_order)+'. '}An estimate needs orders on three different dates.</p>}
        </section>
        <details className="cu-more"><summary>What to discuss</summary><p>{data.pitch.why}</p>
          {data.pitch.offer && <p><b>Suggested offer</b> · {data.pitch.offer}</p>}<p>{data.pitch.ask}</p>
          {data.pitch.careful && <p><b>Check first</b> · {data.pitch.careful}</p>}
        </details>
        <details className="cu-more"><summary>Purchases over 12 months</summary><MonthBars months={data.months} label="Monthly purchases"/></details>
        {!!data.products.length && <details className="cu-more"><summary>Top products by spend</summary>
          {data.products.map((p,i) => <div className="cu-product" key={i}><span>{p.name}<small>{p.orders} {p.orders === 1 ? 'order' : 'orders'} · Last bought {day(p.last_order)}</small></span><b>{rupees(p.value_paise)}</b></div>)}</details>}
        <Link to={'/customers/' + c.id + '?show=orders'}>Explore order history <ArrowUpRight size={15}/></Link>
      </>
    }}</Loaded>
  </Overlay>
}

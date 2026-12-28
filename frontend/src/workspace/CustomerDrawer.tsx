import { useMemo, useState } from 'react'
import { ArrowUpRight, CalendarPlus, Phone } from 'lucide-react'
import { Link } from 'react-router-dom'
import { loadBrief, scheduleCustomer, type CustomerRow } from '../api/workspace'
import { useApi } from '../hooks/useApi'
import { useWorkspace } from '../hooks/useWorkspace'
import { about, day, rupees } from './format'
import { MonthBars, ReorderLine } from './charts'
import { Overlay } from './LeadInfo'
import { Loaded, Tag } from './parts'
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
      setMessage(!value ? 'Follow-up removed.' : value === today ? 'Added to today’s call list.' : 'Scheduled for ' + day(value) + '.')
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
        <div className="cu-facts"><Tag>{c.status}</Tag><b>{c.order_count} orders · {rupees(c.value_paise)} lifetime sales</b></div>
        <div className="cu-actions">
          {phone && <a className="ws-button" href={'tel:' + phone.replace(/[^+0-9]/g,'')}><Phone size={15}/> Call</a>}
          <Link to={'/customers/' + c.id}>View full profile <ArrowUpRight size={15}/></Link>
        </div>
        {contact && <b>{[contact.name, contact.role].filter(Boolean).join(' · ')}</b>}
        <p>{phone || 'No phone on file'} {email && <a style={{ display: 'block' }} href={'mailto:' + email}>{email}</a>}</p>
        {canChange && <form className="cu-schedule" onSubmit={e => { e.preventDefault(); void schedule(date) }}>
          <label>Follow-up date<input type="date" required min={today} value={date} onChange={e => { setDate(e.target.value); setMessage('') }}/></label>
          <button className="ws-button" disabled={busy}><CalendarPlus size={16}/>{follow ? 'Reschedule' : 'Schedule follow-up'}</button>
          <div>{follow ? 'Scheduled for ' + day(follow) : 'Appears on Today when due.'}
            {follow && <button type="button" disabled={busy} onClick={() => void schedule(null)}>Remove</button>}</div>
          {error && <div role="alert">{error}</div>}
          {message && <div role="status">{message} {follow === today && <Link to="/today">Open Today</Link>}</div>}
        </form>}
        <h3>Reorder timeline</h3>
        {gap && since !== null ? <>
          <p>Last order on {day(c.last_order)} · {since > gap ? (since - gap) + ' days past the usual cycle' : since === gap ? 'Usual order date is today' : (gap - since) + ' days until the usual order date'}</p>
          <ReorderLine gap={gap} since={since}/>
          <small>Based on the median gap between order dates. NexTrace flags a reorder when the wait is over 25% longer than usual.</small>
        </> : <p>Last order on {day(c.last_order)}. An estimate needs orders on at least three different dates.</p>}
        <div className="cu-advice"><h3>What to discuss</h3><p>{data.pitch.why}</p>
          {data.pitch.offer && <p><b>Suggested offer</b> · {data.pitch.offer}</p>}<p>{data.pitch.ask}</p>
          {data.pitch.careful && <p><b>Check first</b> · {data.pitch.careful}</p>}
        </div>
        <h3>Purchases over 12 months</h3><MonthBars months={data.months} label="Monthly purchases"/>
        {!!data.products.length && <><h3>Top products by spend</h3>
          {data.products.map((p,i) => <div className="cu-product" key={i}><span>{p.name}<small>{p.orders} {p.orders === 1 ? 'order' : 'orders'} · Last bought {day(p.last_order)}</small></span><b>{rupees(p.value_paise)}</b></div>)}</>}
        <Link to={'/customers/' + c.id + '?show=orders'}>Explore order history <ArrowUpRight size={15}/></Link>
      </>
    }}</Loaded>
  </Overlay>
}

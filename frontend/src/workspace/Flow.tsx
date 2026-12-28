import { Building2, CalendarClock, Globe, Newspaper, PhoneCall, ShoppingCart, UserPlus, type LucideIcon } from 'lucide-react'
import { Link } from 'react-router-dom'
import { loadData, loadToday } from '../api/workspace'
import { useApi } from '../hooks/useApi'
import './flow.css'

const count = (n: number | undefined, one: string, many: string) => n === undefined ? many : `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`
/** Lines from every box on one side to the middle. The boxes share the height equally, so the lines meet them at any size. */
const Lines = ({ from, flip }: { from: number; flip?: boolean }) => <svg className="flow-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
  {Array.from({ length: from }, (_, i) => { const y = (i + .5) / from * 100; return <path key={i} d={flip ? `M0 50C55 50 45 ${y} 100 ${y}` : `M0 ${y}C55 ${y} 45 50 100 50`} /> })}</svg>

/** What NexTrace does, in one picture, with the numbers of the open workspace. */
export function Flow() {
  const data = useApi('flow-data', loadData).data, m = useApi('flow-today', loadToday).data?.metrics
  const total = (kind: string) => data?.sources.reduce((sum, s) => sum + (s.records[kind] ?? 0), 0)
  const into: [LucideIcon, string, string][] = [
    [ShoppingCart, 'Past orders', count(total('orders'), 'order', 'orders')], [Building2, 'Company records', count(total('companies'), 'record', 'records')],
    [Globe, 'Website visits', count(total('visits'), 'visit', 'visits')], [Newspaper, 'Public news', count(total('signals'), 'item', 'items')]]
  const out: [LucideIcon, string, string, string, string][] = [
    [PhoneCall, 'Who to call today', 'and what to offer', '/today', 'c2'],
    [CalendarClock, m ? `${m.reorder_due} due to reorder` : 'Due to reorder', 'before they buy elsewhere', '/customers?status=Reorder+due', 'c4'],
    [UserPlus, m ? `${m.leads} new leads` : 'New leads', 'never ordered, but might', '/prospects', 'c3']]
  return <section className="flow" aria-label="How NexTrace works, in one picture">
    <div className="flow-side"><h3>You add</h3><ul>{into.map(([Icon, name, note]) => <li key={name}><Icon size={20} aria-hidden /><div><b>{name}</b><span>{note}</span></div></li>)}</ul></div>
    <Lines from={into.length} />
    <div className="flow-hub"><h3>NexTrace joins</h3><div><strong>{data ? data.identity.companies : '1'}</strong><b>{data ? 'companies' : 'profile for each company'}</b><span>{data ? `from ${data.identity.records} messy records` : 'from many messy records'}</span></div></div>
    <Lines from={out.length} flip />
    <div className="flow-side"><h3>You get</h3><ul>{out.map(([Icon, name, note, to, tone]) => <li key={to}><Link to={to}><Icon size={20} aria-hidden style={{ color: `var(--${tone})` }} /><div><b>{name}</b><span>{note}</span></div></Link></li>)}</ul></div>
  </section>
}

const same = [['Trade records', 'M/s Lakshmi Automation'], ['Accounts', 'Lakshmi Automation Pvt Ltd'], ['Web store B', 'LAKSHMI AUTOMATION PRIVATE LIMITED'], ['Web store A', 'Laxmi Automations']]
/** One real case from the sample data: four spellings that are one customer. */
export function MergePicture() {
  return <figure className="merge">
    <ul>{same.map(([source, name]) => <li key={source}><span>{source}</span><b>{name}</b></li>)}</ul>
    <Lines from={same.length} />
    <div><span>One customer</span><strong>Lakshmi Automation Pvt Ltd</strong><p>Same GST number, PAN or phone number, so all four are one buyer.</p></div>
  </figure>
}

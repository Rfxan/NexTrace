import { useCallback, useState, type ReactNode } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { Check, Download, Eye, FileQuestion, Mail, Minus, Search, ShoppingCart, X } from 'lucide-react'
import { getActivity, getEvidence, getIdentity, getOpportunities, getPurchases, getSignals } from '../../api/accountIntelligence'
import type { EventType, OpportunityItem, Purchase, PurchasesResponse } from '../../api/accountTypes'
import { useAccountIntelligence } from '../../hooks/useAccountIntelligence'
import { Bars, Card, Meter, MonthBars, StarGraph } from '../../workspace/charts'
import { rupees } from '../../workspace/format'
import { Views } from '../../workspace/parts'
import type { Tone } from '../../workspace/shares'
import { label } from '../../lib/format'
import { pointsFor } from '../../lib/needPoints'
import { NeedPoints, NeedSum } from './NeedPoints'
import { Empty, Resource, type SectionProps } from './Shared'
import './pictures.css'

const DAY = 86_400_000
const shortDate = (value: string | number) => new Date(value).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const plural = (n: number, one: string, more = `${one}s`) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : more}`
const completed = (order: Purchase) => order.status === 'paid' || order.status === 'fulfilled'

/** Every tab opens on a picture. The full records are one click away, and load only when asked for. */
export function PictureFirst({ picture, records }: { picture: (on: boolean) => ReactNode; records: (on: boolean) => ReactNode }) {
  const [params, setParams] = useSearchParams(), location = useLocation(), all = params.get('show') === 'records'
  const show = (value: string) => setParams((old) => { const next = new URLSearchParams(old); if (value) next.set('show', value); else next.delete('show'); return next }, { state: location.state })
  return <><Views label="How to show this" views={[['', 'Picture'], ['records', 'All records']]} value={all ? 'records' : ''} onChange={show} />
    {all ? records(true) : <div className="pic">{picture(true)}</div>}</>
}

interface Mark { at: string; text: string }
interface Lane { name: string; marks: Mark[] }
/** Each bar shows the share of loaded events within the selected period. */
export function Lanes({ lanes, asOf, title }: { lanes: Lane[]; asOf: string; title: string }) {
  const [period, setPeriod] = useState(0)
  const cutoff = Date.parse(asOf)
  const rows = lanes.map(({ name, marks }) => ({
    name,
    marks: marks.filter(({ at }) => {
      const time = Date.parse(at)
      return time <= cutoff && (!period || time > cutoff - period * DAY)
    }).sort((a,b) => Date.parse(b.at) - Date.parse(a.at)),
  }))
  const total = rows.reduce((n, row) => n + row.marks.length, 0)
  return <section className="nx-activity" aria-label={title}>
    <div className="nx-period"><strong aria-live="polite">{plural(total, 'event')} through {shortDate(asOf)}</strong>
      <div>{[0, 30, 90].map(days => <button key={days} aria-pressed={period === days} onClick={() => setPeriod(days)}>{days ? days + ' days' : 'All loaded'}</button>)}</div>
    </div>
    {total ? rows.map(({name, marks}) => marks.length > 0 && <details key={name}>
      <summary><span>{name}</span><span aria-hidden className="nx-track"><i style={{width: marks.length / total * 100 + '%'}} /></span>
        <strong>{marks.length}</strong><small>Last {shortDate(marks[0].at)}</small></summary>
      <div className="nx-events" tabIndex={0} role="region" aria-label={name + ' events'}><table className="nx-ledger"><thead><tr><th>Date (UTC)</th><th>Activity</th></tr></thead><tbody>
        {marks.map((mark, i) => <tr key={i}><th scope="row">{shortDate(mark.at)}</th><td data-label="Activity">{mark.text}</td></tr>)}
      </tbody></table></div>
    </details>) : <p>No events in this period.</p>}
  </section>
}

function lastMonths(data: PurchasesResponse) {
  const end = new Date(data.as_of), rows = data.summary.monthly_completed_purchases.filter((r) => r.currency === 'INR')
  return Array.from({ length: 12 }, (_, i) => { const month = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - 11 + i, 1)).toISOString().slice(0, 7), found = rows.filter((r) => r.month === month)
    return { month, orders: found.reduce((n, r) => n + r.completed_order_count, 0), value_paise: String(found.reduce((n, r) => n + r.completed_value_paise, 0)) } })
}
const top = (totals: Map<string, number>, limit: number, tone: Tone) => { const rows = [...totals].sort((a, b) => b[1] - a[1]), rest = rows.slice(limit).reduce((n, [, v]) => n + v, 0)
  return [...rows.slice(0, limit).map(([name, value]) => ({ name, value, text: rupees(value), tone })), ...(rest ? [{ name: 'Others', value: rest, text: rupees(rest), tone: 'rest' as Tone }] : [])] }

export function PurchasesPicture({ companyId, asOf, active }: SectionProps) {
  const load = useCallback((signal: AbortSignal) => getPurchases(companyId, { as_of: asOf, page_size: 100 }, signal), [companyId, asOf])
  return <Resource result={useAccountIntelligence('picture:purchases', active, load)}>{(data) => {
    const orders = data.orders.items.filter((o) => completed(o) && o.currency === 'INR'), types = new Map<string, number>(), sellers = new Map<string, number>()
    for (const o of orders) { for (const i of o.items) types.set(i.product.category, (types.get(i.product.category) ?? 0) + i.subtotal_paise)
      const seller = o.seller?.legal_name ?? 'Seller not recorded'; sellers.set(seller, (sellers.get(seller) ?? 0) + o.total_paise) }
    if (!data.summary.completed_order_count) return <Empty name="completed orders" />
    return <><div className="pic-grid">
      <Card className="wide" title="What they spend each month"><MonthBars months={lastMonths(data)} label="Spending by month" /></Card>
      <Card title="What they buy"><Bars rows={top(types, 5, 'c1')} /></Card>
      <Card title="Who they buy from"><Bars rows={top(sellers, 5, 'c2')} /></Card>
    </div>
    {(data.orders.total > data.orders.items.length || data.summary.by_supplier_and_currency.some((r) => r.currency !== 'INR')) && <p className="pic-note">{data.orders.total > data.orders.items.length && `Product and seller bars use the newest ${data.orders.items.length} of ${data.orders.total} orders. `}{data.summary.by_supplier_and_currency.some((r) => r.currency !== 'INR') && 'Orders in other currencies are under All records.'}</p>}</>
  }}</Resource>
}

const steps: [EventType, string, typeof Eye][] = [['search', 'Searched', Search], ['view', 'Viewed a product', Eye], ['download', 'Downloaded details', Download], ['add_to_cart', 'Added to cart', ShoppingCart], ['enquiry', 'Sent an enquiry', Mail], ['quote_request', 'Asked for a price', FileQuestion]]
export function ActivityPicture({ companyId, asOf, active }: SectionProps) {
  const load = useCallback((signal: AbortSignal) => getActivity(companyId, { as_of: asOf, page_size: 100 }, signal), [companyId, asOf])
  return <Resource result={useAccountIntelligence('picture:activity', active, load)}>{(data) => {
    if (!data.summary.event_count) return <Empty name="website activity" />
    const counts = data.summary.events_by_type, most = Math.max(...steps.map(([k]) => counts[k] ?? 0), 1), events = data.events.items
    const lane = (name: string, kinds: EventType[]) => ({ name, marks: events.filter((e) => kinds.includes(e.event_type)).map((e) => ({ at: e.event_time, text: `${steps.find(([k]) => k === e.event_type)![1]}${e.product ? `, ${e.product.name}` : e.search_query ? `, "${e.search_query}"` : ''}` })) })
    return <><div className="pic-grid">
      <Card className="wide" title="When they were active"><Lanes title="Website activity" asOf={asOf} lanes={[lane('Just looking', ['search', 'view', 'download']), lane('In the cart', ['add_to_cart']), lane('Asked us', ['enquiry', 'quote_request'])]} /></Card>
      <Card title="How close to buying" note="Steps lower down are stronger signs."><ol className="pic-steps">{steps.map(([kind, name, Icon]) => <li key={kind}><Icon size={16} aria-hidden /><span>{name}</span><b>{counts[kind] ?? 0}</b><Meter value={(counts[kind] ?? 0) / most} tone='accent' /></li>)}</ol></Card>
      <Card title="Products they looked at most"><Bars rows={[...data.product_interests].sort((a, b) => b.event_count - a.event_count).slice(0, 6).map((p) => ({ name: p.product.name, value: p.event_count, text: String(p.event_count), tone: 'accent' }))} /></Card>
    </div>{data.events.total > events.length && <p className="pic-note">The summary uses the newest {events.length} of {data.events.total} actions.</p>}</>
  }}</Resource>
}

export function SignalsPicture({ companyId, asOf, active }: SectionProps) {
  const load = useCallback((signal: AbortSignal) => getSignals(companyId, { as_of: asOf, page_size: 100 }, signal), [companyId, asOf])
  return <Resource result={useAccountIntelligence('picture:signals', active, load)}>{(data) => {
    const items = data.signals.items
    if (!items.length) return <Empty name="public news" />
    return <Card title="Public news about this company">
      <ul className="pic-news">{items.map(s => {
        const live = s.freshness.eligible
        const early = s.status === 'expired' && s.expires_at && Date.parse(s.expires_at) > Date.parse(asOf)
        return <li key={s.id}>
          <div className="pic-news-head"><strong>{s.title}</strong><b>{live ? 'Eligible' : 'Excluded'}</b></div>
          <p>{early ? 'The record is marked expired before its scheduled end. It adds no weight to this lead.' :
            (live ? 'Eligible for lead scoring' : 'Excluded from lead scoring') + ' · ' + label(s.freshness.effective_status)}</p>
          <dl className="nx-signal">
            <div><dt>{s.published_at ? 'Published' : 'Discovered'}</dt><dd>{shortDate(s.published_at ?? s.discovered_at)}</dd></div>
            <div><dt>Scheduled end</dt><dd>{s.expires_at ? shortDate(s.expires_at) : 'No date set'}</dd></div>
            <div><dt>Confidence</dt><dd>{Math.round(s.confidence * 100)}%</dd></div>
            <div><dt>Catalogue fit</dt><dd>{Math.round(s.relevance * 100)}%</dd></div>
          </dl>
        </li>
      })}</ul>
    </Card>
  }}</Resource>
}

const plain = (text: string | null) => (text ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
function Clue({ value, known }: { value: string | null; known: string[] }) {
  const state = !plain(value) ? 'none' : known.includes(plain(value)) ? 'same' : 'other'
  const [Icon, words] = state === 'same' ? [Check, 'Same'] as const : state === 'other' ? [X, 'Different'] as const : [Minus, 'Not given'] as const
  return <td title={value ?? undefined}><span className={`clue ${state}`}><Icon size={16} aria-hidden /> {words}</span></td>
}
export function IdentityPicture({ companyId, asOf, active }: SectionProps) {
  const load = useCallback((signal: AbortSignal) => getIdentity(companyId, { as_of: asOf, page_size: 5 }, signal), [companyId, asOf])
  return <Resource result={useAccountIntelligence('picture:identity', active, load)}>{(data) => {
    const rows = [...data.source_records.map((r) => ({ ...r, sure: r.link?.confidence ?? 0, maybe: false })), ...data.unresolved_candidates.map((r) => ({ ...r, sure: r.link?.confidence ?? 0, maybe: true }))]
    const known = (kind: string) => data.identifiers.filter((i) => i.kind === kind).map((i) => plain(i.normalized_value))
    if (!rows.length) return <Empty name="joined records" />
    return <div className="pic-grid">
      <Card title={`${plural(data.source_records.length, 'record')} joined into one company`} note={data.unresolved_candidates.length ? 'Grey ones still need a person to decide.' : 'A thicker line means we are more sure.'}><StarGraph label="Joined records" centre={String(data.source_records.length)} under="joined" spokes={rows.map((r) => ({ id: r.id, name: r.name ?? 'No name', note: r.maybe ? 'needs a decision' : `${Math.round(r.sure * 100)}% sure`, strength: r.sure, state: r.maybe ? 'maybe' as const : 'on' as const }))} /></Card>
      <Card title="Which clues match" note="Each record compared with the joined company."><div className="table-scroll" role="group" aria-label="Table" tabIndex={0}><table className="pic-clues"><thead><tr><th>Record</th><th>Name</th><th>GSTIN</th><th>Website</th></tr></thead><tbody>{rows.slice(0, 12).map((r) => <tr key={r.id}><th scope="row">#{r.id}</th><Clue value={r.name} known={[plain(data.company.legal_name), plain(data.company.normalized_name)]} /><Clue value={r.gstin} known={known('gstin')} /><Clue value={r.domain} known={known('domain')} /></tr>)}</tbody></table></div>
        <p className="pic-note">Different GSTINs can stop a join, even when the names look alike.</p></Card>
    </div>
  }}</Resource>
}

export function OpportunitiesPicture({ companyId, asOf, active }: SectionProps) {
  const [picked, setPicked] = useState<number | null>(null)
  const load = useCallback((signal: AbortSignal) => getOpportunities(companyId, { as_of: asOf, page_size: 100 }, signal), [companyId, asOf])
  return <Resource result={useAccountIntelligence('picture:opportunities', active, load)}>{(data) => {
    const best = new Map<number, OpportunityItem>(); for (const o of data.opportunities.items) if ((best.get(o.product.id)?.score ?? -1) < o.score) best.set(o.product.id, o)
    const rows = [...best.values()].sort((a, b) => b.score - a.score).slice(0, 8); if (!rows.length) return <Empty name="saved suggestions" />
    const shown = rows.find((r) => r.id === picked) ?? rows[0]
    return <div className="pic-grid">
      <Card title="Best products to offer" note="Longer bar, more evidence. Choose one to see how its score was worked out."><ul className="pic-picks">{rows.map((r) => <li key={r.id}><button aria-pressed={r.id === shown.id} onClick={() => setPicked(r.id)}><span>{r.product.name}</span><b>{r.score.toFixed(0)}</b><NeedPoints points={pointsFor(r)} score={r.score} max={rows[0].score} /></button></li>)}</ul></Card>
      <Card title={shown.product.name} note={shown.is_product_gap ? 'They have not bought this yet.' : undefined}><NeedSum value={shown} />{!shown.is_current && <p className="pic-note">Saved on {shortDate(shown.as_of)}. Check that it still applies.</p>}</Card>
    </div>
  }}</Resource>
}

const kinds: Record<string, string> = { activity_events: 'Website actions', orders: 'Orders', sessions: 'Website visits', business_signals: 'Public news', companies: 'Company details' }
export function EvidencePicture({ companyId, asOf, active }: SectionProps) {
  const load = useCallback((signal: AbortSignal) => getEvidence(companyId, { as_of: asOf, page_size: 100 }, signal), [companyId, asOf])
  return <Resource result={useAccountIntelligence('picture:evidence', active, load)}>{(data) => {
    const items = data.evidence.items; if (!items.length) return <Empty name="evidence" />
    const count = (names: string[], tone: Tone, order?: string[]) => { const n = new Map<string, number>((order ?? []).map((k) => [k, 0])); for (const k of names) n.set(k, (n.get(k) ?? 0) + 1); const rows = [...n]; if (!order) rows.sort((a, b) => b[1] - a[1])
      return rows.map(([name, value]) => ({ name, value, text: String(value), tone })) }
    const ages = ['Last 30 days', '1 to 3 months', '3 to 12 months', 'Over a year']
    return <><div className="pic-grid">
      <Card title="Where the facts come from"><Bars rows={count(items.map((i) => i.source.name), 'c1')} /></Card>
      <Card title="What they are about"><Bars rows={count(items.map((i) => kinds[i.entity_kind] ?? label(i.entity_kind)), 'c2')} /></Card>
      <Card title="How old they are"><Bars rows={count(items.map((i) => ages[i.age_days <= 30 ? 0 : i.age_days <= 90 ? 1 : i.age_days <= 365 ? 2 : 3]), 'c3', ages)} /></Card>
    </div><p className="pic-note">{data.evidence.total > items.length ? `Drawn from the first ${items.length} of ${data.evidence.total} facts. ` : ''}Every fact can be opened under All records.</p></>
  }}</Resource>
}

/** Orders, website activity and news by category, for Account history. */
export function StoryPicture({ companyId, asOf, active }: SectionProps) {
  const load = useCallback(async (signal: AbortSignal) => { const query = { as_of: asOf, page_size: 100 }
    const [orders, activity, news] = await Promise.all([getPurchases(companyId, query, signal), getActivity(companyId, query, signal), getSignals(companyId, query, signal)]); return { orders, activity, news } }, [companyId, asOf])
  return <Resource result={useAccountIntelligence('picture:story', active, load)}>{({ orders, activity, news }) => { const asks = activity.events.items.filter((e) => e.event_type === 'enquiry' || e.event_type === 'quote_request'), looks = activity.events.items.filter((e) => !asks.includes(e))
    return <Card title="The story so far"><Lanes title="Account history" asOf={asOf} lanes={[
      { name: 'News', marks: news.signals.items.map((s) => ({ at: s.published_at ?? s.discovered_at, text: s.title })) },
      { name: 'Looked online', marks: looks.map((e) => ({ at: e.event_time, text: e.product?.name ?? e.search_query ?? label(e.event_type) })) },
      { name: 'Asked us', marks: asks.map((e) => ({ at: e.event_time, text: `${label(e.event_type)}${e.product ? `, ${e.product.name}` : ''}` })) },
      { name: 'Ordered', marks: orders.orders.items.filter(completed).map((o) => ({ at: o.order_date, text: o.currency === 'INR' ? `Order worth ${rupees(o.total_paise)}` : `Order ${o.order_number}` })) }]} />
      {(orders.orders.total > 100 || activity.events.total > 100 || news.signals.total > 100) && <p className="pic-note">Includes up to 100 recent records each for news, website activity and orders.</p>}</Card> }}</Resource>
}

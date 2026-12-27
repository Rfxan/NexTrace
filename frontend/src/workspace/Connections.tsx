import { useState } from 'react'
import { API_BASE_URL } from '../api/client'
import { addConnection, loadConnections, removeConnection, type Connection } from '../api/workspace'
import { useApi } from '../hooks/useApi'
import { useWorkspace } from '../hooks/useWorkspace'
import { moment } from './format'
import { Empty, Loaded, Notice } from './parts'

const states: Record<Connection['state'], [string, string]> = {
  working: ['Working', 'good'], waiting: ['Nothing sent yet', ''], refused: ['Last message refused', 'warn'], quiet: ['Gone quiet', 'warn'] }
const words = { orders: ['order', 'orders'], visits: ['visit', 'visits'], records: ['public record', 'public records'] }
const count = (n: number, [one, many]: string[]) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`

function lastHeard(c: Connection) {
  if (!c.last_seen || !c.last_kind) return `Key made ${moment(c.created)}. Waiting for its first message.`
  const refused = c.last_refused ? `, ${c.last_refused} refused` : ''
  return `Last heard ${moment(c.last_seen)}: ${c.last_added ? `${count(c.last_added, words[c.last_kind])} added` : 'nothing new'}${refused}.`
}

/** Systems that send their own records, and the key each one uses. */
export function Connections() {
  const { canManage, refreshVersion } = useWorkspace()
  const [version, setVersion] = useState(0)
  const state = useApi(`connections:${refreshVersion}:${version}`, loadConnections)
  const [name, setName] = useState('')
  const [made, setMade] = useState<{ name: string; key: string } | null>(null)
  const [removing, setRemoving] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function run<T>(job: () => Promise<T>, then: (value: T) => void) {
    setBusy(true); setError('')
    try { then(await job()); setVersion((v) => v + 1) } catch (reason) { setError(reason instanceof Error ? reason.message : 'Nothing was changed.') } finally { setBusy(false) }
  }
  return <>
    <section className="ws-panel"><h2>Let a system send orders by itself</h2>
      <p>Your web store or accounting software can send each order as it happens, so nobody has to upload a file. Every order goes through the same checks and matching. The key can add records and nothing else.</p>
      <form className="ws-buttons" onSubmit={(event) => { event.preventDefault(); void run(() => addConnection(name.trim()), (r) => { setMade(r); setName('') }) }}>
        <input className="ws-field grow" aria-label="Name of the system" placeholder="Name of the system, such as Web store" required minLength={2} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
        <button className="ws-button" disabled={busy || !canManage}>Make a key</button></form>
      {!canManage && <p className="ws-muted">Only a manager can connect a system.</p>}
      {error && <Notice tone="bad">{error}</Notice>}</section>
    {made && <NewKey key={made.key} made={made} />}
    <h2 className="ws-subhead">Connected systems</h2>
    <Loaded state={state} retry={() => setVersion((v) => v + 1)}>{({ items }) => items.length ? <ul className="ws-rows ws-connected">{items.map((c) => <li key={c.name}>
      <div className="ws-row-main"><strong>{c.name}</strong><span>{lastHeard(c)}</span></div>
      <span className={`ws-tag ${states[c.state][1]}`}>{c.state === 'quiet' ? `Quiet for ${c.silent_days} days` : states[c.state][0]}</span>
      <div className="ws-row-value"><strong>{c.added.toLocaleString('en-IN')}</strong><span>added in all</span></div>
      {canManage && (removing === c.name
        ? <div className="ws-buttons"><button className="ws-button danger small" disabled={busy} onClick={() => void run(() => removeConnection(c.name), () => { setRemoving(''); setMade(null) })}>Yes, stop its key</button>
          <button className="ws-button quiet small" onClick={() => setRemoving('')}>Cancel</button></div>
        : <button className="ws-button quiet small" onClick={() => setRemoving(c.name)}>Disconnect</button>)}
    </li>)}</ul> : <Empty title="No system is connected yet">Until then, add orders from a file or drop files in a watched folder.</Empty>}</Loaded>
  </>
}

function NewKey({ made }: { made: { name: string; key: string } }) {
  const [copied, setCopied] = useState('')
  const address = new URL(`${API_BASE_URL}/connect/orders`, window.location.href).href
  const example = JSON.stringify({ rows: [{ order_number: 'WEB-1042', order_date: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }), customer_name: 'Lakshmi Automation', phone: '98450 00000', pin_code: '560058',
    items: [{ product: 'Name or SKU from your catalogue', quantity: 2, unit_price: 1500 }] }] }, null, 2)
  const copy = (label: string, text: string) => void navigator.clipboard.writeText(text).then(() => setCopied(label), () => setCopied(''))
  return <section className="ws-panel ws-newkey"><h2>Key for {made.name}</h2>
    <Notice tone="warn">Copy it now. It is shown only once. If it is lost, make a new key with the same name and the old one stops working.</Notice>
    <dl>{[['Key', made.key], ['Send to', address], ['Header', 'Authorization: Bearer <key>']].map(([label, text]) => <div key={label}><dt>{label}</dt><dd><code>{text}</code>
      {label !== 'Header' && <button className="ws-button quiet small" onClick={() => copy(label, text)}>{copied === label ? 'Copied' : 'Copy'}</button>}</dd></div>)}</dl>
    <p>Send a POST with orders like this. CSV works too. Column names from Tally, Zoho or your store are recognised, and sending an order twice adds it once.</p>
    <pre className="ws-code" tabIndex={0} aria-label="Example order">{example}</pre>
    <p className="ws-muted">For website visits, end the address with <code>/visits</code>. For public records, use <code>/records</code>. For new products, use <code>/products</code>; a price already here is only changed by a manager.</p></section>
}

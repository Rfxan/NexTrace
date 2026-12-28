import { ComparisonContext } from './CompareLeads'
import { useLayoutEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, ArrowUpRight, X } from 'lucide-react'
import { saveLead, type Discovery, type Lead, type Pipeline, type Stage } from '../api/workspace'
import { nextNeedHref } from '../lib/nextNeedNavigation'
import { pathfinderHref } from '../lib/pathfinderNavigation'
import { industryOf, place } from './format'
import { Breakdown, Evidence, Hint, Overlay, Score } from './LeadInfo'

export function StageOptions() {
  return ['new', 'contacted', 'qualified', 'quoted', 'won', 'lost'].map(stage =>
    <option key={stage} value={stage}>{stage[0].toUpperCase() + stage.slice(1)}</option>)
}

type Saved = (id: number, value: Pipeline) => void
export function PipelineEditor({ lead, saved, compact = false }: { lead: Lead; saved: Saved; compact?: boolean }) {
  const [draft, setDraft] = useState(lead.pipeline)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  function change(part: Partial<Pipeline>) {
    setMessage('')
    setDraft({ ...draft, ...part })
  }
  async function save({ stage, owner, note, follow_up }: Pipeline) {
    setBusy(true)
    setMessage('')
    try {
      const result = await saveLead(lead.id, { stage, owner, note, follow_up })
      saved(lead.id, result)
      setDraft(result)
      setMessage('Saved')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'This change was not saved.')
    } finally { setBusy(false) }
  }
  const select = <select aria-label={'Stage for ' + lead.name} disabled={busy} value={compact ? lead.pipeline.stage : draft.stage}
    onChange={e => {
      const stage = e.target.value as Stage
      if (compact) void save({ ...lead.pipeline, stage })
      else change({ stage })
    }}><StageOptions /></select>
  if (compact) return <>{select}{message && message !== 'Saved' && <small role="alert">{message}</small>}</>
  return <form className="ld-edit" onSubmit={e => { e.preventDefault(); void save(draft) }}>
    <label>Stage{select}</label>
    <label>Owner<input maxLength={80} value={draft.owner} onChange={e => change({ owner: e.target.value })} /></label>
    <label>Follow-up date<input type="date" value={draft.follow_up || ''} onChange={e => change({ follow_up: e.target.value || null })} /></label>
    <label>Note<textarea rows={2} maxLength={1000} value={draft.note} onChange={e => change({ note: e.target.value })} /></label>
    <button className="ld-btn primary" disabled={busy}>Save changes</button><span role="status">{message}</span>
  </form>
}

function Offers({ lead }: { lead: Lead }) {
  const products = lead.offers.map(o => <div key={o.name} className="ld-offer">
    <strong>{o.name}</strong> · {o.basis}
    <Evidence item={o.evidence} />
  </div>)
  if (!products.length) return <>Product suitability unknown. Confirm requirements first.</>
  return <>{products[0]}{products.length > 1 && <details>
    <summary>{products.length - 1} more product{products.length === 2 ? '' : 's'}</summary>
    {products.slice(1)}</details>}</>
}

function Missing({ lead }: { lead: Lead }) {
  return lead.missing.length ? <ul className="ld-list">{lead.missing.map(text => <li key={text}>{text}</li>)}</ul>
    : <>All four factors have support. Confirm suitability and timing.</>
}

export function LeadDrawer({ data, lead, selected, full, toggle, saved, close, evidence, fromReport }: {
  evidence?: boolean; fromReport?: boolean; data: Discovery; lead: Lead; selected: boolean; full: boolean; toggle: () => void; saved: Saved; close: () => void
}) {
  useLayoutEffect(() => {
    if (!evidence) return
    const support = document.getElementById('ld-support')
    support?.parentElement?.querySelectorAll<HTMLDetailsElement>('.ld-factor details').forEach(d => { d.open = true })
    support?.focus()
    support?.scrollIntoView()
  }, [evidence])
  const supplier = data.supplier_id?.toString()
  return <Overlay title={lead.name} close={close} variant="drawer">
    <p>{industryOf(lead) || 'Industry unknown'} · {place(lead)} {lead.pin_code} {lead.company_size && ' · ' + lead.company_size + ' employees'}</p>
    <div className="ld-line">
      <Score lead={lead} open={() => document.getElementById('ld-support')?.scrollIntoView()} />
      <button className="ld-btn" disabled={!selected && full} onClick={toggle}>{selected ? 'Remove from comparison' : full ? 'Three already selected' : 'Add to comparison'}</button>
    </div>
    <nav><Link target={fromReport ? '_blank' : undefined} rel="noopener" to={'/customers/' + lead.id}>View complete customer profile <ArrowUpRight size={14} /></Link>
      <Link to={nextNeedHref(String(lead.id), data.as_of, { supplier_id: supplier })}>Next-Need</Link>
      <Link to={pathfinderHref(data.as_of, supplier ?? null, [])}>Pathfinder</Link>
      {supplier && <Link to={'/leads?' + new URLSearchParams({ supplier_id: supplier, lead: String(lead.id), as_of: data.as_of })}>Lead analysis</Link>}</nav>
    <h3>Why was this company selected?</h3>
    <ul className="ld-list">{lead.reasons.map(r => <li key={r.kind}>{r.text}</li>)}</ul>
    <h3>Why now?<Hint label="Data freshness">Evaluated at {data.as_of}. Uses the most recent eligible observation, excluding industry history.</Hint></h3>
    {lead.last_activity ? <Evidence item={lead.last_activity} /> : <p>Industry match only. No recent activity on record.</p>}
    {lead.components[0].records.length > 0 && lead.components[0].records[0].date !== lead.last_activity?.date &&
      <Evidence item={lead.components[0].records[0]} />}
    <p className="ld-note"><strong>Recommended next action</strong><br />{lead.next_step}</p>
    <details className="ld-pipeline"><summary>Pipeline · {lead.pipeline.stage} · Owner, note &amp; follow-up</summary>
      <PipelineEditor lead={lead} saved={saved} /></details>
    <h3 id="ld-support" tabIndex={-1}>Score breakdown<Hint label="Evidence coverage">{lead.components.filter(f => f.points).length} of 4 factors have evidence. Each contributes independently. This is a daily ranking, separate from Pathfinder and product evaluations.</Hint></h3>
    <Breakdown lead={lead} /><small>Method · {lead.method}</small>
    <h3>What could we offer?<Hint label="Product recommendations">Observed items come from activity. Inferred items match a project requirement and still need technical confirmation.</Hint></h3>
    <Offers lead={lead} />
    <h3>Evidence gaps<Hint label="Missing information">Missing records add no points. Expired or conflicting information should be verified with its source.</Hint></h3>
    <details><summary>What information is missing?</summary>
      <Missing lead={lead} /><p>Check with the customer or review source records before making an offer.</p>
    </details>
  </Overlay>
}

function Gap({ a, b }: { a: Lead; b: Lead }) {
  const net = a.score - b.score
  const tie = a.components[0].points !== b.components[0].points ? 'higher buying intent'
    : a.last_activity?.date !== b.last_activity?.date ? 'more recent eligible activity'
    : a.signal_count !== b.signal_count ? 'more eligible public signals'
    : a.engagement_count !== b.engagement_count ? 'more product interactions' : ''
  const signed = (n: number) => (n > 0 ? '+' : '') + n
  const gains = a.components.filter((f, i) => f.points > b.components[i].points).map(f => f.name.toLowerCase())
  const losses = a.components.filter((f, i) => f.points < b.components[i].points).map(f => f.name.toLowerCase())
  return <article className="ld-gap">
    <strong>{a.name} ({a.score}) {net ? 'ranks ' + net + ' points above' : 'ties with'} {b.name} ({b.score})</strong>
    {!!net && <p>More points for {gains.join(' and ')}{losses.length ? ', offset by fewer points for ' + losses.join(' and ') : ''}.</p>}
    {!net && <p>{tie ? a.name + ' appears first because of ' + tie + '.' : 'Commercial ranking criteria are tied. Stable company ID decides display order only.'}</p>}
    <div>{a.components.map((f, i) => <span key={f.key}>{f.name} <b>{signed(f.points - b.components[i].points)}</b></span>)}<b>Net {signed(net)}</b></div>
  </article>
}

interface Row {
  name: string; help: string; value: (lead: Lead) => unknown
  render?: (lead: Lead) => ReactNode; numeric?: boolean
}
export function Comparison({ leads, remove, add, clear, close, inspect, suspended, fromReport }: {
  suspended: boolean; fromReport: boolean
  leads: Lead[]; remove: (id: number) => void; add: () => void; clear: () => void; close: () => void; inspect: (id: number) => void
}) {
  const [diff, setDiff] = useState(false)
  const rows: Row[] = [
    { name: 'Overall score', help: 'Sum of the four contributions. Highest values are shaded.', numeric: true, value: l => l.score, render: l => <Score lead={l} open={() => inspect(l.id)} /> },
    ...leads[0].components.map((f, i) => ({ name: f.name, help: f.rule, value: (l: Lead) => l.components[i].points,
      numeric: true, render: (l: Lead) => <b>{l.components[i].points}/{f.maximum}</b> })),
    { name: 'Industry', help: 'Guesses do not contribute to the score.', value: l => industryOf(l) || 'Unknown' },
    { name: 'Location', help: 'City and state from the company record.', value: place },
    { name: 'Product interest', help: 'Observed activity or a possible catalogue match. Verify suitability.', value: l => l.offers, render: l => <Offers lead={l} /> },
    ...[0, 1].map(i => ({ name: i ? 'Relevant business signals' : 'Recent enquiries & intent', help: leads[0].components[i].rule,
      value: (l: Lead) => l.components[i].records.length ? l.components[i].records : l.components[i].reason, render: (l: Lead) => l.components[i].records.length
        ? l.components[i].records.map((r, n) => <Evidence key={n} item={r} />) : l.components[i].reason })),
    { name: 'Last activity', help: 'Most recent qualifying observation.', value: l => l.last_activity,
      render: l => l.last_activity ? <Evidence item={l.last_activity} /> : 'None recorded' },
    { name: 'Missing evidence', help: 'Information to verify, without deductions.', value: l => l.missing, render: l => <Missing lead={l} /> },
    { name: 'Suggested action', help: 'Based on the most direct available evidence.', value: l => l.next_step },
    { name: 'Customers nearby', help: 'Same city, for planning visits only.', value: l => l.city ? l.nearby_customers : 'City unknown' },
    { name: 'Pipeline stage', help: 'Team progress is independent of priority.', value: l => l.pipeline.stage },
  ]
  return <Overlay title="Compare leads" close={close} variant="compare" suspended={suspended}>
    <div className="ld-controls">
      <button className="ld-text" onClick={close}><ArrowLeft size={16} /> Back to results</button>
      <label><input type="checkbox" checked={diff} onChange={e => setDiff(e.target.checked)} /> Show differences only</label>
      {leads.length < 3 && <button className="ld-btn" onClick={add}>Add another company</button>}
      <button className="ld-text" onClick={clear}>Clear comparison</button>
    </div>
    {leads.length === 3 && <p className="ld-rank">{leads.map(l => l.name + ' (' + l.score + ')').join(' · ')}</p>}
    <small className="ld-swipe">Swipe horizontally to compare all {leads.length} companies.</small>
    <div className="ld-comp-scroll" tabIndex={0} role="region" aria-label="Lead comparison">
      <table style={{ minWidth: 110 + 228 * leads.length }}>
        <thead><tr><th scope="col">Ranked by score</th>{leads.map(l => <th key={l.id} scope="col"><div className="ld-line">{l.name}
          <button className="ld-icon" aria-label={'Remove ' + l.name} onClick={() => remove(l.id)}><X size={16} /></button></div>
          <nav><Link target={fromReport ? '_blank' : undefined} rel="noopener" to={'/customers/' + l.id}>Full profile</Link><button className="ld-text" onClick={() => inspect(l.id)}>Supporting evidence</button></nav>
        </th>)}</tr></thead>
        <tbody>{rows.map(r => {
          const values = leads.map(r.value)
          const same = values.every(v => JSON.stringify(v) === JSON.stringify(values[0]))
          if (same && diff) return null
          const best = r.numeric && !same ? Math.max(...values.map(Number)) : null
          return <tr key={r.name}><th scope="row">{r.name}<Hint label={r.name}>{r.help}</Hint></th>{leads.map((l, i) =>
            <td key={l.id} className={best !== null && values[i] === best ? 'ld-best' : ''}>{r.render ? r.render(l) : String(values[i])}</td>)}</tr>
        })}{!diff && <ComparisonContext leads={leads} />}</tbody>
      </table>
      <section><h3>Why one lead ranks higher</h3>
        {leads.map((a, i) => leads.slice(i + 1).map(b => <Gap key={a.id + '-' + b.id} a={a} b={b} />))}
      </section>
    </div>
  </Overlay>
}

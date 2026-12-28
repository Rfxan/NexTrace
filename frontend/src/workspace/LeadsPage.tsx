import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { loadLeads, saveLead, type Lead, type Pipeline, type Stage } from '../api/workspace'
import { useApi } from '../hooks/useApi'
import { useWorkspace } from '../hooks/useWorkspace'
import { day, about, useTitle } from './format'
import { Strength } from './charts'
import { points } from './compare'
import { CompareLeads } from './CompareLeads'
import { Empty, Heading, Loaded } from './parts'

const stages: [Stage, string][] = [['new', 'New'], ['contacted', 'Contacted'], ['qualified', 'Qualified'], ['quoted', 'Quoted'], ['won', 'Won'], ['lost', 'Lost']]

export default function LeadsPage() {
  useTitle('Leads')
  const { refreshVersion, refresh } = useWorkspace()
  const state = useApi(`ws-leads:${refreshVersion}`, loadLeads)
  return <>
    <Heading title="Leads">Companies with no order from you, and the evidence that they might buy.</Heading>
    <Loaded state={state} retry={refresh}>{({ items }) => items.length ? <Board items={items} />
      : <Empty title="No leads yet">Leads appear once your customers and other companies are loaded. <Link to="/data">See your connected data</Link></Empty>}</Loaded>
  </>
}

function Board({ items }: { items: Lead[] }) {
  const [saved, setSaved] = useState<Record<number, Pipeline>>({})
  const [stage, setStage] = useState<Stage>('new')
  const current = (lead: Lead) => saved[lead.id] ?? lead.pipeline
  const rows = items.filter((lead) => current(lead).stage === stage)
  const [shown, setShown] = useState(5)
  const [params, setParams] = useSearchParams()
  const [picked, setPicked] = useState<number[]>([])
  const asked = params.get('compare'), wanted = asked === 'top' ? rows.slice(0, 3).map((l) => l.id) : (asked ?? '').split(',').map(Number)
  const compared = items.filter((l) => wanted.includes(l.id)).slice(0, 3)
  const compare = (ids: string) => { setParams({ compare: ids }); window.scrollTo(0, 0) }
  if (compared.length > 1) return <CompareLeads leads={compared} onClose={() => { setParams({}); setPicked([]) }} />
  const pick = (id: number) => setPicked((old) => old.includes(id) ? old.filter((x) => x !== id) : [...old, id])
  return <>
    <div className="ws-rank"><p>More points mean more evidence. <Link to="/how?part=leads">How points work</Link></p>
      {rows.length > 1 && <button className="ws-button small" onClick={() => compare('top')}>Compare the top {Math.min(3, rows.length)}</button>}</div>
    <div className="ws-filters" role="group" aria-label="Lead stage">{stages.map(([id, name]) =>
      <button key={id} aria-pressed={stage === id} onClick={() => { setStage(id); setShown(5) }}>{name} <span>{items.filter((l) => current(l).stage === id).length}</span></button>)}</div>
    {rows.length ? <><ul className="ws-leads">{rows.slice(0, shown).map((lead) => <LeadCard key={lead.id} lead={lead} value={current(lead)} picked={picked.includes(lead.id)} full={picked.length >= 3} onPick={() => pick(lead.id)}
      onSaved={(value) => setSaved((all) => ({ ...all, [lead.id]: value }))} />)}</ul>
      {rows.length > shown && <button className="ws-button quiet" onClick={() => setShown(shown + 8)}>Show more ({rows.length - shown} left)</button>}</>
      : <Empty title="No leads at this stage">Move a lead here by changing its stage.</Empty>}
    {picked.length > 0 && <div className="ws-tray" role="status"><span>{picked.length === 1 ? 'Pick one or two more leads to compare' : `${picked.length} leads picked`}</span>
      <div><button className="ws-plain" onClick={() => setPicked([])}>Clear</button>{picked.length > 1 && <button className="ws-button small" onClick={() => compare(picked.join(','))}>Compare</button>}</div></div>}
  </>
}

const why = (reason: Lead['reasons'][number]) => <li key={reason.kind}><strong>{reason.kind}</strong> {reason.text}</li>
function LeadCard({ lead, value, picked, full, onPick, onSaved }: { lead: Lead; value: Pipeline; picked: boolean; full: boolean; onPick: () => void; onSaved: (value: Pipeline) => void }) {
  const [draft, setDraft] = useState(value)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  async function save(next: Pipeline) {
    setBusy(true); setMessage('')
    try {
      onSaved(await saveLead(lead.id, { stage: next.stage, owner: next.owner, note: next.note, follow_up: next.follow_up }))
      setMessage('Saved')
    } catch (error) {
      setDraft(value)
      setMessage(error instanceof Error ? error.message : 'This change was not saved.')
    } finally { setBusy(false) }
  }
  const change = (part: Partial<Pipeline>) => setDraft((old) => ({ ...old, ...part }))
  return <li>
    <div className="ws-lead-top"><div><Link to={`/customers/${lead.id}`}><strong>{lead.name}</strong></Link>
      <span>{about(lead)}</span></div><span className="ws-fit"><Strength level={lead.fit === 'Strong' ? 3 : lead.fit === 'Good' ? 2 : 1} />{lead.fit} · {points(lead)} {points(lead) === 1 ? 'point' : 'points'}</span></div>
    <ul className="ws-why">{lead.reasons.slice(0, 1).map(why)}</ul>
    {(lead.reasons.length > 1 || lead.interest) && <details><summary>{lead.reasons.length > 1 ? `${lead.reasons.length - 1} more ${lead.reasons.length === 2 ? 'reason' : 'reasons'}` : 'More'}</summary><ul className="ws-why">{lead.reasons.slice(1).map(why)}</ul>
    {(lead.interest || lead.nearby_customers > 0) && <p className="ws-muted">{[lead.interest && `Likely interest: ${lead.interest.toLowerCase()}`,
      lead.nearby_customers > 0 && `${lead.nearby_customers} of your customers in ${lead.city}`].filter(Boolean).join(' · ')}</p>}</details>}
    <div className="ws-lead-actions">
      <label>Stage <select value={draft.stage} disabled={busy} onChange={(event) => {
        const next = { ...draft, stage: event.target.value as Stage }; setDraft(next); void save(next)
      }}>{stages.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
      <details><summary>{value.owner || value.note || value.follow_up ? [value.owner, value.follow_up && `follow up ${day(value.follow_up)}`].filter(Boolean).join(', ') || 'Note saved' : 'Add owner or note'}</summary>
        <form onSubmit={(event) => { event.preventDefault(); void save(draft) }}>
          <label>Owner <input value={draft.owner} maxLength={80} onChange={(e) => change({ owner: e.target.value })} /></label>
          <label>Follow up <input type="date" value={draft.follow_up ?? ''} onChange={(e) => change({ follow_up: e.target.value || null })} /></label>
          <label className="wide">Note <textarea rows={2} value={draft.note} maxLength={1000} onChange={(e) => change({ note: e.target.value })} /></label>
          <button className="ws-button" disabled={busy}>Save</button>
        </form></details>
      <label className="ws-pickone"><input type="checkbox" checked={picked} disabled={full && !picked} onChange={onPick} aria-label={`Compare ${lead.name}`} />Compare</label>
      <span role="status">{message}</span>
    </div>
  </li>
}

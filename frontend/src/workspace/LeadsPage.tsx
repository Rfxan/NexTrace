import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowUpRight, Check, Columns2, Info, Sparkles, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { loadLeads, saveLead, type Lead, type Pipeline, type Stage } from '../api/workspace'
import { useApi } from '../hooks/useApi'
import { useWorkspace } from '../hooks/useWorkspace'
import { day, about, useTitle } from './format'
import { Strength } from './charts'
import { Empty, ExplainBox, Heading, Loaded } from './parts'

const stages: [Stage, string][] = [['new', 'New'], ['contacted', 'Contacted'], ['qualified', 'Qualified'], ['quoted', 'Quoted'], ['won', 'Won'], ['lost', 'Lost']]

/** Computes the exact point breakdown used by workspace_service.py:prospects(). */
function leadBreakdown(lead: Lead) {
  const hasAsked = lead.reasons.some((r) => r.kind === 'Asked you')
  const items = lead.reasons.map((r) => ({
    kind: r.kind,
    text: r.text,
    points: r.kind === 'Asked you' ? 2 : 1,
    note: r.kind === 'Asked you' ? 'Direct enquiry/quote within 30d counts double (+2)' : 'Independent evidence source (+1)',
  }))
  const total = items.reduce((sum, x) => sum + x.points, 0)
  return { items, total, hasAsked }
}

export default function LeadsPage() {
  useTitle('Leads')
  const { refreshVersion, refresh } = useWorkspace()
  const state = useApi(`ws-leads:${refreshVersion}`, loadLeads)
  return <>
    <Heading title="Leads">Companies with no order from you, and the evidence that they might buy.</Heading>
    <ExplainBox title="How leads are scored &amp; ranked">
      NexTrace finds companies with <b>0 orders</b> from you and adds up independent signals:
      <b> Asked you directly (+2)</b>, <b>Website browsing (+1)</b>, <b>Similar customers in top-5 industries (+1)</b>, and <b>Current public signal (+1)</b>.
      <b> 3+ pts = Strong</b>, <b>2 pts = Good</b>, <b>1 pt = Early</b>. Use <b>Compare</b> on any 2–3 cards to see why one lead beats another.
    </ExplainBox>
    <Loaded state={state} retry={refresh}>{({ items }) => items.length ? <Board items={items} />
      : <Empty title="No leads yet">Leads appear once your customers and other companies are loaded. <Link to="/data">See your connected data</Link></Empty>}</Loaded>
  </>
}

function Board({ items }: { items: Lead[] }) {
  const [saved, setSaved] = useState<Record<number, Pipeline>>({})
  const [stage, setStage] = useState<Stage>('new')
  const [compareIds, setCompareIds] = useState<number[]>([])
  const [comparing, setComparing] = useState(false)
  const current = (lead: Lead) => saved[lead.id] ?? lead.pipeline
  const rows = items.filter((lead) => current(lead).stage === stage)
  const [shown, setShown] = useState(8)

  const rankById = useMemo(() => new Map(items.map((l, idx) => [l.id, idx + 1])), [items])
  const selectedLeads = useMemo(
    () => compareIds.map((id) => items.find((l) => l.id === id)).filter((x): x is Lead => Boolean(x)),
    [compareIds, items],
  )

  function toggleCompare(id: number) {
    setCompareIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : prev.length >= 3 ? [...prev.slice(1), id] : [...prev, id]))
  }

  return <>
    <div className="ws-filters" role="group" aria-label="Lead stage">{stages.map(([id, name]) =>
      <button key={id} aria-pressed={stage === id} onClick={() => { setStage(id); setShown(8) }}>{name} <span>{items.filter((l) => current(l).stage === id).length}</span></button>)}</div>
    {rows.length ? <><ul className="ws-leads">{rows.slice(0, shown).map((lead) => <LeadCard key={lead.id} lead={lead} rank={rankById.get(lead.id) ?? 0}
      selected={compareIds.includes(lead.id)} onToggleCompare={() => toggleCompare(lead.id)}
      value={current(lead)} onSaved={(value) => setSaved((all) => ({ ...all, [lead.id]: value }))} />)}</ul>
      {rows.length > shown && <button className="ws-button quiet" onClick={() => setShown(shown + 8)}>Show more ({rows.length - shown} left)</button>}</>
      : <Empty title="No leads at this stage">Move a lead here by changing its stage.</Empty>}

    {selectedLeads.length > 0 && (
      <div className="ws-compare-dock nx-tray-up" role="region" aria-label="Selected leads for comparison">
        <div className="ws-compare-picks">
          <Columns2 size={16} aria-hidden />
          <span>Compare ({selectedLeads.length}/3):</span>
          {selectedLeads.map((l) => (
            <button key={l.id} type="button" className="ws-chip" onClick={() => toggleCompare(l.id)}>
              <span>{l.name}</span>
              <X size={13} aria-hidden />
            </button>
          ))}
        </div>
        <div className="ws-buttons">
          <button type="button" className="ws-button small accent" disabled={selectedLeads.length < 2} onClick={() => setComparing(true)}>
            {selectedLeads.length < 2 ? 'Pick 1 more to compare' : 'Compare side-by-side'}
          </button>
          <button type="button" className="ws-button quiet small" onClick={() => { setCompareIds([]); setComparing(false) }}>Clear</button>
        </div>
      </div>
    )}

    {comparing && selectedLeads.length >= 2 && (
      <CompareModal leads={selectedLeads} rankById={rankById} pipelineOf={current} onClose={() => setComparing(false)} />
    )}
  </>
}

function LeadCard({
  lead,
  rank,
  selected,
  onToggleCompare,
  value,
  onSaved,
}: {
  lead: Lead
  rank: number
  selected: boolean
  onToggleCompare: () => void
  value: Pipeline
  onSaved: (value: Pipeline) => void
}) {
  const [draft, setDraft] = useState(value)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [showWhy, setShowWhy] = useState(false)
  const breakdown = useMemo(() => leadBreakdown(lead), [lead])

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
  return <li className={selected ? 'is-compared' : undefined}>
    <div className="ws-lead-top">
      <div>
        <div className="ws-lead-title-row">
          <span className="ws-rank-pill" title="Overall rank across all leads sorted by Fit, Direct enquiry, and Recency">#{rank}</span>
          <Link to={`/customers/${lead.id}`}><strong>{lead.name}</strong></Link>
        </div>
        <span>{about(lead)}</span>
      </div>
      <div className="ws-lead-badges">
        <button type="button" className={`ws-fit-btn ${lead.fit.toLowerCase()}`} aria-expanded={showWhy} onClick={() => setShowWhy((v) => !v)} title="See how this strength score was calculated">
          <Strength level={lead.fit === 'Strong' ? 3 : lead.fit === 'Good' ? 2 : 1} />
          <span>{lead.fit} · {breakdown.total} pts</span>
          <Info size={13} aria-hidden />
        </button>
        <button type="button" className={`ws-compare-btn${selected ? ' active' : ''}`} aria-pressed={selected} onClick={onToggleCompare}>
          {selected ? <Check size={14} aria-hidden /> : <Columns2 size={14} aria-hidden />}
          <span>{selected ? 'Comparing' : 'Compare'}</span>
        </button>
      </div>
    </div>

    {showWhy && (
      <div className="ws-fit-breakdown nx-explain-in">
        <div className="ws-fit-head">
          <strong>Why {lead.name} is rated “{lead.fit}” ({breakdown.total} {breakdown.total === 1 ? 'point' : 'points'})</strong>
          <span>Rule: 3+ = Strong · 2 = Good · 1 = Early</span>
        </div>
        <ul>
          {breakdown.items.map((item) => (
            <li key={item.kind}>
              <span className="ws-tag">{item.kind}</span>
              <span>{item.note}</span>
              <b>+{item.points}</b>
            </li>
          ))}
        </ul>
      </div>
    )}

    <ul className="ws-why">{lead.reasons.map((reason) => <li key={reason.kind}><strong>{reason.kind}</strong> {reason.text}</li>)}</ul>
    {(lead.interest || lead.nearby_customers > 0) && <p className="ws-muted">{[lead.interest && `Likely interest: ${lead.interest.toLowerCase()}`,
      lead.nearby_customers > 0 && `${lead.nearby_customers} of your customers in ${lead.city}`].filter(Boolean).join(' · ')}</p>}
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
      <span role="status">{message}</span>
    </div>
  </li>
}

function CompareModal({
  leads,
  rankById,
  pipelineOf,
  onClose,
}: {
  leads: Lead[]
  rankById: Map<number, number>
  pipelineOf: (lead: Lead) => Pipeline
  onClose: () => void
}) {
  const ordered = [...leads].sort((a, b) => (rankById.get(a.id) ?? 999) - (rankById.get(b.id) ?? 999))
  const top = ordered[0], runner = ordered[1]
  const topScore = leadBreakdown(top), runnerScore = leadBreakdown(runner)
  const deltaSummary =
    topScore.total > runnerScore.total
      ? `${top.name} (#${rankById.get(top.id)}) outranks ${runner.name} (#${rankById.get(runner.id)}) with ${topScore.total} evidence points vs ${runnerScore.total}${topScore.hasAsked && !runnerScore.hasAsked ? ', boosted by a direct quote/enquiry (+2)' : ''}.`
      : `${top.name} (#${rankById.get(top.id)}) ranks ahead of ${runner.name} (#${rankById.get(runner.id)}) on tie-breakers: ${topScore.hasAsked ? 'direct enquiry priority and ' : ''}more recent buyer activity or stronger signal depth.`

  const reasonText = (lead: Lead, kind: string) => lead.reasons.find((r) => r.kind === kind)?.text

  return createPortal(
    <div className="ws-drawer-backdrop ws-compare-backdrop nx-backdrop" role="dialog" aria-modal="true" aria-labelledby="compare-title" onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <section className="ws-compare-modal nx-tray-up">
        <header className="ws-drawer-head">
          <div>
            <span className="ws-drawer-eyebrow">Lead Differentiation</span>
            <h2 id="compare-title">Compare leads side-by-side</h2>
          </div>
          <button type="button" className="ws-icon-btn" aria-label="Close comparison" onClick={onClose}><X size={18} /></button>
        </header>

        <div className="ws-compare-summary">
          <Sparkles size={16} aria-hidden />
          <p>{deltaSummary}</p>
        </div>

        <div className="ws-compare-scroll">
          <table className="ws-compare-table">
            <thead>
              <tr>
                <th scope="col">Criteria</th>
                {ordered.map((lead, idx) => (
                  <th key={lead.id} scope="col">
                    <div className="ws-compare-col-head">
                      <span className={`ws-tag ${idx === 0 ? 'good' : ''}`}>Rank #{rankById.get(lead.id)}</span>
                      <Link to={`/customers/${lead.id}`} onClick={onClose}>{lead.name}</Link>
                      <small>{about(lead)}</small>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">Fit &amp; Score</th>
                {ordered.map((lead) => {
                  const b = leadBreakdown(lead)
                  return (
                    <td key={lead.id}>
                      <span className="ws-fit-inline"><Strength level={lead.fit === 'Strong' ? 3 : lead.fit === 'Good' ? 2 : 1} /><strong>{lead.fit}</strong> ({b.total} pts)</span>
                    </td>
                  )
                })}
              </tr>
              <tr>
                <th scope="row">Direct Enquiry (≤30d)</th>
                {ordered.map((lead) => {
                  const asked = reasonText(lead, 'Asked you')
                  return <td key={lead.id}>{asked ? <span className="ws-tag good">{asked} (+2)</span> : <span className="ws-muted">None yet</span>}</td>
                })}
              </tr>
              <tr>
                <th scope="row">Product Need / Interest</th>
                {ordered.map((lead) => (
                  <td key={lead.id}>{lead.interest ? <strong>{lead.interest}</strong> : <span className="ws-muted">General / inferred</span>}</td>
                ))}
              </tr>
              <tr>
                <th scope="row">Website Browsing (≤90d)</th>
                {ordered.map((lead) => (
                  <td key={lead.id}>{reasonText(lead, 'Browsing') ?? <span className="ws-muted">No recent visits</span>}</td>
                ))}
              </tr>
              <tr>
                <th scope="row">Public Signals</th>
                {ordered.map((lead) => (
                  <td key={lead.id}>{reasonText(lead, 'Public signal') ?? <span className="ws-muted">None active</span>}</td>
                ))}
              </tr>
              <tr>
                <th scope="row">Peer Proof &amp; Area</th>
                {ordered.map((lead) => (
                  <td key={lead.id}>
                    <div>{reasonText(lead, 'Similar customers') ?? '—'}</div>
                    {lead.nearby_customers > 0 && <small className="ws-muted">{lead.nearby_customers} existing customers in {lead.city}</small>}
                  </td>
                ))}
              </tr>
              <tr>
                <th scope="row">Pipeline Stage</th>
                {ordered.map((lead) => (
                  <td key={lead.id}><span className="ws-tag">{stages.find(([id]) => id === pipelineOf(lead).stage)?.[1] ?? 'New'}</span></td>
                ))}
              </tr>
              <tr>
                <th scope="row">Full Brief</th>
                {ordered.map((lead) => (
                  <td key={lead.id}>
                    <Link className="ws-plain" to={`/customers/${lead.id}`} onClick={onClose}>
                      Open customer profile <ArrowUpRight size={14} style={{ display: 'inline', verticalAlign: 'text-bottom' }} />
                    </Link>
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>,
    document.body,
  )
}

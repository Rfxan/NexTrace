import { useMemo, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { loadBrief, type Brief, type Lead } from '../api/workspace'
import { useApi } from '../hooks/useApi'
import { MOST_POINTS, points, whyAhead } from './compare'
import { Meter, StageTrack } from './charts'
import { about, ago } from './format'
import { Loaded, Tag } from './parts'

const reason = (lead: Lead, ...kinds: string[]) => lead.reasons.find((r) => kinds.includes(r.kind))?.text

/** Two or three leads side by side. `leads` keeps the order of the lead list, best first. */
export function CompareLeads({ leads, onClose }: { leads: Lead[]; onClose: () => void }) {
  const ids = leads.map((l) => l.id).join()
  const load = useMemo(() => (signal: AbortSignal) => Promise.all(ids.split(',').map((id) => loadBrief(id)(signal))), [ids])
  const state = useApi(`compare:${ids}`, load)
  const row = (name: string, note: string, cell: (lead: Lead) => ReactNode) =>
    <tr><th scope="row">{name}<span>{note}</span></th>{leads.map((l) => <td key={l.id}>{cell(l) ?? <i>No evidence</i>}</td>)}</tr>
  return <section className="ws-compare" aria-label="Lead comparison">
    <div className="ws-compare-top"><h2>Why call {leads[0].name} first?</h2><button className="ws-plain" onClick={onClose}>Back to all leads</button></div>
    <ol>{leads.slice(1).map((l, i) => <li key={l.id}><strong>{leads[i].name}</strong> is above <strong>{l.name}</strong> because {whyAhead(leads[i], l)}.</li>)}</ol>
    <div className="ws-compare-scroll" tabIndex={0} role="group" aria-label="Comparison table"><table>
      <thead><tr><th scope="col"><span className="sr-only">What is compared</span></th>{leads.map((l) => <th key={l.id} scope="col"><Link to={`/customers/${l.id}`}>{l.name}</Link><span>{about(l)}</span></th>)}</tr></thead>
      <tbody>
        {row('Strength', 'Points of evidence', (l) => <><Tag>{l.fit}</Tag> <b>{points(l)} of {MOST_POINTS}</b><Meter value={points(l) / MOST_POINTS} tone={l.fit === 'Strong' ? 'good' : l.fit === 'Good' ? 'warn' : 'rest'} /></>)}
        {row('Likely needs', 'Products to offer', (l) => <Needs lead={l} state={state} />)}
        {row('Similar customers', '1 point, for 3 or more in a top industry', (l) => reason(l, 'Similar customers'))}
        {row('Interest in you', '1 point, or 2 if they asked recently', (l) => reason(l, 'Asked you', 'Browsing'))}
        {row('Public signal', '1 point', (l) => reason(l, 'Public signal'))}
        {row('Buying stage', 'From recent activity', (l) => { const s = state.data?.find((b) => b.company.id === l.id)?.stage; return s ? <><StageTrack step={s.step} name={s.name} /><span>{s.why}</span></> : '…' })}
        {row('Latest activity', 'Newer ranks higher', (l) => l.last_seen_days < 9999 ? ago(l.last_seen_days) : undefined)}
        {row('Your customers nearby', 'Useful for a visit, no points', (l) => l.city ? `${l.nearby_customers} in ${l.city}` : 'City unknown')}
      </tbody></table></div>
    <p className="ws-muted">Points say how much evidence there is, not how likely a sale is. <Link to="/how?part=leads">See how leads are ranked</Link></p>
  </section>
}

function Needs({ lead, state }: { lead: Lead; state: Parameters<typeof Loaded<Brief[]>>[0]['state'] }) {
  if (state.error) return <>Could not be loaded</>
  if (!state.data) return <>…</>
  const found = state.data.find((b) => b.company.id === lead.id)?.pitches.slice(0, 2) ?? []
  if (!found.length) return <>{lead.interest ?? <i>Not known yet, so ask</i>}</>
  return <ul>{found.map((p) => <li key={p.product}><b>{p.product}</b><span>{p.because.join(', ')}</span></li>)}</ul>
}

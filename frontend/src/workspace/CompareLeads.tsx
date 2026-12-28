import { useMemo } from 'react'
import { loadBrief, type Brief, type Lead } from '../api/workspace'
import { useApi } from '../hooks/useApi'
import { StageTrack } from './charts'
import type { Loaded } from './parts'

export function ComparisonContext({ leads }: { leads: Lead[] }) {
  const ids = leads.map((l) => l.id).join()
  const load = useMemo(() => (signal: AbortSignal) => Promise.all(ids.split(',').map((id) => loadBrief(id)(signal))), [ids])
  const state = useApi(`compare:${ids}`, load)
  return <>
    <tr><th scope="row">Likely needs</th>{leads.map(l => <td key={l.id}><Needs lead={l} state={state} /></td>)}</tr>
    <tr><th scope="row">Buying stage</th>{leads.map(l => {
      const stage = state.data?.find(b => b.company.id === l.id)?.stage
      return <td key={l.id}>{stage ? <><StageTrack step={stage.step} name={stage.name} />{stage.why}</> : state.loading ? 'Loading…' : 'Unavailable'}</td>
    })}</tr>
  </>
}

function Needs({ lead, state }: { lead: Lead; state: Parameters<typeof Loaded<Brief[]>>[0]['state'] }) {
  if (state.error) return <>Could not be loaded</>
  if (!state.data) return <>…</>
  const found = state.data.find((b) => b.company.id === lead.id)?.pitches.slice(0, 2) ?? []
  if (!found.length) return <>{lead.interest ?? <i>Not known yet, so ask</i>}</>
  return <ul>{found.map((p) => <li key={p.product}><b>{p.product}</b><span>{p.because.join(', ')}</span></li>)}</ul>
}

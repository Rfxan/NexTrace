import { Fragment, useState } from 'react'
import type { Discovery, Lead } from '../api/workspace'
import { Metrics, Points } from './IndustryValues'
import { industryOf } from './format'

export type LeadActions = {
  selected: number[]
  toggle: (id: number) => void
  inspect: (id: number, records: boolean) => void
  compare: () => void
}
type Props = LeadActions & { data: Discovery; industry: string; calculate: (name: string) => void }
const unqualified = 'Insufficient evidence'

function Impact({ data, lead, calculate, inspect, selected, toggle }: Omit<Props, 'industry' | 'compare'> & { lead: Lead }) {
  const impact = lead.industry_impact
  const added = selected.includes(lead.id)
  const name = lead.industry?.trim() ?? ''
  const benchmark = data.benchmarks.find(b => b.industry === name)
  function score(label: string, value: number, priority: string) {
    return <div><strong>{label}</strong>
      <div><b>{value}</b>/{data.industry_rules.score_maximum}</div>
      <span className={value ? 'ld-badge' : 'ld-muted'} data-priority={priority}>{priority}</span>
    </div>
  }
  return <div className="ir-impact">
    <h3>{lead.name}</h3>
    <div className="ir-equation">
      {score('Without industry relevance', impact.without_score, impact.without_priority ?? unqualified)}
      <div>Industry contribution<Points value={impact.points} words /></div>
      {score('With industry relevance', lead.score, lead.priority)}
    </div>
    <p><strong>{impact.points ? 'Why this score' : 'Why no points'} · </strong>{lead.industry_issue || benchmark?.reason}
      {!impact.points && ' This company receives no industry contribution.'}</p>
    <div className="ld-controls">
      <button className="ld-btn primary" onClick={() => inspect(lead.id, false)}>View full lead details</button>
      <button className="ld-btn" onClick={() => inspect(lead.id, true)}>View supporting evidence</button>
      {benchmark && <button className="ld-btn ir-calculate" onClick={() => calculate(name)}>View industry calculation</button>}
      <button className="ld-btn" disabled={!added && selected.length === 3} onClick={() => toggle(lead.id)}>
        {added ? 'Remove from comparison' : 'Add to comparison'}</button>
    </div>
  </div>
}

export function AffectedLeads(props: Props) {
  const { data, industry, selected, compare } = props
  const [filter, setFilter] = useState('all')
  const [shown, show] = useState(20)
  const [expanded, expand] = useState<number>()
  const benchmark = data.benchmarks.find(b => b.industry === industry)
  const scope = data.items.filter(l => industry ? l.industry?.trim() === industry : l.industry_impact.points > 0)
  const affected = scope.filter(l => l.industry_impact.points > 0)
  const changed = affected.filter(l => l.industry_impact.changed)
  const qualified = changed.filter(l => !l.industry_impact.without_priority).length
  const sum = affected.reduce((total, l) => total + l.industry_impact.points, 0)
  const rows = filter === 'all' ? scope : filter === 'changed' ? changed : affected.filter(l => !l.industry_impact.changed)
  return <>
    <Metrics items={[
      ['Receiving industry points', affected.length, 'All leads with a positive contribution in the selected industries, before the priority filter.'],
      ['Higher priority', changed.length, (changed.length - qualified) + ' move up a scored band. ' + qualified + ' qualify only with industry points. Both are included.'],
      ['Average added points', affected.length ? (sum / affected.length).toFixed(2) : '—', 'Average across leads receiving industry points, before the priority filter.'],
      ['Maximum available', data.industry_rules.maximum + ' points'],
    ]} />
    {benchmark && !benchmark.eligible && <p className="ir-warn">{benchmark.reason} Matching companies receive no industry contribution.</p>}
    <div className="ir-toolbar">
      <label>Priority impact<select value={filter} onChange={e => { setFilter(e.target.value); expand(undefined); show(20) }}>
        <option value="all">All matching leads</option>
        <option value="changed">Priority changes</option>
        <option value="same">Score changes only</option>
      </select></label>
      <span role="status">{rows.length} of {scope.length} leads · Same evaluation with and without industry points</span>
    </div>
    {!rows.length ? <p className="ir-empty">{!scope.length && industry ? 'No prospective companies currently match this industry.' :
      'No leads match this selection. Try another industry or priority filter.'}</p> :
      <table className="ir-stack ir-leads" aria-label="Industry contribution by lead">
        <thead><tr><th>Company</th><th>Industry</th><th className="ir-num">Without industry relevance</th>
          <th className="ir-num">Industry points</th><th className="ir-num">With industry relevance</th><th>Priority change</th><th>Details</th></tr></thead>
        <tbody>{rows.slice(0, shown).map(lead => {
          const { industry_impact: impact } = lead
          const open = expanded === lead.id
          return <Fragment key={lead.id}>
            <tr className={open ? 'ir-selected' : undefined}>
              <th scope="row">{lead.name}</th><td data-label="Industry">{industryOf(lead)}</td>
              <td data-label="Without industry relevance" className="ir-num">{impact.without_score}</td>
              <td data-label="Industry points" className="ir-num"><Points value={impact.points} /></td>
              <td data-label="With industry relevance" className="ir-num"><strong>{lead.score}</strong></td>
              <td data-label="Priority change">{impact.changed ? (impact.without_priority ?? unqualified) + ' → ' + lead.priority : lead.priority + ' · unchanged'}</td>
              <td><button className="ld-text" aria-expanded={open} onClick={() => expand(open ? undefined : lead.id)}>{open ? 'Hide lead' : 'View lead'}</button></td>
            </tr>
            {open && <tr className="ir-detail"><td colSpan={7}><Impact {...props} lead={lead} /></td></tr>}
          </Fragment>
        })}</tbody>
      </table>}
    {rows.length > shown && <button className="ld-btn ld-more" onClick={() => show(shown + 20)}>Show more leads</button>}
    {!!selected.length && <div className="ld-line ir-compare">
      <span role="status">{selected.length}/3 selected · {selected.length === 1 ? 'Add another lead to compare' : 'Selected across Lead Discovery'}</span>
      <button className="ld-btn primary" disabled={selected.length < 2} onClick={compare}>Compare leads</button>
    </div>}
  </>
}

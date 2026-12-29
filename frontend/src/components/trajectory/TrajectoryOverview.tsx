import { ArrowRight, History, Radio, Sparkles } from 'lucide-react'
import type { TrajectoryOverviewResponse, TemporalCoverage } from '../../api/trajectoryTypes'
import type { TrajectoryView } from '../../lib/trajectoryQuery'
import { money, timestamp } from '../../lib/accountFormat'
import { label } from '../../lib/format'
import { TemporalPanel, TrajectoryEvidence } from './TrajectoryShared'

export function Coverage({ coverage }: { coverage: TemporalCoverage }) {
  const ranges = [
    ['Primary event time', coverage.timeline_primary_time_range],
    ['Observed event time', coverage.observed_event_time_range],
    ['Recording time', coverage.recording_time_range],
    ['Data up to', coverage.evaluation_time_range],
  ] satisfies Array<[string, TemporalCoverage['timeline_primary_time_range']]>
  return <TemporalPanel title="What the records cover" note="Available observations, not continuous history or a company founding date.">
    <table className="nx-ledger"><thead><tr><th>Date range</th><th>First</th><th>Last</th></tr></thead>
      <tbody>{ranges.map(([name, range]) => <tr key={name}><th scope="row">{name}</th>
        <td data-label="First">{range.minimum ? timestamp(range.minimum) : 'Unavailable'}</td>
        <td data-label="Last">{range.maximum ? timestamp(range.maximum) : 'Unavailable'}</td>
      </tr>)}</tbody></table>
    <p className="trajectory-footnote">{coverage.recording_note} Evaluation coverage may extend beyond the reference because retained knowledge is inspectable.</p>
  </TemporalPanel>
}
export function TrajectoryOverview({ data, select, navigate }: { data: TrajectoryOverviewResponse; select: (view: TrajectoryView) => void; navigate: (section: string) => void }) {
  const { past, present, future } = data
  return <div className="trajectory-stack">
    <div className="nx-phases">
      <button onClick={() => select('past')}><span><History size={17}/>Completed sales <ArrowRight size={16}/></span>
        <strong>{money(past.purchases.completed_value_paise, past.purchases.currency)}</strong>
        {past.purchases.completed_order_count} of {past.purchases.order_count} orders completed</button>
      <button onClick={() => select('present')}><span><Radio size={17}/>Last {present.recent_activity.window_days} days <ArrowRight size={16}/></span>
        <strong>{present.recent_activity.summary.event_count} website {present.recent_activity.summary.event_count === 1 ? 'event' : 'events'}</strong>
        {present.recent_activity.summary.session_count} browsing {present.recent_activity.summary.session_count === 1 ? 'session' : 'sessions'}</button>
      <button onClick={() => select('future')}><span><Sparkles size={17}/>Saved opportunities <ArrowRight size={16}/></span>
        <strong>{future.stored_product_opportunity_count} product {future.stored_product_opportunity_count === 1 ? 'suggestion' : 'suggestions'}</strong>
        {future.eligible_project_product_match_count} of {future.stored_project_product_match_count} project matches eligible</button>
    </div>
    <details className="adv-more"><summary>Sellers, dates and evidence</summary><div className="trajectory-stack">
    <p className="trajectory-interpretation">{data.interpretation}</p>
    <div className="trajectory-two-columns">
      <TemporalPanel title="Purchase attribution" note="Only paid or fulfilled orders count. Orders with no supplier on record stay unassigned, and currencies are never added together.">
        {past.purchases.by_supplier_and_currency.length ? <div className="trajectory-table-scroll"><table><caption>Completed orders by seller and currency</caption><thead><tr><th>Seller</th><th>Currency</th><th>Completed orders</th><th>Purchase value</th></tr></thead><tbody>{past.purchases.by_supplier_and_currency.map((row) => <tr key={`${row.seller_company_id}:${row.currency}`}><td>{row.seller_company_id ? `Company #${row.seller_company_id}` : 'Unattributed seller'}</td><td>{row.currency}</td><td>{row.completed_order_count}</td><td>{money(row.completed_value_paise, row.currency)}</td></tr>)}</tbody></table></div> : <p>No completed orders up to this date.</p>}
        <div className="trajectory-links"><button className="button secondary" onClick={() => navigate('purchases')}>Open purchases</button><button className="button secondary" onClick={() => navigate('activity')}>Open activity</button></div>
      </TemporalPanel>
      <TemporalPanel title="Present observation window" note="Observed engagement is not verified current demand.">
        <dl className="trajectory-facts"><div><dt>Inclusive start</dt><dd>{timestamp(present.recent_activity.window_from)}</dd></div><div><dt>Inclusive end</dt><dd>{timestamp(present.recent_activity.window_to)}</dd></div><div><dt>Sessions in window</dt><dd>{present.recent_activity.summary.session_count}</dd></div></dl>
        <div className="trajectory-state-counts">{present.relationship_nature_counts.map((row) => <span key={row.state}>{label(row.state)} relationships <strong>{row.count}</strong></span>)}</div>
      </TemporalPanel>
    </div>
    <Coverage coverage={data.coverage} />
    <TemporalPanel title="Account provenance" note="The bounded preview is separate from complete availability counts."><TrajectoryEvidence evidence={data.evidence} /></TemporalPanel>
    </div></details>
  </div>
}

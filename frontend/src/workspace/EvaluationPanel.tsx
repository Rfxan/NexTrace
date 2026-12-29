import { useState } from 'react'
import { Check, Minus, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { loadWhatToSellEvaluation, type EvalMetric, type EvalStrategy, type EvalWorkedExample, type WhatToSellEvaluation } from '../api/workspace'
import { useApi } from '../hooks/useApi'
import { day } from './format'

type ScopeKey = 'overall' | 'repeat' | 'first_time'
const SCOPES: [ScopeKey, string][] = [
  ['overall', 'All purchases'],
  ['repeat', 'Repeat purchases'],
  ['first_time', 'First-time products'],
]

function fmtMetric(metric: EvalMetric) {
  if (metric.value === null) return `N/A (${metric.numerator}/${metric.denominator})`
  return `${(metric.value * 100).toFixed(1)}% (${metric.numerator}/${metric.denominator})`
}

function ExampleCard({ item, kind }: { item: EvalWorkedExample; kind: 'hit' | 'miss' }) {
  return (
    <article className={`nx-eval-example${kind === 'hit' ? ' is-hit' : ' is-miss'}`}>
      <div className="nx-eval-example-head">
        <strong>{item.company}</strong>
        <span className={`nx-type-pill ${kind === 'hit' ? 'new' : 'repeat'}`}>
          {kind === 'hit' ? <Check size={12} aria-hidden /> : <Minus size={12} aria-hidden />}
          {kind === 'hit' ? `${item.hits.length} match${item.hits.length === 1 ? '' : 'es'}` : 'No match'}
        </span>
      </div>
      <div className="nx-eval-example-grid">
        <div>
          <small>We suggested</small>
          <ul>
            {item.predicted.map((p) => (
              <li key={p.id}>
                <span>{p.name}</span>
                <b>{p.score.toFixed(1)}</b>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <small>They then bought</small>
          <ul>
            {item.purchased.map((p) => (
              <li key={p.id}>
                <span>{p.name}</span>
                <em>{p.type === 'repeat' ? 'Repeat' : 'First-time'}</em>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </article>
  )
}

const names: Record<string, string> = { nextrace: 'NexTrace', bestsellers: 'Always suggest best sellers', recent: 'Repeat their last purchases' }

/** What to sell, tested on orders that had already happened. Every number comes from the saved report. */
export function EvaluationPanel({ close }: { close: () => void }) {
  const state = useApi('ws-eval-what-to-sell', loadWhatToSellEvaluation)
  const [scope, setScope] = useState<ScopeKey>('overall')
  const [size, setSize] = useState('3')
  const data = state.data
  return <section className="nx-eval-panel" aria-label="Test on past orders">
    <div className="nx-eval-head"><div><h3>Would it have been right?</h3>
      <p className="nx-eval-sub">We hid the last {data?.window_days ?? 90} days of orders, made suggestions, then checked what customers bought.</p></div>
      <button type="button" className="nx-eval-close" onClick={close} aria-label="Hide the test"><X size={15} aria-hidden /> Hide</button></div>
    {state.loading ? <p className="ws-muted">Loading the test…</p> : state.error ? <p className="ws-error" role="alert">{state.error.message}</p>
      : !data || data.status !== 'ok' ? <div className="nx-sell-empty"><strong>No test has been run yet</strong><p>{data?.reason}</p></div>
        : <Report data={data} scope={scope} setScope={setScope} size={size} setSize={setSize} />}
  </section>
}

function Report({ data, scope, setScope, size, setSize }: { data: WhatToSellEvaluation; scope: ScopeKey; setScope: (s: ScopeKey) => void; size: string; setSize: (s: string) => void }) {
  const rates = data.hit_rates?.[size], rate = (s: EvalStrategy) => rates?.[s.id]?.[scope] ?? s[scope].hit_rate_at_k
  const best = Math.max(...data.strategies.map((s) => rate(s).value ?? 0)), ours = data.strategies.find((s) => s.id === 'nextrace')
  const mine = ours ? rate(ours) : undefined, beaten = data.strategies.filter((s) => s.id !== 'nextrace' && (rate(s).value ?? 0) > (mine?.value ?? 0))
  return <>
    {data.is_synthetic && <p className="nx-eval-note"><b>Sample data.</b> This shows the method works. It does not show how well it would do for a real business.</p>}
    <div className="nx-eval-choose">
      <div className="nx-eval-scopes" role="group" aria-label="Which purchases">{SCOPES.map(([key, label]) => <button key={key} type="button" aria-pressed={scope === key} onClick={() => setScope(key)}>{label}</button>)}</div>
      {data.hit_rates && <label>Suggestions checked <select value={size} onChange={(e) => setSize(e.target.value)}>{Object.keys(data.hit_rates).map((k) => <option key={k} value={k}>{k === '1' ? 'First only' : `First ${k}`}</option>)}</select></label>}
    </div>
    <ul className="nx-eval-bars" aria-label="Customers who bought something we suggested">{data.strategies.map((s) => { const r = rate(s)
      return <li key={s.id} className={s.id === 'nextrace' ? 'ours' : ''}><strong>{names[s.id] ?? s.label}</strong><span className="nx-sell-track" aria-hidden><i style={{ width: `${(r.value ?? 0) * 100}%` }} /></span>
        <b>{r.value === null ? 'None' : `${Math.round(r.value * 100)}%`} <small>{r.numerator} of {r.denominator}</small></b></li> })}</ul>
    <p className="nx-eval-read">{mine && <>Of {mine.denominator} customers who bought{scope === 'first_time' ? ' something new' : scope === 'repeat' ? ' something again' : ''}, {mine.numerator} bought a product we had suggested. </>}
      {beaten.length ? <b>{beaten.map((s) => names[s.id] ?? s.label).join(' and ')} did better here.</b> : mine && mine.value === best && data.strategies.some((s) => s.id !== 'nextrace' && rate(s).value === best) ? <b>A simple rule did just as well here.</b> : null}</p>
    <details className="nx-eval-gaps"><summary>How we tested this</summary><ol>
      <li>Go back to {data.cutoff && day(data.cutoff)}.</li><li>Use only your sales and records known by that day.</li><li>Rank products with the same calculation What to sell uses.</li>
      <li>Compare with completed orders up to {data.window_end && day(data.window_end)}.</li><li>Do the same for two simple rules, to see if NexTrace adds anything.</li></ol>
      {data.counts && data.exclusions && ours && <p>{data.counts.eligible_customers} customers and {data.counts.eligible_products} products were tested. {data.counts.customers_with_outcomes} customers bought in that time, and only they can be a match.
        {' '}{ours.overall.customers_with_empty_predictions} had too little history for a suggestion. {data.exclusions.post_cutoff_record_links} record matches and {data.exclusions.late_observed_pre_cutoff_orders} late {data.exclusions.late_observed_pre_cutoff_orders === 1 ? 'order' : 'orders'} were left out, because they were not known yet.</p>}
      <p>This tests What to sell only. Matching companies has its own test on <Link className="ws-plain" to="/data/accuracy">Accuracy</Link>. The lead score has not been tested, because no lead results have been recorded.</p></details>
    {(data.worked_examples.hits.length > 0 || data.worked_examples.misses.length > 0) && <details className="nx-eval-gaps"><summary>See one right and one wrong</summary><div className="nx-eval-examples-grid">
      {data.worked_examples.hits.slice(0, 1).map((x) => <ExampleCard key={x.company_id} item={x} kind="hit" />)}{data.worked_examples.misses.slice(0, 1).map((x) => <ExampleCard key={x.company_id} item={x} kind="miss" />)}</div></details>}
    <details className="nx-eval-gaps"><summary>All measures and limits</summary>
          <div className="nx-eval-table-wrap">
            <table className="nx-eval-table">
              <thead>
                <tr>
                  <th scope="col">Strategy</th>
                  <th scope="col">Hit Rate@3</th>
                  <th scope="col">Precision@3</th>
                  <th scope="col">Recall@3</th>
                  <th scope="col">Coverage</th>
                  <th scope="col">Hits / Misses</th>
                </tr>
              </thead>
              <tbody>
                {data.strategies.map((strat) => {
                  const m = strat[scope]
                  return (
                    <tr key={strat.id} className={strat.id === 'nextrace' ? 'is-primary' : ''}>
                      <th scope="row">
                        <strong>{strat.label}</strong>
                        <small>{strat.description}</small>
                      </th>
                      <td>{fmtMetric(m.hit_rate_at_k)}</td>
                      <td>{fmtMetric(m.precision_at_k)}</td>
                      <td>{fmtMetric(m.recall_at_k)}</td>
                      <td>{fmtMetric(m.coverage)}</td>
                      <td>{m.hit_customers} / {m.miss_customers}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
      <p>Rules: {data.scoring_policy}. Test: {data.policy_version}. {data.run_timestamp && `Run ${day(data.run_timestamp)}.`}</p>
      <ul>{[...data.reconstruction_gaps, ...data.caveats].map((g) => <li key={g}>{g}</li>)}</ul></details>
  </>
}

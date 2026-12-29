import { useState } from 'react'
import { Check, Minus, X } from 'lucide-react'
import { loadWhatToSellEvaluation, type EvalMetric, type EvalWorkedExample } from '../api/workspace'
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
          {kind === 'hit' ? `${item.hits.length} hit${item.hits.length === 1 ? '' : 's'}` : 'Miss (0 hits)'}
        </span>
      </div>
      <div className="nx-eval-example-grid">
        <div>
          <small>Predicted top 3 (at cutoff)</small>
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
          <small>Purchased in outcome window</small>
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

export function EvaluationPanel({ close }: { close: () => void }) {
  const state = useApi('ws-eval-what-to-sell', loadWhatToSellEvaluation)
  const [scope, setScope] = useState<ScopeKey>('overall')

  return (
    <section className="nx-eval-panel" aria-label="Historical evaluation of What to sell">
      <div className="nx-eval-head">
        <div>
          <h3>Historical evaluation (read-only)</h3>
          <p className="nx-eval-sub">Retrospective check against simple baselines — not trained ML or real-world accuracy.</p>
        </div>
        <button type="button" className="nx-eval-close" onClick={close} aria-label="Hide evaluation">
          <X size={15} aria-hidden /> Hide
        </button>
      </div>

      {state.loading ? (
        <p className="ws-muted">Loading evaluation report…</p>
      ) : state.error ? (
        <p className="ws-error" role="alert">{state.error.message}</p>
      ) : !state.data || state.data.status !== 'ok' ? (
        <div className="nx-sell-empty">
          <strong>Evaluation data not available yet</strong>
          <p>{state.data?.reason ?? 'Run the local evaluation CLI to generate a read-only historical report.'}</p>
          <p className="ws-muted">No scores or benchmark numbers are fabricated when data is missing.</p>
        </div>
      ) : (
        <>
          <div className="nx-eval-meta">
            <span className="nx-rank-pill first">
              {state.data.is_synthetic ? 'Controlled synthetic demonstration' : 'Historical dataset'}
            </span>
            {state.data.cutoff && state.data.window_end && (
              <span>
                Cutoff <strong>{day(state.data.cutoff)}</strong> → Window <strong>{day(state.data.window_end)}</strong> ({state.data.window_days}d)
              </span>
            )}
            <span>Policy <strong>{state.data.policy_version}</strong></span>
            {state.data.run_timestamp && <span>Run <strong>{day(state.data.run_timestamp)}</strong></span>}
          </div>

          {state.data.counts && state.data.exclusions && (
            <p className="nx-eval-counts">
              Evaluated <strong>{state.data.counts.eligible_customers}</strong> eligible customers and{' '}
              <strong>{state.data.counts.eligible_products}</strong> products ({state.data.counts.outcome_orders} outcome orders across{' '}
              {state.data.counts.customers_with_outcomes} buying customers). Excluded{' '}
              <strong>{state.data.exclusions.post_cutoff_record_links}</strong> post-cutoff links and{' '}
              <strong>{state.data.exclusions.late_observed_pre_cutoff_orders}</strong> late-observed order(s). Stored opportunities were never read.
            </p>
          )}

          <div className="nx-eval-scopes" role="group" aria-label="Outcome type">
            {SCOPES.map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={scope === key}
                onClick={() => setScope(key)}
              >
                {label}
              </button>
            ))}
          </div>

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
                {state.data.strategies.map((strat) => {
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

          {(state.data.worked_examples.hits.length > 0 || state.data.worked_examples.misses.length > 0) && (
            <div className="nx-eval-examples">
              <h4>Worked examples (prediction vs actual purchase)</h4>
              <div className="nx-eval-examples-grid">
                {state.data.worked_examples.hits.slice(0, 1).map((ex) => (
                  <ExampleCard key={`hit-${ex.company_id}`} item={ex} kind="hit" />
                ))}
                {state.data.worked_examples.misses.slice(0, 1).map((ex) => (
                  <ExampleCard key={`miss-${ex.company_id}`} item={ex} kind="miss" />
                ))}
              </div>
            </div>
          )}

          <details className="nx-eval-gaps">
            <summary>Known snapshot gaps &amp; honest limitations ({state.data.reconstruction_gaps.length + state.data.caveats.length})</summary>
            <ul>
              {state.data.reconstruction_gaps.map((g) => <li key={g}>{g}</li>)}
              {state.data.caveats.map((c) => <li key={c}>{c}</li>)}
            </ul>
          </details>
        </>
      )}
    </section>
  )
}

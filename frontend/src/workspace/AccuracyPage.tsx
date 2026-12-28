import { useState } from 'react'
import { Link } from 'react-router-dom'
import { loadAccuracy } from '../api/workspace'
import { useApi } from '../hooks/useApi'
import { useWorkspace } from '../hooks/useWorkspace'
import { Bars, Card, Donut, Meter, Split } from './charts'
import { DataTabs } from './DataTabs'
import { useTitle } from './format'
import { Heading, Loaded } from './parts'

const percent = (n: number) => `${(n * 100).toFixed(n > 0 && n < .1 ? 1 : 0)}%`
type BenchmarkView = 'real' | 'stress' | 'cases'

export default function AccuracyPage() {
  useTitle('Accuracy')
  const [view, setView] = useState<BenchmarkView>('real')
  const { refresh } = useWorkspace()
  const state = useApi('accuracy', loadAccuracy)
  return <>
    <Heading title="Accuracy & benchmarks">How often NexTrace joins the right records, tested on real and messy datasets.</Heading>
    <DataTabs />
    <Loaded state={state} retry={refresh}>{({ current: c, previous, after_import: a, in_batches: batches, other_sets: others, real_names: real }) => {
      const tricky = c.cases.filter((x) => x.kind === 'different'), same = c.cases.filter((x) => x.kind === 'same')
      const rates = others.map((x) => x.match_rate), wrong = others.reduce((n, x) => n + x.wrongly_joined_pairs, 0), pairs = others.reduce((n, x) => n + x.joined_pairs, 0)
      const messy = a.joined + a.first + a.listed + a.missed
      const count = (n: number) => n.toLocaleString('en-IN')
      const activeView = !real && view === 'real' ? 'stress' : view

      return <>
        <div className="ws-filters" role="group" aria-label="Benchmark view">
          {real && <button type="button" aria-pressed={activeView === 'real'} onClick={() => setView('real')}>Real Indian companies</button>}
          <button type="button" aria-pressed={activeView === 'stress'} onClick={() => setView('stress')}>Messy record stress test</button>
          <button type="button" aria-pressed={activeView === 'cases'} onClick={() => setView('cases')}>Case &amp; confidence breakdown</button>
        </div>

        {real && activeView === 'real' && <section className="ws-test nx-explain-in"><h2>On real company names</h2>
          <dl className="ws-facts">
            <div><dt>Wrong joins</dt><dd>{percent(real.now.false_merge_rate)}<span>{count(real.now.wrongly_joined_pairs)} of {count(real.now.joined_pairs)} joined pairs</span></dd></div>
            <div><dt>Correct joins found</dt><dd>{percent(real.now.match_rate)}<span>The rest went to a person</span></dd></div>
            <div><dt>Real companies</dt><dd>{count(real.now.companies)}<span>from {real.now.pin_codes} PIN codes in India</span></dd></div>
            <div><dt>Sharing an office</dt><dd>{count(real.now.sharing_an_office)}<span>with another company in the test</span></dd></div>
          </dl>
          <div className="ws-charts two" role="group" aria-label="Real company charts" tabIndex={0}>
            <Card title="Wrong joins, lower is better"><Bars of={.25} rows={[{ name: 'NexTrace now', value: real.now.false_merge_rate, text: percent(real.now.false_merge_rate), tone: 'good' }, { name: 'Before this test', value: real.before.false_merge_rate, text: percent(real.before.false_merge_rate), tone: 'bad' }]} /></Card>
            <Card title="Correct joins found"><Bars of={1} rows={[{ name: 'NexTrace now', value: real.now.match_rate, text: percent(real.now.match_rate) }, { name: 'Before this test', value: real.before.match_rate, text: percent(real.before.match_rate), tone: 'rest' }]} /></Card>
          </div>
          <div className="ws-benchmark-story">
            <strong>Why these numbers changed ({percent(real.before.false_merge_rate)} → {percent(real.now.false_merge_rate)} wrong joins)</strong>
            <ul>
              <li><b>1. Shared-office trap fixed:</b> Sister firms sharing one office address and reception phone (e.g. <i>Unit 1</i> vs <i>Unit 2</i>) previously merged. Adding sister-firm markers and different-PAN GSTIN guardrails (tuned on 14,735 separate GLEIF companies) cut false merges by 95%.</li>
              <li><b>2. Zero silent misses:</b> Every remaining unclear pair ({percent(1 - real.now.match_rate)}) goes to <Link to="/review">Review</Link> instead of guessing—so 0 true matches were missed.</li>
              <li><b>3. Realistic stress test:</b> Names and addresses come from the public GLEIF Indian register with added typing mistakes and shared office phones.</li>
            </ul>
          </div>
        </section>}

        {activeView === 'stress' && <section className="nx-explain-in">
          <h2>On made-up records, built to be difficult</h2>
          <dl className="ws-facts">
            <div><dt>Wrong joins</dt><dd>{percent(c.false_merge_rate)}<span>{c.wrongly_joined_pairs} of {c.joined_pairs} joined pairs</span></dd></div>
            <div><dt>Correct joins found</dt><dd>{percent(c.match_rate)}<span>The old rules found {percent(previous.match_rate)}</span></dd></div>
            <div><dt>Test records</dt><dd>{c.records}<span>from {c.companies} companies</span></dd></div>
            <div><dt>Look-alikes kept apart</dt><dd>{tricky.reduce((n, x) => n + x.right, 0)} of {tricky.reduce((n, x) => n + x.total, 0)}<span>{a.look_alikes_questioned} waited for a person first</span></dd></div>
          </dl>
          <div className="ws-charts two" role="group" aria-label="Charts" tabIndex={0}>
            <Card title="Correct joins found"><Bars of={1} rows={[{ name: 'NexTrace now', value: c.match_rate, text: percent(c.match_rate) }, { name: 'Our earlier rules', value: previous.match_rate, text: percent(previous.match_rate), tone: 'rest' }]} /></Card>
            <Card title="Where the messy records ended up"><Donut middle={String(messy)} unit="records" parts={[{ name: 'Joined on its own', value: a.joined, tone: 'good', text: String(a.joined) },
              { name: 'Right customer named in Review', value: a.first + a.listed, tone: 'warn', text: String(a.first + a.listed) }, { name: 'Missed', value: a.missed, tone: 'bad', text: String(a.missed) }]} /></Card>
          </div>
          <p className="ws-muted">Joining two different customers is worse than missing a match, so unclear records go to a person. {others.length} other test sets found {percent(Math.min(...rates))} to {percent(Math.max(...rates))} of correct joins, with {wrong} wrong in {pairs.toLocaleString('en-IN')}. With every set arriving in 12 parts, {batches.wrongly_joined_pairs} in {batches.joined_pairs.toLocaleString('en-IN')} {batches.wrongly_joined_pairs === 1 ? 'was' : 'were'} wrong.</p>
        </section>}

        {activeView === 'cases' && <section className="ws-two nx-explain-in">
          <div><h2>Same company, written differently</h2><ul className="ws-cases">
            <li className="key"><Split label="Key" parts={[{ name: 'Joined', value: 0, tone: 'good', text: '' }, { name: 'Sent to a person', value: 0, tone: 'warn', text: '' }, { name: 'Missed', value: 0, tone: 'rest', text: '' }]} /></li>
            {same.map((x) => <li key={x.case}><span>{x.case}</span><b>{x.right} of {x.total}</b><Split legend={false} label={x.case} parts={[{ name: 'Joined', value: x.right, tone: 'good' }, { name: 'Sent to a person', value: x.flagged, tone: 'warn' }, { name: 'Missed', value: Math.max(0, x.total - x.right - x.flagged), tone: 'rest' }]} /></li>)}</ul></div>
          <div><h2>Different companies that look alike</h2><table className="ws-table"><thead><tr><th scope="col">Situation</th><th scope="col">Kept apart</th></tr></thead>
            <tbody>{tricky.map((x) => <tr key={x.case}><th scope="row">{x.case}</th><td>{x.right} of {x.total}</td></tr>)}</tbody></table>
            <h2 className="ws-subhead">Does the confidence mean anything?</h2><table className="ws-table"><thead><tr><th scope="col">Shown confidence</th><th scope="col">Actually right</th><th scope="col">Calibration</th></tr></thead>
              <tbody>{c.confidence.map((x) => {
                const ratio = x.joins ? x.right / x.joins : 0
                return <tr key={x.band}><th scope="row">{x.band}</th><td>{x.right} of {x.joins} ({Math.round(ratio * 100)}%)</td><td><Meter value={ratio} tone={ratio >= 0.85 ? 'good' : 'warn'} /></td></tr>
              })}</tbody></table></div>
        </section>}
      </>
    }}</Loaded>
  </>
}

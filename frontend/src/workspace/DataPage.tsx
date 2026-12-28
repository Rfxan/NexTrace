import { useState } from 'react'
import { Link } from 'react-router-dom'
import { loadData, setSource, type DataSummary } from '../api/workspace'
import { useApi } from '../hooks/useApi'
import { useWorkspace } from '../hooks/useWorkspace'
import { Card, Meter, StarGraph } from './charts'
import { DataTabs } from './DataTabs'
import { day, useTitle } from './format'
import { Heading, ExplainBox, Loaded, Notice } from './parts'

const words: Record<string, string> = { companies: 'company records', orders: 'orders', visits: 'website visits', signals: 'public signals' }
const health: Record<string, [string, string]> = { available: ['Working', 'good'], unreachable: ['Not reachable', 'warn'], retired: ['Retired', ''] }
export default function DataPage() {
  useTitle('Your data')
  const { refreshVersion, refresh } = useWorkspace()
  const [note, setNote] = useState('')
  const state = useApi(`data:${refreshVersion}`, loadData)
  return <>
    <Heading title="Your data">Where every answer comes from, and how far to trust it.</Heading>
    <DataTabs />
    <ExplainBox title="How storage &amp; new vs. old records work" always>
      Raw uploads live in <code>company_records</code> and link via <code>record_links</code>—so separating a mistake never deletes history.
      Re-importing an identical file skips duplicates; older timestamps cannot overwrite newer observations; field edits are logged in <code>change_log</code>.{' '}
      <Link className="ws-plain" to="/how-it-works">See full lifecycle &amp; formulas →</Link>
    </ExplainBox>
    {note && <Notice tone="good">{note}</Notice>}
    <Loaded state={state} retry={refresh}>{(d) => <>
      <Card title="Your sources, joined into one view" className="wide" note="Thicker lines bring more records. Dashed sources cannot be reached, so what they say counts for less.">
        <StarGraph centre={String(d.identity.companies)} under="companies" label="Sources" spokes={d.sources.map((s) => { const n = Object.values(s.records).reduce((a, b) => a + b, 0)
          return { id: s.id, name: s.name, note: n ? `${n.toLocaleString('en-IN')} records` : 'Reference only', strength: Math.log10(n + 1) / 3, state: s.status === 'available' ? 'on' as const : 'off' as const } })} /></Card>
      <dl className="ws-facts">
        <div><dt>Records received</dt><dd>{d.identity.records}</dd></div>
        <div><dt>Joined into</dt><dd>{d.identity.companies} companies</dd></div>
        <div><dt>Need a decision</dt><dd><Link to="/review">{d.to_review} matches</Link></dd></div>
        <div><dt>Facts with a source</dt><dd>{d.evidence.toLocaleString('en-IN')}</dd></div>
      </dl>
      <ul className="ws-rows ws-sources">{d.sources.map((s) => <SourceRow key={s.id} source={s} done={(text) => { setNote(text); refresh() }} />)}</ul>
      <p className="ws-links ws-after"><Link to="/collect">Add a company website</Link></p>
      {d.imports.length > 0 && <p className="ws-muted">Last update: {d.imports[0].processed} records from {d.imports[0].source} on {day(d.imports[0].completed_at)}{d.imports[0].status === 'failed' && ', which failed and changed nothing'}.</p>}
    </>}</Loaded>
  </>
}

function SourceRow({ source: s, done }: { source: DataSummary['sources'][number]; done: (text: string) => void }) {
  const { canManage } = useWorkspace()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [label, tone] = health[s.status] ?? [s.status, '']
  async function change(status: string) {
    setBusy(true); setError('')
    try {
      const r = await setSource(s.id, status)
      done(`${r.source} is now ${status === 'available' ? 'working' : 'marked not reachable'}. ${r.companies_affected} companies were updated. Strong leads: ${r.before.strong_leads} before, ${r.after.strong_leads} now.`)
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'This was not saved.') } finally { setBusy(false) }
  }
  return <li><div className="ws-row-main"><strong>{s.name}</strong>
    <span>{Object.entries(s.records).map(([kind, n]) => `${n.toLocaleString('en-IN')} ${words[kind]}`).join(', ') || 'Reference details only'}</span>
    <span className="ws-trust">Trust {Math.round(s.reliability * 100)}% <Meter value={s.reliability} tone={s.status === 'available' ? 'good' : 'rest'} /></span>
    {error && <span className="ws-error" role="alert">{error}</span>}</div>
    <span className={`ws-tag ${tone}`}>{label}</span>
    {canManage && s.status !== 'retired' ? <button className="ws-button quiet small" disabled={busy} onClick={() => void change(s.status === 'available' ? 'unreachable' : 'available')}>
      {busy ? 'Updating…' : s.status === 'available' ? 'Mark not reachable' : 'Mark working'}</button> : <span />}</li>
}

import { useState } from 'react'
import { loadLastImport, undoImport, type LastImport as Added } from '../api/workspace'
import { useApi } from '../hooks/useApi'
import { useWorkspace } from '../hooks/useWorkspace'
import { moment } from './format'
import { Notice } from './parts'

const words = { orders: ['order', 'orders'], products: ['product', 'products'], visits: ['visit', 'visits'], records: ['public record', 'public records'] }
const count = (n: number, one: string, many: string) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`
const what = (a: Added) => count(a.count, words[a.kind][0], words[a.kind][1]) + (a.companies ? ` and ${count(a.companies, 'new company', 'new companies')}` : '')

/** One step back after a wrong file. Offered until something else changes. */
export function LastImport({ onUndone }: { onUndone: () => void }) {
  const { canManage, refresh, refreshVersion } = useWorkspace()
  const { data } = useApi(`last-import:${refreshVersion}`, loadLastImport)
  const [sure, setSure] = useState('')
  const [done, setDone] = useState<{ text: string; version: number } | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const added = data?.import
  async function undo() {
    setBusy(true); setError('')
    try {
      const taken = await undoImport()
      setDone({ text: what(taken), version: refreshVersion + 1 }); onUndone()
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'This could not be undone. Nothing was changed.') } finally { setBusy(false); setSure(''); refresh() }
  }
  if (error) return <Notice tone="bad">{error}</Notice>
  if (!added) return done?.version === refreshVersion ? <Notice tone="good">Undone. {done.text} taken out. Your data is as it was before that file.</Notice> : null
  return <section className="ws-panel ws-undo" aria-label="Last import">
    <div><strong>Last file: {what(added)}</strong><span>{sure === added.at ? 'This takes out everything that file added or changed, and nothing else.' : `Added ${moment(added.at)}. Wrong file? You can undo it until something else changes.`}</span></div>
    {canManage && (sure === added.at
      ? <div className="ws-buttons"><button className="ws-button danger small" disabled={busy} onClick={() => void undo()}>{busy ? 'Undoing…' : 'Yes, undo it'}</button><button className="ws-button quiet small" disabled={busy} onClick={() => setSure('')}>Cancel</button></div>
      : <button className="ws-button quiet small" onClick={() => setSure(added.at)}>Undo this file</button>)}
  </section>
}

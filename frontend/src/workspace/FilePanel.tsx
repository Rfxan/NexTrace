import { Upload, Download, FileSpreadsheet } from 'lucide-react'
import { AnalysisReceipt, FilePreview } from './AnalysisReceipt'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { checkFile, importFile, sampleFileUrl, type FileCheck, type FileKind } from '../api/workspace'
import { useWorkspace } from '../hooks/useWorkspace'
import { FileLines } from './FileLines'
import { FILE_TYPES, readChosen, type Chosen } from './files'
import { Outcome } from './Outcome'
import { SavedChanges } from './ScoreChanges'
import { Notice } from './parts'

const words = {
  products: { title: 'Upload your product list', one: 'product', many: 'products', help: 'CSV or Excel · Product name and price' },
  visits: { title: 'Upload website visits', one: 'visit', many: 'visits', help: 'CSV or Excel · Visit ID, time and action' },
  records: { title: 'Upload public records', one: 'record', many: 'records', help: 'CSV or Excel · Company, type, title, date and source' },
}
export function FilePanel({ kind }: { kind: FileKind }) {
  const { canManage, refresh } = useWorkspace()
  const w = words[kind], count = (n: number) => `${n.toLocaleString('en-IN')} ${n === 1 ? w.one : w.many}`
  const [file, setFile] = useState<Chosen | null>(null)
  const [checked, setChecked] = useState<FileCheck | null>(null)
  const [result, setResult] = useState<Awaited<ReturnType<typeof importFile>> | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function run<T>(job: () => Promise<T>, then: (value: T) => void) {
    setBusy(true); setError('')
    try { then(await job()) } catch (reason) { setError(reason instanceof Error ? reason.message : 'Something went wrong. Nothing was changed.') } finally { setBusy(false) }
  }
  function choose(next: Chosen) {
    setFile(next); setResult(null); setChecked(null)
    void run(() => checkFile(kind, next.text), setChecked)
  }
  async function open(chosen: File) {
    setBusy(true); setError(''); setFile({ name: chosen.name, text: '' }); setResult(null); setChecked(null)
    try { choose(await readChosen(chosen)) } catch (reason) { setBusy(false); setError(reason instanceof Error ? reason.message : 'This file could not be read.') }
  }
  return <>
    <section className={checked ? "ir-upload compact" : "ws-panel ir-upload"}>
      {!checked && <div className="ir-lead"><div><Upload size={22}/></div><div><h2>{w.title}</h2><p>{w.help}</p>
      </div></div>}
      <div className="ws-buttons"><label className={`ws-button file${busy || !canManage ? ' off' : ''}`}>{checked ? "Change file" : "Choose a file"}
        <input type="file" accept={FILE_TYPES} disabled={busy || !canManage} onChange={(event) => {
          const chosen = event.target.files?.[0]; event.target.value = ''
          if (chosen) void open(chosen)
        }} /></label>
        <button className="ws-button quiet" disabled={busy || !canManage} onClick={() => void run(async () => {
          const response = await fetch(sampleFileUrl(kind))
          if (!response.ok) throw new Error('The sample file could not be loaded.')
          return response.text()
        }, (text) => choose({ name: `sample-${kind}.csv`, text }))}><FileSpreadsheet size={16}/>Use the sample file</button>
        <a className="ws-plain" href={sampleFileUrl(kind)} download><Download size={16}/>Sample CSV</a></div>
      {!canManage && <p className="ws-muted">Only a manager can add records here.</p>}</section>
    {busy && <p role="status">Working on {file?.name ?? 'the file'}…{(file?.text.length ?? 0) > 1_000_000 && ' A large file can take several minutes. Keep this page open to see the result.'}</p>}
    {error && <Notice tone="bad">{error}</Notice>}
    {checked && !result && <section className="ws-panel ir-check"><h2>{file?.name}: {count(checked.rows)} ready</h2>
      {file?.note && <Notice tone="warn">{file.note}</Notice>}
      <p>{checked.already_imported > 0 && `${checked.already_imported} already imported and skipped. `}{checked.problem_count > 0 ? `${checked.problem_count.toLocaleString('en-IN')} ${checked.problem_count === 1 ? 'validation issue' : 'validation issues'} to review.` : ''}</p>
      <FileLines checked={checked} />
      <FilePreview input={checked.input} kind={kind} />
      {checked.rows > 0 && <button className="ws-button" disabled={busy} onClick={() => file && void run(() => importFile(kind, file.text), (value) => { setResult(value); refresh() })}>Import {count(checked.rows)}</button>}</section>}
    {result && <section>
      <AnalysisReceipt receipt={result.receipt} name={file?.name ?? ''} />

      <div className="ir-outcome">{kind === 'products' ? <strong>{count(result.products ?? 0)} added and {result.updated ?? 0} updated.</strong> : <div>{count(result.visits ?? result.records ?? 0)} added. {result.company_ids.length} {result.company_ids.length === 1 ? 'company was' : 'companies were'} updated.
        {result.changes.map((c) => <div key={c.company_id}><Link to={`/customers/${c.company_id}`}>{c.company}</Link>: {c.before === null ? `new company, buying stage “${c.after}”` : `buying stage was “${c.before}”, now “${c.after}”`}</div>)}</div>}
      {result.customers && <Outcome result={{ orders: 0, company_ids: result.company_ids, customers: result.customers }} />}
      <SavedChanges result={result.recommendations} leads={result.leads} />
      {result.items && <ul className="ws-rows ws-outcome">{result.items.map((v) => <li key={v.visit}><div className="ws-row-main"><strong>{v.company_id ? <Link to={`/customers/${v.company_id}`}>{v.company}</Link> : 'Unknown visitor'}</strong>
        <span>Visit {v.visit}, {v.actions} {v.actions === 1 ? 'action' : 'actions'}. {v.reason}.</span></div>
        <span className={`ws-tag ${v.company_id ? 'good' : 'warn'}`}>{v.company_id ? `${Math.round(v.confidence * 100)}% sure` : 'Not guessed'}</span></li>)}</ul>}
      </div>
    </section>}
  </>
}

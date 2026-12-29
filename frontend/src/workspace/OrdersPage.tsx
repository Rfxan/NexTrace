import { Upload, Download, FileSpreadsheet } from 'lucide-react'
import { AnalysisReceipt, FilePreview } from './AnalysisReceipt'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { checkOrders, importOrders, sampleOrdersUrl, validationSampleUrl, type OrderCheck } from '../api/workspace'
import { useWorkspace } from '../hooks/useWorkspace'
import { Connections } from './Connections'
import { DataTabs } from './DataTabs'
import { FilePanel } from './FilePanel'
import { FileLines } from './FileLines'
import { LastImport } from './LastImport'
import { FILE_TYPES, readChosen, type Chosen } from './files'
import { rupees, useTitle } from './format'
import { Outcome } from './Outcome'
import { SavedChanges } from './ScoreChanges'
import { Heading, Notice } from './parts'

const kinds = [['', 'Orders'], ['products', 'Products'], ['visits', 'Website visits'], ['records', 'Public records'], ['connect', 'Connect a system']] as const
export default function OrdersPage() {
  useTitle('Add records')
  const [params, setParams] = useSearchParams()
  const kind = params.get('kind') ?? ''
  const [undone, setUndone] = useState(0)
  return <div className="ir-page">
    <Heading title="Your data">Preview a file before adding it to your workspace.</Heading>
    <DataTabs />
    <div className="ws-filters" role="group" aria-label="What to add">{kinds.map(([id, name]) => <button key={id} aria-pressed={kind === id} onClick={() => setParams(id ? { kind: id } : {})}>{name}</button>)}</div>
    {kind !== 'connect' && <LastImport onUndone={() => setUndone((n) => n + 1)} />}
    {kind === 'connect' ? <Connections /> : kind === 'visits' || kind === 'records' || kind === 'products' ? <FilePanel key={`${kind}${undone}`} kind={kind} /> : <OrderPanel key={undone} />}
  </div>
}

function OrderPanel() {
  const { canManage, refresh } = useWorkspace()
  const [file, setFile] = useState<Chosen | null>(null)
  const [checked, setChecked] = useState<OrderCheck | null>(null)
  const [result, setResult] = useState<Awaited<ReturnType<typeof importOrders>> | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function run<T>(job: () => Promise<T>, then: (value: T) => void) {
    setBusy(true); setError('')
    try { then(await job()) } catch (reason) { setError(reason instanceof Error ? reason.message : 'Something went wrong. Nothing was changed.') } finally { setBusy(false) }
  }
  function choose(next: Chosen) {
    setFile(next); setResult(null); setChecked(null)
    void run(() => checkOrders(next.text), setChecked)
  }
  async function open(chosen: File) {
    setBusy(true); setError(''); setFile({ name: chosen.name, text: '' }); setResult(null); setChecked(null)
    try { choose(await readChosen(chosen)) } catch (reason) { setBusy(false); setError(reason instanceof Error ? reason.message : 'This file could not be read.') }
  }
  return <>
    <section className={checked ? "ir-upload compact" : "ws-panel ir-upload"}>
      {!checked && <div className="ir-lead"><div><Upload size={22}/></div><div><h2>Upload an order file</h2>
      <p>CSV or Excel · Invoice number, date, customer, product and quantity</p>
      </div></div>}
      <div className="ws-buttons"><label className={`ws-button file${busy || !canManage ? ' off' : ''}`}>{checked ? "Change file" : "Choose a file"}
        <input type="file" accept={FILE_TYPES} disabled={busy || !canManage} onChange={(event) => {
          const chosen = event.target.files?.[0]; event.target.value = ''
          if (chosen) void open(chosen)
        }} /></label>
        <button className="ws-button quiet" disabled={busy || !canManage} onClick={() => void run(async () => {
          const response = await fetch(sampleOrdersUrl)
          if (!response.ok) throw new Error('The sample file could not be loaded.')
          return response.text()
        }, (text) => choose({ name: 'sample-orders.csv', text }))}><FileSpreadsheet size={16}/>Use the sample file</button>
        <a className="ws-plain" href={sampleOrdersUrl} download><Download size={16}/>Sample CSV</a></div>
      {!checked && <details className="ir-more"><summary>More examples</summary><a className="ws-plain" href={validationSampleUrl} download>Download a file with validation errors</a></details>}
      {!canManage && <p className="ws-muted">Only a manager can add orders here.</p>}</section>
    {busy && <p role="status">Working on {file?.name ?? 'the file'}…{(file?.text.length ?? 0) > 1_000_000 && ' A large file can take several minutes. Keep this page open to see the result.'}</p>}
    {error && <Notice tone="bad">{error}</Notice>}
    {checked && !result && <section className="ws-panel ir-check"><h2>{file?.name}: {checked.orders.toLocaleString('en-IN')} {checked.orders === 1 ? 'order' : 'orders'} ready</h2>
      {file?.note && <Notice tone="warn">{file.note}</Notice>}
      <p>{checked.orders > 0 && `${rupees(checked.value_paise)} from ${checked.customers.toLocaleString('en-IN')} ${checked.customers === 1 ? 'customer' : 'customers'}. `}
        {checked.already_imported > 0 && `${checked.already_imported.toLocaleString('en-IN')} already imported and skipped. `}
        {checked.problem_count > 0 ? `${checked.problem_count.toLocaleString('en-IN')} ${checked.problem_count === 1 ? 'validation issue' : 'validation issues'} to review.` : ''}</p>
      <FileLines checked={checked} />
      <FilePreview input={checked.input} kind="orders" />
      {checked.problems.some((p) => p.message.includes('not in your catalogue')) && <p>New products? <Link className="ws-plain" to="/data/orders?kind=products">Add them first</Link>, then choose this file again. Orders already added are skipped.</p>}
      {checked.orders > 0 && <button className="ws-button" disabled={busy} onClick={() => file && void run(() => importOrders(file.text), (value) => { setResult(value); refresh() })}>
        Import {checked.orders.toLocaleString('en-IN')} {checked.orders === 1 ? 'order' : 'orders'}</button>}</section>}
    {result && <section>
      <AnalysisReceipt receipt={result.receipt} name={file?.name ?? ''} />
      <details className="ir-outcome ir-fold" open={result.customers.some(c=>c.outcome==='review'||c.outcome==='unknown')}>
        <summary><strong>{result.orders.toLocaleString('en-IN')} {result.orders === 1 ? 'order' : 'orders'} added. {result.company_ids.length.toLocaleString('en-IN')} {result.company_ids.length === 1 ? 'company was' : 'companies were'} updated.</strong>
          {result.customers.length===1 && result.customers[0].outcome==='joined' &&
            <span>Added to a customer · {result.customers[0].company}</span>}
        </summary>
        <Outcome result={result} />
      </details><SavedChanges result={result.recommendations} leads={result.leads} /></section>}
  </>
}

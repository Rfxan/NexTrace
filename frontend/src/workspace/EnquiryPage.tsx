import { useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { addEnquiry, loadProducts, type ImportResult } from '../api/workspace'
import { useApi } from '../hooks/useApi'
import { useWorkspace } from '../hooks/useWorkspace'
import { useTitle } from './format'
import { Outcome } from './Outcome'
import { Heading, Notice } from './parts'

const blank = { customer_name: '', phone: '', email: '', gstin: '', address: '', pin_code: '', product_id: '' }
export default function EnquiryPage() {
  useTitle('Add enquiry')
  const { canChange, refresh } = useWorkspace()
  const products = useApi('ws-products', loadProducts).data?.items ?? []
  const named = useSearchParams()[0].get('name') ?? ''
  const [value, setValue] = useState({ ...blank, customer_name: named.slice(0, 200) })
  const [result, setResult] = useState<ImportResult | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const field = (key: keyof typeof blank, label: string, extra = {}) => <label>{label}
    <input value={value[key]} maxLength={200} onChange={(e) => setValue({ ...value, [key]: e.target.value })} {...extra} /></label>
  async function submit() {
    setBusy(true); setError('')
    try {
      setResult(await addEnquiry({ ...value, product_id: value.product_id ? Number(value.product_id) : null })); setValue(blank); refresh()
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'This was not saved.') } finally { setBusy(false) }
  }
  return <>
    <Link className="ws-back" to="/today"><ArrowLeft size={16} aria-hidden /> Today</Link>
    <Heading title="Add an enquiry">From a call, a visit or an exhibition. NexTrace checks whether you already know them.</Heading>
    {result && <section className="ws-result"><Outcome result={result} />{result.warnings?.map((w) => <p key={w} className="ws-muted">{w}.</p>)}</section>}
    {error && <Notice tone="bad">{error}</Notice>}
    <form className="ws-form two" onSubmit={(event) => { event.preventDefault(); void submit() }}>
      {field('customer_name', 'Company name', { required: true, minLength: 2 })}
      <label>Product they asked about<select value={value.product_id} onChange={(e) => setValue({ ...value, product_id: e.target.value })}>
        <option value="">Not sure yet</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      {field('phone', 'Phone', { type: 'tel' })}{field('pin_code', 'PIN code', { inputMode: 'numeric', maxLength: 6 })}
      {field('email', 'Email', { type: 'email' })}{field('gstin', 'GSTIN', { maxLength: 15, autoCapitalize: 'characters' })}
      <div className="wide">{field('address', 'Address')}</div>
      <div className="wide"><button className="ws-button" disabled={busy || !canChange}>{busy ? 'Checking…' : 'Save and check'}</button>
        {!canChange && <p className="ws-muted">This workspace is read-only.</p>}</div>
    </form>
  </>
}

import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Sparkles, X } from 'lucide-react'
import { addEnquiry, loadProducts, type ImportResult } from '../api/workspace'
import { useApi } from '../hooks/useApi'
import { Outcome } from './Outcome'
import { Notice } from './parts'

const blank = { customer_name: '', phone: '', email: '', gstin: '', address: '', pin_code: '', product_id: '' }
const demoPreset = {
  customer_name: 'Ekadyne Auto Components Pvt Ltd',
  phone: '9820411220',
  email: 'procurement@ekadyne.example',
  gstin: '',
  address: 'Sector 18, Gurugram',
  pin_code: '122001',
  product_id: '',
}

export function QuickEnquiryDrawer({
  open,
  initialName = '',
  canChange,
  refresh,
  onClose,
}: {
  open: boolean
  initialName?: string
  canChange: boolean
  refresh: () => void
  onClose: () => void
}) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null
  return createPortal(
    <DrawerBody key={initialName} initialName={initialName} canChange={canChange} refresh={refresh} onClose={onClose} />,
    document.body,
  )
}

function DrawerBody({
  initialName,
  canChange,
  refresh,
  onClose,
}: {
  initialName: string
  canChange: boolean
  refresh: () => void
  onClose: () => void
}) {
  const products = useApi('ws-products', loadProducts).data?.items ?? []
  const [value, setValue] = useState({ ...blank, customer_name: initialName.slice(0, 200) })
  const [result, setResult] = useState<ImportResult | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const field = (key: keyof typeof blank, label: string, extra = {}) => (
    <label>
      {label}
      <input value={value[key]} maxLength={200} onChange={(e) => setValue({ ...value, [key]: e.target.value })} {...extra} />
    </label>
  )

  async function submit() {
    setBusy(true); setError(''); setResult(null)
    try {
      const res = await addEnquiry({ ...value, product_id: value.product_id ? Number(value.product_id) : null })
      setResult(res)
      setValue(blank)
      refresh()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'This was not saved.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="ws-drawer-backdrop nx-backdrop" role="dialog" aria-modal="true" aria-labelledby="quick-enquiry-title" onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <aside className="ws-drawer nx-drawer-right">
        <header className="ws-drawer-head">
          <div>
            <span className="ws-drawer-eyebrow">Live Presentation &amp; Sales Desk</span>
            <h2 id="quick-enquiry-title">Add an enquiry</h2>
            <p>Log a call, exhibition lead, or email enquiry. NexTrace checks existing customers &amp; fuzzy matches instantly.</p>
          </div>
          <button type="button" className="ws-icon-btn" aria-label="Close enquiry drawer" onClick={onClose}>
            <X size={18} />
          </button>
        </header>

        <div className="ws-drawer-preset">
          <span>Demo tip:</span>
          <button type="button" className="ws-chip" onClick={() => {
            setResult(null); setError('')
            setValue({ ...demoPreset, product_id: products[0] ? String(products[0].id) : '' })
          }}>
            <Sparkles size={14} aria-hidden /> Fill sample near-match enquiry
          </button>
        </div>

        {busy && (
          <div className="ws-scan-box nx-scan-shimmer" role="status">
            <strong>Checking your records…</strong>
            <span>Comparing GSTIN, phone, email &amp; phonetic spelling against existing companies.</span>
          </div>
        )}

        {result && (
          <section className="ws-result nx-explain-in" onClick={(e) => { if ((e.target as HTMLElement).closest('a')) onClose() }}>
            <Outcome result={result} />
            {result.warnings?.map((w) => <p key={w} className="ws-muted">{w}.</p>)}
          </section>
        )}
        {error && <Notice tone="bad">{error}</Notice>}

        <form className="ws-form two" onSubmit={(event) => { event.preventDefault(); void submit() }}>
          {field('customer_name', 'Company name', { required: true, minLength: 2, placeholder: 'e.g. Ekadyne Automotive' })}
          <label>
            Product asked about
            <select value={value.product_id} onChange={(e) => setValue({ ...value, product_id: e.target.value })}>
              <option value="">Not sure yet</option>
              {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          {field('phone', 'Phone', { type: 'tel', placeholder: '10-digit mobile' })}
          {field('pin_code', 'PIN code', { inputMode: 'numeric', maxLength: 6, placeholder: 'e.g. 122001' })}
          {field('email', 'Email', { type: 'email', placeholder: 'buyer@company.com' })}
          {field('gstin', 'GSTIN', { maxLength: 15, autoCapitalize: 'characters', placeholder: '15-char GSTIN' })}
          <div className="wide">{field('address', 'Address', { placeholder: 'Street, industrial area, city' })}</div>
          <div className="wide ws-buttons">
            <button className="ws-button accent" disabled={busy || !canChange}>
              {busy ? 'Checking…' : 'Save & check match'}
            </button>
            <button type="button" className="ws-button quiet" onClick={onClose}>Close</button>
            {!canChange && <p className="ws-muted">This workspace is read-only.</p>}
          </div>
        </form>
      </aside>
    </div>
  )
}

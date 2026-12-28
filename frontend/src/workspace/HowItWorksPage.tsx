import { useMemo, useState } from 'react'
import { ArrowLeft, ArrowRight, CheckCircle2, Database, FileSpreadsheet, GitBranch, Layers, ShieldAlert, ShieldCheck, SlidersHorizontal } from 'lucide-react'
import { Link } from 'react-router-dom'
import { DataTabs } from './DataTabs'
import { useTitle } from './format'
import { Heading } from './parts'

const EXPAND: Record<string, string> = {
  engg: 'engineering', engrs: 'engineers', inds: 'industries', ind: 'industries', mfg: 'manufacturing',
  tech: 'technologies', sys: 'systems', elec: 'electronics', ent: 'enterprises', intl: 'international',
  svcs: 'services', soln: 'solutions', comp: 'components', trading: 'traders',
}
const LEGAL = new Set(['pvt', 'private', 'p', 'ltd', 'limited', 'llp', 'opc', 'inc', 'corp', 'co', 'company', 'the', 'and', 'india'])

function foldWord(word: string): string {
  if (/\d/.test(word)) return word
  let w = word.toLowerCase()
  for (const [old, rep] of [['ksh', 'x'], ['aa', 'a'], ['ee', 'i'], ['oo', 'u'], ['ou', 'u'], ['sh', 's'], ['th', 't'], ['dh', 'd'], ['bh', 'b'], ['kh', 'k'], ['gh', 'g'], ['ph', 'f'], ['jh', 'j'], ['ck', 'k'], ['w', 'v'], ['y', 'i']] as const) {
    w = w.replaceAll(old, rep)
  }
  w = w.replace(/(.)\1+/g, '$1')
  return w.length > 4 && (w.endsWith('a') || w.endsWith('s')) ? w.slice(0, -1) : w
}

function normalizeNameWords(raw: string) {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => EXPAND[w] ?? w)
    .filter((w) => !LEGAL.has(w))
}

interface SimRecord {
  name: string
  phone: string
  gstin: string
  address: string
}

const presets: { label: string; desc: string; a: SimRecord; b: SimRecord }[] = [
  {
    label: 'Spelling + Phone Match (82%)',
    desc: 'Phonetic folding (Lakshmi ≡ Laxmi) + abbreviation expansion (Engg → Engineering) + shared phone + PIN.',
    a: { name: 'Lakshmi Engg Co.', phone: '9845011234', gstin: '', address: 'Plot 14 Peenya, Bengaluru 560058' },
    b: { name: 'Laxmi Engineering Pvt Ltd', phone: '9845011234', gstin: '', address: 'Peenya Industrial Area, Bengaluru 560058' },
  },
  {
    label: 'Sister Firms Guardrail',
    desc: 'Same building & reception phone, but numbered Unit 1 vs Unit 2 — blocked from auto-merging.',
    a: { name: 'Torrent Urja Unit 1', phone: '9820055110', gstin: '27AAACT1111A1Z5', address: 'MIDC Bhosari, Pune 411026' },
    b: { name: 'Torrent Urja Unit 2', phone: '9820055110', gstin: '27AAACT1111A1Z5', address: 'MIDC Bhosari, Pune 411026' },
  },
  {
    label: 'Different GSTIN PAN Conflict',
    desc: 'Similar name, but different 10-character PAN inside the GSTINs — never joined automatically.',
    a: { name: 'Apex Robotics Pvt Ltd', phone: '9811122334', gstin: '29AABCA1234F1Z2', address: 'Electronic City, Bengaluru 560100' },
    b: { name: 'Apex Robotics Systems', phone: '9811122334', gstin: '29ZZZZZ9999K1Z8', address: 'Electronic City, Bengaluru 560100' },
  },
]

function simulateMatch(a: SimRecord, b: SimRecord) {
  const wa = normalizeNameWords(a.name), wb = normalizeNameWords(b.name)
  const fa = wa.map(foldWord), fb = wb.map(foldWord)
  const coreMatch = fa.length > 0 && fa.join('') === fb.join('')
  const overlap = fa.filter((w) => fb.includes(w)).length
  const sisterA = a.name.match(/\b(unit|plant|branch)\s*\d+|\b\d+\b/gi) ?? []
  const sisterB = b.name.match(/\b(unit|plant|branch)\s*\d+|\b\d+\b/gi) ?? []
  const sisterConflict = sisterA.join('|').toLowerCase() !== sisterB.join('|').toLowerCase() && Boolean(sisterA.length || sisterB.length)

  const phoneClean = (p: string) => p.replace(/\D/g, '').slice(-10)
  const samePhone = phoneClean(a.phone).length === 10 && phoneClean(a.phone) === phoneClean(b.phone)
  const gA = a.gstin.trim().toUpperCase(), gB = b.gstin.trim().toUpperCase()
  const sameGstin = gA.length === 15 && gA === gB
  const samePan = gA.length === 15 && gB.length === 15 && gA.slice(2, 12) === gB.slice(2, 12)
  const gstinConflict = gA.length >= 12 && gB.length >= 12 && !samePan

  const parts: { label: string; weight: number; tone: 'good' | 'warn' | 'bad' }[] = []
  if (sameGstin) parts.push({ label: 'Exact GSTIN match', weight: 0.90, tone: 'good' })
  else if (samePan) parts.push({ label: 'Same PAN across state GSTINs', weight: 0.85, tone: 'good' })
  else if (gstinConflict) parts.push({ label: 'Different PANs in GSTIN (auto-join blocked)', weight: 0, tone: 'bad' })

  if (coreMatch) parts.push({ label: `Name match after folding (${fa.join(' ')})`, weight: 0.50, tone: 'good' })
  else if (overlap > 0 && !sisterConflict) parts.push({ label: `Partial word overlap (${overlap} shared)`, weight: 0.40, tone: 'warn' })
  if (sisterConflict) parts.push({ label: `Sister-firm marker differs (${sisterA.join(', ') || 'none'} vs ${sisterB.join(', ') || 'none'})`, weight: 0, tone: 'bad' })
  if (samePhone) parts.push({ label: 'Shared 10-digit phone', weight: 0.60, tone: 'good' })

  const pinA = a.address.match(/\b[1-9]\d{5}\b/)?.[0], pinB = b.address.match(/\b[1-9]\d{5}\b/)?.[0]
  if (pinA && pinA === pinB) parts.push({ label: `Same PIN code (${pinA})`, weight: 0.10, tone: 'good' })

  let doubt = 1
  for (const p of parts) doubt *= (1 - p.weight)
  let confidence = Math.min(0.99, 1 - doubt)
  if (gstinConflict) confidence = Math.min(confidence, 0.45)
  if (sisterConflict) confidence = Math.min(confidence, 0.55)

  const decision = gstinConflict || sisterConflict ? 'Kept separate / Review' : confidence >= 0.8 ? 'Auto-Joined (≥ 80%)' : confidence >= 0.4 ? 'Sent to Review (< 80%)' : 'Kept Separate'
  return { fa, fb, parts, confidence, decision, gstinConflict, sisterConflict }
}

type Topic = 'matching' | 'lifecycle' | 'formulas'
const topics: { id: Topic; label: string }[] = [
  { id: 'matching', label: '1. Fuzzy matching' },
  { id: 'lifecycle', label: '2. Data & new vs. old' },
  { id: 'formulas', label: '3. Formulas & sorting' },
]

export default function HowItWorksPage() {
  useTitle('How it works')
  const [topic, setTopic] = useState<Topic>('matching')
  const [preset, setPreset] = useState(0)
  const [recA, setRecA] = useState<SimRecord>(presets[0].a)
  const [recB, setRecB] = useState<SimRecord>(presets[0].b)
  const sim = useMemo(() => simulateMatch(recA, recB), [recA, recB])
  const pct = Math.round(sim.confidence * 100)
  const arcLen = 188.5

  return (
    <>
      <Heading title="How NexTrace works">
        Pick one topic below—each section is separated so it’s quick to scan.
      </Heading>
      <DataTabs />

      <div className="ws-filters" role="group" aria-label="How NexTrace works topics">
        {topics.map((t) => (
          <button key={t.id} type="button" aria-pressed={topic === t.id} onClick={() => setTopic(t.id)}>
            {t.label}
          </button>
        ))}
      </div>

      {topic === 'matching' && (
        <section className="ws-how-grid nx-explain-in">
          <article className="ws-panel">
            <div className="ws-how-head">
              <div>
                <span className="ws-drawer-eyebrow">Fuzzy Record Matching</span>
                <h2>Live match simulator</h2>
              </div>
              <SlidersHorizontal size={18} aria-hidden />
            </div>
            <div className="ws-filters" role="group" aria-label="Match examples">
              {presets.map((p, i) => (
                <button
                  key={p.label}
                  type="button"
                  aria-pressed={preset === i}
                  onClick={() => { setPreset(i); setRecA(p.a); setRecB(p.b) }}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <p className="ws-muted">{presets[preset].desc}</p>

            <div className="ws-sim-inputs">
              <fieldset>
                <legend>Record A (Incoming)</legend>
                <label>Name <input value={recA.name} onChange={(e) => setRecA({ ...recA, name: e.target.value })} /></label>
                <label>Phone <input value={recA.phone} onChange={(e) => setRecA({ ...recA, phone: e.target.value })} /></label>
                <label>GSTIN <input value={recA.gstin} onChange={(e) => setRecA({ ...recA, gstin: e.target.value })} placeholder="Optional" /></label>
                <label>Address / PIN <input value={recA.address} onChange={(e) => setRecA({ ...recA, address: e.target.value })} /></label>
              </fieldset>
              <fieldset>
                <legend>Record B (Existing)</legend>
                <label>Name <input value={recB.name} onChange={(e) => setRecB({ ...recB, name: e.target.value })} /></label>
                <label>Phone <input value={recB.phone} onChange={(e) => setRecB({ ...recB, phone: e.target.value })} /></label>
                <label>GSTIN <input value={recB.gstin} onChange={(e) => setRecB({ ...recB, gstin: e.target.value })} placeholder="Optional" /></label>
                <label>Address / PIN <input value={recB.address} onChange={(e) => setRecB({ ...recB, address: e.target.value })} /></label>
              </fieldset>
            </div>

            <div className="ws-fold-strip">
              <div><small>Folded A:</small><code>{sim.fa.join(' ') || '—'}</code></div>
              <div><small>Folded B:</small><code>{sim.fb.join(' ') || '—'}</code></div>
            </div>

            <ul className="ws-sim-reasons">
              {sim.parts.length ? sim.parts.map((p) => (
                <li key={p.label}>
                  <span className={`ws-tag ${p.tone}`}>{p.weight > 0 ? `+${Math.round(p.weight * 100)}%` : 'Guardrail'}</span>
                  <span>{p.label}</span>
                </li>
              )) : <li className="ws-muted">No shared phone, GSTIN, PIN, or name tokens found.</li>}
            </ul>
          </article>

          <article className="ws-panel ws-gauge-card">
            <span className="ws-drawer-eyebrow">Independent-Evidence Formula</span>
            <h2>Match confidence</h2>
            <div className="ws-gauge">
              <svg viewBox="0 0 160 96" aria-label={`Match confidence ${pct}%`}>
                <path d="M 20 82 A 60 60 0 0 1 140 82" className="ws-gauge-track" />
                <path
                  d="M 20 82 A 60 60 0 0 1 140 82"
                  className={`ws-gauge-fill ${pct >= 80 && !sim.gstinConflict && !sim.sisterConflict ? 'good' : sim.gstinConflict || sim.sisterConflict ? 'bad' : 'warn'}`}
                  strokeDasharray={`${(pct / 100) * arcLen} ${arcLen}`}
                />
                <line x1="128" y1="38" x2="137" y2="33" className="ws-gauge-tick" />
                <text x="80" y="66" className="ws-gauge-val">{pct}%</text>
                <text x="80" y="83" className="ws-gauge-lbl">JOIN_AT = 80%</text>
              </svg>
            </div>
            <p className="ws-gauge-verdict">
              <span className={`ws-tag ${sim.decision.startsWith('Auto') ? 'good' : sim.decision.includes('Review') ? 'warn' : ''}`}>{sim.decision}</span>
            </p>
            <div className="ws-formula-pill">
              <code>Confidence = 1 − ∏(1 − wᵢ)</code>
            </div>
            <p className="ws-muted">
              Weights: <b>GSTIN 0.90</b> · <b>Same PAN 0.85</b> · <b>Phone 0.60</b> · <b>Email 0.60</b> · <b>Address 0.50</b> · <b>Name 0.50</b> · <b>PIN 0.10</b>.
            </p>
            <Link className="ws-plain" to="/review">Open live Review queue →</Link>
          </article>
        </section>
      )}

      {topic === 'lifecycle' && (
        <section className="ws-panel nx-explain-in">
          <span className="ws-drawer-eyebrow">Storage &amp; Record Lifecycle</span>
          <h2>How data is stored &amp; how new vs. old records are managed</h2>
          <p className="ws-muted">
            NexTrace stores everything in a local SQLite database with full provenance: raw imports are preserved separately from joined company profiles, and every merge can be undone.
          </p>
          <ol className="ws-lifecycle">
            <li>
              <FileSpreadsheet size={18} aria-hidden />
              <strong>1. Upload Tally / CSV / Web</strong>
              <span>Normalizes Indian column aliases, 10-digit phones, GSTINs, and PIN codes.</span>
            </li>
            <li>
              <ShieldCheck size={18} aria-hidden />
              <strong>2. Idempotent &amp; Time Guard</strong>
              <span>Skips identical replays by <code>(source_id, external_key)</code>; blocks stale timestamps older than <code>observed_at</code>.</span>
            </li>
            <li>
              <Database size={18} aria-hidden />
              <strong>3. Raw + Audit Log</strong>
              <span>Keeps raw rows in <code>company_records</code> and records every field edit in <code>change_log</code>.</span>
            </li>
            <li>
              <GitBranch size={18} aria-hidden />
              <strong>4. Auto-Join or Review</strong>
              <span>Pairs ≥ 80% link in <code>record_links</code>; uncertain or conflicting pairs wait in <Link to="/review">Review</Link>.</span>
            </li>
            <li>
              <CheckCircle2 size={18} aria-hidden />
              <strong>5. Reversible Anytime</strong>
              <span>Orders &amp; web events stay immutable; clicking <i>Not theirs?</i> splits a record cleanly.</span>
            </li>
          </ol>
        </section>
      )}

      {topic === 'formulas' && (
        <section className="ws-panel nx-explain-in">
          <span className="ws-drawer-eyebrow">Formulas &amp; Sorting Reference</span>
          <h2>How NexTrace ranks customers, calls &amp; leads</h2>
          <div className="ws-formulas-grid">
            <article>
              <h3><Layers size={16} aria-hidden /> Customer Status</h3>
              <ul>
                <li><b>Usual gap:</b> Median days between distinct order dates (needs ≥ 3 orders).</li>
                <li><b>Reorder due:</b> <code>days_since_order &gt; 1.25 × usual_gap_days</code>.</li>
                <li><b>Gone quiet:</b> <code>days_since_order &gt; max(180, 3 × usual_gap_days)</code>.</li>
                <li><b>Customers sort:</b> Total completed (<code>paid</code>/<code>fulfilled</code>) ₹ value descending.</li>
              </ul>
            </article>
            <article>
              <h3><ArrowRight size={16} aria-hidden /> Today Call Ranking</h3>
              <ul>
                <li><b>Buying now:</b> Urgency <code>3.0</code> (quote request) or <code>2.5</code> (enquiry).</li>
                <li><b>Reorder due:</b> Urgency <code>2.0</code>.</li>
                <li><b>New tender / project:</b> Urgency <code>1.0</code>.</li>
                <li><b>Tie-breaker:</b> Highest lifetime ₹ value (max 3 per type for mix).</li>
              </ul>
            </article>
            <article>
              <h3><ShieldAlert size={16} aria-hidden /> Lead Strength &amp; Pitch</h3>
              <ul>
                <li><b>Lead points:</b> Direct enquiry ≤30d (<b>+2</b>), Browsing ≤90d (<b>+1</b>), Top-5 industry peers (<b>+1</b>), Public signal (<b>+1</b>).</li>
                <li><b>Lead rating:</b> <code>3+ = Strong</code> · <code>2 = Good</code> · <code>1 = Early</code>.</li>
                <li><b>StarPlot weights:</b> Projects <b>30%</b> + Browsing <b>25%</b> + Orders <b>15%</b> + News <b>15%</b> + Peers <b>15%</b>.</li>
              </ul>
            </article>
          </div>
        </section>
      )}

      <div className="ws-step-footer">
        {topic !== 'matching' ? (
          <button type="button" className="ws-button quiet" onClick={() => setTopic(topic === 'formulas' ? 'lifecycle' : 'matching')}>
            <ArrowLeft size={15} aria-hidden /> Previous topic
          </button>
        ) : <span />}
        {topic !== 'formulas' && (
          <button type="button" className="ws-button" onClick={() => setTopic(topic === 'matching' ? 'lifecycle' : 'formulas')}>
            Next: {topic === 'matching' ? 'Data & new vs. old' : 'Formulas & sorting'} <ArrowRight size={15} aria-hidden />
          </button>
        )}
      </div>
    </>
  )
}

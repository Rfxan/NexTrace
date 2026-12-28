import { useState } from 'react'
import { Link } from 'react-router-dom'
import { loadAccuracy, loadToday } from '../api/workspace'
import { useApi } from '../hooks/useApi'
import { useTitle } from '../workspace/format'
import { inr, plans } from './plans'
import { SiteBars } from './SiteBars'
import { SiteLayout } from './SiteLayout'

const uses = [
  { name: 'Component distributor', problem: 'Repeat buyers drift to another supplier and nobody notices until the quarter ends.',
    connect: 'Order system and customer list', day: ['See which customers are past their usual order date', 'Open the brief, with what they buy and what to offer', 'Call before they order elsewhere'], result: 'Fewer lost repeat orders' },
  { name: 'Automation and robotics supplier', problem: 'Tenders and new projects are public, but the team hears about them too late.',
    connect: 'Orders, website visits and public project news', day: ['See new tenders and projects at known companies', 'Check the source and its date', 'Ask about the equipment that project needs'], result: 'Earlier conversations on new projects' },
  { name: 'Online B2B marketplace', problem: 'One buyer appears as a Gmail account, a company order and three delivery addresses.',
    connect: 'Store accounts, orders and sessions', day: ['See new orders joined to the right customer', 'Decide on the few that are unclear', 'Hand sales one account with its full history'], result: 'One trusted view of each buyer' },
]
const roles = [
  ['Field sales', 'Plans a day of visits by PIN code, and reads a one-page brief on the phone before each meeting.'],
  ['Inside sales', 'Works through the daily call list, starting with customers who asked for a quote.'],
  ['Marketing', 'Builds lists by what companies need, not just where they are.'],
  ['Leadership', 'Sees sales, overdue reorders and new leads without waiting for a spreadsheet.'],
]
const fallbackPreview = [
  { company_id: 1, kind: 'Buying now', company: 'Devvanta Trading', reason: 'Asked for a quote for Embedded motion controller S300 9 days ago.', next_step: 'Reply with price and delivery time.' },
  { company_id: 2, kind: 'Reorder due', company: 'Ekadyne Automotive', reason: 'Usually orders every 31 days. Last order was 86 days ago.', next_step: 'Call to check stock and offer a repeat order.' },
  { company_id: 3, kind: 'New project', company: 'Torquevale Components', reason: 'New project: motors. Seen today in Company announcements.', next_step: 'Ask what motors they need.' },
]

export default function HomePage() {
  useTitle('Know who to call next')
  const [use, setUse] = useState(0)
  const [activePreview, setActivePreview] = useState(0)
  const [showProofWhy, setShowProofWhy] = useState(false)
  const [pricingTab, setPricingTab] = useState<'plans' | 'calc'>('plans')
  const today = useApi('site-today', loadToday).data
  const previewRows = today?.actions.length ? today.actions.filter((_, i) => i % 3 === 0).slice(0, 3) : fallbackPreview

  return <SiteLayout>
    <section className="site-hero">
      <div><h1>Know which customer to call next, and what to offer.</h1>
        <p>For companies that sell parts and equipment to other businesses. NexTrace joins your orders, website visits and public company news into one view of each customer, and gives your sales team a short call list each morning.</p>
        <div className="site-cta"><Link className="site-button" to="/today">Open the demo</Link><a href="#pricing">See pricing</a></div></div>
      <div className="site-preview" aria-label="Example call list">
        <div className="site-preview-top"><strong>Who to call today</strong><span>Click any card to preview</span></div>
        <ol>
          {previewRows.map((a, idx) => {
            const expanded = activePreview === idx
            return (
              <li key={a.company_id} className={expanded ? 'is-open' : undefined} onClick={() => setActivePreview(idx)}>
                <div className="site-preview-row">
                  <span>{a.kind}</span>
                  <strong>{a.company}</strong>
                  <p>{a.reason}</p>
                  {expanded && (
                    <div className="site-preview-extra nx-explain-in">
                      <small>Suggested next step: {a.next_step ?? 'Open customer brief and check evidence.'}</small>
                      <Link to="/today">Inspect in workspace →</Link>
                    </div>
                  )}
                </div>
              </li>
            )
          })}
        </ol>
      </div>
    </section>

    <section id="how"><h2>From scattered records to a sales call</h2>
      <ol className="site-steps">
        <li><h3>Bring your past orders</h3><p>Export them from Tally, Zoho, Excel or your web store and upload the file. The usual column names are recognised, and lines with problems are listed for you.</p></li>
        <li><h3>Join what belongs together</h3><p>NexTrace matches spellings, GSTINs, phones and addresses to the right company. Every join shows how sure it is, and unclear ones wait for a person.</p></li>
        <li><h3>Act on the reason</h3><p>Your team sees who to call, why now and what to offer. Each lead then moves from new to contacted, quoted and won.</p></li>
      </ol></section>

    <section id="who"><h2>How your company would use it</h2>
      <div className="site-tabs" role="group" aria-label="Type of company">{uses.map((u, i) => <button key={u.name} aria-pressed={use === i} onClick={() => setUse(i)}>{u.name}</button>)}</div>
      <div className="site-use" key={use}><div><h3>The problem</h3><p>{uses[use].problem}</p><h3>What you connect</h3><p>{uses[use].connect}</p></div>
        <div><h3>A normal morning</h3><ol>{uses[use].day.map((d) => <li key={d}>{d}</li>)}</ol><p className="site-result">{uses[use].result}</p></div></div>
      <dl className="site-roles">{roles.map(([name, text]) => <div key={name}><dt>{name}</dt><dd>{text}</dd></div>)}</dl></section>

    <section id="data" className="site-data"><div><h2>Your customer data stays yours</h2>
      <p>NexTrace can run entirely on your own server. It does not need an outside AI service to work.</p></div>
      <ul><li><strong>Every fact shows its source.</strong> You can see where it came from and when it was last seen.</li>
        <li><strong>Disagreements stay visible.</strong> When two sources conflict, NexTrace shows both instead of picking one quietly.</li>
        <li><strong>Missing sources do not break it.</strong> Confidence drops, and the rest keeps working.</li>
        <li><strong>People can be removed.</strong> Find a person by name, email or phone and delete their details, without losing the company's history.</li></ul></section>

    <Proof showWhy={showProofWhy} onToggleWhy={() => setShowProofWhy((v) => !v)} />

    <section id="pricing"><h2>Pricing</h2><p className="site-lead">A monthly price per company, not per person who looks something up. GST is extra.</p>
      <div className="site-tabs" role="group" aria-label="Pricing view">
        <button type="button" aria-pressed={pricingTab === 'plans'} onClick={() => setPricingTab('plans')}>Monthly plans</button>
        <button type="button" aria-pressed={pricingTab === 'calc'} onClick={() => setPricingTab('calc')}>ROI calculator</button>
      </div>
      {pricingTab === 'plans' ? (
        <div className="site-plans nx-explain-in">{plans.map((p) => <article key={p.id}><h3>{p.name}</h3><p>{p.forWho}</p>
          <p className="site-price">{p.id === 'private' && <small>from </small>}{inr(p.monthly)}<small> a month</small></p>
          <p className="site-setup">{p.id === 'private' && 'from '}{inr(p.setup)} one-time setup</p><ul>{p.includes.map((x) => <li key={x}>{x}</li>)}</ul></article>)}</div>
      ) : (
        <div className="nx-explain-in"><Calculator /></div>
      )}</section>
    <section className="site-end"><h2>See it with a sample company</h2><p>Search for a company or a PIN code, and follow the answer back to its source.</p><Link className="site-button" to="/today">Open the demo</Link></section>
  </SiteLayout>
}

const percent = (n: number) => `${(n * 100).toFixed(n > 0 && n < .1 ? 1 : 0)}%`
function Proof({ showWhy, onToggleWhy }: { showWhy: boolean; onToggleWhy: () => void }) {
  const score = useApi('site-accuracy', loadAccuracy).data
  if (!score) return null
  const { current: c, after_import: a, real_names: real } = score
  const count = (n: number) => n.toLocaleString('en-IN')
  if (real) return <section id="proof"><h2>Tested on real company names</h2>
    <p className="site-lead">We took {count(real.now.companies)} real Indian companies from a public register, {count(real.now.sharing_an_office)} of them sharing an office with another, and added order-desk mistakes and shared phones.</p>
    <SiteBars of={1} rows={[{ name: 'Joined automatically', value: real.now.match_rate, text: percent(real.now.match_rate) }, { name: 'Joined wrongly', value: real.now.false_merge_rate, text: percent(real.now.false_merge_rate), quiet: true }]} />
    <p className="site-proof-toggle"><button type="button" onClick={onToggleWhy}>{showWhy ? 'Hide benchmark breakdown ▲' : 'Why did wrong joins drop from 19% to 0.9%? ▾'}</button></p>
    {showWhy && (
      <div className="site-proof-why nx-explain-in">
        <p><b>What the benchmark revealed:</b> Sister companies sitting in the same office with one shared reception phone used to merge when their names differed only by a number or branch word (like <i>Unit 1</i> vs <i>Unit 2</i>). We added strict sister-number and different-PAN GSTIN guardrails tuned on a separate 14,735-company set, cutting false merges from <b>{percent(real.before.false_merge_rate)}</b> to <b>{percent(real.now.false_merge_rate)}</b> while sending the unclear 7% safely to human Review.</p>
        <Link to="/how-it-works">Explore the exact matching formula →</Link>
      </div>
    )}
    <dl className="site-roles three"><div><dt>{percent(real.now.false_merge_rate)} wrong joins</dt><dd>{count(real.now.wrongly_joined_pairs)} of {count(real.now.joined_pairs)} joined pairs. Before this test showed us a flaw, it was {percent(real.before.false_merge_rate)}.</dd></div>
      <div><dt>The rest go to a person</dt><dd>None of the {count(real.now.same_company_pairs)} records written another way was missed. Your team decides once.</dd></div>
      <div><dt>Harder, made-up records</dt><dd>On {c.records} records built to be difficult, it joined {percent(c.match_rate)} by itself, with {c.wrongly_joined_pairs || 'no'} wrong joins.</dd></div></dl></section>
  return <section id="proof"><h2>Tested on messy records</h2>
    <p className="site-lead">We scored NexTrace on {c.records} made-up records with known answers: misspelt names, wrong GSTINs, shared phones and sister companies.</p>
    <dl className="site-roles three"><div><dt>{percent(c.false_merge_rate)} wrong joins</dt><dd>{c.wrongly_joined_pairs} of {c.joined_pairs} joined pairs. A few are still possible in real use.</dd></div>
      <div><dt>{percent(c.match_rate)} joined automatically</dt><dd>The rules it replaced managed {percent(score.previous.match_rate)} on the same records.</dd></div>
      <div><dt>Unclear ones go to a person</dt><dd>Of {a.first + a.listed + a.missed} records it did not join, {a.first} had the right customer first in Review. Your team decides once.</dd></div></dl></section>
}

function Calculator() {
  const [team, setTeam] = useState(6)
  const [hours, setHours] = useState(3)
  const [cost, setCost] = useState(350)
  const [orders, setOrders] = useState(4)
  const [margin, setMargin] = useState(12_000)
  const plan = plans[team <= 5 ? 0 : team <= 25 ? 1 : 2]
  const time = team * hours * cost * 4.33, extra = orders * margin
  const field = (label: string, value: number, set: (n: number) => void) => <label>{label}
    <input type="number" min={0} max={10_000_000} value={value} onChange={(e) => set(Math.min(10_000_000, Math.max(0, Number(e.target.value) || 0)))} /></label>
  return <div className="site-calc"><div><h3>Would it pay for itself?</h3><p>These are example numbers. Change them to yours.</p>
    <div className="site-presets" role="group" aria-label="Team presets">
      <button type="button" onClick={() => { setTeam(4); setHours(3); setOrders(2) }}>Small team (4)</button>
      <button type="button" onClick={() => { setTeam(12); setHours(4); setOrders(6) }}>Growth team (12)</button>
      <button type="button" onClick={() => { setTeam(30); setHours(4); setOrders(12) }}>Enterprise (30)</button>
    </div>
    {field('People in sales', team, setTeam)}{field('Hours saved per person, each week', hours, setHours)}{field('Cost of one sales hour (₹)', cost, setCost)}
    {field('Extra orders won each month', orders, setOrders)}{field('Profit on one order (₹)', margin, setMargin)}</div>
    <div><SiteBars rows={[{ name: 'What you gain each month', value: time + extra, text: inr(time + extra) }, { name: 'What you pay', value: plan.monthly, text: inr(plan.monthly), quiet: true }]} />
    <dl aria-live="polite"><div><dt>Time saved</dt><dd>{inr(time)}</dd></div><div><dt>Profit from extra orders</dt><dd>{inr(extra)}</dd></div>
      <div><dt>{plan.name} plan</dt><dd>−{inr(plan.monthly)}</dd></div>
      <div className="total"><dt>Left over each month</dt><dd>{time + extra < plan.monthly ? '−' : ''}{inr(Math.abs(time + extra - plan.monthly))}</dd></div></dl></div></div>
}

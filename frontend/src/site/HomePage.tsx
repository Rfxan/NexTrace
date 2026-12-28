import { useState } from 'react'
import { Link } from 'react-router-dom'
import { loadAccuracy } from '../api/workspace'
import { useApi } from '../hooks/useApi'
import { Flow, MergePicture } from '../workspace/Flow'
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

export default function HomePage() {
  useTitle('Know who to call next')
  const [use, setUse] = useState(0)
  return <SiteLayout>
    <section className="site-hero">
      <h1>Know which customer to call next, and what to offer.</h1>
      <p>For companies that sell to other businesses. NexTrace turns scattered records into one clear picture of every customer.</p>
      <div className="site-cta"><Link className="site-button" to="/today">Open the demo</Link><a href="#how">See an example</a></div>
      <Flow />
    </section>

    <section id="how"><h2>Four records. One customer.</h2>
      <p className="site-lead">The same buyer is written differently in every system. NexTrace spots it, so you see their whole story in one place.</p>
      <MergePicture /></section>

    <section id="who"><h2>How your company would use it</h2>
      <div className="site-tabs" role="group" aria-label="Type of company">{uses.map((u, i) => <button key={u.name} aria-pressed={use === i} onClick={() => setUse(i)}>{u.name}</button>)}</div>
      <div className="site-use"><div><h3>The problem</h3><p>{uses[use].problem}</p><h3>What you connect</h3><p>{uses[use].connect}</p></div>
        <div><h3>A normal morning</h3><ol>{uses[use].day.map((d) => <li key={d}>{d}</li>)}</ol><p className="site-result">{uses[use].result}</p></div></div></section>

    <section id="data" className="site-data"><div><h2>Your customer data stays yours</h2>
      <p>NexTrace can run entirely on your own server. It does not need an outside AI service to work.</p></div>
      <ul><li><strong>Every fact shows its source.</strong></li>
        <li><strong>Disagreements stay visible.</strong></li>
        <li><strong>Missing sources do not break it.</strong></li>
        <li><strong>People can be removed.</strong></li></ul></section>

    <Proof />

    <section id="pricing"><h2>Pricing</h2><p className="site-lead">A monthly price per company, not per person who looks something up. GST is extra.</p>
      <div className="site-plans">{plans.map((p) => <article key={p.id}><h3>{p.name}</h3><p>{p.forWho}</p>
        <p className="site-price">{p.id === 'private' && <small>from </small>}{inr(p.monthly)}<small> a month</small></p>
        <p className="site-setup">{p.id === 'private' && 'from '}{inr(p.setup)} one-time setup</p><ul>{p.includes.map((x) => <li key={x}>{x}</li>)}</ul></article>)}</div>
      <details className="site-more"><summary>Would it pay for itself? Try your numbers</summary><Calculator /></details></section>
    <section className="site-end"><h2>See it with a sample company</h2><p>Search for a company or a PIN code, and follow the answer back to its source.</p><Link className="site-button" to="/today">Open the demo</Link></section>
  </SiteLayout>
}

const percent = (n: number) => `${(n * 100).toFixed(n > 0 && n < .1 ? 1 : 0)}%`
function Proof() {
  const score = useApi('site-accuracy', loadAccuracy).data
  if (!score) return null
  const { current: c, after_import: a, real_names: real } = score
  const count = (n: number) => n.toLocaleString('en-IN')
  if (real) return <section id="proof"><h2>Tested on real company names</h2>
    <p className="site-lead">We took {count(real.now.companies)} real Indian companies from a public register, {count(real.now.sharing_an_office)} of them sharing an office with another, and added order-desk mistakes and shared phones.</p>
    <SiteBars of={1} rows={[{ name: 'Joined automatically', value: real.now.match_rate, text: percent(real.now.match_rate) }, { name: 'Joined wrongly', value: real.now.false_merge_rate, text: percent(real.now.false_merge_rate), quiet: true }]} />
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
    {field('People in sales', team, setTeam)}{field('Hours saved per person, each week', hours, setHours)}{field('Cost of one sales hour (₹)', cost, setCost)}
    {field('Extra orders won each month', orders, setOrders)}{field('Profit on one order (₹)', margin, setMargin)}</div>
    <div><SiteBars rows={[{ name: 'What you gain each month', value: time + extra, text: inr(time + extra) }, { name: 'What you pay', value: plan.monthly, text: inr(plan.monthly), quiet: true }]} />
    <dl aria-live="polite"><div><dt>Time saved</dt><dd>{inr(time)}</dd></div><div><dt>Profit from extra orders</dt><dd>{inr(extra)}</dd></div>
      <div><dt>{plan.name} plan</dt><dd>−{inr(plan.monthly)}</dd></div>
      <div className="total"><dt>Left over each month</dt><dd>{time + extra < plan.monthly ? '−' : ''}{inr(Math.abs(time + extra - plan.monthly))}</dd></div></dl></div></div>
}

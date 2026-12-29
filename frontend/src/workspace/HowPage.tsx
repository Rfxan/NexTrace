import { useState, type ReactNode } from 'react'
import { ArrowRight, FileUp, GitMerge, PhoneCall, Share2, UserPlus } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { Bars, Card } from './charts'
import { Flow } from './Flow'
import { useTitle } from './format'
import { loadLeads, type Discovery } from '../api/workspace'
import { useApi } from '../hooks/useApi'
import { useWorkspace } from '../hooks/useWorkspace'
import { Loaded, Heading } from './parts'

const parts: [string, string, () => ReactNode][] = [
  ['start', 'In one minute', Start], ['matching', 'Matching', Matching], ['leads', 'Leads', Leads],
  ['needs', 'Next needs', Needs], ['records', 'New and old records', Records], ['technology', 'Technology', Technology]]

export default function HowPage() {
  useTitle('How it works')
  const [params, setParams] = useSearchParams()
  const [id, , Part] = parts.find(([key]) => key === params.get('part')) ?? parts[0]
  return <>
    <Heading title="How it works">What NexTrace does with your data, in plain words.</Heading>
    <div className="ws-tabs" role="group" aria-label="Choose a topic">{parts.map(([key, name]) => <button key={key} aria-pressed={id === key} onClick={() => setParams({ part: key })}>{name}</button>)}</div>
    <Part />
  </>
}

const steps = [
  { icon: FileUp, name: 'Add records', text: 'Past orders, website visits and public records, from Excel, Tally or a connected system.', to: '/data/orders', link: 'Add records' },
  { icon: GitMerge, name: 'Join duplicates', text: '“ABC Pvt Ltd” and “A.B.C. Private Limited” become one customer. Unclear ones go to a person.', to: '/review', link: 'Review matches' },
  { icon: Share2, name: 'Connect the facts', text: 'Each customer is linked to its orders, places, products and news, with the source of each fact.', to: '/customers', link: 'Open customers' },
  { icon: UserPlus, name: 'Find leads', text: 'Companies that never ordered from you but show signs that they might.', to: '/prospects', link: 'See leads' },
  { icon: PhoneCall, name: 'Know who to call', text: 'A short daily list: who, why now, and what to offer.', to: '/today', link: 'Open today' }]
function Start() {
  return <>
    <div className="ws-flowbox"><Flow /></div>
    <ol className="ws-journey">{steps.map(({ icon: Icon, name, text, to, link }, i) => <li key={name}><span><Icon size={20} aria-hidden /></span><h2>{i + 1}. {name}</h2><p>{text}</p><Link className="ws-plain" to={to}>{link}</Link></li>)}</ol>
    <section className="ws-panel"><h2>Example</h2><p className="ws-flow">3 records for one buyer <ArrowRight size={16} aria-label="become" /> 1 customer <ArrowRight size={16} aria-label="then" /> usually orders every 30 days, last order 45 days ago <ArrowRight size={16} aria-label="so" /> <b>Call today: reorder due</b></p></section>
  </>
}

function Matching() {
  return <>
    <p>Two records are compared detail by detail. No single shared detail is proof, because two firms can share a phone or a building.</p>
    <div className="ws-charts two">
      <Card title="How much each shared detail counts"><Bars of={1} rows={[['Same GST number', .9], ['Same PAN inside the GST number', .85], ['Same phone or email', .6], ['Same company website', .55], ['Same name', .5], ['Same address', .5], ['Similar name', .4], ['Same PIN code', .1]].map(([name, value]) => ({ name: String(name), value: Number(value), text: `${Math.round(Number(value) * 100)}%` }))} /></Card>
      <Card title="Example: same name and same phone"><ol className="ws-sum"><li>Doubt left by the name: 100% − 50% = <b>50%</b></li><li>Doubt left by the phone: 100% − 60% = <b>40%</b></li><li>Doubt left by both: 50% × 40% = <b>20%</b></li><li>Confidence: 100% − 20% = <b>80%</b>, so they are joined</li></ol></Card>
    </div>
    <div className="ws-two">
      <section><h2>Then one of three things happens</h2><ul className="ws-known"><li><b>Joined.</b> Enough separate details agree.</li><li><b>Sent to a person.</b> Something agrees, but not enough. It waits in <Link to="/review">Review</Link>.</li><li><b>Kept apart.</b> Too little in common, or sister firms such as “Urja 36” and “Urja 39”. Records with different GST numbers are never joined automatically.</li></ul></section>
      <section><h2>Spelling differences (fuzzy matching)</h2><ul className="ws-known"><li>Pvt Ltd = Private Limited</li><li>Lakshmi = Laxmi, because they sound alike</li><li>Robotcis ≈ Robotics, a typing slip</li><li>Very common names such as “Sri Balaji” need more proof</li></ul></section>
    </div>
    <section className="ws-panel ws-after"><h2>Why we test this</h2><p>A wrong join mixes two customers’ orders, so a salesperson calls the wrong company. We test on records where the right answer is known, and count two things: matches found, and wrong joins.</p><Link className="ws-plain" to="/data/accuracy">See the test results</Link></section>
  </>
}

function Leads() {
  const { refreshVersion, refresh } = useWorkspace()
  const state = useApi('guide:' + refreshVersion, loadLeads)
  return <Loaded state={state} retry={refresh}>{data => <LeadExample data={data} />}</Loaded>
}

function LeadExample({ data }: { data: Discovery }) {
  const [on, setOn] = useState([1, 3])
  const total = data.factors.reduce((sum, f, i) => sum + (on.includes(i) ? f.maximum : 0), 0)
  const bands = Object.entries(data.bands)
  const result = total && bands.find(([, min]) => total >= min)?.[0]
  return <>
    <p>A lead has no order with us or an unknown seller and has evidence supporting a positive score.</p>
    <div className="ws-two ws-try">
      <section><h2>Try the maximum points for each factor</h2>
        {data.factors.map((factor, i) => <label key={factor.name} className="ws-tick">
          <input type="checkbox" checked={on.includes(i)} onChange={() => setOn(on.includes(i) ? on.filter(x => x !== i) : [...on, i])} />
          <span><b>{factor.name}</b> +{factor.maximum}<small>{factor.rule}</small></span>
        </label>)}
      </section>
      <section className="ws-panel" aria-live="polite"><h2>Example result</h2>
        <p className="ws-result">{result || 'Insufficient evidence'}</p><p>{total} of {data.industry_rules.score_maximum} points</p>
        <table className="ws-table"><tbody>{bands.map(([name,min],i) => <tr key={name}><th scope="row">{name}</th>
          <td>{min || 1}–{i ? bands[i-1][1] - 1 : data.industry_rules.score_maximum} points</td></tr>)}</tbody></table>
      </section>
    </div>
    <section className="ws-panel ws-after"><h2>If two leads have the same score</h2><p>Higher buying intent comes first, then newer activity, more public signals and more product interactions.</p><Link className="ws-plain" to="/prospects?compare=top">Compare your top 3 leads</Link></section>
    <p className="ws-muted">Points show how much evidence there is. They are not the chance of a sale.</p>
  </>
}

const numbers = [
  ['Match confidence', 'How sure we are that two records are one company. Separate clues are combined, so it is not a sum.'],
  ['What to sell score', 'How well one product suits one customer today. A weighted sum of five clues.'],
  ['Lead score', 'Which new company to call first. Four questions, 100 points, for companies that never ordered.'],
  ['Test on past orders', 'How often our suggestions matched what customers later bought. Measured on sample data.'],
  ['Chance of a sale', 'NexTrace does not show this. It would need real sales results to learn from.']]
function Needs() {
  return <>
    <p>For each product, NexTrace adds up five clues that a customer may want it.</p>
    <div className="ws-charts two">
      <Card title="How much each clue counts"><Bars rows={[{ name: 'Their project needs it', value: 30, text: '30%' }, { name: 'They looked at it or asked', value: 25, text: '25%' }, { name: 'They bought it or something similar', value: 15, text: '15%' }, { name: 'Similar customers buy it', value: 15, text: '15%' }, { name: 'Other public news', value: 15, text: '15%' }]} /></Card>
      <Card title="What makes a clue stronger"><ul className="ws-known"><li><b>A stronger action.</b> A quote request counts 100%, adding to cart 70%, just looking 30%.</li><li><b>A newer date.</b> A visit counts half after 60 days, a purchase half after 180 days.</li><li><b>Agreement.</b> When sources disagree, project and news clues count half.</li></ul></Card>
    </div>
    <section className="ws-panel"><h2>The formula</h2><p><b>Score = 100 × how sure we are of the company × the sum of (clue × its weight)</b></p><p className="ws-muted">We chose the weights. They were not learned from real sales, and a pilot would adjust them.</p></section>
    <section className="ws-panel"><h2>What each number means</h2><table className="ws-table"><tbody>
      {numbers.map(([a, b]) => <tr key={a}><th scope="row">{a}</th><td>{b}</td></tr>)}</tbody></table></section>
    <section><h2>When is a reorder due?</h2><p>NexTrace takes the middle gap between a customer’s orders. After 1¼ times that gap, it says <b>Reorder due</b>. After 3 times the gap, and at least 180 days, it says <b>Gone quiet</b>.</p></section>
  </>
}

function Records() {
  return <>
    <div className="ws-two">
      <section><h2>A new record arrives</h2><ol className="ws-sum"><li><b>Check.</b> You see what will be added, and why any line is refused.</li><li><b>Match.</b> It is compared only with records that share a detail, such as a phone or GST number.</li><li><b>Place.</b> It joins a customer, waits in Review, or opens a new customer.</li><li><b>Update.</b> Only the customers it affects are worked out again.</li><li><b>Undo.</b> The last file can be taken out until something else changes.</li></ol></section>
      <section><h2>What happens to old records</h2><ul className="ws-known"><li><b>Orders stay</b> as history. The same file added twice changes nothing.</li><li><b>Changed facts keep both versions,</b> each with its source and date.</li><li><b>Old news stops counting.</b> It stays on record, marked as out of date.</li><li><b>Personal data</b> has a keep-until date, and can be found and deleted on request.</li></ul></section>
    </div>
    <div className="ws-charts two ws-after">
      <Card title="Days until public news stops counting"><Bars rows={[['Project', 180], ['Import or export', 120], ['News or website update', 90], ['Hiring', 60], ['Tender', 45]].map(([name, value]) => ({ name: String(name), value: Number(value), text: `${value} days` }))} /></Card>
      <Card title="Where it is kept"><ul className="ws-known"><li><b>Customer database:</b> companies, records, orders, visits, public signals and the links between them.</li><li><b>Team database:</b> sign-ins, lead stages, owners and notes.</li><li>Both are files on your own computer or server. They stay there unless you turn on the chat helper with a Claude key. Then each question goes to Claude with a short summary: sales totals, company names and sometimes contact names.</li></ul></Card>
    </div>
  </>
}

const technology = [
  ['Screens', 'React, TypeScript', 'The pages you see, on a laptop or phone'], ['Service', 'Python, FastAPI', 'Answers each page’s questions and applies the rules'],
  ['Storage', 'SQLite, SQLAlchemy', 'Keeps everything in database files on your own machine'], ['Connections', 'Linked tables, NetworkX', 'The customer knowledge graph']]
const methods = [
  ['Fuzzy name matching', 'Finds names spelt or typed differently'], ['Sound-alike spelling', 'Lakshmi and Laxmi'], ['Blocking', 'Compares only records that share a detail, which saves time'],
  ['Combined evidence (noisy-OR)', 'Several separate clues raise confidence but never reach 100%'], ['GST check digit', 'Spots a mistyped GST number'], ['Half-life', 'Older evidence counts for less'], ['Median gap', 'Learns how often a customer orders'], ['Weighted sum', 'Scores what a customer may need next']]
function Technology() {
  return <>
    <p>NexTrace uses fixed rules, so the same data always gives the same answer and every answer can be explained. It works without AI or the internet.</p>
    <div className="ws-two">
      <section><h2>Technology</h2><table className="ws-table"><tbody>{technology.map(([a, b, c]) => <tr key={a}><th scope="row">{a}</th><td><b>{b}</b><br />{c}</td></tr>)}</tbody></table></section>
      <section><h2>Methods</h2><table className="ws-table"><tbody>{methods.map(([a, b]) => <tr key={a}><th scope="row">{a}</th><td>{b}</td></tr>)}</tbody></table></section>
    </div>
    <p className="ws-muted ws-after">Reading a company’s website is an optional tool. It can use an AI model if you add a key.</p>
  </>
}

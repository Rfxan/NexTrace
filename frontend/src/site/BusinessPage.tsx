import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useTitle } from '../workspace/format'
import { inr, plans } from './plans'
import { SiteBars } from './SiteBars'
import { SiteLayout } from './SiteLayout'

const fields = [
  ['starter', 'Starter customers', 30], ['growth', 'Growth customers', 15], ['private', 'Private customers', 2],
  ['hosting', 'Hosting and support per customer, each month (₹)', 4_000], ['team', 'Team and office, each month (₹)', 600_000], ['win', 'Cost to win one customer (₹)', 60_000],
] as const
type Key = (typeof fields)[number][0]

export default function BusinessPage() {
  useTitle('Business plan')
  const [v, setV] = useState(Object.fromEntries(fields.map(([k, , n]) => [k, n])) as Record<Key, number>)
  const customers = v.starter + v.growth + v.private
  const monthly = plans.reduce((sum, p) => sum + p.monthly * v[p.id], 0)
  const gross = monthly - customers * v.hosting
  const perCustomer = customers ? gross / customers : 0
  const payback = perCustomer > 0 ? v.win / perCustomer : null
  return <SiteLayout>
    <section className="site-page"><h1>How NexTrace makes money</h1>
      <p className="site-lead">Suppliers pay a monthly subscription because one saved repeat order can cover the cost. This page is a plan: NexTrace has no paying customers yet.</p></section>
    <section><h2>Three ways we earn</h2><ol className="site-steps">
      <li><h3>Monthly subscription</h3><p>The main income. {inr(plans[0].monthly)} to {inr(plans[2].monthly)} or more a month, based on team size and number of companies.</p></li>
      <li><h3>One-time setup</h3><p>{inr(plans[0].setup)} to {inr(plans[2].setup)} or more to load past orders, clean duplicates and train the team.</p></li>
      <li><h3>Extra sources</h3><p>Later, paid add-ons for licensed company data, or for systems a customer needs connected.</p></li></ol></section>
    <section><h2>What it takes to make a profit</h2><p className="site-lead">These are planning assumptions, not results. Change any number.</p>
      <div className="site-calc"><div>{fields.map(([key, label]) => <label key={key}>{label}<input type="number" min={0} max={100_000_000} value={v[key]}
        onChange={(e) => setV((old) => ({ ...old, [key]: Math.min(100_000_000, Math.max(0, Number(e.target.value) || 0)) }))} /></label>)}</div>
        <div><SiteBars rows={[{ name: 'Income each month', value: monthly, text: inr(monthly) }, { name: 'Hosting and support', value: customers * v.hosting, text: inr(customers * v.hosting), quiet: true }, { name: 'Team', value: v.team, text: inr(v.team), quiet: true }]} />
        <dl aria-live="polite"><div><dt>Monthly subscription income</dt><dd>{inr(monthly)}</dd></div><div><dt>Yearly subscription income</dt><dd>{inr(monthly * 12)}</dd></div>
          <div><dt>Left after hosting and support</dt><dd>{monthly ? `${Math.round((gross / monthly) * 100)}%` : 'None'}</dd></div>
          <div><dt>Months to earn back the cost of winning a customer</dt><dd>{payback === null ? 'Never' : payback.toFixed(1)}</dd></div>
          <div className="total"><dt>Monthly profit after team costs</dt><dd>{gross < v.team ? '−' : ''}{inr(Math.abs(gross - v.team))}</dd></div></dl></div></div></section>
    <section><h2>Who buys first, and who comes next</h2><ol className="site-steps">
      <li><h3>Start narrow</h3><p>Indian robotics, automation and electronic component suppliers that sell both online and through a sales team. Offer a paid trial on one region's real orders.</p></li>
      <li><h3>Repeat it</h3><p>Industrial distributors have the same problem and similar records. The same import format and matching rules apply, so setup gets quicker.</p></li>
      <li><h3>Widen it</h3><p>Partner with accounting and order-system resellers, who already have the customer relationship and can sell setup.</p></li></ol></section>
    <section className="site-data"><div><h2>Why it can grow</h2><p>Adding a customer means adding their data, not rebuilding the product.</p></div>
      <ul><li><strong>Separate data for each customer.</strong> Each gets their own database, so hosting grows in small, known steps.</li>
        <li><strong>Small updates.</strong> A new order changes one account, not the whole graph.</li>
        <li><strong>Matching improves.</strong> Checked matches show which rules work on messy Indian business records.</li>
        <li><strong>No costly AI bill.</strong> The core uses fixed rules, so usage does not raise costs much.</li></ul></section>
    <section><h2>What could go wrong</h2><dl className="site-roles">
      <div><dt>Poor customer records</dt><dd>We start with a paid clean-up and show the match and false-merge rates before going live.</dd></div>
      <div><dt>Teams do not open it</dt><dd>We track calls made from the daily list in the first month, not logins.</dd></div>
      <div><dt>Public data changes</dt><dd>Each source is separate. Losing one lowers confidence but does not stop the product.</dd></div>
      <div><dt>Bigger sales tools copy it</dt><dd>We focus on GSTIN, PIN codes and Indian company names, and work beside their existing sales system.</dd></div></dl>
      <p className="site-cta"><Link className="site-button" to="/today">Open the demo</Link></p></section>
  </SiteLayout>
}

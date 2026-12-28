import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { ArrowRight, Blocks, ChartNoAxesColumn, Check, CircleMinus, Factory, IndianRupee, ListOrdered, ReceiptText, Users } from 'lucide-react'
import type { Benchmark, Discovery, IndustryRules } from '../api/workspace'
import { Hint, Overlay } from './LeadInfo'
import { day, exact } from './format'
import { Money, Metrics, Points } from './IndustryValues'
import { IndustryRecords } from './IndustryRecords'
import { AffectedLeads, type LeadActions } from './AffectedLeads'

const tabs = ['Overview', 'Scoring Rules', 'Supporting Records', 'Affected Leads']
const insufficient = 'Not enough historical sales data to establish this benchmark.'
const help = {
  sales: 'Completed INR sales from trusted customer records through the evaluation date. Repeat purchases increase this total.',
  customers: 'Each existing customer company counts once in its industry, even when it has several orders.',
  points: 'The points a prospect with a supported industry match can earn towards its overall score.',
  missing: 'Missing, inferred or disputed industry information cannot establish a match. Confirm the industry in the customer profile.',
}

function Ranking({ data, active, select, compact = false }: {
  data: Discovery; active: string; select: (name: string) => void; compact?: boolean
}) {
  const { benchmarks, industry_rules: rules } = data
  if (!benchmarks.length) return <p className="ir-empty">{insufficient}</p>
  return <table className={'ir-ranking' + (compact ? ' ir-compact' : '')} aria-label="Industry ranking">
    <thead><tr>
      {!compact && <th scope="col">Rank<Hint label="Industry ranking">Ranked by completed sales, highest first. Equal sales are ordered by industry name.</Hint></th>}
      <th scope="col">Industry</th>
      <th scope="col">{compact ? 'Sales' : 'Historical sales'}<Hint label="Historical sales">{help.sales}</Hint></th>
      <th scope="col">{compact ? 'Customers' : 'Distinct customers'}<Hint label="Distinct customers">{help.customers}</Hint></th>
      {!compact && <th scope="col">Eligibility<Hint label="Benchmark eligibility">Top {rules.limit} by sales with at least {rules.minimum} distinct customers.</Hint></th>}
      <th scope="col">Lead points<Hint label="Lead points">{help.points}</Hint></th>
    </tr></thead>
    <tbody>{benchmarks.map(b => {
      const selected = active === b.industry
      const top = BigInt(benchmarks[0].sales_paise)
      const width = top ? (BigInt(b.sales_paise) * 10000n / top) : 0n
      return <tr key={b.industry} className={selected ? 'ir-selected' : ''} onClick={event => {
        if (!(event.target as Element).closest('button,.ld-pop')) select(b.industry)
      }}>
        {!compact && <td><span className="ir-rank">#{b.rank}</span></td>}
        <th scope="row"><button className="ir-industry" aria-pressed={selected} onClick={() => select(b.industry)}
          aria-label={(compact ? 'Filter by ' : 'Select ') + b.industry}>{b.industry}</button></th>
        <td data-label="Sales"><div className="ir-sales"><span aria-hidden className="ir-meter"><i style={{ width: Number(width) / 100 + '%' }} /></span>
          <Money value={b.sales_paise} label={b.industry} /></div></td>
        <td data-label="Customers">{b.customers}</td>
        {!compact && <td><span className={b.eligible ? 'ir-good' : 'ir-warn'}>
          {b.eligible ? <><Check size={15} />Eligible</> : <><CircleMinus size={15} />Insufficient customers</>}</span></td>}
        <td data-label="Lead points"><Hint label={b.industry + ' lead points'} trigger={<Points value={b.points} />}>{b.reason}</Hint></td>
      </tr>
    })}</tbody>
  </table>
}

export function IndustryPanel({ data, industry, filter, explore }: {
  data: Discovery; industry: string; filter: (name: string) => void; explore: () => void
}) {
  return <section className="ir-panel" aria-label="Industry Relevance">
    <header className="ld-line"><h2><Factory size={18} />Industry Relevance
      <Hint label="About Industry Relevance">Your completed sales show where your business has established customer relationships.
        Prospects in qualifying industries can earn up to {data.industry_rules.maximum} lead points. Select an industry to filter the list.</Hint></h2>
      <button className="ld-text" onClick={explore}>Explore breakdown <ArrowRight size={14} /></button></header>
    <p>How your existing customers influence new lead scores.</p>
    <Ranking data={data} compact active={industry} select={name => filter(industry === name ? '' : name)} />
  </section>
}

function Overview({ data, current, select, go }: { data: Discovery; current?: Benchmark; select: (name: string) => void; go: (index: number) => void }) {
  const { benchmarks, industry_rules: rules } = data
  const eligible = benchmarks.filter(b => b.eligible).length
  return <>
    <Metrics items={[
      ['Top industries reviewed', benchmarks.length, 'Up to ' + rules.limit + ' industries ranked by completed sales.'],
      ['Eligible industries', eligible, 'Reviewed industries with at least ' + rules.minimum + ' customers.'],
      ['Maximum industry contribution', rules.maximum + ' points', help.points],
    ]} />
    <Ranking data={data} active={current?.industry ?? ''} select={select} />
    {current && <div className="ir-actions"><strong>{current.industry}</strong>
      <button className="ld-btn" onClick={() => go(1)}>View scoring calculation</button>
      <button className="ld-btn" onClick={() => go(2)}>View supporting customers</button>
      <button className="ld-btn primary" onClick={() => go(3)}>View affected leads</button>
    </div>}
    {current && !eligible && <p className="ir-empty">{insufficient}</p>}
  </>
}

function tierName(t: IndustryRules['tiers'][number]) {
  return t.first === t.last ? String(t.first) : t.first + '–' + t.last
}

function Rules({ rules, current }: { rules: IndustryRules; current?: Benchmark }) {
  const tier = rules.tiers.find(t => t.points === current?.rank_points)
  const flow = [[ReceiptText, 'Completed purchases'], [Blocks, 'Group by industry'], [IndianRupee, 'Calculate sales'],
    [ListOrdered, 'Rank top ' + rules.limit + ' industries'], [Users, 'Check distinct customers'], [ChartNoAxesColumn, 'Assign lead points']] as const
  return <>
    <ol className="ir-flow">{flow.map(([Icon, name]) => <li key={name}><Icon size={20} />{name}</li>)}</ol>
    <div className="ir-rules">
      <div>
        <h3>Scoring thresholds<Hint label="Scoring thresholds">The minimum of {rules.minimum} customers is a configurable business rule. It limits the influence of a single buyer and carries no statistical guarantee.</Hint></h3>
        <table aria-label="Industry scoring rules"><thead><tr><th>Industry rank</th><th>Minimum customers</th><th>Maximum contribution</th></tr></thead>
          <tbody>{rules.tiers.map(t => <tr key={t.first} className={current?.eligible && t === tier ? 'ir-selected' : ''}><th scope="row">{tierName(t)}</th><td>{rules.minimum}</td><td>{t.points}</td></tr>)}
            <tr><th scope="row">Outside top {rules.limit}</th><td>—</td><td>0</td></tr>
            <tr className={current && !current.eligible ? 'ir-selected' : ''}><th scope="row">Below {rules.minimum} customers</th><td>—</td><td>0</td></tr>
          </tbody></table>
      </div>
      {current ? <div className="ir-worked">
        <div className="ld-line"><h3>{current.industry}</h3><b><Points value={current.points} /> / {rules.maximum}</b></div>
        <dl>{[['Historical sales', exact(current.sales_paise)], ['Industry rank', '#' + current.rank], ['Distinct customers', current.customers], ['Minimum required', rules.minimum]].map(([k,v]) =>
          <div key={k} className="ld-line"><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        <div className="ir-good"><Check size={16} />Within the top {rules.limit} by sales</div>
        {current.eligible ? <><div className="ir-good"><Check size={16} />Minimum customer requirement met</div>
          {tier && <div className="ir-good"><Check size={16} />Qualifies for rank {tierName(tier)}</div>}</>
          : <div className="ir-warn"><CircleMinus size={16} />Minimum customer requirement not met</div>}
        <div className="ld-line ir-final"><b>Final contribution</b><Points value={current.points} words /></div>
      </div> : <p className="ir-empty">{insufficient}</p>}
    </div>
    <p className="ir-copy">Only trusted, completed INR sales count. Repeat sales add value. Each company counts once. Industry can add up to {rules.maximum} of {rules.score_maximum} points.
      <Hint label="Missing industry information">{help.missing}</Hint></p>
    <details className="ir-technical"><summary>Technical calculation</summary>
      <p>Historical sales = sum of eligible paid and fulfilled order values for the industry.</p>
      <p>Distinct customers = number of unique companies linked to those orders through trusted records.</p>
      <p>Lead points = the rank award when the customer threshold and industry match are both satisfied, otherwise zero. {help.missing}</p>
      <p>The {rules.minimum}-customer minimum is a configurable business heuristic. It has not been statistically validated.</p>
    </details>
  </>
}

export function IndustryReport({ data, initialIndustry, close, suspended, ...actions }: LeadActions & {
  data: Discovery; initialIndustry: string; close: () => void; suspended: boolean
}) {
  const [tab, setTab] = useState(0)
  const [industry, select] = useState(data.benchmarks.find(b => b.industry === initialIndustry)?.industry ?? '')
  const current = data.benchmarks.find(b => b.industry === industry) ?? data.benchmarks[0]
  const tabsRef = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const [origin, setOrigin] = useState<{ name: string; top: number }>()
  const restore = useRef<number | undefined>(undefined)
  useLayoutEffect(() => {
    if (restore.current !== undefined) {
      panel.current?.scrollTo(0, restore.current)
      panel.current?.querySelector<HTMLButtonElement>('.ir-impact .ir-calculate')?.focus({ preventScroll: true })
      restore.current = undefined
    }
  }, [tab])
  function go(index: number, name?: string) {
    if (origin) {
      if (index === 3 && !name) {
        select(origin.name)
        restore.current = origin.top
      }
      setOrigin(undefined)
    }
    if (name !== undefined) select(name)
    else if ((index === 1 || index === 2) && current) select(current.industry)
    setTab(index)
    const button = tabsRef.current?.querySelectorAll('button')[index]
    button?.focus({ preventScroll: true })
    button?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    panel.current?.scrollTo(0, 0)
  }
  function keydown(e: KeyboardEvent) {
    const indices: Record<string, number> = { ArrowLeft: (tab + tabs.length - 1) % tabs.length, ArrowRight: (tab + 1) % tabs.length, Home: 0, End: tabs.length - 1 }
    if (e.key in indices) { e.preventDefault(); go(indices[e.key]) }
  }
  return <Overlay variant="ir-report" title="Industry Performance & Lead Relevance" suspended={suspended}
    subtitle={(data.supplier || 'Supplier unavailable') + ' · ' + day(data.as_of)} close={close}>
    <div role="tablist" aria-label="Industry report" ref={tabsRef} className="ir-tabs" onKeyDown={keydown}>
      {tabs.map((name, i) => <button key={name} role="tab" aria-selected={tab === i} id={'ir-tab-' + i}
        aria-controls="ir-content" tabIndex={tab === i ? 0 : -1} onClick={() => go(i)}>{name}</button>)}
    </div>
    <div id="ir-content" className="ir-content" role="tabpanel" ref={panel} aria-labelledby={'ir-tab-' + tab} tabIndex={0}>
      {tab === 0 && <Overview data={data} current={current} select={select} go={i => go(i, current?.industry)} />}
      {tab === 3 && <p className="ir-intro">See how your existing customer history influences the scores of prospective companies.
        <Hint label="Affected leads">The two scores use the same evidence and evaluation time. The only difference is the industry contribution. No historical score is implied.</Hint></p>}
      {tab !== 0 && <div className="ir-toolbar"><label>Industry
        <select aria-label="Report industry" disabled={!current} value={tab === 3 ? industry : current?.industry ?? ''} onChange={e => { setOrigin(undefined); select(e.target.value) }}>
          {tab === 3 && <option value="">All qualifying industries</option>}
          {!current && tab !== 3 && <option value="">No ranked industries</option>}
          {data.benchmarks.map(b => <option key={b.industry}>{b.industry}</option>)}
        </select></label>
        {origin && <button className="ld-text" onClick={() => go(3)}>Back to affected leads</button>}
        {tab === 2 && <span>Completed purchases<Hint label="Supporting records">Customers are grouped by company identity. Expand a customer to see the order references, products, dates and sources. Totals cover all pages.</Hint></span>}
        {tab === 3 && <span>All supplier leads · independent of dashboard filters</span>}
      </div>}
      {tab === 1 && <Rules rules={data.industry_rules} current={current} />}
      {tab === 2 && (current ? <IndustryRecords key={current.industry} data={data} benchmark={current} /> : <p className="ir-empty">{insufficient}</p>)}
      {(tab === 3 || origin) && <div hidden={tab !== 3}>
        <AffectedLeads key={origin?.name ?? industry} data={data} industry={origin?.name ?? industry} calculate={name => {
          setOrigin({ name: industry, top: panel.current?.scrollTop ?? 0 })
          go(1, name)
        }} {...actions} />
      </div>}
    </div>
  </Overlay>
}

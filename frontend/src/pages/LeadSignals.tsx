import type { LeadMetrics, LeadSummary } from '../api/leadTypes'
import { ArrowRight, Building2, Check, ChevronDown, FolderKanban, Handshake, MousePointerClick, Package, ShoppingBag, Bookmark, CircleHelp } from 'lucide-react'
import { plainReason } from '../lib/plainReasons'

function count(n: number, label: string, plural = label + 's') {
  return n + ' ' + (n === 1 ? label : plural)
}

const signals = [
  ['engagement', 'Website activity', 'engaged_companies', MousePointerClick, 'blue'],
  ['project_requirement', 'Project matches', 'applicable_requirement_companies', FolderKanban, 'violet'],
  ['completed_customer', 'Existing customers', 'completed_customers', Handshake, 'green'],
  ['competitor_customer', 'Other suppliers’ customers', 'competitor_customers', ShoppingBag, 'orange'],
  ['stored_suggestion', 'Saved suggestions', 'stored_suggestion_companies', Bookmark, 'blue'],
  ['unconfirmed_customer', 'Seller unknown', 'unconfirmed_customers', CircleHelp, 'violet'],
  ['insufficient_evidence', 'Insufficient product evidence', 'insufficient_evidence_companies', CircleHelp, 'grey'],
] as const

export function SignalExplorer({ metrics, summary, active, choose }: {
  metrics: LeadMetrics; summary: boolean; active: string; choose: (value: string) => void
}) {
  const total = metrics.companies_considered
  const share = (count: number) => 100 * count / Math.max(1, total) + '%'
  return <section className="la-overview" aria-label="Company signals">
    <div className="la-reach">
      <div className="la-donut" style={{ backgroundImage: 'conic-gradient(var(--ws-accent) ' + share(metrics.relevant_companies) + ', var(--ws-line) 0)' }}>
        <div><b>{metrics.relevant_companies}</b><span>of {total}</span></div>
      </div>
      <div><h2>Product matches</h2><p>Companies with evidence for your selection</p>
        <button onClick={() => choose('all')}>Show matches <ArrowRight size={15}/></button>
      </div>
    </div>
    <div className="la-signals">
      <h2>Explore by signal</h2>
      <p>Select a group to see its companies. A company can appear in several groups.</p>
      {signals.slice(0, summary ? signals.length : 3).map(([key, label, metric, Icon, tone]) =>
        <button key={key} data-tone={tone} aria-pressed={key === active} onClick={() => choose(key === active ? 'all' : key)}>
          <Icon size={16}/><span>{label}</span><i><em style={{ width: share(metrics[metric]) }}/></i><b>{metrics[metric]}</b>
          {key === active ? <Check size={16}/> : <ArrowRight size={15}/>}
        </button>)}
    </div>
  </section>
}

export function CompanyCard({ row, open, focusProduct, title }: {
  row: LeadSummary; open: () => void; focusProduct: (id: string) => void; title: (key: string) => string
}) {
  const products = row.relevant_products
  const cities = [...new Set(row.locations.map(p => p.city).filter(Boolean))]
  return <article className="lead-result la-company">
    <header>
      <span className="la-building"><Building2 size={21}/></span>
      <div><button className="lead-company-name" onClick={open}>{row.legal_name.replace(/^Fictional Demo /, '')}</button>
        <p>{[row.industry, ...cities].filter(Boolean).join(' · ') || 'Industry and location unavailable'}</p>
      </div>
      <button className="la-open" onClick={open}>See why <ArrowRight size={15}/></button>
    </header>
    <div className="la-tags">{row.classifications.map(key =>
      <span key={key} data-tone={signals.find(s => s[0] === key)?.[4] || 'grey'}>{title(key)}</span>)}</div>
    <p>{plainReason(row.reasons[0])}</p>
    {!!products.length && <details>
      <summary><Package size={16}/><span>{products[0].name}</span>{products.length > 1 && <b>+{products.length - 1}</b>}<ChevronDown size={16}/></summary>
      <p>Choose a product to see which other companies match it.</p>
      {products.map(p => <button className="la-product" key={p.id} onClick={() => focusProduct(p.id)}>
        <span>{p.name}<small>{[
          p.event_count && count(p.event_count, 'interaction'),
          p.requirement_match_count && count(p.requirement_match_count, 'project match', 'project matches'),
          p.completed_order_count && count(p.completed_order_count, 'order') + ' with this supplier',
          p.competitor_completed_order_count && count(p.competitor_completed_order_count, 'order') + ' elsewhere',
          row.stored_scores.some(s => s.matching_product_ids.includes(p.id)) && 'Saved suggestion',
        ].filter(Boolean).join(' · ')}</small></span><ArrowRight size={14}/>
      </button>)}
    </details>}
  </article>
}

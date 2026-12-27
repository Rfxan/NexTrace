import { EvidenceButtons, Panel } from './Shared'
import { timestamp } from '../../lib/accountFormat'

interface Claim {
  id: string
  kind: string
  value: string
  quote: string
  seen: string
  url: string | null
  eligible: boolean
}
export interface WebsiteData {
  sources: number
  evidence: number
  capabilities: number
  signals: Claim[]
  sample: boolean
  matches: { product: string; supplier: string | null; term: string; claim: Claim }[]
}

function SourceClaim({ claim }: { claim: Claim }) {
  return <div className="website-claim">
    <blockquote>{claim.quote}</blockquote>
    <div className="account-actions">
      {claim.url && <a href={claim.url} target="_blank" rel="noreferrer">{new URL(claim.url).hostname} ↗</a>}
      <small>Collected {timestamp(claim.seen)} · Unverified</small>
      {!claim.eligible && <small>Older than 90 days or source unavailable</small>}
      <EvidenceButtons ids={[claim.id]} />
    </div>
  </div>
}

export function WebsiteInsights({ data, tab, select }: {
  data: WebsiteData; tab: string; select: (tab: string) => void
}) {
  const brief = tab === 'brief'
  const limit = brief ? 2 : undefined
  return <div className="account-stack website-insights">
    {(brief || tab === 'opportunities') && <Panel title="Potential product matches"
      note={data.sample ? 'Example products · No external supplier catalogue is linked. These examples illustrate possible sales questions.' : 'Matched against listed supplier offerings. Confirm requirements and technical fit before quoting.'}>
      {data.matches.length === 0 && <p>No recent website claims match these products. A company description alone does not establish demand.</p>}
      {data.matches.slice(0, limit).map(({ product, supplier, claim, term }, i) =>
        <article className="account-row" key={i}>
          <div className="record-title"><h3>{product}</h3><small>{supplier || 'Example catalogue'}</small></div>
          <p>Matched “{term}” in a {claim.kind} claim. Purchase intent is unknown.</p>
          <p><strong>Ask</strong> “Would a {product.toLowerCase()} be useful for your work, and what specifications would it need to meet?”</p>
          <SourceClaim claim={claim}/>
        </article>)}
      {brief && data.matches.length > 2 && <button className="button secondary" onClick={()=>select('opportunities')}>Review all {data.matches.length} matches</button>}
    </Panel>}
    {(brief || tab === 'signals') && <Panel title="Website business signals"
      note="The date shows when the page was collected. Confirm the event date and current status with the company.">
      {!data.signals.length && <p>No explicit project, tender, hiring or expansion announcement was captured. Capabilities are listed separately.</p>}
      {data.signals.slice(0, limit).map(claim=><article className="account-row" key={claim.id}>
        <span className="eyebrow">{claim.kind}</span><h3>{claim.value}</h3>
        <SourceClaim claim={claim}/>
      </article>)}
      {brief && data.signals.length > 2 && <button className="button secondary" onClick={()=>select('signals')}>Review all {data.signals.length} signals</button>}
    </Panel>}
  </div>
}

import { lazy, Suspense, useCallback, useState } from 'react'
import { Views } from '../../workspace/parts'
import type { BriefResponse } from '../../api/accountTypes'
import { getCompany } from '../../api/client'
import { useAccountIntelligence } from '../../hooks/useAccountIntelligence'
import { CompanyInformation } from '../profile/CompanyInformation'
import { Bars, Card } from '../../workspace/charts'
import './pictures.css'
import { CompanyLocations } from '../profile/CompanyLocations'
import { CompanyContacts } from '../profile/CompanyContacts'
import {
  Empty,
  EvidenceButtons,
  Resource,
} from './Shared'
import type { SectionProps } from './Shared'
import { timestamp } from '../../lib/accountFormat'
import { label } from '../../lib/format'
const AccountLocationMap = lazy(() => import('../geography/AccountLocationMap'))

export function BriefSection({
  companyId,
  brief,
  active,
}: SectionProps & { brief: BriefResponse }) {
  const [part, setPart] = useState('')
  const load = useCallback(
    (signal: AbortSignal) => getCompany(companyId, signal),
    [companyId],
  )
  const profile = useAccountIntelligence(`profile:${companyId}`, active, load)
  return (
    <div className="account-stack">
      <Views label="About this company" views={[['', 'Profile'], ['places', 'Locations'], ['people', 'Contacts']]} value={part} onChange={setPart} />
      {part === '' && <><CompanyInformation company={brief.company} />
      <div className="pic"><div className="pic-grid">
        <Card title="What kind of business">{brief.roles.length ? <Bars of={1} rows={brief.roles.map((r) => ({ name: label(r.role), value: r.confidence, text: `${Math.round(r.confidence * 100)}% sure`, tone: 'c1' }))} /> : <Empty name="role records" />}</Card>
        <Card title="What they can do">{brief.capabilities.length ? <Bars of={1} rows={brief.capabilities.map((c) => ({ name: c.name, value: c.confidence, text: `${Math.round(c.confidence * 100)}% sure`, tone: 'c2' }))} /> : <Empty name="capability records" />}</Card>
      </div></div>
      {(brief.roles.length > 0 || brief.capabilities.length > 0) && <details className="adv-more"><summary>Dates and evidence</summary>
        <table className="nx-ledger"><thead><tr><th>Role or capability</th><th>Last checked</th><th>Evidence</th></tr></thead><tbody>
        {[...brief.roles.map((r) => ({ id: `r${r.id}`, name: label(r.role), text: '', seen: r.last_verified, evidence: r.evidence_id })), ...brief.capabilities.map((c) => ({ id: `c${c.id}`, name: c.name, text: c.details, seen: c.last_verified, evidence: c.evidence_id }))].map((x) =>
          <tr key={x.id}><th scope="row">{x.name}{x.text && <p>{x.text}</p>}</th><td data-label="Last checked">{timestamp(x.seen)}</td><td data-label="Evidence"><EvidenceButtons ids={[x.evidence]} /></td></tr>)}</tbody></table>
      </details>}
      </>}
      {part === 'places' && <><CompanyLocations locations={brief.locations} />
      <Suspense fallback={<p className="muted">Loading geographic context…</p>}><AccountLocationMap companyId={companyId} asOf={brief.as_of} active={active} locations={brief.locations}/></Suspense></>}
      {part === 'people' && <Resource result={profile}>{(company) => <CompanyContacts contacts={company.contacts} />}</Resource>}
    </div>
  )
}

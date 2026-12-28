import { lazy, Suspense, useCallback, useState } from 'react'
import { Views } from '../../workspace/parts'
import type { BriefResponse } from '../../api/accountTypes'
import { getCompany } from '../../api/client'
import { useAccountIntelligence } from '../../hooks/useAccountIntelligence'
import { CompanyInformation } from '../profile/CompanyInformation'
import { CompanyIdentifiers } from '../profile/CompanyIdentifiers'
import { CompanyLocations } from '../profile/CompanyLocations'
import { CompanyContacts } from '../profile/CompanyContacts'
import {
  Panel,
  Empty,
  Facts,
  EvidenceButtons,
  Resource,
} from './Shared'
import type { SectionProps } from './Shared'
import { timestamp, weight } from '../../lib/accountFormat'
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
      <Resource result={profile}>{(company) => <CompanyIdentifiers identifiers={company.identifiers} />}</Resource>
      <div className="account-columns">
        <Panel
          title="Business roles"
          note="Recorded roles; missing records do not establish absence."
        >
          {brief.roles.length ? (
            brief.roles.map((role) => (
              <article className="account-row" key={role.id}>
                <strong>{label(role.role)}</strong>
                <Facts
                  entries={[
                    ['Confidence weight', weight(role.confidence)],
                    ['Last verified', timestamp(role.last_verified)],
                  ]}
                />
                <EvidenceButtons ids={[role.evidence_id]} />
              </article>
            ))
          ) : (
            <Empty name="role records" />
          )}
        </Panel>
        <Panel title="Technical capabilities">
          {brief.capabilities.length ? (
            brief.capabilities.map((cap) => (
              <article className="account-row" key={cap.id}>
                <h3>{cap.name}</h3>
                <p>{cap.details}</p>
                <Facts
                  entries={[
                    ['Kind', cap.kind],
                    ['State', cap.state],
                    ['Confidence weight', weight(cap.confidence)],
                    ['Last verified', timestamp(cap.last_verified)],
                  ]}
                />
                <EvidenceButtons ids={[cap.evidence_id]} />
              </article>
            ))
          ) : (
            <Empty name="capability records" />
          )}
        </Panel>
      </div>
      </>}
      {part === 'places' && <><CompanyLocations locations={brief.locations} />
      <Suspense fallback={<p className="muted">Loading geographic context…</p>}><AccountLocationMap companyId={companyId} asOf={brief.as_of} active={active} locations={brief.locations}/></Suspense></>}
      {part === 'people' && <Resource result={profile}>{(company) => <CompanyContacts contacts={company.contacts} />}</Resource>}
    </div>
  )
}

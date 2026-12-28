import { lazy, Suspense, useCallback } from 'react'
import { Link } from 'react-router-dom'
import { nextNeedHref } from '../../lib/nextNeedNavigation'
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
  StatusBadge,
  EvidenceButtons,
  Resource,
  Source,
} from './Shared'
import type { SectionProps } from './Shared'
import { timestamp, weight, money } from '../../lib/accountFormat'
import { label } from '../../lib/format'
const AccountLocationMap = lazy(() => import('../geography/AccountLocationMap'))

export function BriefSection({
  companyId,
  brief,
  active,
  navigate,
  website,
}: SectionProps & { website?: boolean; brief: BriefResponse; navigate: (tab: string) => void }) {
  const load = useCallback(
    (signal: AbortSignal) => getCompany(companyId, signal),
    [companyId],
  )
  const profile = useAccountIntelligence(`profile:${companyId}`, active, load)
  return (
    <div className="account-stack">
      <div className="brief-graph-entry">
        <div>
          <span className="eyebrow">Connections</span>
          <h2>See how the records connect.</h2>
          <p>
            A map of this company’s orders, visits, people and public records.
          </p>
        </div>
        <button className="button secondary" onClick={() => navigate('graph')}>
          Open the map ↗
        </button>
      </div>
      <div className="brief-graph-entry brief-trajectory-entry">
        <div><span className="eyebrow">History</span><h2>See the account over time.</h2><p>What happened, what is happening now and what may come next.</p></div>
        <button className="button secondary" onClick={() => navigate('trajectory')}>Open account history ↗</button>
      </div>
      <CompanyInformation company={brief.company} />
      <div className="brief-graph-entry"><div><span className="eyebrow">Next needs</span><h2>See what they may need next.</h2><p>Based on what they bought, looked at and announced.</p></div><Link className="button secondary" to={nextNeedHref(companyId, brief.as_of)}>Open next needs ↗</Link></div>
      <CompanyLocations locations={brief.locations} />
      <Suspense fallback={<p className="muted">Loading geographic context…</p>}><AccountLocationMap companyId={companyId} asOf={brief.as_of} active={active} locations={brief.locations}/></Suspense>
      <Resource result={profile}>
        {(company) => (
          <>
            <CompanyIdentifiers identifiers={company.identifiers} />
            <CompanyContacts contacts={company.contacts} />
          </>
        )}
      </Resource>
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
      {(!website || !!(brief.purchase_summary.order_count || brief.activity_summary.session_count)) && <Panel title="Purchases & observed engagement">
        <Facts
          entries={[
            [
              'Completed purchase value',
              website && !brief.purchase_summary.order_count ? 'Data unavailable' : money(
                brief.purchase_summary.completed_value_paise,
                brief.purchase_summary.currency,
              ),
            ],
            [
              'Most recent completed purchase',
              timestamp(brief.purchase_summary.most_recent_completed_purchase),
            ],
            [
              'Most recent activity',
              timestamp(brief.activity_summary.most_recent_event),
            ],
            ['Browsing sessions', website && !brief.activity_summary.session_count ? 'Data unavailable' : brief.activity_summary.session_count],
          ]}
        />
        <div className="account-actions">
          <button
            className="button secondary"
            onClick={() => navigate('purchases')}
          >
            Explore purchases
          </button>
          <button
            className="button secondary"
            onClick={() => navigate('activity')}
          >
            Explore activity
          </button>
        </div>
      </Panel>}
      {(!website || !!(brief.business_signals.total)) && <Panel
        title={`Business signals · ${brief.business_signals.total}`}
        note="Up to five previews; eligibility follows the backend freshness policy."
      >
        {brief.business_signals.items.length ? (
          brief.business_signals.items.map((signal) => (
            <article className="account-row" key={signal.id}>
              <h3>{signal.title}</h3>
              <div className="inline-badges">
                <StatusBadge value={signal.freshness.effective_status} />
                <StatusBadge
                  value={signal.freshness.eligible ? 'eligible' : 'ineligible'}
                />
                <StatusBadge value={signal.verification_status} />
              </div>
              <Source source={signal.source} />
              <EvidenceButtons ids={signal.evidence_ids} />
            </article>
          ))
        ) : (
          <Empty name="business signals" />
        )}
        <button
          className="button secondary"
          onClick={() => navigate('signals')}
        >
          View all business signals
        </button>
      </Panel>}
      {(!website || !!(brief.stored_opportunities.total)) && <Panel
        title={`Stored opportunities · ${brief.stored_opportunities.total}`}
        note="Ranking scores, not purchase probabilities. Legacy recommendations are supplier unattributed."
      >
        {brief.stored_opportunities.items.length ? (
          brief.stored_opportunities.items.map((item) => (
            <article className="account-row preview-opportunity" key={item.id}>
              <div>
                <h3>{item.product.name}</h3>
                <small>
                  {item.product.sku} · {item.product.category}
                </small>
              </div>
              <strong>{item.score} / 100</strong>
              <StatusBadge value={item.freshness_status} />
              <span>
                {item.is_current ? 'At stored cutoff' : 'Not current'}
              </span>
              <small>Evaluated {timestamp(item.as_of)}</small>
              <EvidenceButtons ids={item.evidence_ids} />
            </article>
          ))
        ) : (
          <Empty name="stored opportunities" />
        )}
        <button
          className="button secondary"
          onClick={() => navigate('opportunities')}
        >
          View all opportunities
        </button>
      </Panel>}
      <Panel
        title={`Evidence availability · ${brief.evidence_total}`}
        note="Account provenance, including explicitly cited peer evidence."
      >
        <EvidenceButtons ids={brief.evidence_ids} />
        <button
          className="button secondary"
          onClick={() => navigate('evidence')}
        >
          Explore all evidence
        </button>
      </Panel>
    </div>
  )
}

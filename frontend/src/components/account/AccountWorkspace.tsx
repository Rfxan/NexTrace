import { WebsiteInsights, type WebsiteData } from './WebsiteInsights'
import { apiRequest } from '../../api/client'
import { useAccountIntelligence } from '../../hooks/useAccountIntelligence'
import './account.css'
import '../../pages/advanced.css'
import { lazy, Suspense, useCallback, useRef, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { Building2, Clock3, RefreshCw } from 'lucide-react'
import type { BriefResponse } from '../../api/accountTypes'
import { nextNeedHref } from '../../lib/nextNeedNavigation'
import { initials, label } from '../../lib/format'
import { money, timestamp } from '../../lib/accountFormat'
import { StatusBadge } from './Shared'
import { EvidenceContext } from './evidenceContext'
import { ActivityPicture, EvidencePicture, IdentityPicture, OpportunitiesPicture, PictureFirst, PurchasesPicture, SignalsPicture } from './Pictures'
import { Meter } from '../../workspace/charts'
import { BriefSection } from './BriefSection'
import { PurchasesSection } from './PurchasesSection'
import { ActivitySection } from './ActivitySection'
import { SignalsSection } from './SignalsSection'
import { IdentitySection } from './IdentitySection'
import { OpportunitiesSection } from './OpportunitiesSection'
import { EvidenceSection } from './EvidenceSection'
import { EvidenceInspector } from './EvidenceInspector'
import { LoadingState } from '../Feedback'
import { TemporalReferenceControl } from '../trajectory/TemporalReferenceControl'
import { referenceParams } from '../../lib/trajectoryQuery'
import type { TrajectoryGraphReference } from '../../api/trajectoryTypes'
const GraphWorkspace = lazy(() => import('../graph/GraphWorkspace'))
const TrajectoryWorkspace = lazy(() => import('../trajectory/TrajectoryWorkspace'))

const sections = [
  'brief',
  'purchases',
  'activity',
  'signals',
  'identity',
  'opportunities',
  'evidence',
  'graph',
  'trajectory',
]
export function AccountWorkspace({
  companyId,
  brief,
}: {
  companyId: string
  brief: BriefResponse
}) {
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const requested = params.get('tab') || 'brief'
  const tab = sections.includes(requested) ? requested : 'brief'
  const [evidenceId, setEvidenceId] = useState<number | string | null>(null)
  const [graphVisited, setGraphVisited] = useState(() => tab === 'graph')
  const [trajectoryVisited, setTrajectoryVisited] = useState(() => tab === 'trajectory')
  const trajectoryCancellation = useRef<(() => void) | null>(null)
  const registerTrajectoryCancellation = useCallback((cancel: (() => void) | null) => {
    trajectoryCancellation.current = cancel
  }, [])
  const graphCancellation = useRef<(() => void) | null>(null)
  const registerGraphCancellation = useCallback((cancel: (() => void) | null) => {
    graphCancellation.current = cancel
  }, [])
  const mode = params.get('reference_mode')
  const referenceLabel =
    mode === 'configured'
      ? 'Sample data date'
      : mode === 'current'
        ? 'Showing data as of now'
        : 'Showing data as of a date you chose'
  const company = brief.company
  const loadWebsite = useCallback((signal: AbortSignal) =>
    apiRequest<{website: WebsiteData | null}>(`/companies/${companyId}/website-intelligence?as_of=${encodeURIComponent(brief.as_of)}`, signal),
    [companyId, brief.as_of])
  const website = useAccountIntelligence(`website:${companyId}:${brief.as_of}`, company.verification_status !== 'synthetic', loadWebsite)
  const web = website.data?.website
  const primary =
    brief.locations.find((place) => place.is_primary) || brief.locations[0]
  const select = (next: string) => {
    if (next !== 'graph') graphCancellation.current?.()
    if (next !== 'trajectory') trajectoryCancellation.current?.()
    if (next === 'graph') setGraphVisited(true)
    if (next === 'trajectory') setTrajectoryVisited(true)
    setParams(
      () => {
        const copy = new URLSearchParams(window.location.search)
        copy.set('tab', next)
        return copy
      },
      { state: location.state },
    )
  }
  const openGraph = (reference?: TrajectoryGraphReference) => {
    trajectoryCancellation.current?.()
    setGraphVisited(true)
    setParams(() => {
      const copy = new URLSearchParams(window.location.search)
      copy.set('tab', 'graph')
      copy.delete('g_inspect_node'); copy.delete('g_inspect_edge')
      if (reference?.node_id) copy.set('g_inspect_node', reference.node_id)
      if (reference?.edge_id) copy.set('g_inspect_edge', reference.edge_id)
      return copy
    }, { state: location.state })
  }
  const applyReference = (asOf: string) => {
    if (asOf !== brief.as_of) { graphCancellation.current?.(); trajectoryCancellation.current?.() }
    setParams(() => referenceParams(new URLSearchParams(window.location.search), asOf), { state: location.state })
  }
  const resetReference = () => {
    graphCancellation.current?.(); trajectoryCancellation.current?.()
    setParams(
      () => {
        const copy = new URLSearchParams(window.location.search)
        for (const name of [...copy.keys()])
          if (name !== 'tab') copy.delete(name)
        return copy
      },
      { state: location.state },
    )
  }
  const shared = { companyId, asOf: brief.as_of }
  return (
    <EvidenceContext value={setEvidenceId}>
      <div className="account-workspace">
        <section className="profile-header panel account-header">
          <span className="company-avatar large">
            {initials(company.legal_name)}
          </span>
          <div className="profile-heading">
            <div className="eyebrow">
              Company <span>/</span> ID {company.id}
            </div>
            <h1>{company.legal_name}</h1>
            <div className="profile-meta">
              <span>
                <Building2 size={14} />
                {company.industry || 'Industry not provided'}
              </span>
              <span>{company.company_size || 'Size not provided'}</span>
              {primary && (
                <span>
                  {[primary.city, primary.state].filter(Boolean).join(', ')}
                </span>
              )}
              <StatusBadge value={company.status} />
              <StatusBadge value={company.verification_status} />
            </div>
          </div>
          <div className="header-confidence">
            <span className="eyebrow">Match confidence</span>
            <strong>{Math.round(company.identity_confidence * 100)}%</strong>
            <span className="header-sure"><Meter value={company.identity_confidence} tone="accent" /></span>
            <small>sure this is one company</small>
          </div>
        </section>
        <div className="reference-control">
          <Clock3 size={16} />
          <div>
            <strong>{referenceLabel}</strong>
            <time dateTime={brief.as_of}>{timestamp(brief.as_of)}</time>
          </div>
          <TemporalReferenceControl companyId={companyId} asOf={brief.as_of} apply={applyReference} />
          <button className="button secondary" onClick={resetReference}>
            <RefreshCw size={14} />
            Back to today
          </button>
        </div>
        {website.error && <p role="alert">Website insights unavailable. <button onClick={website.retry}>Retry</button></p>}
        {web && (!brief.purchase_summary.order_count || !brief.activity_summary.session_count) &&
          <p className="website-missing">Data unavailable for {[
            !brief.purchase_summary.order_count && 'orders and purchase value',
            !brief.activity_summary.session_count && 'browsing activity',
          ].filter(Boolean).join(' and ')}. These records come from your commerce or analytics system.</p>}
        <nav
          className="account-tabs"
          aria-label="Account intelligence sections"
        >
          {sections.map((section) => (
            <button
              key={section}
              className={section === tab ? 'selected' : ''}
              aria-current={section === tab ? 'page' : undefined}
              onClick={() => select(section)}
            >
              {section === 'signals'
                ? 'Business Signals'
                : section === 'graph'
                  ? 'Knowledge Graph'
                  : section === 'trajectory'
                    ? 'Account history'
                  : label(section)}
            </button>
          ))}
        </nav>
        <div className="account-content">
          {web && ['brief','signals','opportunities'].includes(tab) && <WebsiteInsights data={web} tab={tab} select={select}/>}
          <div hidden={tab !== 'brief'}>
        <div className="account-metrics">
          {(web ? [
            ['Capabilities', web.capabilities, 'Distinct website claims'],
            ['Sources', web.sources, 'Website domains'],
            ['Evidence', web.evidence, 'Recorded website facts'],
            ['Business signals', web.signals.length, 'Website announcements'],
            ['Product matches', web.matches.length, web.sample ? 'Example catalogue' : 'Supplier catalogue'],
          ] : [
            [
              'Bought in total',
              money(
                brief.purchase_summary.completed_value_paise,
                brief.purchase_summary.currency,
              ),
              'Paid and fulfilled orders',
            ],
            [
              'Completed orders',
              brief.purchase_summary.completed_order_count.toLocaleString(),
              `${brief.purchase_summary.order_count} stored orders`,
            ],
            [
              'Website visits',
              brief.activity_summary.event_count.toLocaleString(),
              `${brief.activity_summary.session_count} browsing sessions`,
            ],
            [
              'Business signals',
              brief.business_signals.total.toLocaleString(),
              'Stored observations',
            ],
            [
              'Suggestions',
              brief.stored_opportunities.total.toLocaleString(),
              'Includes historical evaluations',
            ],
          ]).map(([name, value, note]) => (
            <div className="account-metric" key={name}>
              <span>{name}</span>
              <strong>{value}</strong>
              <small>{note}</small>
            </div>
          ))}
        </div>
            <BriefSection
              {...shared}
              brief={brief}
              active={tab === 'brief'}
            />
        <details className="temporal-note">
          <summary>What this date means</summary>
          <p>
            {brief.identity_semantics} {brief.temporal_semantics} Reset obtains
            the backend’s configured reference or current UTC. An explicit
            reference can be shared using the timezone-aware as_of URL
            parameter.
          </p>
        </details>
          </div>
          <div hidden={tab !== 'purchases'}>
            {web && !brief.purchase_summary.order_count ? <p>Data unavailable. No purchase records have been imported for this account.</p> : <PictureFirst picture={(on) => <PurchasesPicture {...shared} active={on && tab === 'purchases'} />} records={(on) => <PurchasesSection {...shared} active={on && tab === 'purchases'} />} />}
          </div>
          <div hidden={tab !== 'activity'}>
            {web && !brief.activity_summary.session_count ? <p>Data unavailable. No activity records have been imported for this account.</p> : <PictureFirst picture={(on) => <ActivityPicture {...shared} active={on && tab === 'activity'} />} records={(on) => <ActivitySection {...shared} active={on && tab === 'activity'} />} />}
          </div>
          <div hidden={tab !== 'signals'}>
            {web && !brief.business_signals.total ? null : <PictureFirst picture={(on) => <SignalsPicture {...shared} active={on && tab === 'signals'} />} records={(on) => <SignalsSection {...shared} active={on && tab === 'signals'} />} />}
          </div>
          <div hidden={tab !== 'identity'}>
            <PictureFirst picture={(on) => <IdentityPicture {...shared} active={on && tab === 'identity'} />} records={(on) => <IdentitySection {...shared} active={on && tab === 'identity'} />} />
          </div>
          <div hidden={tab !== 'opportunities'}>
            <p className="adv-count">These are saved suggestions. <Link className="ws-plain" to={nextNeedHref(companyId, brief.as_of)}>Open next needs</Link></p>
            {web && !brief.stored_opportunities.total ? null : <PictureFirst picture={(on) => <OpportunitiesPicture {...shared} active={on && tab === 'opportunities'} />} records={(on) => <OpportunitiesSection {...shared} active={on && tab === 'opportunities'} />} />}
          </div>
          <div hidden={tab !== 'evidence'}>
            <PictureFirst picture={(on) => <EvidencePicture {...shared} active={on && tab === 'evidence'} />} records={(on) => <EvidenceSection {...shared} active={on && tab === 'evidence'} />} />
          </div>
          {(graphVisited || tab === 'graph') && (
            <div hidden={tab !== 'graph'}>
              <Suspense
                fallback={
                  <LoadingState message="Opening the account constellation…" />
                }
              >
                <GraphWorkspace
                  {...shared}
                  active={tab === 'graph'}
                  navigate={select}
                  registerCancellation={registerGraphCancellation}
                />
              </Suspense>
            </div>
          )}
          {(trajectoryVisited || tab === 'trajectory') && (
            <div hidden={tab !== 'trajectory'}>
              <Suspense fallback={<LoadingState message="Opening trajectory intelligence…" />}>
                <TrajectoryWorkspace {...shared}
                  website={!brief.purchase_summary.order_count && !brief.activity_summary.session_count &&
                    !brief.business_signals.total && !brief.stored_opportunities.total ? web : undefined} active={tab === 'trajectory'} navigate={select} openGraph={openGraph} registerCancellation={registerTrajectoryCancellation} />
              </Suspense>
            </div>
          )}
        </div>
        {evidenceId !== null && (
          <EvidenceInspector
            {...shared}
            evidenceId={evidenceId}
            onClose={() => setEvidenceId(null)}
          />
        )}
      </div>
    </EvidenceContext>
  )
}

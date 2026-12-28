import { StoryPicture } from '../account/Pictures'
import './trajectory.css'
import '../geography/geography.css'
import { lazy, Suspense, useCallback, useLayoutEffect, useRef, useState } from 'react'
import { ArrowUpRight, Clock3, History, Layers3, Orbit, Radio, RefreshCw, Sparkles } from 'lucide-react'
import { getTrajectoryMetadata, getTrajectoryOverview } from '../../api/trajectoryIntelligence'
import { useTrajectoryIntelligence } from '../../hooks/useTrajectoryIntelligence'
import type { CancelRegistration } from '../../hooks/useTrajectoryIntelligence'
import { useTrajectoryQuery } from '../../hooks/useTrajectoryQuery'
import { trajectoryView } from '../../lib/trajectoryQuery'
import type { TrajectoryView } from '../../lib/trajectoryQuery'
import { timestamp } from '../../lib/accountFormat'
import { Resource } from '../account/Shared'
import { WebsiteInsights, type WebsiteData } from '../account/WebsiteInsights'
import { WebsiteOverview } from './WebsiteOverview'
import { TrajectoryOverview } from './TrajectoryOverview'
import { TimelineSection } from './TimelineSection'
import { SignalLifecycleSection } from './SignalLifecycleSection'
import { OpportunityEvolutionSection } from './OpportunityEvolutionSection'
import type { OpenConstellation } from './TrajectoryShared'
const AccountGeographicView=lazy(()=>import('../geography/AccountGeographicView'))

function ObservationWindow({ value, change }: { value: string; change: (days: string) => void }) {
  const [days, setDays] = useState(value)
  return <div className="trajectory-window"><span>Recent period</span><div>{[7, 30, 90].map((preset) => <button key={preset} className={Number(value) === preset ? 'selected' : ''} onClick={() => change(String(preset))}>{preset} days</button>)}</div><form onSubmit={(event) => { event.preventDefault(); change(days) }}><label>Custom days<input aria-label="Recent observation days" type="number" min="1" max="365" required value={days} onChange={(event) => setDays(event.target.value)} /></label><button type="submit">Apply window</button></form></div>
}
export default function TrajectoryWorkspace({ website, companyId, asOf, active, navigate, openGraph, registerCancellation }: { website?: WebsiteData | null; companyId: string; asOf: string; active: boolean; navigate: (section: string) => void; openGraph: OpenConstellation; registerCancellation: (cancel: (() => void) | null) => void }) {
  const { params, change } = useTrajectoryQuery()
  const [geographic,setGeographic]=useState(false)
  const [geographicVisited,setGeographicVisited]=useState(false)
  const view = trajectoryView(params.get('t_view'))
  const recentDays = Number(params.get('t_days') || 30)
  const cancellations = useRef(new Set<() => void>())
  const register: CancelRegistration = useCallback((cancel) => { cancellations.current.add(cancel); return () => { cancellations.current.delete(cancel) } }, [])
  const cancelAll = useCallback(() => { for (const cancel of cancellations.current) cancel() }, [])
  useLayoutEffect(() => { registerCancellation(cancelAll); return () => registerCancellation(null) }, [registerCancellation, cancelAll])
  const loadOverview = useCallback((signal: AbortSignal) => getTrajectoryOverview(companyId, asOf, { recent_days: recentDays }, signal), [companyId, asOf, recentDays])
  const overview = useTrajectoryIntelligence(`trajectory-overview:${companyId}:${asOf}:${recentDays}`, active, loadOverview, register)
  const loadMetadata = useCallback((signal: AbortSignal) => getTrajectoryMetadata(companyId, asOf, signal), [companyId, asOf])
  const metadata = useTrajectoryIntelligence(`trajectory-metadata:${companyId}:${asOf}`, active, loadMetadata, register)
  const select = (next: TrajectoryView) => change({ t_view: next })
  const views = [
    { key: 'overview', label: 'Overview', note: 'One account, three perspectives', icon: Layers3 },
    { key: 'past', label: 'Past', note: 'Recorded history', icon: History },
    { key: 'present', label: 'Present', note: 'Context at the reference', icon: Radio },
    { key: 'future', label: 'Future', note: website ? 'Potential product matches' : 'Stored prospective inferences', icon: Sparkles },
  ] satisfies Array<{ key: TrajectoryView; label: string; note: string; icon: typeof History }>
  return <div className={`trajectory-workspace perspective-${view}`}>
    <header className="trajectory-hero"><div><span className="trajectory-eyebrow"><Clock3 size={13} /> Advanced tools</span><h2>Account history</h2><p>What happened, what is happening now,<br />and what may come next.</p></div><div className="trajectory-hero-reference"><span>As of (UTC)</span><time dateTime={asOf}>{timestamp(asOf)}</time><button className="button secondary" onClick={() => openGraph()}><Orbit size={14} /> Open connections <ArrowUpRight size={13} /></button></div></header>
    <div className="geographic-switch" role="group" aria-label="Trajectory view"><button aria-pressed={!geographic} onClick={()=>setGeographic(false)}>Timeline View</button><button aria-pressed={geographic} onClick={()=>{setGeographicVisited(true);setGeographic(true)}}>Geographic View</button></div>
    {geographicVisited&&<div hidden={!geographic}><Suspense fallback={<p>Opening trajectory geography…</p>}><AccountGeographicView companyId={companyId} asOf={asOf} active={active&&geographic} scope="trajectory" navigate={navigate} register={register}/></Suspense></div>}
    <div hidden={geographic}>
    <nav className="trajectory-perspectives" aria-label="Trajectory perspectives">{views.map(({ key, label, note, icon: Icon }) => <button key={key} aria-current={view === key ? 'page' : undefined} className={view === key ? `selected ${key}` : key} onClick={() => select(key)}><Icon size={16} /><span><strong>{label}</strong><small>{note}</small></span></button>)}</nav>
    {!website && (view === 'overview' || view === 'present') && <ObservationWindow key={recentDays} value={String(recentDays)} change={(value) => change({ t_days: value })} />}
    {website ? <>
      {view === 'overview' && <Resource result={overview}>{data =>
        <WebsiteOverview website={website} timelineCount={data.past.timeline_item_count} select={select} />
      }</Resource>}
      {view === 'past' && <div className="trajectory-perspective-context">
        <strong>{website.evidence} website observations</strong>
        <span>Order history and browsing data are unavailable. Collection dates show when claims were observed.</span>
        <button className="button secondary" onClick={() => navigate('evidence')}>Review evidence</button>
      </div>}
      {view === 'present' && <>
        <div className="trajectory-perspective-context">
          <strong>{website.capabilities} reported capabilities</strong>
          <button className="button secondary" onClick={() => openGraph()}>Inspect capability graph</button>
        </div>
        <WebsiteInsights data={website} tab="signals" select={navigate}/>
      </>}
      {view === 'future' && <WebsiteInsights data={website} tab="opportunities" select={navigate}/>}
    </> : <Resource result={overview}>{(data) => view === 'overview' ? <><StoryPicture companyId={companyId} asOf={asOf} active={active} /><TrajectoryOverview data={data} select={select} navigate={navigate} /></> : <div className="trajectory-perspective-context">
      {view === 'past' ? <><strong>{data.past.timeline_item_count} recorded timeline items</strong><span>{data.past.purchases.completed_order_count} completed orders · {data.past.activity.event_count} activity events</span></> : view === 'present' ? <><strong>{data.present.recent_activity.summary.event_count} recent observed events · {data.present.signal_count} signals</strong><span>Inclusive window: {timestamp(data.present.recent_activity.window_from)} — {timestamp(data.present.recent_activity.window_to)}</span><small>{data.present.eligible_signal_count} eligible signals · {data.present.active_requirement_version_count} active requirement versions. Engagement is not verified demand.</small></> : <><strong>{data.future.stored_product_opportunity_count} product headers · {data.future.stored_revision_count} retained revisions · {data.future.stored_suggested_customer_count} customer suggestions</strong><span>{data.future.interpretation}</span></>}
    </div>}</Resource>}
    <Resource result={metadata}>{(data) => <>
      <div hidden={view !== 'past'}><TimelineSection companyId={companyId} asOf={asOf} active={active && view === 'past'} metadata={data} register={register} openGraph={openGraph} navigate={navigate} /></div>
      {!website && <div hidden={view !== 'present'}><SignalLifecycleSection companyId={companyId} asOf={asOf} active={active && view === 'present'} metadata={data} register={register} openGraph={openGraph} /></div>}
      {!website && <div hidden={view !== 'future'}><OpportunityEvolutionSection companyId={companyId} asOf={asOf} active={active && view === 'future'} metadata={data} register={register} openGraph={openGraph} /></div>}
      <details className="trajectory-semantics"><summary>How to read this</summary><ul>{data.limitations.map((note) => <li key={note}>{note}</li>)}</ul><p>{data.graph_note}</p><p>{data.evidence_note}</p><p>{data.comparison_note}</p><p>Supported UTC inputs: {timestamp(data.limits.minimum_query_time ?? null)} — {timestamp(data.limits.maximum_query_time ?? null)}. Maximum page size {data.limits.maximum_page_size ?? 'unavailable'}. Primary records start at {timestamp(data.coverage.timeline_primary_time_range.minimum)}; this does not imply continuous coverage.</p><button className="button secondary" onClick={metadata.retry}><RefreshCw size={13} /> Refresh trajectory metadata</button></details>
    </>}</Resource>
    {!website && <div className="trajectory-bottom-note"><p>Company details are always the latest we have. Rankings are not forecasts.</p><button className="trajectory-text-button" onClick={overview.retry}>Refresh</button></div>}
    </div>
  </div>
}

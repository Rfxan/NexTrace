import { recordTitle } from './recordTitle'
import { useCallback, useEffect, useRef, useState } from 'react'
import { X, Plus, LocateFixed } from 'lucide-react'
import { getGraphNode, getGraphEdge } from '../../api/knowledgeGraph'
import type {
  NodeResponse,
  EdgeResponse,
  GraphMetadata,
} from '../../api/graphTypes'
import { useAccountIntelligence } from '../../hooks/useAccountIntelligence'
import {
  EvidenceButtons,
  Facts,
  Resource,
  Source,
  StatusBadge,
} from '../account/Shared'
import { edgeCaution, NATURE_VISUALS } from '../../lib/graphMapping'
import { timestamp, weight } from '../../lib/accountFormat'
import { NodeDetails } from './NodeDetails'
import type { GraphSelection } from './ConstellationCanvas'
import type { GraphView } from '../../lib/graphMerge'

export function GraphInspector({
  companyId,
  asOf,
  selection,
  view,
  metadata,
  onClose,
  expand,
  locate,
  navigate,
  canExpand,
  simple=false,
  canLocate = true,
}: {
  companyId: string
  asOf: string
  selection: NonNullable<GraphSelection>
  view: GraphView
  metadata: GraphMetadata
  onClose: () => void
  expand: (id: string) => void
  locate: (id: string) => void
  navigate: (section: string) => void
  canExpand: boolean
  simple?:boolean
  canLocate?: boolean
}) {
  const [mobile, setMobile] = useState(
    () => window.matchMedia('(max-width: 760px)').matches,
  )
  const modal = useRef<HTMLDialogElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const load = useCallback(
    (signal: AbortSignal): Promise<NodeResponse | EdgeResponse> =>
      selection.kind === 'node'
        ? getGraphNode(companyId, selection.id, asOf, signal)
        : getGraphEdge(companyId, selection.id, asOf, signal),
    [companyId, asOf, selection.kind, selection.id],
  )
  const result = useAccountIntelligence(
    `${companyId}:${asOf}:${selection.kind}:${selection.id}`,
    true,
    load,
  )
  useEffect(() => {
    const media = window.matchMedia('(max-width: 760px)')
    const change = () => setMobile(media.matches)
    media.addEventListener('change', change)
    return () => media.removeEventListener('change', change)
  }, [])
  useEffect(() => {
    const previous =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null
    const overflow = document.body.style.overflow
    if (mobile) modal.current?.showModal()
    if (mobile) document.body.style.overflow = 'hidden'
    const element = modal.current
    closeButton.current?.focus()
    return () => {
      element?.close()
      if (mobile) document.body.style.overflow = overflow
      if (previous?.isConnected) previous.focus()
    }
  }, [mobile])
  const links=selection.kind==='node'&&selection.id!==view.root_node_id
    ?view.edges.filter(e=>e.source===selection.id||e.target===selection.id)
      .sort((a,b)=>Number(b.source===view.root_node_id||b.target===view.root_node_id)-Number(a.source===view.root_node_id||a.target===view.root_node_id))
    :[]
  const grouped = new Map<string, { edge: typeof links[number]; count: number }>()
  for (const edge of links) {
    const key = JSON.stringify([edge.source, edge.target, edge.relationship_type, edge.relationship_nature, edgeCaution(edge)])
    const previous = grouped.get(key)
    if (previous) previous.count++
    else grouped.set(key, { edge, count: 1 })
  }
  const connections = [...grouped.values()]
  const content = (
    <>
      <div className="graph-panel-heading">
        <div>
          <span className="graph-eyebrow">
            {selection.kind === 'node'
              ? simple?'ACCOUNT INSIGHTS':'ENTITY INSPECTOR'
              : 'RELATIONSHIP INSPECTOR'}
          </span>
          <h3>
            {selection.kind === 'node'
              ? simple?'Record details':'Node details'
              : 'Relationship details'}
          </h3>
        </div>
        <button
          ref={closeButton}
          className="graph-icon-button"
          aria-label="Close graph inspector"
          onClick={onClose}
        >
          <X size={18} />
        </button>
      </div>
      {!simple && <p className="graph-small break-anywhere">{selection.id}</p>}
      <Resource result={result}>
        {(data) =>
          'node' in data ? (
            <>
              <h4 className="graph-inspector-title">{recordTitle(data.node)}</h4>
              <p className="graph-small">
                {metadata.node_types.find(
                  (type) => type.entity_kind === data.node.entity_kind,
                )?.label ?? data.node.entity_kind}{' '}
                {!simple && ' · Entity '+data.node.entity_id}
              </p>
              {!!links.length&&<section className="co-why"><strong>Why it’s connected</strong>
                {connections.slice(0,3).map(({edge,count})=>{
                  const from=view.nodes.find(n=>n.id===edge.source)
                  const to=view.nodes.find(n=>n.id===edge.target)
                  const relation=metadata.relationship_types.find(t=>t.relationship_type===edge.relationship_type)
                  return <span key={edge.id} className="nx-relation">{from&&recordTitle(from)}
                    <em>{relation?.label??edge.relationship_type.replaceAll('_',' ')}</em>{to&&recordTitle(to)}
                    <br/><b>{NATURE_VISUALS[edge.relationship_nature].label}</b>{count>1 && ' · '+count+' links'}{edgeCaution(edge)?' · Check evidence':''}</span>
                })}
                {connections.length>3&&<small>Showing 3 of {connections.length} relationships</small>}
              </section>}
              <div className="inline-badges">
                <StatusBadge value={data.node.verification_status} />
                {data.node.status && <StatusBadge value={data.node.status} />}
              </div>
              {data.node.description && !['orders','sessions','contacts'].includes(data.node.entity_kind) && <p>{data.node.description}</p>}
              {!simple&&<Facts
                entries={[
                  ['Exact graph ID', data.node.id],
                  ['Entity kind', data.node.entity_kind],
                  ['Confidence weight', weight(data.node.confidence)],
                ]}
              />}
              <NodeDetails
                details={data.details}
                synthetic={
                  data.node.verification_status === 'synthetic' ||
                  data.source?.kind === 'synthetic'
                }
              />
              {data.source && <Source source={data.source} />}
              <EvidenceButtons ids={data.node.evidence_ids} />
              {data.node.unavailable_evidence_count > 0 && (
                <p className="graph-notice">
                  {data.node.unavailable_evidence_count} unavailable evidence
                  reference(s). {data.node.evidence_note}
                </p>
              )}
              <div className="graph-inspector-actions">
                {!simple&&<button
                  className="button secondary"
                  onClick={() => locate(data.node.id)}
                  disabled={!canLocate}
                  title={canLocate ? 'Locate in the loaded graph' : 'This record is outside the loaded neighbourhood'}
                >
                  <LocateFixed size={14} />
                  Locate star
                </button>}
                {canExpand && (
                  <button
                    className="button secondary"
                    onClick={() => expand(data.node.id)}
                  >
                    <Plus size={14} />
                    {simple?'Load related records':'Expand node'}
                  </button>
                )}
                {data.node.workspace_section &&
                  [
                    'brief',
                    'purchases',
                    'activity',
                    'signals',
                    'identity',
                    'opportunities',
                    'evidence',
                  ].includes(data.node.workspace_section) && (
                    <button
                      className="button secondary"
                      onClick={() =>
                        navigate(data.node.workspace_section || 'brief')
                      }
                    >
                      {simple?'Open account':'Open focal account'} {data.node.workspace_section}
                    </button>
                  )}
              </div>
            </>
          ) : (
            <EdgeDetails data={data} view={view} metadata={metadata} />
          )
        }
      </Resource>
    </>
  )
  return mobile ? (
    <dialog
      className="graph-inspector graph-inspector-mobile"
      ref={modal}
      aria-label="Graph inspector"
      onKeyDown={(event) => {
        if (event.key !== 'Tab') return
        const controls = [
          ...event.currentTarget.querySelectorAll<HTMLElement>(
            'button:not([disabled]), a[href], input, select, textarea, [tabindex="0"]',
          ),
        ].filter((element) => element.getClientRects().length)
        const first = controls[0],
          last = controls[controls.length - 1]
        if (
          event.shiftKey &&
          (document.activeElement === first ||
            document.activeElement === event.currentTarget)
        ) {
          event.preventDefault()
          last?.focus()
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault()
          first?.focus()
        }
      }}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
    >
      {content}
    </dialog>
  ) : (
    <aside
      className="graph-inspector"
      aria-label="Graph inspector"
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose()
      }}
    >
      {content}
    </aside>
  )
}

function EdgeDetails({
  data,
  view,
  metadata,
}: {
  data: EdgeResponse
  view: GraphView
  metadata: GraphMetadata
}) {
  const edge = data.edge
  const meaning = metadata.relationship_types.find(
    (type) => type.relationship_type === edge.relationship_type,
  )
  const label = (id: string) =>
    view.nodes.find((node) => node.id === id)?.label ?? id
  return (
    <>
      <h4 className="graph-inspector-title">
        {meaning?.label ?? edge.relationship_type}
      </h4>
      <p className="graph-edge-direction">
        {label(edge.source)} <span>→</span> {label(edge.target)}
      </p>
      <p className="graph-small">
        {meaning?.interpretation ?? 'Interpretation unavailable.'}
      </p>
      <div className="inline-badges">
        <StatusBadge value={edge.relationship_nature} />
        <StatusBadge value={edge.confidence_status} />
        <StatusBadge value={edge.freshness_status} />
      </div>
      <Facts
        entries={[
          ['Relationship type', edge.relationship_type],
          ['Source ID', edge.source],
          ['Target ID', edge.target],
          ['Directed', edge.directed ? 'Yes' : 'Not provided'],
          ['Original stored kind', edge.relationship_kind],
          ['Origin', edge.origin],
          ['Confidence weight', weight(edge.confidence)],
          ['Confidence state', edge.confidence_status],
          ['Stored lifecycle', edge.status],
          ['Temporal state', edge.temporal_state],
          ['First seen', timestamp(edge.first_seen)],
          ['Last seen', timestamp(edge.last_seen)],
          ['Valid to', timestamp(edge.valid_to)],
          ['Effective freshness', edge.freshness_status],
          [
            'Eligibility',
            edge.eligible === null
              ? 'Not defined'
              : edge.eligible
                ? 'Eligible'
                : 'Ineligible',
          ],
          [
            'Requirement version',
            edge.requirement_version_active === null
              ? 'Not defined'
              : edge.requirement_version_active
                ? 'Active'
                : 'Closed',
          ],
        ]}
      />
      {edge.freshness && (
        <Facts
          entries={[
            [
              'Signal effective weight',
              weight(edge.freshness.effective_weight),
            ],
            ['Signal age', `${edge.freshness.age_days} days`],
            ['Source state', edge.freshness.source_status],
            [
              'Since confirmation',
              `${edge.freshness.days_since_confirmation} days`,
            ],
          ]}
        />
      )}
      <h4>Stored explanation</h4>
      <p>{edge.explanation ?? 'Explanation unavailable.'}</p>
      {edge.evidence_source && <Source source={edge.evidence_source} />}
      <EvidenceButtons ids={edge.evidence_ids} />
      {edge.unavailable_evidence_count > 0 && (
        <p className="graph-notice">
          {edge.unavailable_evidence_count} unavailable evidence reference(s).{' '}
          {edge.evidence_note}
        </p>
      )}
      {edge.origin === 'foreign_key_projection' && (
        <p className="graph-small">
          {edge.evidence_note} Confidence and eligibility are not defined for
          this structural connection.
        </p>
      )}
      {edge.recommendation && (
        <>
          <h4>Stored recommendation</h4>
          <Facts
            entries={[
              ['Recommendation ID', edge.recommendation.id],
              ['Evaluation ID', edge.recommendation.evaluation_id],
              ['Ranking score', `${edge.recommendation.score} / 100`],
              ['Stored rank', edge.recommendation.rank],
              ['Data up to', timestamp(edge.recommendation.as_of)],
              ['Recorded', timestamp(edge.recommendation.recorded_at)],
            ]}
          />
          <p className="graph-notice">
            Stored ranking, not a purchase probability.{' '}
            {edge.recommendation.supplier_scope ===
              'legacy_single_supplier_unattributed' &&
              'Legacy recommendation — supplier unattributed.'}
          </p>
        </>
      )}
      <p className="graph-small">
        Relationship nature, confidence, lifecycle and freshness are
        independent. Weights are not calibrated probabilities.
      </p>
    </>
  )
}

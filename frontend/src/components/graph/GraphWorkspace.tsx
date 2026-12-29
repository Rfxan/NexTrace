import { recordTitle } from './recordTitle'
import { Compass, Network, ScanSearch, ChevronDown } from 'lucide-react'
import './constellation.css'
import { ConnectionOverview } from './ConnectionOverview'
import '../geography/geography.css'
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import {
  Layers,
  SlidersHorizontal,
  Maximize2,
  Minimize2,
  ZoomIn,
  ZoomOut,
  Scan,
  RefreshCw,
  Search,
  List,
  X,
  RotateCcw,
  Play,
  Pause,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react'
import type { ReactFlowInstance, Viewport } from '@xyflow/react'
import { getGraphMetadata } from '../../api/knowledgeGraph'
import { useAccountIntelligence } from '../../hooks/useAccountIntelligence'
import { useKnowledgeGraph } from '../../hooks/useKnowledgeGraph'
import { readGraphQuery, filterCount } from '../../lib/graphQuery'
import { graphLimits } from '../../lib/graphMapping'
import { timestamp } from '../../lib/accountFormat'
import { LoadingState, ErrorState } from '../Feedback'
import { GraphLegend } from './GraphLegend'
import { ConstellationCanvas } from './ConstellationCanvas'
import type { GraphSelection } from './ConstellationCanvas'
import type { StarFlowNode, RelationshipFlowEdge } from './flowTypes'
import { GraphInspector } from './GraphInspector'
import { GraphEntityList } from './GraphEntityList'
import type { SectionProps } from '../account/Shared'
const AccountGeographicView=lazy(()=>import('../geography/AccountGeographicView'))

export default function GraphWorkspace({
  companyId,
  asOf,
  active,
  navigate,
  registerCancellation,
}: SectionProps & {
  navigate: (section: string) => void
  registerCancellation?: (cancel: (() => void) | null) => void
}) {
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const queryText = params.toString()
  const query = useMemo(
    () => readGraphQuery(new URLSearchParams(queryText)),
    [queryText],
  )
  const graph = useKnowledgeGraph(companyId, asOf, query, active)
  const cancelGraph=graph.cancelPending
  const [geographic,setGeographic]=useState(false)
  const [geographicVisited,setGeographicVisited]=useState(false)
  const geoCancellation=useRef<(()=>void)|null>(null)
  const registerGeoCancellation=useCallback((cancel:(()=>void)|null)=>{geoCancellation.current=cancel},[])
  const cancelPending=useCallback(()=>{cancelGraph();geoCancellation.current?.()},[cancelGraph])
  useLayoutEffect(() => {
    registerCancellation?.(cancelPending)
    return () => registerCancellation?.(null)
  }, [registerCancellation, cancelPending])
  const [detailed,setDetailed]=useState(false)
  const [legendOpen, setLegendOpen] = useState(() =>
    typeof window === 'undefined' ? true : window.innerWidth >= 1024,
  )
  const [selection, setSelection] = useState<{
    key: string
    value: GraphSelection
  }>({ key: '', value: null })
  const nodeHint = params.get('g_inspect_node'), edgeHint = params.get('g_inspect_edge')
  const linkedSelection: GraphSelection = nodeHint && /^entity:[1-9]\d{0,18}$/.test(nodeHint)
    ? { kind: 'node', id: nodeHint }
    : edgeHint && /^(edge|opportunity|activity_product):[1-9]\d{0,18}$/.test(edgeHint)
      ? { kind: 'edge', id: edgeHint } : null
  const overview=!detailed&&!linkedSelection&&!geographic
  const [overviewFilters,setOverviewFilters]=useState(false)
  const showFilters=overview?overviewFilters:legendOpen
  const toggleFilters=overview?setOverviewFilters:setLegendOpen
  const selectionKey = `${graph.key}:${nodeHint ?? ''}:${edgeHint ?? ''}`
  const selected = selection.key === selectionKey ? selection.value : linkedSelection
  const select = useCallback(
    (value: GraphSelection) => setSelection({ key: selectionKey, value }),
    [selectionKey],
  )
  const { expand } = graph
  const expandNode = useCallback(
    (id: string) => {
      select({ kind: 'node', id })
      expand(id)
    },
    [select, expand],
  )
  const [search, setSearch] = useState('')
  const [recordsOpen, setRecordsOpen] = useState(false)
  const [labels, setLabels] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [layoutVersion, setLayoutVersion] = useState(0)
  const [flow, setFlow] = useState<ReactFlowInstance<
    StarFlowNode,
    RelationshipFlowEdge
  > | null>(null)
  const [viewport, setViewport] = useState<{ key: string; value: Viewport }>()
  const [metadataRequested, setMetadataRequested] = useState(false)
  const loadMetadata = useCallback(
    (signal: AbortSignal) => getGraphMetadata(companyId, asOf, signal),
    [companyId, asOf],
  )
  const metadataResult = useAccountIntelligence(
    `graph-metadata:${companyId}:${asOf}`,
    active && metadataRequested,
    loadMetadata,
  )
  const metadata = metadataResult.data?.metadata ?? graph.metadata
  // Keep the filters on screen, as they were, while a changed filter reloads the map.
  const [lastMetadata, setLastMetadata] = useState(metadata)
  if (metadata && metadata !== lastMetadata) setLastMetadata(metadata)
  const shownMetadata = metadata ?? lastMetadata
  const limits = graphLimits(metadata)
  const container = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (active && (nodeHint || edgeHint)) container.current?.scrollIntoView({ block: 'start' })
  }, [active, nodeHint, edgeHint])
  useEffect(() => {
    if (!expanded || !active) return
    const previousOverflow = document.body.style.overflow
    const previousFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null
    document.body.style.overflow = 'hidden'
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.querySelector('dialog[open]'))
        setExpanded(false)
    }
    window.addEventListener('keydown', escape)
    container.current?.focus()
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', escape)
      if (previousFocus?.isConnected) previousFocus.focus()
    }
  }, [expanded, active])
  const change = (parameter: string, values: string[]) =>
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous)
        next.delete(parameter)
        values.forEach((value) => next.append(parameter, value))
        return next
      },
      { state: location.state },
    )
  const resetFilters = () =>
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous)
        for (const key of [...next.keys()])
          if (key.startsWith('g_')) next.delete(key)
        return next
      },
      { state: location.state },
    )
  const refreshMetadata = () =>
    metadataRequested ? metadataResult.retry() : setMetadataRequested(true)
  const locate = useCallback(
    (id: string) => {
      if(overview){setOverviewFilters(false);setSearch('');return}
      const point = flow?.getNode(id)?.position ?? graph.positions[id]
      if (point) void flow?.setCenter(point.x, point.y, { zoom: 1, duration: 0 })
    },
    [flow, graph.positions,overview],
  )
  const orderedNodes = useMemo(() => {
    const nodes = graph.view?.nodes ?? []
    const rootId = graph.view?.root_node_id
    return [...nodes].sort((a, b) =>
      a.id === rootId ? -1 : b.id === rootId ? 1 : a.entity_kind.localeCompare(b.entity_kind) || a.id.localeCompare(b.id),
    )
  }, [graph.view])
  const [playing, setPlaying] = useState(false)
  const [stepSpeed, setStepSpeed] = useState(1200)
  const activeStepIndex = useMemo(() => {
    if (!orderedNodes.length) return 0
    if (selected?.kind === 'node') {
      const idx = orderedNodes.findIndex((n) => n.id === selected.id)
      if (idx >= 0) return idx
    }
    return 0
  }, [orderedNodes, selected])
  const goToStep = useCallback(
    (index: number) => {
      if (!orderedNodes.length) return
      const safe = ((index % orderedNodes.length) + orderedNodes.length) % orderedNodes.length
      const target = orderedNodes[safe]
      if (!target) return
      select({ kind: 'node', id: target.id })
    },
    [orderedNodes, select],
  )
  useEffect(() => {
    if (!playing || !active || orderedNodes.length <= 1) return
    const timer = window.setInterval(() => {
      goToStep(activeStepIndex + 1)
    }, stepSpeed)
    return () => window.clearInterval(timer)
  }, [playing, active, orderedNodes.length, activeStepIndex, stepSpeed, goToStep])
  const hits =
    graph.view?.nodes
      .filter((node) =>
        `${node.label} ${recordTitle(node)} ${node.id}`
          .toLowerCase()
          .includes(search.trim().toLowerCase()),
      )
      .slice(0, 8) ?? []
  const selectedNode =
    selected?.kind === 'node'
      ? graph.view?.nodes.find((node) => node.id === selected.id)
      : undefined
  const selectionLoaded = !!selected && (selected.kind === 'node'
    ? !!selectedNode : !!graph.view?.edges.some((edge) => edge.id === selected.id))
  const last = graph.report
  return (
    <div
      ref={container}
      tabIndex={expanded ? -1 : undefined}
      role={expanded && active ? 'dialog' : undefined}
      aria-modal={expanded && active ? true : undefined}
      className={`graph-workspace ${expanded && active ? 'graph-expanded' : ''}`}
      aria-label="Account constellation workspace"
      onKeyDown={(event) => {
        if (
          !expanded ||
          !active ||
          event.key !== 'Tab' ||
          document.querySelector('dialog[open]')
        )
          return
        const controls = [
          ...event.currentTarget.querySelectorAll<HTMLElement>(
            'button:not([disabled]), a[href], input, select, textarea, summary, [tabindex="0"]',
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
    >
      <div className="graph-heading">
        <div>
          <div className="graph-eyebrow">
            <Layers size={13} /> NEXTRACE / CONNECTED INTELLIGENCE
          </div>
          <h2>Customer connections</h2>
          <p>
            {graph.view?.nodes.find(
              (node) => node.id === graph.view?.root_node_id,
            )?.label ?? `Account ${companyId}`}{' '}
            · {overview?'Choose a branch to see what connects to this company.':'Select a record or connection to see the evidence.'}
          </p>
        </div>
        <div className="graph-heading-right">
          <div className="geographic-switch" role="group" aria-label="Knowledge graph view">
            <button aria-pressed={!geographic} onClick={() => setGeographic(false)}>Constellation View</button>
            <button aria-pressed={geographic} onClick={() => { setGeographicVisited(true); setGeographic(true) }}>Geographic View</button>
          </div>
          <button
            className="button secondary"
            onClick={() => {
              setExpanded((value) => !value)
              setLayoutVersion((value) => value + 1)
            }}
            aria-label={
              expanded ? 'Exit expanded graph' : 'Expand graph workspace'
            }
          >
            {expanded ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            {expanded ? 'Exit expanded view' : 'Expanded view'}
          </button>
        </div>
      </div>
      {(nodeHint || edgeHint) && !linkedSelection && <p role="alert" className="graph-notice">Invalid constellation reference. Use a scoped entity or relationship reference.</p>}
      {active && selected && graph.view && !selectionLoaded && <p role="status" className="graph-notice">The requested record is outside the loaded neighbourhood or current display filters. Its scoped inspector uses the same account and reference. Filters are unchanged; no connecting records have been fabricated.</p>}
      <div className="graph-toolbar">
        {!geographic&&<div className="co-switch" role="group" aria-label="Connection detail">
          <button aria-pressed={overview} onClick={()=>{setPlaying(false);setDetailed(false);select(null);if(nodeHint||edgeHint)setParams(previous=>{const next=new URLSearchParams(previous);next.delete('g_inspect_node');next.delete('g_inspect_edge');return next},{state:location.state})}}>Overview</button>
          <button aria-pressed={!overview} onClick={()=>setDetailed(true)}>Explore</button>
        </div>}
        <button
          className="graph-tool"
          onClick={() => toggleFilters((value) => !value)}
          aria-expanded={showFilters}
          aria-label="Toggle legend and filters"
        >
          <SlidersHorizontal size={14} />
          Filters <span>{filterCount(query)}</span>
        </button>
        <form
          className="graph-search"
          role="search"
          onSubmit={(event) => {
            event.preventDefault()
            if (hits[0]) {
              select({ kind: 'node', id: hits[0].id })
              locate(hits[0].id)
            }
          }}
        >
          <Search size={14} />
          <input
            aria-label="Search loaded graph"
            placeholder="Find a record…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          {search && (
            <button
              aria-label="Clear loaded graph search"
              type="button"
              onClick={() => setSearch('')}
            >
              <X size={12} />
            </button>
          )}
        </form>
        {!overview&&<div className="graph-scoped-pills">
          <span><strong>{graph.view?.nodes.length ?? '…'}</strong> stars</span>
          <span><strong>{graph.view?.edges.length ?? '…'}</strong> edges</span>
          {metadata && <span>{metadata.scope_node_count} scope nodes</span>}
        </div>}
        <div className="graph-tools">
          <button
            className="graph-tool"
            aria-expanded={recordsOpen}
            onClick={() => setRecordsOpen((value) => !value)}
          >
            <List size={14} />
            Loaded records
          </button>
        </div>
      </div>
      {search && (
        <div className="graph-search-results">
          <span>Loaded graph matches only</span>
          {hits.length ? (
            hits.map((node) => (
              <button
                key={node.id}
                onClick={() => {
                  select({ kind: 'node', id: node.id })
                  locate(node.id)
                }}
              >
                {recordTitle(node)}
                <small>{node.entity_kind==='orders'?node.label:node.id}</small>
              </button>
            ))
          ) : (
            <p>No matches among currently loaded nodes.</p>
          )}
        </div>
      )}
      {geographicVisited&&<div hidden={!geographic}><Suspense fallback={<LoadingState message="Opening graph geographic view…"/>}><AccountGeographicView companyId={companyId} asOf={asOf} active={active&&geographic} scope="graph" graph={graph.view||undefined} selectGraph={select} navigate={navigate} registerCancellation={registerGeoCancellation}/></Suspense></div>}
      {geographic&&active&&selected&&graph.view&&metadata&&<div className="geographic-graph-inspector"><GraphInspector key={`${graph.key}:${selected.kind}:${selected.id}`} companyId={companyId} asOf={asOf} selection={selected} view={graph.view} metadata={metadata} onClose={()=>select(null)} expand={expandNode} locate={id=>{setGeographic(false);locate(id)}} navigate={navigate} canLocate={selectionLoaded} canExpand={false}/></div>}
      <div className="graph-content-grid">
        <div className={overview?'graph-stage co-stage':'graph-stage'} hidden={geographic}>
          {!overview&&<div className="graph-view-settings">
            <label>
              Depth
              <select
                aria-label="Graph traversal depth"
                value={query.depth ?? limits.default_depth}
                onChange={(event) => change('g_depth', [event.target.value])}
              >
                {Array.from(
                  { length: limits.maximum_depth },
                  (_, index) => index + 1,
                ).map((depth) => (
                  <option key={depth} value={depth}>
                    {depth} {depth === 1 ? 'hop' : 'hops'}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Limits
              <select
                aria-label="Graph response node limit"
                value={query.max_nodes ?? limits.default_max_nodes}
                onChange={(event) => change('g_nodes', [event.target.value])}
              >
                {[
                  ...new Set([limits.default_max_nodes, limits.maximum_nodes, query.max_nodes ?? limits.default_max_nodes]),
                ].filter((value) => Number.isInteger(value) && value >= 1 && value <= limits.maximum_nodes).map((value) => (
                  <option key={value} value={value}>
                    {value} nodes
                  </option>
                ))}
              </select>
              <select
                aria-label="Graph response edge limit"
                value={query.max_edges ?? limits.default_max_edges}
                onChange={(event) => change('g_edges', [event.target.value])}
              >
                {[
                  ...new Set([limits.default_max_edges, limits.maximum_edges, query.max_edges ?? limits.default_max_edges]),
                ].filter((value) => Number.isInteger(value) && value >= 1 && value <= limits.maximum_edges).map((value) => (
                  <option key={value} value={value}>
                    {value} edges
                  </option>
                ))}
              </select>
            </label>
            <label>
              <input
                type="checkbox"
                checked={labels}
                onChange={(event) => setLabels(event.target.checked)}
              />
              Show edge labels
            </label>
            {selected && (
              <button className="graph-reset-link" onClick={() => { setPlaying(false); select(null) }}>
                Clear selection
              </button>
            )}
          </div>}
          <div className="graph-canvas-shell">
            <div className="graph-stage-canvas">
                  {showFilters && shownMetadata && (
                    <GraphLegend
                      metadata={shownMetadata}
                      query={query}
                      change={change}
                      reset={resetFilters}
                      close={() => toggleFilters(false)}
                      refresh={refreshMetadata}
                      refreshing={metadataRequested && metadataResult.loading}
                      metadataError={metadataResult.error?.message}
                    />
                  )}
              {graph.loading ? (
                <div className="graph-loading">
                  <LoadingState message="Loading the connections…" />
                </div>
              ) : graph.error ? (
                <div className="graph-loading">
                  <ErrorState message={graph.error.message} onRetry={graph.retry} />
                  <button className="button secondary" onClick={resetFilters}>
                    Reset graph filters
                  </button>
                </div>
              ) : graph.view && metadata && (
                <>
                  {active && overview && <ConnectionOverview key={graph.key} view={graph.view} metadata={metadata} select={select} selection={selected} explore={()=>setDetailed(true)} limited={!!last&&(last.truncation.nodes_omitted>0||last.truncation.edges_omitted>0||last.truncation.depth_limited)}/>}
                  {active && !overview && (
                    <ConstellationCanvas
                      key={graph.key}
                      view={graph.view}
                      positions={graph.positions}
                      metadata={metadata}
                      selection={selected}
                      onSelect={(next) => { setPlaying(false); select(next) }}
                      onExpand={expandNode}
                      completed={graph.completed}
                      expanding={graph.expanding}
                      labels={labels}
                      layoutVersion={layoutVersion}
                      onMoveNode={graph.move}
                      onFlow={setFlow}
                      viewport={
                        viewport?.key === graph.key ? viewport.value : undefined
                      }
                      onViewport={(value) =>
                        setViewport({ key: graph.key, value })
                      }
                    />
                  )}
                  {!overview&&<div className="graph-zoom-dock" aria-label="Graph canvas controls">
                    <button
                      className="graph-icon-button"
                      aria-label="Zoom in graph"
                      onClick={() => void flow?.zoomIn({ duration: 0 })}
                    >
                      <ZoomIn size={15} />
                    </button>
                    <button
                      className="graph-icon-button"
                      aria-label="Zoom out graph"
                      onClick={() => void flow?.zoomOut({ duration: 0 })}
                    >
                      <ZoomOut size={15} />
                    </button>
                    <button
                      className="graph-icon-button"
                      aria-label="Fit graph to view"
                      onClick={() =>
                        void flow?.fitView({
                          padding: { top: 0.12, right: 0.16, bottom: 0.24, left: 0.16 },
                          maxZoom: 0.95,
                          duration: 0,
                        })
                      }
                    >
                      <Scan size={15} />
                    </button>
                    <button
                      className="graph-icon-button"
                      aria-label="Reset graph layout"
                      onClick={() => {
                        graph.layout()
                        setLayoutVersion((value) => value + 1)
                      }}
                    >
                      <RotateCcw size={14} />
                    </button>
                    <button
                      className="graph-icon-button"
                      aria-label="Reset loaded graph"
                      onClick={() => {
                        setPlaying(false)
                        graph.retry()
                        select(null)
                      }}
                    >
                      <RefreshCw size={14} />
                    </button>
                  </div>}
                  {active && !geographic && selected && graph.view && metadata && (
                    <GraphInspector
                      key={`${graph.key}:${selected.kind}:${selected.id}`}
                      companyId={companyId}
                      asOf={asOf}
                      selection={selected}
                      view={graph.view}
                      metadata={metadata}
                      onClose={() => select(null)}
                      expand={expandNode}
                      locate={locate}
                      navigate={navigate}
                      simple={overview}
                      canLocate={!overview&&selectionLoaded}
                      canExpand={
                        !!selectedNode?.can_expand &&
                        !graph.completed.includes(selectedNode.id) &&
                        !graph.expanding
                      }
                    />
                  )}
                </>
              )}
            </div>
            {!graph.loading && !graph.error && graph.view && metadata && (
              <>
                {graph.view.nodes.length === 1 && (
                  <div className="graph-notice">
                    Nothing else is connected to this company yet.{' '}
                    {filterCount(query) ? (
                      <>
                        Filters remove connecting paths before traversal.{' '}
                        <button onClick={resetFilters}>Reset filters</button> or
                        broaden your choices.
                      </>
                    ) : (
                      'No connected records were returned at this depth/reference. This does not establish absence outside this stored dataset.'
                    )}
                  </div>
                )}
                {!overview&&<><div className="graph-playback-bar" aria-label="Node inspection stepper">
                  <button
                    type="button"
                    className={`graph-play-btn ${playing ? 'playing' : ''}`}
                    aria-label={playing ? 'Pause star tour' : 'Play star tour'}
                    onClick={() => {
                      if (!playing && !selected) goToStep(0)
                      setPlaying((p) => !p)
                    }}
                  >
                    {playing ? <Pause size={15} /> : <Play size={15} />}
                  </button>
                  <button
                    type="button"
                    className="graph-step-btn"
                    aria-label="Previous star"
                    onClick={() => { setPlaying(false); goToStep(activeStepIndex - 1) }}
                  >
                    <ChevronLeft size={13} /> Step
                  </button>
                  <button
                    type="button"
                    className="graph-step-btn"
                    aria-label="Next star"
                    onClick={() => { setPlaying(false); goToStep(activeStepIndex + 1) }}
                  >
                    Step <ChevronRight size={13} />
                  </button>
                  <label className="graph-speed-control">
                    <span>SPEED:</span>
                    <select
                      aria-label="Step speed"
                      value={stepSpeed}
                      onChange={(e) => setStepSpeed(Number(e.target.value))}
                    >
                      <option value={800}>0.8s (Fast)</option>
                      <option value={1200}>1.2s (Normal)</option>
                      <option value={2200}>2.2s (Slow)</option>
                    </select>
                  </label>
                  <div className="graph-scrubber-wrap">
                    <span className="graph-scrubber-pill">
                      STAR #{activeStepIndex + 1} / {orderedNodes.length}
                    </span>
                    <input
                      type="range"
                      aria-label="Step through loaded stars"
                      min={0}
                      max={Math.max(0, orderedNodes.length - 1)}
                      value={activeStepIndex}
                      onChange={(e) => { setPlaying(false); goToStep(Number(e.target.value)) }}
                    />
                    <span className="graph-scrubber-ref">{timestamp(asOf)}</span>
                  </div>
                </div>
                <div className="graph-response-status">
                  <span>
                    Last response: {last?.returned_node_count} /{' '}
                    {last?.available_node_count} radius/path nodes ·{' '}
                    {last?.returned_edge_count} / {last?.available_edge_count}{' '}
                    relationships.
                  </span>
                  {last?.truncation.depth_limited && (
                    <span>More depth available</span>
                  )}
                  {last &&
                    (last.truncation.nodes_omitted > 0 ||
                      last.truncation.edges_omitted > 0) && (
                      <span className="graph-warning">
                        Omitted in last response:{' '}
                        {last.truncation.nodes_omitted} nodes /{' '}
                        {last.truncation.edges_omitted} edges.{' '}
                        {last.truncation.node_limit_reached &&
                          'Node limit reached. '}
                        {last.truncation.edge_limit_reached &&
                          'Edge limit reached.'}
                      </span>
                    )}
                  {metadata.unsupported_relationship_count > 0 && (
                    <span className="graph-warning">
                      {metadata.unsupported_relationship_count} unsupported
                      stored relationship types excluded.
                    </span>
                  )}
                </div></>}
                {graph.expanding && (
                  <p role="status" className="graph-notice">
                    Expanding {graph.expanding} within this account…
                  </p>
                )}
                {graph.message && (
                  <p role="status" className="graph-notice">
                    {graph.message}
                  </p>
                )}
                {graph.expansionError && (
                  <div className="graph-notice" role="alert">
                    Expansion failed: {graph.expansionError.message}
                    <button
                      onClick={() =>
                        selected?.kind === 'node' && graph.expand(selected.id)
                      }
                    >
                      Retry selected expansion
                    </button>
                  </div>
                )}
                {!overview && selectedNode && (
                  <div className="graph-selected-actions">
                    <span>{recordTitle(selectedNode)}</span>
                    <button
                      className="button secondary"
                      disabled={
                        !selectedNode.can_expand ||
                        graph.completed.includes(selectedNode.id) ||
                        !!graph.expanding
                      }
                      onClick={() => graph.expand(selectedNode.id)}
                    >
                      {graph.completed.includes(selectedNode.id)
                        ? 'Expanded at these settings'
                        : selectedNode.can_expand
                          ? 'Expand selected node'
                          : 'No further incident records in this response'}
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
      {recordsOpen && graph.view && metadata && (
        <GraphEntityList
          view={graph.view}
          metadata={metadata}
          select={select}
          search={search}
        />
      )}
      <details className="graph-scope-note co-key">
        <summary><Compass size={19}/> What this shows <ChevronDown size={16}/></summary>
        <div className="co-key-grid">
          <section><Network size={18}/><strong>{geographic?'Places linked to this account':'Start with the company'}</strong>
            <p>{geographic?'Each dot marks a city linked to a record. Lines connect related records and do not represent travel routes.':overview?'The orange diamond is the company. Choose a branch to see its orders, products or locations.':'Select a diamond to see its record. Select a line to see how two records are connected.'}</p></section>
          <section><ScanSearch size={18}/><strong>Read the links</strong>
            <p>{overview?'Each branch groups similar records. In Explore, select a line to check the evidence for a link.':'Solid lines show recorded links. Dashed lines show inferred links. Dotted lines show how records are organised.'}</p></section>
          <section><Compass size={18}/><strong>Check the numbers</strong>
            <p>{geographic?'One record can appear in several cities. Only records with a known map location appear here.':'Counts include records loaded for this company and date. Filters can hide records. In Explore, increase depth to see more connections.'}</p></section>
        </div>
        <details><summary>Data sources and limits</summary><p>{metadata?.scope_note} {metadata?.temporal_note} {metadata?.confidence_note}</p></details>
      </details>
    </div>
  )
}

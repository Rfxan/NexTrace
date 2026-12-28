import './geography.css'
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Focus, Minus, Plus, RotateCcw, Scan } from 'lucide-react'
import { apiRequest } from '../../api/client'
import type { MapAsset } from '../../api/territoryTypes'
import { fitPositions, heatColor, INITIAL_CAMERA, parseBoundary, project, scaleHeat, validPosition } from '../../lib/geography'
import type { Position } from '../../lib/geography'

export type MapViewMode = 'dots' | 'heatmap' | 'both'
export type HeatScale = 'linear' | 'sqrt'
export interface MapMarker { id: string; name: string; latitude: number; longitude: number; value: number; tone?: string; description?: string; stateId?: string; detailLines?: string[] }
export interface MapRegion { id: string; name: string; value: number | null; excluded?: boolean; associated?: boolean; metrics?: Record<string, number | null> }
export interface MapConnection { id: string; source: Position; target: Position; label: string; nature: 'observed' | 'inferred' | 'structural' }
type ParsedMap = ReturnType<typeof parseBoundary>
// Shared download and parse across workspaces; failed promises are evicted.
const assetCache = new Map<string, Promise<ParsedMap>>()
function readBoundary(url: string) {
  let pending = assetCache.get(url)
  if (!pending) {
    if(assetCache.size>=8)assetCache.delete(assetCache.keys().next().value!)
    pending = apiRequest<unknown>(url).then(parseBoundary).catch(error => { assetCache.delete(url); throw error })
    assetCache.set(url, pending)
  }
  return pending
}
export default function IndiaMap({
  asset,
  markers,
  selected,
  onSelect,
  metricLabel = 'accounts',
  compact = false,
  connections = [],
  onConnectionSelect,
  regions = [],
  selectedState,
  onStateSelect,
  onNationalView,
  viewMode = 'dots',
  heatScale = 'linear',
  heatRadius = 78,
  formatValue = (v: number) => v.toLocaleString('en-IN'),
}: {
  asset: MapAsset; markers: MapMarker[]; selected?: string; onSelect?: (id: string) => void; metricLabel?: string; compact?: boolean
  connections?: MapConnection[]; onConnectionSelect?: (id: string) => void; regions?: MapRegion[]; selectedState?: string
  onStateSelect?: (id: string) => void; onNationalView?: () => void
  viewMode?: MapViewMode; heatScale?: HeatScale; heatRadius?: number; formatValue?: (value: number) => string
}) {
  const [boundary, setBoundary] = useState<{ url: string; features?: ParsedMap; error?: boolean }>()
  const [attempt, setAttempt] = useState(0)
  const url = asset.available ? asset.url : null
  useEffect(() => {
    if (!url) return
    let current = true
    readBoundary(url).then(features => { if (current) setBoundary({ url, features }) }, () => { if (current) setBoundary({ url, error: true }) })
    return () => { current = false }
  }, [url, attempt])
  const features = url && boundary?.url === url ? boundary.features : undefined
  const failed = url && boundary?.url === url && boundary.error
  const [view, setView] = useState(() => {
    if (compact) return fitPositions(markers.filter(m => validPosition(m.longitude, m.latitude)).map(m => project([m.longitude, m.latitude])))
    if (selected) {
      const m = markers.find(x => x.id === selected && validPosition(x.longitude, x.latitude))
      if (m) {
        const pt = project([m.longitude, m.latitude])
        const k = 2.65
        return { k, x: 450 - pt[0] * k, y: 380 - pt[1] * k }
      }
    }
    return INITIAL_CAMERA
  })
  const [hover, setHover] = useState<{ title: string; lines: string[]; x?: number; y?: number }>()
  const [groupId, setGroupId] = useState<string>()
  const [dragging, setDragging] = useState(false)
  const pan = useRef<{ x: number; y: number; originX: number; originY: number } | null>(null)
  const mapRef = useRef<HTMLElement>(null)
  const svg = useRef<SVGSVGElement>(null)
  const pattern = useId().replaceAll(':', '')
  const clipId = `clip-${pattern}`
  const blurId = `blur-${pattern}`
  const heatGradPrefix = `heat-${pattern}`
  const zoom = useCallback((factor: number) => setView(v => {
    const k = Math.max(.75, Math.min(8, v.k * factor))
    return { x: 450 - (450 - v.x) * k / v.k, y: 380 - (380 - v.y) * k / v.k, k }
  }), [])
  useEffect(() => {
    const node = svg.current
    if (!node) return
    const wheel = (e: WheelEvent) => { e.preventDefault(); zoom(e.deltaY < 0 ? 1.12 : 1 / 1.12) }
    node.addEventListener('wheel', wheel, { passive: false })
    return () => node.removeEventListener('wheel', wheel)
  }, [zoom])
  const grouped = useMemo(() => {
    const groups = new Map<string, { key: string; point: Position; markers: MapMarker[] }>()
    for (const marker of markers) {
      if (!validPosition(marker.longitude, marker.latitude)) continue
      const key = `${marker.longitude}:${marker.latitude}`
      if (!groups.has(key)) groups.set(key, { key, point: project([marker.longitude, marker.latitude]), markers: [] })
      if (!groups.get(key)!.markers.some(x => x.id === marker.id)) groups.get(key)!.markers.push(marker)
    }
    return [...groups.values()]
  }, [markers])
  // Smoothly zoom onto selected city hotspot (and glide back out when cleared)
  const [prevSelected, setPrevSelected] = useState<string | undefined>(selected)
  if (!compact && prevSelected !== selected) {
    setPrevSelected(selected)
    if (!selected) {
      setView(INITIAL_CAMERA)
    } else {
      const target = grouped.find(g => g.markers.some(m => m.id === selected))
      if (target) {
        const k = 2.65
        setView({ k, x: 450 - target.point[0] * k, y: 380 - target.point[1] * k })
      }
    }
  }
  // Prioritise top hotspots for readable labels so #1–#5 always stand out cleanly.
  const named = useMemo(() => {
    const boxes: [number, number, number][] = [], shown = new Set<string>(), size = (compact ? 14 : 12.5) / Math.sqrt(view.k)
    const sorted = [...grouped].sort((a, b) => b.markers.reduce((s, m) => s + m.value, 0) - a.markers.reduce((s, m) => s + m.value, 0))
    for (const g of sorted) {
      const val = g.markers.reduce((s, m) => s + m.value, 0)
      if (val <= 0 && !compact) continue
      const [x, y] = g.point
      const wide = 22 / Math.sqrt(view.k) + g.markers[0].name.length * size * 0.56
      const h = size * 1.45
      if (boxes.some(([bx, by, bw]) => Math.abs(by - y) < h && x < bx + bw && bx < x + wide)) continue
      boxes.push([x, y, wide])
      shown.add(g.key)
    }
    return shown
  }, [grouped, view.k, compact])
  const regionIndex = useMemo(() => new Map(regions.map(r => [r.id, r])), [regions])
  const maximumValue = Math.max(0, ...grouped.map(g => g.markers.reduce((sum, m) => sum + m.value, 0)))
  const maximum = Math.max(1, maximumValue)
  const totalValue = grouped.reduce((sum, g) => sum + g.markers.reduce((s, m) => s + Math.max(0, m.value), 0), 0)
  const normalize = (v: number) => scaleHeat(v, maximumValue, heatScale)
  const showHeat = !compact && (viewMode === 'heatmap' || viewMode === 'both')
  const showDots = compact || viewMode === 'dots' || viewMode === 'both'
  const midpointValue = heatScale === 'sqrt'
    ? maximumValue * 0.25
    : maximumValue / 2
  const regionMaximumValue = Math.max(0, ...regions.filter(r => !r.excluded).map(r => r.value ?? 0))
  const regionMaximum = Math.max(1, regionMaximumValue)
  const selection = grouped.find(g => g.key === groupId)
  const stateInfo = (region: MapRegion) => ({ title: region.name, lines: region.excluded ? ['Excluded by selected geographic filters'] : region.value == null ? ['Information unavailable in this scope'] : [`${region.value} ${metricLabel}`, ...Object.entries(region.metrics || {}).map(([label, value]) => `${label}: ${value == null ? 'Unavailable' : value}`)] })
  const fitRelevant = () => {
    const state = features?.find(f => f.id === selectedState)
    const chosen = grouped.filter(g => g.markers.some(m => m.id === selected))
    setView(fitPositions(chosen.length ? chosen.map(g => g.point) : state?.positions || grouped.map(g => g.point)))
  }
  const selectGroup = (group: typeof grouped[number]) => {
    setGroupId(group.key)
    if (group.markers.length === 1) onSelect?.(group.markers[0].id)
  }
  const tipAt = (event: { clientX: number; clientY: number }, title: string, lines: string[]) => {
    const rect = mapRef.current?.getBoundingClientRect()
    if (!rect) {
      setHover({ title, lines })
      return
    }
    const x = Math.max(12, Math.min(rect.width - 250, event.clientX - rect.left + 14))
    const y = Math.max(54, Math.min(rect.height - 150, event.clientY - rect.top - 18))
    setHover({ title, lines, x, y })
  }
  return <section ref={mapRef} className={`india-map ${compact ? 'compact' : ''}`} aria-label="India geographic reference map">
    <div className="map-tools"><span><i /> {metricLabel.toUpperCase()}</span><div>
      <button aria-label="Zoom in map" title="Zoom in" onClick={() => zoom(1.3)}><Plus size={15} /></button>
      <button aria-label="Zoom out map" title="Zoom out" onClick={() => zoom(1 / 1.3)}><Minus size={15} /></button>
      <button aria-label="Fit India view" title="Fit India" onClick={() => setView(INITIAL_CAMERA)}><Scan size={15} /></button>
      <button aria-label="Fit selected region or locations" title="Fit selected region or relevant locations" disabled={!grouped.length && !selectedState} onClick={fitRelevant}><Focus size={15} /></button>
      <button aria-label="Reset map view" title="Reset view" onClick={() => { setView(INITIAL_CAMERA); setGroupId(undefined); setHover(undefined) }}><RotateCcw size={15} /></button>
    </div></div>
    <svg ref={svg} viewBox="0 0 900 760" role="group" tabIndex={0} aria-label="Interactive India city atlas; drag to pan, scroll to zoom, arrows to pan, plus/minus to zoom, zero to reset"
      onKeyDown={e => {
        if (e.target !== e.currentTarget) return
        const moves: Record<string, Position> = { ArrowLeft: [25, 0], ArrowRight: [-25, 0], ArrowUp: [0, 25], ArrowDown: [0, -25] }
        if (moves[e.key]) { e.preventDefault(); const [x, y] = moves[e.key]; setView(v => ({ ...v, x: v.x + x, y: v.y + y })) }
        else if (e.key === '+' || e.key === '=') { e.preventDefault(); zoom(1.3) }
        else if (e.key === '-') { e.preventDefault(); zoom(1 / 1.3) }
        else if (e.key === '0') setView(INITIAL_CAMERA)
      }}
      onPointerDown={e => {
        if ((e.target as Element).closest('[data-marker],[data-connection],[data-state]')) return
        e.currentTarget.setPointerCapture(e.pointerId)
        setDragging(true)
        pan.current = { x: e.clientX, y: e.clientY, originX: view.x, originY: view.y }
      }}
      onPointerMove={e => {
        if (!pan.current) return
        const rect = e.currentTarget.getBoundingClientRect(), scale = Math.min(rect.width / 900, rect.height / 760)
        setView(v => ({ ...v, x: pan.current!.originX + (e.clientX - pan.current!.x) / scale, y: pan.current!.originY + (e.clientY - pan.current!.y) / scale }))
      }} onPointerUp={() => { pan.current = null; setDragging(false) }} onPointerCancel={() => { pan.current = null; setDragging(false) }}>
      <defs>
        <pattern id={pattern} width="8" height="8" patternUnits="userSpaceOnUse"><path d="M0 8L8 0" className="map-unavailable-hatch" /></pattern>
        {features && (
          <clipPath id={clipId}>
            {features.map(feature => (
              <path key={feature.id} d={feature.path} fillRule="evenodd" />
            ))}
          </clipPath>
        )}
        <filter id={blurId} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation={Math.max(8, heatRadius * 0.22)} />
        </filter>
        {showHeat && grouped.map((group, idx) => {
          const val = group.markers.reduce((sum, m) => sum + Math.max(0, m.value), 0)
          if (val <= 0) return null
          const t = normalize(val)
          const peakColor = heatColor(t)
          const midColor = heatColor(Math.max(0, t * 0.62))
          const opacity = 0.24 + t * 0.62
          return (
            <radialGradient key={group.key} id={`${heatGradPrefix}-${idx}`} cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor={peakColor} stopOpacity={opacity} />
              <stop offset="48%" stopColor={midColor} stopOpacity={opacity * 0.45} />
              <stop offset="100%" stopColor={midColor} stopOpacity={0} />
            </radialGradient>
          )
        })}
      </defs>
      <g className={dragging ? 'map-camera dragging' : 'map-camera'} transform={`translate(${view.x} ${view.y}) scale(${view.k})`} data-testid="map-camera">
        {[10, 20, 30].map(lat => <g key={lat}><path d={`M40 ${project([66, lat])[1]}H788`} className="map-grid" /><text x="48" y={project([66, lat])[1] - 5} className="map-axis">{lat}° N</text></g>)}
        {[70, 80, 90].map(lon => <g key={lon}><path d={`M${project([lon, 39])[0]} 15V729`} className="map-grid" /><text x={project([lon, 6])[0] + 5} y="720" className="map-axis">{lon}° E</text></g>)}
        {features?.map(feature => {
          const region = regionIndex.get(feature.id), selected = feature.id === selectedState || region?.associated
          const status = !asset.state_polygons ? 'base' : region?.excluded ? 'excluded' : region?.value == null ? 'unavailable' : region.value === 0 ? 'zero' : 'positive'
          const description = region ? stateInfo(region) : { title: feature.name, lines: [asset.state_polygons ? 'Regional metrics unavailable in this scope' : 'Official national outline; use state and city filters for regional analysis'] }
          return <path key={feature.id} d={feature.path} fillRule="evenodd" data-state={asset.state_polygons ? feature.id : undefined} data-testid={asset.state_polygons ? 'india-state-boundary' : 'official-india-outline'}
            className={`india-outline ${asset.state_polygons ? 'india-state' : 'india-country'} ${status} ${selected ? 'selected' : ''}`} style={status === 'unavailable' ? { fill: `url(#${pattern})` } : status === 'positive' ? { fill: `color-mix(in srgb, var(--geo-accent) ${15 + 55 * (region?.value || 0) / regionMaximum}%, var(--geo-polygon))` } : undefined}
            role={onStateSelect && region && !region.excluded ? 'button' : 'img'} tabIndex={onStateSelect && region && !region.excluded ? 0 : undefined}
            aria-label={description.title + ': ' + description.lines.join('; ')} aria-pressed={onStateSelect ? !!selected : undefined}
            onMouseEnter={() => setHover(description)} onMouseLeave={() => setHover(undefined)} onFocus={() => setHover(description)} onBlur={() => setHover(undefined)}
            onClick={() => { if (region && !region.excluded) onStateSelect?.(feature.id) }}
            onKeyDown={e => { if ((e.key === 'Enter' || e.key === ' ') && region && !region.excluded) { e.preventDefault(); onStateSelect?.(feature.id) } }}><title>{description.title + '\n' + description.lines.join('\n')}</title></path>
        })}
        {showHeat && (
          <g className="heat-layer" clipPath={features ? `url(#${clipId})` : undefined} filter={`url(#${blurId})`} aria-hidden="true">
            {[...grouped]
              .sort((a, b) => a.markers.reduce((s, m) => s + m.value, 0) - b.markers.reduce((s, m) => s + m.value, 0))
              .map((group) => {
                const idx = grouped.indexOf(group)
                const val = group.markers.reduce((sum, m) => sum + Math.max(0, m.value), 0)
                if (val <= 0) return null
                const t = normalize(val)
                const r = (heatRadius * (0.50 + t * 0.58)) / Math.sqrt(view.k)
                return (
                  <circle
                    key={`heat-${group.key}`}
                    cx={group.point[0]}
                    cy={group.point[1]}
                    r={r}
                    fill={`url(#${heatGradPrefix}-${idx})`}
                    className="heat-blob"
                  />
                )
              })}
          </g>
        )}
        {connections.filter(c => validPosition(...c.source) && validPosition(...c.target)).map(c => {
          const [a, b] = [project(c.source), project(c.target)]
          return <path key={c.id} data-connection="true" d={`M${a[0]} ${a[1]}L${b[0]} ${b[1]}`} className={`map-relationship ${c.nature}`} role="button" tabIndex={0} aria-label={c.label} onClick={() => onConnectionSelect?.(c.id)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onConnectionSelect?.(c.id) } }}><title>{c.label} · business association, not a route</title></path>
        })}
        {[...grouped]
          .sort((a, b) => a.markers.reduce((s, m) => s + m.value, 0) - b.markers.reduce((s, m) => s + m.value, 0))
          .map((group) => {
            const value = group.markers.reduce((sum, m) => sum + m.value, 0), chosen = group.markers.some(m => m.id === selected) || group.key === groupId
            const radius = (4.5 + Math.sqrt(Math.max(0, value) / maximum) * 8.5) / Math.sqrt(view.k), names = group.markers.map(m => m.name).join(' / ')
            const share = totalValue > 0 ? ((Math.max(0, value) / totalValue) * 100).toFixed(1) : '0.0'
            const markerDetail = group.markers.flatMap(m => m.detailLines || (m.description ? [m.description] : []))
            const dotColor = heatColor(normalize(value))
            const invK = 1 / Math.sqrt(view.k)
            const showLbl = chosen || named.has(group.key)
            const fontSize = (compact ? 14 : 11.5) * invK
            const labelOffset = (showDots ? radius : 5 * invK) + 6 * invK
            return <g key={group.key} data-marker="true" className={`city-marker ${chosen ? 'selected' : ''} ${group.markers[0].tone || 'teal'}`} transform={`translate(${group.point[0]} ${group.point[1]})`} role="button" tabIndex={0} aria-label={`${names}: ${formatValue(value)} ${metricLabel}`} aria-pressed={chosen}
              onClick={() => selectGroup(group)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectGroup(group) } }}
              onMouseEnter={e => tipAt(e, names, [`${formatValue(value)} ${metricLabel} (${share}% of mapped total)`, ...markerDetail.slice(0, 6)])} onMouseMove={e => tipAt(e, names, [`${formatValue(value)} ${metricLabel} (${share}% of mapped total)`, ...markerDetail.slice(0, 6)])} onMouseLeave={() => setHover(undefined)}>
              <title>{names}: {formatValue(value)} {metricLabel} ({share}%). City reference; not exact factory premises.</title>
              {showDots ? (
                <>
                  <circle r={radius + 4 * invK} className="city-halo" style={showHeat ? { fill: dotColor, opacity: 0.22 } : undefined} />
                  <circle r={radius} className="city-core" style={showHeat ? { fill: dotColor } : undefined} />
                  <circle r={1.8 * invK} fill="#fff" />
                </>
              ) : (
                <>
                  <circle r={Math.max(12, radius + 4 * invK)} fill="transparent" />
                  <circle r={(chosen ? 5.5 : 3.2) * invK} fill={chosen ? '#fff' : dotColor} stroke="#fff" strokeWidth={1.6 * invK} />
                </>
              )}
              {showLbl && (
                <text x={labelOffset} y={3.8 * invK} className={`city-label${chosen ? ' is-selected' : ''}`} style={{ fontSize }}>
                  {group.markers[0].name}
                </text>
              )}
            </g>
          })}
      </g>
    </svg>
    {!asset.available || failed ? <div className="map-availability" role="status"><strong>Map outline unavailable</strong><span>{asset.available ? 'The outline could not be read. The dots still show the right places.' : 'The dots still show the right places.'}</span>{asset.available && <button onClick={() => { if (url) assetCache.delete(url); setBoundary(undefined); setAttempt(x => x + 1) }}>Try the map again</button>}</div> : !features ? <div className="map-availability" role="status">Loading the map…</div> : null}
    {hover && <div className="map-tooltip" role="tooltip" style={hover.x != null && hover.y != null ? { left: hover.x, top: hover.y, right: 'auto', bottom: 'auto' } : undefined}><strong>{hover.title}</strong>{hover.lines.map((line, i) => <span key={i}>{line}</span>)}</div>}
    {!grouped.length && <p className="map-empty">No mapped cities in this selection. Other companies are in the list below.</p>}
    {selection && <div className="map-selection" aria-label="Selected geographic records"><strong>{selection.markers.length} associated record{selection.markers.length === 1 ? '' : 's'} at this city reference</strong>{selection.markers.map(marker => <button key={marker.id} onClick={() => onSelect?.(marker.id)}>{marker.name}{marker.description && <small>{marker.description}</small>}</button>)}</div>}
    <div className="map-legend">
      {showHeat ? (
        <div className="heat-legend" aria-label="Heat map intensity scale">
          <span className="heat-legend-label">
            {heatScale === 'sqrt' ? 'Balanced scale (√)' : 'Exact scale'} · {metricLabel}:
          </span>
          <div className="heat-ramp-wrap">
            <div className="heat-ramp" />
            <div className="heat-ramp-ticks">
              <span>{formatValue(0)}</span>
              <span>{formatValue(midpointValue)}</span>
              <span>{formatValue(maximumValue)}</span>
            </div>
          </div>
        </div>
      ) : (
        <span><i className="legend-dot" /> A bigger dot means more {metricLabel} (up to {formatValue(maximumValue)})</span>
      )}
      {onNationalView && <button onClick={() => { onNationalView(); setView(INITIAL_CAMERA) }}>Show all of India</button>}
    </div>
    <footer className="map-attribution">{features ? asset.attribution : 'City reference plane · no substitute national boundary'}{features && asset.terms && <><br />{asset.terms}</>}<br />City points: Wikidata CC0 / stored references · LGD administrative names · representative city locations, not verified premises · equirectangular display</footer>
  </section>
}

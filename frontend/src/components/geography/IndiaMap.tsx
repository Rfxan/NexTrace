import './geography.css'
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Focus, Minus, Plus, RotateCcw, Scan } from 'lucide-react'
import { apiRequest } from '../../api/client'
import type { MapAsset } from '../../api/territoryTypes'
import { fitPositions, INITIAL_CAMERA, parseBoundary, project, validPosition } from '../../lib/geography'
import type { Position } from '../../lib/geography'

export interface MapMarker { cityId?:string; id: string; name: string; latitude: number; longitude: number; value: number; tone?: string; description?: string; stateId?: string }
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
import { heatColour } from '../../lib/heatColour'
export default function IndiaMap({ city,onCity,heat, asset, markers, selected, onSelect, metricLabel = 'accounts', compact = false, connections = [], onConnectionSelect, regions = [], selectedState, onStateSelect, onNationalView }: {
  city?:string; onCity?:(id:string)=>void
  heat?: { states:MapMarker[]; label:string; format:(value:number)=>string }
  asset: MapAsset; markers: MapMarker[]; selected?: string; onSelect?: (id: string) => void; metricLabel?: string; compact?: boolean
  connections?: MapConnection[]; onConnectionSelect?: (id: string) => void; regions?: MapRegion[]; selectedState?: string
  onStateSelect?: (id: string) => void; onNationalView?: () => void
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
    if (!compact && !(heat && selectedState)) return INITIAL_CAMERA
    const camera = fitPositions(markers.filter(m=>validPosition(m.longitude,m.latitude)).map(m=>project([m.longitude,m.latitude])))
    if (!heat || camera.k <= 3) return camera
    return {k:3,x:450-(450-camera.x)*3/camera.k,y:380-(380-camera.y)*3/camera.k}
  })
  const [hover, setHover] = useState<{ title: string; lines: string[] }>()
  const [nearby,setNearby]=useState<MapMarker[]>([])
  const [groupId, setGroupId] = useState<string>()
  const pan = useRef<{ x: number; y: number; originX: number; originY: number } | null>(null)
  const svg = useRef<SVGSVGElement>(null)
  const pattern = useId().replaceAll(':', '')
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
  const national = heat && view.k < 1.45 && !selectedState && !selected
  const dots = national ? heat.states : markers
  const display = heat?.format ?? String
  const grouped = useMemo(() => {
    const groups = new Map<string, { key: string; point: Position; markers: MapMarker[] }>()
    for (const marker of dots) {
      if (!validPosition(marker.longitude, marker.latitude)) continue
      const key = `${marker.longitude}:${marker.latitude}`
      if (!groups.has(key)) groups.set(key, { key, point: project([marker.longitude, marker.latitude]), markers: [] })
      if (!groups.get(key)!.markers.some(x => x.id === marker.id)) groups.get(key)!.markers.push(marker)
    }
    return [...groups.values()]
  }, [dots])
  // A city's name is drawn only where it does not cover one already drawn. The largest cities go first.
  const named = useMemo(() => {
    const boxes: [number, number, number][] = [], shown = new Set<string>(), size = (heat ? 21 : compact ? 15 : 14) / Math.sqrt(view.k)
    for (const g of [...grouped].sort((a, b) => b.markers.reduce((s, m) => s + m.value, 0) - a.markers.reduce((s, m) => s + m.value, 0))) {
      const [x, y] = g.point, wide = 18 / Math.sqrt(view.k) + g.markers[0].name.length * size * .6
      const dot = (heat ? 17 : 9) / Math.sqrt(view.k)
      if (grouped.some((o) => o !== g && Math.abs(o.point[1] - y) < dot + size / 2 && o.point[0] > x && o.point[0] - dot < x + wide)) continue
      if (boxes.some(([bx, by, bw]) => Math.abs(by - y) < size * 1.3 && x < bx + bw && bx < x + wide)) continue
      boxes.push([x, y, wide]); shown.add(g.key)
    }
    return shown
  }, [grouped, view.k, compact, heat])
  const regionIndex = useMemo(() => new Map(regions.map(r => [r.id, r])), [regions])
  const maximumValue = Math.max(0, ...grouped.map(g => g.markers.reduce((sum, m) => sum + m.value, 0)))
  const maximum = Math.max(1,maximumValue)
  const regionMaximumValue = Math.max(0, ...regions.filter(r => !r.excluded).map(r => r.value ?? 0))
  const regionMaximum = Math.max(1,regionMaximumValue)
  const selection = grouped.find(g => g.key === groupId)
  const stateInfo = (region: MapRegion) => ({ title: region.name, lines: region.excluded ? ['Excluded by selected geographic filters'] : region.value == null ? ['Information unavailable in this scope'] : [`${region.value} ${metricLabel}`, ...Object.entries(region.metrics || {}).map(([label, value]) => `${label}: ${value == null ? 'Unavailable' : value}`)] })
  const fitRelevant = () => {
    const state = features?.find(f => f.id === selectedState)
    const chosen = grouped.filter(g => g.markers.some(m => city?m.cityId===city:m.id===selected))
    setView(fitPositions(chosen.length ? chosen.map(g => g.point) : state?.positions || grouped.map(g => g.point)))
  }
  const selectGroup = (group: typeof grouped[number]) => {
    if(onCity){
      const candidates=grouped.filter(g=>Math.hypot(g.point[0]-group.point[0],g.point[1]-group.point[1])*Math.sqrt(view.k)<24)
      const choices=[...new Map(candidates.flatMap(g=>g.markers).filter(m=>m.cityId).map(m=>[m.cityId,m])).values()]
      if(choices.length>1){setNearby(choices);return}
      setNearby([])
      if(choices[0]?.cityId)onCity(choices[0].cityId)
      return
    }
    if(!heat || group.markers.length > 1) setGroupId(group.key)
    if(national && group.markers.length===1) return onStateSelect?.(group.markers[0].id)
    if (group.markers.length === 1) onSelect?.(group.markers[0].id)
  }
  return <section className={`india-map ${compact ? 'compact' : ''}`} aria-label="India geographic reference map">
    <div className="map-tools"><span><i /> {heat ? national ? "STATE TOTALS" : "CITY HOTSPOTS" : metricLabel.toUpperCase()}</span><div>
      <button aria-label="Zoom in map" title="Zoom in" onClick={() => zoom(1.3)}><Plus size={15} /></button>
      <button aria-label="Zoom out map" title="Zoom out" onClick={() => zoom(1 / 1.3)}><Minus size={15} /></button>
      <button aria-label="Fit India view" title="Fit India" onClick={() => setView(INITIAL_CAMERA)}><Scan size={15} /></button>
      <button aria-label="Fit selected region or locations" title="Fit selected region or relevant locations" disabled={!grouped.length && !selectedState} onClick={fitRelevant}><Focus size={15} /></button>
      <button aria-label="Reset map view" title="Reset view" onClick={() => { setView(INITIAL_CAMERA); setGroupId(undefined); setNearby([]); setHover(undefined) }}><RotateCcw size={15} /></button>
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
        pan.current = { x: e.clientX, y: e.clientY, originX: view.x, originY: view.y }
      }}
      onPointerMove={e => {
        if (!pan.current) return
        const rect = e.currentTarget.getBoundingClientRect(), scale = Math.min(rect.width / 900, rect.height / 760)
        setView(v => ({ ...v, x: pan.current!.originX + (e.clientX - pan.current!.x) / scale, y: pan.current!.originY + (e.clientY - pan.current!.y) / scale }))
      }} onPointerUp={() => { pan.current = null }} onPointerCancel={() => { pan.current = null }}>
      <defs><pattern id={pattern} width="8" height="8" patternUnits="userSpaceOnUse"><path d="M0 8L8 0" className="map-unavailable-hatch" /></pattern></defs>
      <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`} data-testid="map-camera">
        {[10, 20, 30].map(lat => <g key={lat}><path d={`M40 ${project([66, lat])[1]}H788`} className="map-grid" /><text x="48" y={project([66, lat])[1] - 5} className="map-axis">{lat}° N</text></g>)}
        {[70, 80, 90].map(lon => <g key={lon}><path d={`M${project([lon, 39])[0]} 15V729`} className="map-grid" /><text x={project([lon, 6])[0] + 5} y="720" className="map-axis">{lon}° E</text></g>)}
        {features?.map(feature => {
          const region = regionIndex.get(feature.id), selected = feature.id === selectedState || region?.associated
          const status = !asset.state_polygons ? 'base' : region?.excluded ? 'excluded' : region?.value == null ? 'unavailable' : region.value === 0 ? 'zero' : 'positive'
          const description = region ? stateInfo(region) : { title: feature.name, lines: [asset.state_polygons ? 'Regional metrics unavailable in this scope' : 'Official national outline; use state and city filters for regional analysis'] }
          return <path key={feature.id} d={feature.path} fillRule="evenodd" data-state={asset.state_polygons ? feature.id : undefined} data-testid={asset.state_polygons ? 'india-state-boundary' : 'official-india-outline'}
            className={`india-outline ${asset.state_polygons ? 'india-state' : 'india-country'} ${status} ${selected ? 'selected' : ''}`} style={status === 'unavailable' ? { fill: `url(#${pattern})` } : status === 'positive' && heat ? {fill:heatColour(region?.value||0,regionMaximum)} : status === 'positive' ? { fill: `color-mix(in srgb, var(--geo-accent) ${15 + 55 * (region?.value || 0) / regionMaximum}%, var(--geo-polygon))` } : undefined}
            role={onStateSelect && region && !region.excluded ? 'button' : 'img'} tabIndex={onStateSelect && region && !region.excluded ? 0 : undefined}
            aria-label={description.title + ': ' + description.lines.join('; ')} aria-pressed={onStateSelect ? !!selected : undefined}
            onMouseEnter={() => {if(!heat || region)setHover(description)}} onMouseLeave={() => setHover(undefined)} onFocus={() => setHover(description)} onBlur={() => setHover(undefined)}
            onClick={() => { if (region && !region.excluded) onStateSelect?.(feature.id) }}
            onKeyDown={e => { if ((e.key === 'Enter' || e.key === ' ') && region && !region.excluded) { e.preventDefault(); onStateSelect?.(feature.id) } }}><title>{description.title + '\n' + description.lines.join('\n')}</title></path>
        })}
        {connections.filter(c => validPosition(...c.source) && validPosition(...c.target)).map(c => {
          const [a, b] = [project(c.source), project(c.target)]
          return <path key={c.id} data-connection="true" d={`M${a[0]} ${a[1]}L${b[0]} ${b[1]}`} className={`map-relationship ${c.nature}`} role="button" tabIndex={0} aria-label={c.label} onClick={() => onConnectionSelect?.(c.id)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onConnectionSelect?.(c.id) } }}><title>{c.label} · business association, not a route</title></path>
        })}
        {grouped.map((group) => {
          const value = group.markers.reduce((sum, m) => sum + m.value, 0), chosen = group.markers.some(m => city ? m.cityId===city : m.id === selected) || group.key === groupId
          const color = heatColour(value, maximum)
          const radius = ((heat?6:4) + Math.sqrt(Math.max(0, value) / maximum) * (heat?14:8)) / Math.sqrt(view.k), names = [...new Set(group.markers.map(m => m.name))].join(' / ')
          return <g key={group.key} data-marker="true" className={`city-marker ${chosen ? 'selected' : ''} ${group.markers[0].tone || 'teal'}`} transform={`translate(${group.point[0]} ${group.point[1]})`} role="button" tabIndex={0} aria-label={`${names}: ${display(value)} ${metricLabel}`} aria-pressed={chosen}
            onClick={() => {setHover(undefined);selectGroup(group)}} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectGroup(group) } }}
            onMouseEnter={() => setHover({ title: names, lines: [`${display(value)} ${metricLabel}`, ...(onCity?['Select to filter records by city']:group.markers.map(m => m.description || 'Shared city reference; not verified premises'))] })} onMouseLeave={() => setHover(undefined)}>
            <title>{names}: {value} {metricLabel}. Shared city reference; not a facility.</title>{heat && value>0 && <circle r={radius*2.25} fill={color} opacity=".16" pointerEvents="none"/>}<circle style={heat?{fill:color,opacity:.35}:undefined} r={radius + 5 / Math.sqrt(view.k)} className="city-halo" /><circle style={heat?{fill:color}:undefined} r={radius} className="city-core" /><circle r={1.6 / Math.sqrt(view.k)} fill="#fff" />
            {(chosen || named.has(group.key)) && <text x={radius + 5 / Math.sqrt(view.k)} y="4" className="city-label" style={{ fontSize: (heat ? 18 : compact ? 15 : 14) / Math.sqrt(view.k) }}>{group.markers[0].name}</text>}
          </g>
        })}
      </g>
    </svg>
    {!asset.available || failed ? <div className="map-availability" role="status"><strong>Map outline unavailable</strong><span>{asset.available ? 'The outline could not be read. The dots still show the right places.' : 'The dots still show the right places.'}</span>{asset.available && <button onClick={() => { if (url) assetCache.delete(url); setBoundary(undefined); setAttempt(x => x + 1) }}>Try the map again</button>}</div> : !features ? <div className="map-availability" role="status">Loading the map…</div> : null}
    {hover && <div className="map-tooltip" role="tooltip"><strong>{hover.title}</strong>{hover.lines.map((line, i) => <span key={i}>{line}</span>)}</div>}
    {!grouped.length && <p className="map-empty">No mapped cities in this selection.</p>}
    {onCity&&nearby.length>1&&<div className="ap-nearby" role="group" aria-label="Nearby cities">
      <strong>Choose a city</strong>
      {nearby.map(m=><button key={m.cityId} onClick={()=>{onCity(m.cityId!);setNearby([])}}>{m.name}</button>)}
      <button aria-label="Close city choices" onClick={()=>setNearby([])}>×</button>
    </div>}
    {selection && <div className="map-selection" aria-label="Selected geographic records"><strong>{selection.markers.length} associated record{selection.markers.length === 1 ? '' : 's'} at this city reference</strong>{selection.markers.map(marker => <button key={marker.id} onClick={() => (national ? onStateSelect : onSelect)?.(marker.id)}>{marker.name}{marker.description && <small>{marker.description}</small>}</button>)}</div>}
    <div className="map-legend">{heat?<span className="heat-key">0 <i/> {display(maximumValue)} {heat.label}</span>:<span><i className="legend-dot" /> A bigger dot means more {metricLabel} (up to {maximumValue})</span>}{onNationalView && <button onClick={() => { onNationalView(); setView(INITIAL_CAMERA) }}>Show all of India</button>}</div>
    <footer className="map-attribution">{features ? asset.attribution : 'City reference plane · no substitute national boundary'}{features && asset.terms && <><br />{asset.terms}</>}<br />City points: Wikidata CC0 / stored references · LGD administrative names · representative city locations, not verified premises · equirectangular display</footer>
  </section>
}

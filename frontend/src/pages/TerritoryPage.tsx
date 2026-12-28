import './territory.css'
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowUpRight, Building2, Compass, MapPin, Radio, Search, ShoppingBag, SlidersHorizontal } from 'lucide-react'
import { getTerritoryMetadata, getTerritoryWorkspace } from '../api/territoryIntelligence'
import type { TerritoryFilters } from '../api/territoryIntelligence'
import type { TerritoryMetrics, TerritoryQuery } from '../api/territoryTypes'
import { useAccountIntelligence } from '../hooks/useAccountIntelligence'
import { useWorkspace } from '../hooks/useWorkspace'
import { ErrorState, LoadingState } from '../components/Feedback'
import { utcInput, awareUTC } from '../lib/trajectoryFormat'
import { timestamp } from '../lib/accountFormat'
import { label } from '../lib/format'
import { exactMoney } from '../lib/territoryFormat'
import { nextNeedHref } from '../lib/nextNeedNavigation'
import { INDIA_STATES } from '../lib/indiaStates'
import type { MapRegion } from '../components/geography/IndiaMap'
const IndiaMap = lazy(() => import('../components/geography/IndiaMap'))

type Layer = 'accounts' | 'coverage' | 'engagement' | 'signals'
type TerritoryTab = 'map' | 'regions' | 'companies'
const layers = [
  { id: 'accounts', label: 'Companies', icon: Building2 },
  { id: 'coverage', label: 'Your customers', icon: ShoppingBag },
  { id: 'engagement', label: 'Website interest', icon: Compass },
  { id: 'signals', label: 'Public signals', icon: Radio },
] as const
const n = (value: number | undefined) => value ?? 0
const metric = (m: TerritoryMetrics, layer: Layer) =>
  n(layer === 'coverage' ? m.completed_customers : layer === 'engagement' ? m.event_count : layer === 'signals' ? m.eligible_signal_count : m.company_count)
const metricLabels = { accounts: 'accounts', coverage: 'completed customers', engagement: 'observed events', signals: 'eligible signals' }

function ReferenceEditor({ asOf, apply }: { asOf: string; apply: (value: string) => void }) {
  const [value, setValue] = useState(() => utcInput(asOf)), [error, setError] = useState('')
  return (
    <form className="territory-reference" onSubmit={(e) => {
      e.preventDefault()
      try {
        const next = awareUTC(value)
        if (Date.parse(next) < Date.parse('1990-01-01T00:00:00Z') || Date.parse(next) > Date.parse('2100-12-31T23:59:59Z')) {
          throw new Error('Choose a reference between 1990 and 2100 UTC.')
        }
        apply(next); setError('')
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : 'Invalid reference')
      }
    }}>
      <label>As of (UTC)<input aria-label="Territory reference UTC" type="datetime-local" step="1" required value={value} min="1990-01-01T00:00" max="2100-12-31T23:59:59" onChange={(e) => setValue(e.target.value)} /></label>
      <button className="button secondary">Use this date</button>
      {error && <span role="alert">{error}</span>}
    </form>
  )
}

export default function TerritoryPage() {
  const [params, setParams] = useSearchParams()
  const raw = params.toString()
  const asOf = params.get('as_of') || undefined
  const { refreshVersion } = useWorkspace()
  const [tab, setTab] = useState<TerritoryTab>('map')
  const [moreFilters, setMoreFilters] = useState(false)

  const loadMetadata = useCallback((signal: AbortSignal) => getTerritoryMetadata({ as_of: asOf }, signal), [asOf])
  const meta = useAccountIntelligence(`territory-options:${asOf}:${refreshVersion}`, true, loadMetadata)
  useEffect(() => {
    if (!asOf && meta.data) {
      setParams((previous) => {
        const next = new URLSearchParams(previous)
        next.set('as_of', meta.data!.as_of)
        next.set('reference_mode', meta.data!.reference_mode)
        return next
      }, { replace: true })
    }
  }, [asOf, meta.data, setParams])

  const filters = useMemo(() => {
    const p = new URLSearchParams(raw)
    const f: TerritoryFilters = { as_of: p.get('as_of') || undefined, page: Number(p.get('page') || 1), page_size: 10, group_by: 'city' }
    for (const key of ['supplier_id', 'state_id', 'city_id', 'pin_code', 'country_id', 'industry', 'role', 'product_id', 'category', 'q'] as const) {
      const v = p.get(key)
      if (v) f[key] = v
    }
    const relation = p.get('relationship')
    if (relation) f.relationship = relation as TerritoryQuery['relationship']
    return f
  }, [raw])

  const change = (values: Record<string, string | undefined>) =>
    setParams(() => {
      const next = new URLSearchParams(window.location.search)
      if (!('page' in values)) next.delete('page')
      for (const [k, v] of Object.entries(values)) { next.delete(k); if (v) next.set(k, v) }
      return next
    })

  const layer = (layers.some((x) => x.id === params.get('layer')) ? params.get('layer') : 'accounts') as Layer
  const load = useCallback((signal: AbortSignal) => getTerritoryWorkspace(filters, signal), [filters])
  const result = useAccountIntelligence(`territory:${JSON.stringify(filters)}:${refreshVersion}`, !!asOf, load)
  const data = result.data, metadata = meta.data
  const selected = data?.regions.items.find((r) => r.region.id === filters.city_id)
  const stateRegions: MapRegion[] = INDIA_STATES.map((state) => {
    const row = data?.states.items.find((r) => r.region.id === state.id)
    const excluded = !!filters.state_id && filters.state_id !== state.id
    return {
      id: state.id,
      name: state.name,
      value: data ? metric(row?.metrics || {}, layer) : null,
      excluded,
      metrics: data ? {
        Companies: n(row?.metrics.company_count),
        'Completed customers': n(row?.metrics.completed_customers),
        'Website actions': n(row?.metrics.event_count),
        'Current public signals': n(row?.metrics.eligible_signal_count),
      } : undefined,
    }
  })

  const selectState = (id: string) => change({ state_id: id, city_id: undefined })
  const [search, setSearch] = useState(() => params.get('q') || '')
  const clear = () => setParams((previous) => {
    const next = new URLSearchParams()
    for (const k of ['as_of', 'reference_mode', 'layer']) { const v = previous.get(k); if (v) next.set(k, v) }
    return next
  })

  const filterSelect = (title: string, key: string, options: Array<{ id: string; label: string }>, extra?: Record<string, string | undefined>) => (
    <label>
      {title}
      <select aria-label={`Territory ${title.toLowerCase()}`} value={params.get(key) || ''} onChange={(e) => change({ [key]: e.target.value, ...extra })}>
        <option value="">All {title.toLowerCase().replace(/y$/, 'ie')}s</option>
        {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
      </select>
    </label>
  )

  return (
    <div className="territory-workspace">
      <header className="territory-header">
        <div>
          <span className="eyebrow">Deep analysis</span>
          <div className="territory-title"><h1>Territory map</h1><span className="territory-live"><i /> Built-in map</span></div>
          <p>Explore one view at a time—map overview, state counts, or local companies.</p>
        </div>
        <div className="territory-reference-note"><Compass size={18} /><span>India, by city<small>Dots show cities, not exact addresses.</small></span></div>
      </header>

      {meta.error ? <ErrorState message={meta.error.message} onRetry={meta.retry} /> : !metadata ? <LoadingState message="Loading the map and filters…" /> : <>
        <section className="territory-control-panel">
          <div className="nx-simple-bar">
            {filterSelect('State', 'state_id', INDIA_STATES.map((s) => ({ id: s.id, label: s.name })), { city_id: undefined })}
            {filterSelect('City', 'city_id', metadata.cities.filter((c) => !filters.state_id || c.state_id === filters.state_id).map((c) => ({ id: c.id, label: c.name })))}
            <form className="territory-pin" key={filters.pin_code || 'empty'} style={{ margin: 0, flex: '1 1 200px' }} onSubmit={(event) => {
              event.preventDefault()
              const value = new FormData(event.currentTarget).get('pin_code')
              change({ pin_code: value ? String(value) : undefined })
            }}>
              <label htmlFor="territory-pin" style={{ margin: 0 }}>PIN code</label>
              <input id="territory-pin" name="pin_code" inputMode="numeric" maxLength={6} pattern="[1-9][0-9]{5}" title="Enter a six-digit Indian PIN starting with 1-9" placeholder="6 digits" defaultValue={filters.pin_code || ''} />
              <button type="submit">Apply</button>
              {filters.pin_code && <button type="button" onClick={() => change({ pin_code: undefined })}>Clear</button>}
            </form>
          </div>

          <div className="nx-filter-actions">
            <button type="button" aria-expanded={moreFilters} onClick={() => setMoreFilters((v) => !v)}>
              <SlidersHorizontal size={14} style={{ display: 'inline', marginRight: 6 }} />
              {moreFilters ? 'Hide extra filters ▲' : 'More filters & date (Supplier, Industry, Product) ▾'}
            </button>
            <button type="button" className="territory-clear" onClick={() => { setSearch(''); clear() }}>Reset all filters</button>
            <span style={{ marginLeft: 'auto', fontSize: 12 }}>As of {timestamp(asOf || metadata.as_of)}</span>
          </div>

          {moreFilters && (
            <div className="nx-more-filters nx-explain-in">
              <div className="territory-filters">
                {filterSelect('Supplier', 'supplier_id', metadata.suppliers.map((s) => ({ id: s.id, label: s.label.replace('Fictional Demo ', '') })))}
                {filterSelect('Industry', 'industry', metadata.industries.map((v) => ({ id: v, label: v })))}
                {filterSelect('Category', 'category', metadata.categories.map((v) => ({ id: v, label: v })), { product_id: undefined })}
                {filterSelect('Product', 'product_id', metadata.products.filter((p) => !filters.category || p.category === filters.category).map((p) => ({ id: p.id, label: p.label })))}
              </div>
              <ReferenceEditor key={asOf || metadata.as_of} asOf={asOf || metadata.as_of} apply={(value) => change({ as_of: value, reference_mode: 'explicit' })} />
            </div>
          )}
        </section>

        {result.error ? (
          <><ErrorState message={result.error.message} onRetry={result.retry} /><button className="button secondary" onClick={clear}>Reset territory filters</button></>
        ) : result.loading ? <LoadingState message="Reading regional accounts and stored commercial observations…" /> : data && <>
          <div className="nx-domain-tabs" role="group" aria-label="Territory sections">
            <button type="button" aria-pressed={tab === 'map'} onClick={() => setTab('map')}>Map &amp; overview</button>
            <button type="button" aria-pressed={tab === 'regions'} onClick={() => setTab('regions')}>States &amp; cities ({data.overview.city_count})</button>
            <button type="button" aria-pressed={tab === 'companies'} onClick={() => setTab('companies')}>Companies &amp; products ({data.companies.total})</button>
          </div>

          {tab === 'map' && (
            <div className="nx-explain-in">
              <div className="territory-cards">{[
                { label: 'Companies', value: n(data.overview.metrics.company_count), note: `${n(data.overview.metrics.location_count)} stored locations`, icon: Building2 },
                { label: 'Places covered', value: data.overview.city_count, note: `cities across ${data.overview.state_count} states`, icon: MapPin },
                { label: filters.supplier_id ? 'COMPLETED CUSTOMERS' : 'Completed orders', value: n(filters.supplier_id ? data.overview.metrics.completed_customers : data.overview.metrics.completed_order_count), note: filters.supplier_id ? 'attributed to selected supplier' : 'paid / fulfilled orders only', icon: ShoppingBag },
                { label: 'Public signals', value: n(data.overview.metrics.eligible_signal_count), note: `${n(data.overview.metrics.ineligible_signal_count)} ineligible · ${n(data.overview.metrics.active_requirement_count)} requirements`, icon: Radio },
              ].map(({ label: heading, value, note, icon: Icon }) => <article className="territory-stat" key={heading}><Icon size={17} /><span>{heading}</span><strong>{value.toLocaleString()}</strong><small>{note}</small></article>)}</div>

              <section className="territory-atlas-panel">
                <div className="territory-atlas-title"><div><span className="eyebrow">Map</span><h2>Companies across India</h2></div><span>{timestamp(data.overview.as_of)}</span></div>
                <div className="territory-layers" role="group" aria-label="Map intelligence layer">{layers.map(({ id, label: heading, icon: Icon }) => <button key={id} aria-pressed={layer === id} onClick={() => change({ layer: id, ...(id === 'coverage' && !filters.supplier_id ? { supplier_id: metadata.suppliers[0]?.id } : {}) })}><Icon size={14} />{heading}</button>)}</div>
                <div className="territory-atlas-grid">
                  <div>
                    <Suspense fallback={<LoadingState message="Opening geographic map…" />}><IndiaMap asset={metadata.map_asset} metricLabel={metricLabels[layer]} selected={filters.city_id || undefined} selectedState={filters.state_id || undefined} regions={stateRegions} onStateSelect={selectState} onNationalView={() => change({ state_id: undefined, city_id: undefined })} markers={data.regions.items.flatMap((r) => r.region.latitude != null && r.region.longitude != null ? [{ id: r.region.id, name: r.region.name, latitude: r.region.latitude, longitude: r.region.longitude, value: metric(r.metrics, layer), description: `${n(r.metrics.company_count)} accounts · ${n(r.metrics.event_count)} observed events`, tone: layer === 'signals' ? 'amber' : layer === 'engagement' ? 'violet' : layer === 'coverage' ? (n(r.metrics.completed_customers) > 0 ? 'teal' : n(r.metrics.stored_suggestion_companies) > 0 ? 'violet' : n(r.metrics.recorded_only_customers) > 0 ? 'amber' : 'blue') : 'teal' }] : [])} onSelect={(id) => change({ city_id: id })} /></Suspense>
                    <p className="territory-map-note">{layer === 'coverage' ? 'Dots count customers with completed orders in each city.' : layer === 'engagement' ? 'Dots count website actions by companies in each city.' : layer === 'signals' ? 'Dots count current public signals.' : 'Dots count companies in each city.'}</p>
                  </div>
                  <aside className="territory-region-panel" aria-label="Regional analysis">
                    <span className="eyebrow">Selected region</span>
                    <h3>{selected?.region.name || INDIA_STATES.find((s) => s.id === filters.state_id)?.name || 'India · all regions'}</h3>
                    <p>{selected?.region.state || 'Click any state or city dot on the map.'}</p>
                    {filters.city_id && <button className="territory-clear" onClick={() => change({ city_id: undefined })}>← All cities in this selection</button>}
                    <div className="territory-region-facts">{[
                      ['Accounts', data.overview.metrics.company_count],
                      ['Website actions', data.overview.metrics.event_count],
                      ['Suggested leads', data.overview.metrics.stored_suggestion_companies],
                      ['Buy from other suppliers', data.overview.metrics.other_supplier_customers],
                    ].map(([heading, value]) => <div key={String(heading)}><span>{heading}</span><strong>{n(value as number | undefined)}</strong></div>)}</div>
                    <small>Completed order value</small>
                    <p className="territory-value">{exactMoney(data.overview.metrics.purchase_totals || [])}</p>
                  </aside>
                </div>
              </section>
            </div>
          )}

          {tab === 'regions' && (
            <div className="nx-explain-in">
              <section className="geo-state-panel" aria-label="State and union territory analysis">
                <div className="geo-state-heading"><div><span className="eyebrow">By state</span><h2>States &amp; union territories</h2><p>Click a state to filter the whole view.</p></div><span>{metricLabels[layer]}</span></div>
                <div className="geo-state-cards">{stateRegions.filter((r) => !r.excluded && (r.value || 0) > 0).sort((a, b) => (b.value || 0) - (a.value || 0)).map((region) => <button key={region.id} aria-pressed={filters.state_id === region.id} onClick={() => selectState(region.id)}><span>{region.name}</span><strong>{region.value}</strong><small>{metricLabels[layer]}</small></button>)}</div>
                <details><summary>All 36 states and union territories</summary><div className="geo-state-cards">{stateRegions.map((region) => <button key={region.id} disabled={region.excluded} aria-pressed={filters.state_id === region.id} onClick={() => selectState(region.id)}><span>{region.name}</span><strong>{region.excluded ? '—' : region.value ?? 'Unavailable'}</strong><small>{region.excluded ? 'Filtered out' : metricLabels[layer]}</small></button>)}</div></details>
              </section>
              <section className="territory-city-directory"><h2>Cities in this selection</h2><div>{data.regions.items.map((r) => <button key={r.region.id} aria-pressed={r.region.id === filters.city_id} onClick={() => change({ city_id: r.region.id })}><span>{r.region.name}</span><strong>{metric(r.metrics, layer)}</strong><small>{metricLabels[layer]}</small></button>)}</div></section>
            </div>
          )}

          {tab === 'companies' && (
            <section className="territory-bottom-grid nx-explain-in">
              <div className="territory-company-panel panel">
                <div className="territory-panel-heading"><div><span className="eyebrow">Companies</span><h2>Companies in this area <small>{data.companies.total}</small></h2></div><select aria-label="Territory relationship" value={filters.relationship || 'all'} onChange={(e) => change({ relationship: e.target.value })}>{['all', 'completed_customer', 'recorded_order_only', 'stored_suggestion', 'other_supplier_customer', 'unattributed_orders', 'no_observed_relationship'].map((v) => <option key={v} value={v}>{label(v)}</option>)}</select></div>
                <form className="territory-search" onSubmit={(e) => { e.preventDefault(); change({ q: search.trim() || undefined }) }}><Search size={15} /><input aria-label="Search territory companies" placeholder="Search companies or industries…" value={search} onChange={(e) => setSearch(e.target.value)} /><button>Search</button></form>
                {!data.companies.items.length ? <p className="territory-empty">No accounts match these filters.</p> : data.companies.items.map((c) => <article className="territory-company" key={c.id}><div><Link to={c.account_href}>{c.legal_name}<ArrowUpRight size={13} /></Link><p>{c.industry || 'Industry unknown'} · {[...new Set(c.locations.map((l) => l.city || 'Unknown city'))].join(', ') || 'Location unavailable'}</p><div className="territory-badges">{c.relationship_states.map((s) => <span key={s}>{label(s)}</span>)}</div></div><div><strong>{c.completed_order_count} completed</strong><small>{c.event_count} events · {c.eligible_signal_count} signals</small><Link to={`${c.account_href}&tab=trajectory`}>History ↗</Link><Link to={nextNeedHref(c.id, data.overview.as_of, { supplier_id: filters.supplier_id || undefined })}>Next needs ↗</Link></div></article>)}
                <div className="territory-pagination"><span>Page {data.companies.page} of {data.companies.total_pages || 1} · {data.companies.total} accounts</span><div><button disabled={data.companies.page <= 1} onClick={() => change({ page: String(data.companies.page - 1) })}>Previous</button><button disabled={data.companies.page >= data.companies.total_pages} onClick={() => change({ page: String(data.companies.page + 1) })}>Next</button></div></div>
              </div>
              <div className="territory-product-panel panel"><span className="eyebrow">Products</span><h2>Purchases &amp; engagement</h2><p>Click a product to filter the map by it.</p>{data.products.items.map((p) => <article key={p.id}><button onClick={() => change({ product_id: p.id })}>{p.name}</button><small>{p.category} · {p.sku}</small><div><span>{p.completed_order_count} orders</span><span>{p.event_count} events</span><span>{p.requirement_match_count} matches</span></div><small>{exactMoney(p.purchase_totals)}</small></article>)}</div>
            </section>
          )}
        </>}
      </>}
    </div>
  )
}

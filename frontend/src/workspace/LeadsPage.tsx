import { useState } from 'react'
import { comparisonIds, tieBreak } from './compare'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowDown, ArrowRight, ArrowUp, ArrowUpDown, ChevronRight, Columns2, Info, Radar, Search, SlidersHorizontal, X } from 'lucide-react'
import { loadLeads, type Discovery, type Lead, type Pipeline } from '../api/workspace'
import { useApi } from '../hooks/useApi'
import { useWorkspace } from '../hooks/useWorkspace'
import { day, industryOf, place, useTitle } from './format'
import { Empty, Loaded } from './parts'
import { ErrorState } from '../components/Feedback'
import { Hint, Introduction, Score } from './LeadInfo'
import { LeadAnalytics } from './LeadAnalytics'
import { Comparison, LeadDrawer, PipelineEditor, StageOptions } from './LeadDetails'
import { IndustryReport } from './IndustryReport'
import './discovery.css'
import './industry.css'

const initial = { search: '', priority: '', stage: '', industry: '', city: '', state: '', product: '', min: '', max: '' }
const pageSize = 20
const headings = ['Company', 'Industry', 'Location', 'Lead score', 'Product interest', 'Last activity', 'Stage']
const values = [(l: Lead) => l.name, (l: Lead) => l.industry ?? '', place, (l: Lead) => l.score,
  (l: Lead) => l.interest ?? '', (l: Lead) => l.last_activity?.date ?? '', (l: Lead) => l.pipeline.stage]

export default function LeadsPage() {
  useTitle('Lead Discovery')
  const { refreshVersion, refresh } = useWorkspace()
  const state = useApi('ws-leads:' + refreshVersion, loadLeads)
  return (
    <Loaded state={state} retry={refresh}>
      {(data) =>
        !Array.isArray(data.benchmarks) || !Array.isArray(data.factors) || !data.bands ? (
          <ErrorState
            message="The running backend returned an older Lead Discovery format. Restart the NexTrace server (python start.py) and refresh."
            onRetry={refresh}
          />
        ) : (
          <Board data={data} />
        )
      }
    </Loaded>
  )
}

function Board({ data }: { data: Discovery }) {
  const [params, setParams] = useSearchParams()
  const initialSelection = comparisonIds(data.items, params.get('compare'))
  const [intro, setIntro] = useState(false)
  const [saved, setSaved] = useState<Record<number, Pipeline>>({})
  const [filters, setFilters] = useState(initial)
  const [more, setMore] = useState(false)
  const [shown, setShown] = useState(pageSize)
  const [selected, setSelected] = useState<number[]>(initialSelection)
  const [comparing, setComparing] = useState(initialSelection.length > 1)
  function closeComparison() {
    setComparing(false)
    if (params.has('compare')) {
      const next = new URLSearchParams(params)
      next.delete('compare')
      setParams(next, { replace: true })
    }
  }
  const [report, setReport] = useState(false)
  const [evidence, setEvidence] = useState(false)
  const [detail, inspect] = useState<number | null>(null)
  const [sort, setSort] = useState({ index: 3, desc: true })
  const items = data.items.map(l => saved[l.id] ? { ...l, pipeline: saved[l.id] } : l)
  const picked = items.filter(l => selected.includes(l.id))
  const active = items.find(l => l.id === detail)
  const rank = new Map(data.items.map((l, i) => [l.id, i]))
  function tied(l: Lead) {
    const i = rank.get(l.id)!, above = data.items[i - 1]
    return above?.score === l.score ? 'Same score as #' + i + ', which goes first because of ' + (tieBreak(above, l) ?? 'its place in the records') + '.' : undefined
  }
  const full = picked.length === 3
  function update(part: Partial<typeof initial>) {
    setFilters({ ...filters, ...part })
    setShown(pageSize)
  }
  function toggle(id: number) {
    if (selected.includes(id)) {
      setSelected(selected.filter(other => other !== id))
      if (picked.length <= 2) closeComparison()
    } else if (!full) setSelected([...selected, id])
  }
  function clear() { closeComparison(); setSelected([]) }
  function save(id: number, pipeline: Pipeline) { setSaved(old => ({ ...old, [id]: pipeline })) }
  function changeSort(index: number) { setSort({ index, desc: sort.index === index ? !sort.desc : index === 3 || index === 5 }) }
  function choices(key: 'industry' | 'state' | 'city' | 'product', label: string) {
    const options = key === 'product' ? items.flatMap(l => l.offers.map(o => o.name))
      : items.filter(l => key !== 'city' || !filters.state || l.state === filters.state).map(l => l[key]?.trim())
    if (key === 'industry') options.push(...data.benchmarks.map(b => b.industry))
    return <select aria-label={label} value={filters[key]} onChange={e => update({ [key]: e.target.value, ...(key === 'state' ? { city: '' } : {}) })}>
      <option value="">{label}</option>{[...new Set(options.filter(Boolean))].sort().map(v => <option key={v}>{v}</option>)}</select>
  }
  const f = filters
  const population = items.filter(l => l.name.toLowerCase().includes(f.search.trim().toLowerCase())
    && (!f.stage || l.pipeline.stage === f.stage) && (!f.industry || l.industry?.trim() === f.industry)
    && (!f.state || l.state === f.state) && (!f.city || l.city === f.city)
    && (!f.product || l.offers.some(o => o.name === f.product))
    && l.score >= Number(f.min) && (!f.max || l.score <= Number(f.max)))
  const rows = population.filter(l => !f.priority || l.priority === f.priority)
  const top = rows[0]
  // Stable sort retains the backend's evidence tie-breaks.
  const get = values[sort.index]
  rows.sort((a, b) => (sort.desc ? -1 : 1) * (get(a) === get(b) ? 0 : get(a) < get(b) ? -1 : 1))
  const extras = [f.city, f.state, f.product, f.min, f.max].filter(Boolean).length
  const canCompare = picked.length >= 2
  return <div className={'ld' + (picked.length ? ' selecting' : '')}>
    <header className="ld-head ld-line">
      <h1>Lead Discovery</h1>
      <button className="ld-btn" onClick={() => setIntro(true)}><Info size={16} /> How it works</button>
    </header>
    {top && <section className="ld-spotlight" aria-label="Top lead">
      <div className="ld-ring" style={{ backgroundImage: 'conic-gradient(var(--ws-accent) ' + Math.max(0, Math.min(100, top.score)) + '%, var(--ws-line) 0)' }}>
        <div><strong>{top.score}</strong><span>out of 100</span></div>
      </div>
      <div className="ld-pick">
        <span><Radar size={16} /> Highest score in your results</span>
        <h2>{top.name}</h2>
        <p>{[industryOf(top), place(top), top.interest].filter(Boolean).join(' · ')}</p>
      </div>
      <div className="ld-controls">
        <button className="ld-btn" onClick={() => inspect(top.id)}>Review lead <ArrowRight size={16} /></button>
        {rows.length > 1 && <button className="ld-btn" onClick={() => {
          setSelected(comparisonIds(population, 'top', f.priority))
          setComparing(true)
        }}><Columns2 size={16} /> Compare the top {Math.min(3, rows.length)}</button>}
      </div>
    </section>}
    <button className="ld-text ld-jump" onClick={() => document.querySelector<HTMLInputElement>('.ld-search input')?.focus()}>
      Jump to search and filters <ArrowDown size={15} />
    </button>
    <LeadAnalytics industry={f.industry} filter={industry => update({ industry })} explore={() => setReport(true)} data={data} population={population} priority={f.priority} choose={priority => update({ priority })} />
    <section className="ld-results" aria-label="Lead results">
      <div className="ld-controls ld-filter">
        <label className="ld-search"><Search size={17} /><input type="search" aria-label="Search companies" placeholder="Search by company name" value={f.search} onChange={e => update({ search: e.target.value })} /></label>
        {choices('industry', 'Industry')}
        <select aria-label="Priority" value={f.priority} onChange={e => update({ priority: e.target.value })}>
          <option value="">All priorities</option>{Object.keys(data.bands).map(name => <option key={name}>{name}</option>)}</select>
        <select aria-label="Pipeline stage" value={f.stage} onChange={e => update({ stage: e.target.value })}>
          <option value="">All stages</option><StageOptions /></select>
        <button className="ld-btn" aria-expanded={more} onClick={() => setMore(!more)}><SlidersHorizontal size={15} /> More filters{extras ? ' (' + extras + ')' : ''}</button>
        <button className="ld-text" onClick={() => update(initial)}>Clear filters</button>
      </div>
      {more && <div className="ld-controls ld-filter extra">{choices('state', 'State')}{choices('city', 'City')}{choices('product', 'Product interest')}
        <label>Score <input type="number" min={0} max={100} aria-label="Minimum score" placeholder="0" value={f.min} onChange={e => update({ min: e.target.value })} /> to
          <input type="number" min={0} max={100} aria-label="Maximum score" placeholder="100" value={f.max} onChange={e => update({ max: e.target.value })} /></label></div>}
      {f.industry && <button className="ir-chip" aria-label={'Remove industry filter ' + f.industry} onClick={() => update({ industry: '' })}>
        Industry · {f.industry} <X size={14} /></button>}
      <div className="ld-line ld-count"><div aria-live="polite"><b>{rows.length} lead{rows.length === 1 ? '' : 's'}</b>
        <span> · {full ? 'Remove a company to select another.' : 'Select 2 or 3 to compare.'}</span></div>
        <div>Sort by <select aria-label="Sort by" value={sort.index} onChange={e => changeSort(Number(e.target.value))}>
          {headings.map((h, i) => <option key={h} value={i}>{h}</option>)}</select>
          <button aria-label="Reverse sort" className="ld-icon" onClick={() => changeSort(sort.index)}>{sort.desc ? <ArrowDown size={15} /> : <ArrowUp size={15} />}</button>
          <Hint label="About sorting">Score ties use buying intent, latest eligible activity, public signal count, product interaction count, then stable company ID. Comparisons always use this ranking.</Hint></div>
      </div>
      {!rows.length ? <Empty title={f.industry ? 'No prospective companies currently match this industry.' : items.length ? 'No matching leads' : 'No leads yet'}>
        {items.length ? 'Change or clear the filters to see more companies.' : <>Companies need a positive score and no recorded order with you or an unknown seller. <Link to="/data">Review data</Link></>}</Empty>
        : <div className="ld-table"><table aria-label="Leads"><thead><tr><th aria-label="Compare" />
          {headings.map((h, i) => <th key={h} scope="col" aria-sort={sort.index === i ? sort.desc ? 'descending' : 'ascending' : 'none'}>
            <button onClick={() => changeSort(i)}>{h}{sort.index === i ? sort.desc ? <ArrowDown size={13} /> : <ArrowUp size={13} /> : <ArrowUpDown size={12} />}</button>
          </th>)}<th aria-label="Details" /></tr></thead>
          <tbody>{rows.slice(0, shown).map(l => <tr key={l.id}>
            <td><input type="checkbox" aria-label={'Compare ' + l.name} checked={selected.includes(l.id)} disabled={full && !selected.includes(l.id)} onChange={() => toggle(l.id)} /></td>
            <td><div className="ld-company"><span className="ld-rank" title="Rank among all leads">#{rank.get(l.id)! + 1}</span><button className="ld-name" onClick={() => inspect(l.id)}>{l.name}</button></div></td>
            <td>{industryOf(l) || 'Unknown'}{l.industry_issue && <Hint label="Industry information">{l.industry_issue}</Hint>}</td>
            <td>{l.city || 'Unknown'}<small>{l.state}</small></td>
            <td><Score lead={l} open={() => inspect(l.id)} note={tied(l)} /></td>
            <td>{l.interest ? <><span>{l.interest}</span><Hint label={'Product relevance for ' + l.name}>{l.offers[0].basis} · {l.offers[0].evidence.text} · {day(l.offers[0].evidence.date)}</Hint></> : 'Unknown'}</td>
            <td>{l.last_activity ? <>{day(l.last_activity.date)}<small>{l.last_activity.text.split(' · ')[0]}</small></> : 'None recorded'}</td>
            <td><PipelineEditor lead={l} saved={save} compact /></td>
            <td><button className="ld-icon" aria-label={'View details for ' + l.name} onClick={() => inspect(l.id)}><ChevronRight size={18} /></button></td>
          </tr>)}</tbody></table>
          {rows.length > shown && <button className="ld-btn ld-more" onClick={() => setShown(shown + pageSize)}>Show more ({rows.length - shown} left)</button>}
        </div>}
    </section>
    {!!picked.length && <aside className="ld-tray" aria-label="Selected leads">
      <strong>{picked.length}/3</strong><div>{picked.map(l => <button key={l.id} aria-label={'Remove ' + l.name} onClick={() => toggle(l.id)}><span>{l.name}</span><X size={14} /></button>)}</div>
      <button className="ld-text" onClick={clear}>Clear selection</button>
      <button className="ld-btn primary" disabled={!canCompare} onClick={() => setComparing(true)}>Compare leads</button>
      {full && <small role="status">Maximum 3 companies. Remove one to change your selection.</small>}
    </aside>}
    {report && <IndustryReport data={data} initialIndustry={f.industry} selected={selected} toggle={toggle}
      close={() => setReport(false)} suspended={!!active || comparing}
      inspect={(id, records) => { setEvidence(records); inspect(id) }} compare={() => setComparing(true)} />}
    {intro && <Introduction data={data} close={() => setIntro(false)} />}
    {comparing && canCompare && <Comparison suspended={!!active} fromReport={report} leads={picked} close={closeComparison} remove={toggle}
      clear={clear} inspect={inspect} add={() => { closeComparison(); if (!report) document.querySelector<HTMLInputElement>('.ld-search input')?.focus() }} />}
    {active && <LeadDrawer key={active.id} data={data} lead={active} saved={save} evidence={evidence} fromReport={report} close={() => { inspect(null); setEvidence(false) }}
      full={full} selected={selected.includes(active.id)} toggle={() => toggle(active.id)} />}
  </div>
}

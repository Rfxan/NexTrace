import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ChartNoAxesCombined, Database, Info, ListChecks, ScanSearch, Target, X } from 'lucide-react'
import type { Discovery, Lead, Observation } from '../api/workspace'
import { day } from './format'

/** The browser's top layer avoids clipping in scrolling tables and modal dialogs. */
export function Hint({ label, children, trigger, wide = false }: {
  label: string; children: ReactNode; trigger?: ReactNode; wide?: boolean
}) {
  const id = useId(), anchor = useRef<HTMLButtonElement>(null), panel = useRef<HTMLDivElement>(null)
  const timer = useRef<number>(0)
  const [mode, setMode] = useState<'open' | 'pinned' | null>(null)
  const enter = () => { clearTimeout(timer.current); setMode(old => old || 'open') }
  const leave = () => {
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      if (!panel.current?.contains(document.activeElement)) setMode(old => old === 'pinned' ? old : null)
    }, 190)
  }
  useLayoutEffect(() => {
    if (!mode) return
    const box = panel.current!, button = anchor.current!
    box.showPopover()
    function place() {
      const r = button.getBoundingClientRect(), w = box.offsetWidth, h = box.offsetHeight
      const y = r.bottom + 7 + h <= innerHeight ? r.bottom + 7 : r.top - h - 7
      box.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + 'px'
      box.style.top = Math.max(8, Math.min(innerHeight - h - 8, y)) + 'px'
    }
    function dismiss(event: Event) {
      if (!button.contains(event.target as Node) && !box.contains(event.target as Node)) setMode(null)
    }
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault()
        if (box.contains(document.activeElement)) button.focus({ preventScroll: true })
        setMode(null)
      }
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(box)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('focusin', dismiss)
    document.addEventListener('keydown', escape)
    return () => {
      clearTimeout(timer.current)
      observer.disconnect()
      box.hidePopover()
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('focusin', dismiss)
      document.removeEventListener('keydown', escape)
    }
  }, [mode])
  return <><button ref={anchor} type="button" aria-expanded={!!mode} aria-controls={id} aria-label={label}
    className={trigger ? 'ld-trigger' : 'ld-info'} onFocus={enter} onBlur={leave}
    onPointerEnter={e => { if (e.pointerType === 'mouse') enter() }} onPointerLeave={leave}
    onClick={() => setMode(mode === 'pinned' ? null : 'pinned')}>{trigger ?? <Info size={15} />}</button>
    {mode && <div id={id} ref={panel} popover="manual" role="dialog" aria-label={label}
      className={'ld-pop' + (wide ? ' wide' : '')} onPointerEnter={enter} onPointerLeave={leave}
      onClick={e => { if ((e.target as Element).closest('a,button')) setMode(null) }}>
      {children}
    </div>}</>
}

export function Overlay({ title, children, close, variant = '', subtitle, suspended = false }: {
  title: string; children: ReactNode; close: () => void; variant?: string; subtitle?: string; suspended?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const description = useId()
  const lastFocus = useRef<HTMLElement | null>(null)
  useLayoutEffect(() => {
    const dialog = ref.current!
    if (suspended) return
    const opener = document.activeElement
    dialog.showModal()
    lastFocus.current?.focus({ preventScroll: true })
    return () => {
      if (dialog.contains(document.activeElement)) lastFocus.current = document.activeElement as HTMLElement
      dialog.close()
      if (opener instanceof HTMLElement) opener.focus({ preventScroll: true })
    }
  }, [suspended])
  return <dialog ref={ref} aria-label={title} aria-describedby={subtitle ? description : undefined} className={'ld-dialog ' + variant} onCancel={e => { e.preventDefault(); close() }}
    onClick={e => { if (e.target === ref.current) close() }}>
    <div className="ld-inside">
      <header className="ld-line"><div><h2>{title}</h2>{subtitle && <small id={description}>{subtitle}</small>}</div><button aria-label="Close" className="ld-icon" onClick={close}><X size={20} /></button></header>
      {children}
    </div>
  </dialog>
}

const steps = [
  [Database, 'Collect', 'We use available sales history, customer records, catalogues, website activity and public business signals.'],
  [ListChecks, 'Clean and organise', 'We validate records, link matching identities and flag uncertain matches for review.'],
  [ChartNoAxesCombined, 'Establish benchmarks', 'Completed sales reveal your top industries and how many customers they represent.'],
  [ScanSearch, 'Evaluate opportunities', 'Four factors contribute up to 100 points. Missing evidence adds zero.'],
  [Target, 'Rank and recommend', 'Review eligible companies in score order, see supporting evidence and decide what to do next.'],
] as const

export function Introduction({ data, close }: { data: Discovery; close: () => void }) {
  const [skip, setSkip] = useState(() => {
    try { return !!localStorage.getItem('ld-skip') } catch { return false }
  })
  useEffect(() => {
    try { sessionStorage.setItem('ld-seen', '1') } catch { /* storage may be disabled */ }
  }, [])
  function finish() {
    try {
      if (skip) localStorage.setItem('ld-skip', '1')
      else localStorage.removeItem('ld-skip')
    } catch { /* dismissal still works */ }
    close()
  }
  return <Overlay title="How Lead Discovery Works" close={finish} variant="intro">
    <p className="ld-muted">Understand how NexTrace turns business data into prioritised sales opportunities.</p>
    <ol>{steps.map(([Icon, name, description], i) => <li key={name}>
      <span className="ld-step"><Icon size={19} /></span>
      <div><h3>{i + 1}. {name}</h3><p>{description}</p>
        {i === 3 && <><div className="ld-weights">{data.factors.map(f => <b key={f.name} style={{ width: f.maximum + '%' }}>{f.maximum}%</b>)}</div>
          <div className="ld-key">{data.factors.map(f => <span key={f.name}>{f.name} <b>{f.maximum}%</b></span>)}</div></>}
      </div></li>)}</ol>
    <p className="ld-note">Scores represent available commercial evidence, not a guaranteed probability of purchase.</p>
    <footer className="ld-line"><label><input type="checkbox" checked={skip} onChange={e => setSkip(e.target.checked)} /> Don’t show again</label>
      <button className="ld-btn primary" onClick={finish}>Explore Leads</button></footer>
  </Overlay>
}

export function Evidence({ item }: { item: Observation }) {
  return <div>{item.text}<small>{item.source} · {day(item.date)} · {new Date(item.date).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })} IST</small></div>
}

export function Breakdown({ lead, open }: { lead: Lead; open?: () => void }) {
  return <div className="ld-breakdown">
    <div className="ld-line"><b>Lead score · {lead.score}/100</b><span className="ld-badge" data-priority={lead.priority}>{lead.priority}</span></div>
    {lead.components.map(f => <div className="ld-factor" key={f.key}>
      <div className="ld-line"><strong>{f.name}{!open && <Hint label={f.name}>{f.rule}</Hint>}</strong><b>{f.points}/{f.maximum}</b></div>
      <div className="ld-track"><i style={{ width: f.points / f.maximum * 100 + '%' }} /></div>
      {!open && <><p>{f.reason}</p>{!!f.records.length &&
        <details><summary>{f.records.length} supporting record{f.records.length === 1 ? '' : 's'}</summary>
          {f.records.map((item, i) => <Evidence key={i} item={item} />)}</details>}</>}
    </div>)}
    <div className="ld-line"><b>{lead.components.map(f => f.points).join(' + ')} = {lead.score}</b>
      {open && <button className="ld-text" onClick={open}>View supporting evidence</button>}</div>
  </div>
}

export function Score({ lead, open }: { lead: Lead; open: () => void }) {
  return <div className="ld-score" data-priority={lead.priority}>
    <div><b>{lead.score}</b><span>/100</span><Hint label={'Score calculation for ' + lead.name} wide>
      <Breakdown lead={lead} open={open} /></Hint></div>
    <span className="ld-badge">{lead.priority}</span>
  </div>
}

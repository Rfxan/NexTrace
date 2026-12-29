import { useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Info, X } from 'lucide-react'
import type { Discovery, Lead, Observation } from '../api/workspace'
import { RUNS, steadiness, SWING } from './compare'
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

const SHORT: Record<string, string> = { intent: 'Asked', signals: 'News', engagement: 'Looking', industry: 'Industry' }

/** The four parts of a score, drawn to scale out of 100. */
function Stack({ lead }: { lead: Lead }) {
  return <span className="ld-stack" aria-hidden>{lead.components.map(c => <i key={c.key} data-factor={c.key} style={{ width: c.points + '%' }} />)}</span>
}

function Parts({ lead }: { lead: Lead }) {
  return <div className="ld-parts"><Stack lead={lead} />
    <ul aria-label={'Points for ' + lead.name}>{lead.components.map(c => <li key={c.key} data-factor={c.key} data-none={!c.points || undefined}>
      <b>{c.points}</b><span>{SHORT[c.key] ?? c.name}</span></li>)}</ul>
  </div>
}

export function Introduction({ data, close }: { data: Discovery; close: () => void }) {
  const top = data.items[0], bands = Object.entries(data.bands)
  const test = useMemo(() => steadiness(data.items), [data.items])
  return <Overlay title="How the ranking works" close={close} variant="intro">
    <section><h3>1. Four questions make 100 points</h3>
      <div className="ld-weights">{data.factors.map(f => <b key={f.name} style={{ width: f.maximum + '%' }}>{f.maximum}</b>)}</div>
      <ul className="ld-rules">{data.factors.map((f, i) => <li key={f.name}><b>{QUESTIONS[i]}</b> {f.rule}</li>)}</ul></section>
    {top && <section><h3>2. Add them up</h3><p>{top.name}: <b>{top.components.map(c => c.points).join(' + ')} = {top.score}</b></p><Parts lead={top} /></section>}
    <section><h3>3. Highest score goes first</h3>
      <p>{bands.map(([name, min], i) => name + ' ' + (min || 1) + '–' + (i ? bands[i - 1][1] - 1 : 100)).join(' · ')}</p>
      <p>If scores are equal, stronger buying intent goes first, then more recent activity.</p></section>
    {data.items.length > 1 && <section className="ld-note"><h3>Is the order steady?</h3>
      <p>We chose these weights by judgement, so we test them. We change all four at random by up to {SWING * 100}%, {RUNS.toLocaleString('en-IN')} times.</p>
      <Steady name={top.name + ' stayed first'} share={test.first / RUNS} text={test.first.toLocaleString('en-IN') + ' of ' + RUNS.toLocaleString('en-IN')} />
      {data.items.length > test.size && <Steady name={'Top ' + test.size + ' that stayed in the top ' + test.size} share={test.kept / test.size} text={test.kept.toFixed(1) + ' of ' + test.size + ' on average'} />}
      <p>This shows how steady the order is. It does not show who will buy.</p></section>}
  </Overlay>
}

const QUESTIONS = ['Did they ask to buy?', 'Is something happening there?', 'Are they looking at products?', 'Do similar companies buy from us?']

function Steady({ name, share, text }: { name: string; share: number; text: string }) {
  return <div className="ld-steady"><div className="ld-line"><span>{name}</span><b>{text}</b></div><div className="ld-track"><i style={{ width: 100 * share + '%' }} /></div></div>
}

export function Evidence({ item }: { item: Observation }) {
  return <div>{item.text}<small>{item.source} · {day(item.date)} · {new Date(item.date).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })} IST</small></div>
}

export function Breakdown({ lead, open, note }: { lead: Lead; open?: () => void; note?: string }) {
  return <div className="ld-breakdown">
    <div className="ld-line"><b>Lead score · {lead.score}/100</b><span className="ld-badge" data-priority={lead.priority}>{lead.priority}</span></div>
    {lead.components.map(f => <div className="ld-factor" key={f.key} data-factor={f.key}>
      <div className="ld-line"><strong>{f.name}{!open && <Hint label={f.name}>{f.rule}</Hint>}</strong><b>{f.points}/{f.maximum}</b></div>
      <div className="ld-track"><i style={{ width: f.points / f.maximum * 100 + '%' }} /></div>
      {!open && <><p>{f.reason}</p>{!!f.records.length &&
        <details><summary>{f.records.length} supporting record{f.records.length === 1 ? '' : 's'}</summary>
          {f.records.map((item, i) => <Evidence key={i} item={item} />)}</details>}</>}
    </div>)}
    <div className="ld-line"><b>{lead.components.map(f => f.points).join(' + ')} = {lead.score}</b>
      {open && <button className="ld-text" onClick={open}>View supporting evidence</button>}</div>
    {note && <p className="ld-tie">{note}</p>}
    {!open && <>
      {lead.components.some(f => f.points < f.maximum) && <details><summary>What would change this score?</summary><ul className="ld-list">{lead.components.filter(f => f.points < f.maximum).map(f =>
        <li key={f.key}><b>{f.name}, up to {f.maximum - f.points} more:</b> {f.rule}</li>)}</ul></details>}
      <details><summary>Why these weights?</summary><p>A direct request says the most about buying, so it can earn the most. These are business rules we set. They were not learned from past sales, and the score is not a chance of buying.</p></details></>}
  </div>
}

/** A number and a bar. The points behind them open on hover, focus or tap. */
export function Score({ lead, open, note }: { lead: Lead; open: () => void; note?: string }) {
  return <div className="ld-score" data-priority={lead.priority}>
    <Hint label={'Score calculation for ' + lead.name} wide trigger={<><span><b>{lead.score}</b>/100</span><Stack lead={lead} /></>}>
      <Breakdown lead={lead} open={open} note={note} /></Hint>
    <span className="ld-badge">{lead.priority}</span>
  </div>
}

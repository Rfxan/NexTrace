import { useId, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { Month } from '../api/workspace'
import { rupees } from './format'
import type { Part, Tone } from './shares'

/** Small charts for the sales pages. Every figure is also readable as text, so colour never carries it alone. */

export function Card({ title, big, note, children, className = '' }: { title: string; big?: ReactNode; note?: ReactNode; children?: ReactNode; className?: string }) {
  return <section className={`ws-card ${className}`}><h2>{title}</h2>{big !== undefined && <p className="ws-big">{big}</p>}{note && <p className="ws-card-note">{note}</p>}{children}</section>
}

export function Donut({ parts, middle, unit }: { parts: Part[]; middle: string; unit: string }) {
  const [on, setOn] = useState<string | null>(null)
  const total = parts.reduce((sum, p) => sum + p.value, 0) || 1, r = 42, round = 2 * Math.PI * r
  const share = (p: Part) => `${Math.round(p.value / total * 100)}%`
  const active = parts.find((p) => p.name === on), drawn = parts.filter((p) => p.value > 0)
  const starts = drawn.map((_, i) => drawn.slice(0, i).reduce((sum, p) => sum + p.value, 0) / total * round)
  return <div className="ws-donut">
    <svg viewBox="0 0 108 108" aria-hidden>{drawn.map((p, i) => <circle key={p.name} cx="54" cy="54" r={r} className={`line-${p.tone}`} opacity={on && on !== p.name ? .35 : 1}
      strokeDasharray={`${Math.max(1, p.value / total * round - (drawn.length > 1 ? 2 : 0))} ${round}`} strokeDashoffset={-starts[i]} transform="rotate(-90 54 54)" onPointerEnter={() => setOn(p.name)} onPointerLeave={() => setOn(null)} />)}
      <text x="54" y="53" className="big">{active ? share(active) : middle}</text><text x="54" y="67">{active ? 'of total' : unit}</text></svg>
    <ul>{parts.map((p) => { const label = <><i className={`fill-${p.tone}`} /><span>{p.name}</span><b>{p.text ?? share(p)}</b></>
      return <li key={p.name} onPointerEnter={() => setOn(p.name)} onPointerLeave={() => setOn(null)}>{p.to ? <Link to={p.to}>{label}</Link> : <div>{label}</div>}</li> })}</ul>
  </div>
}

const monthName = (key: string, style: 'short' | 'long' = 'short') => new Date(`${key}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: style, timeZone: 'UTC', ...(style === 'long' ? { year: 'numeric' } : {}) })
export function MonthBars({ months, label }: { months: Month[]; label: string }) {
  const [on, setOn] = useState<number | null>(null)
  const values = months.map((m) => Number(m.value_paise)), top = Math.max(...values, 1), best = values.indexOf(top)
  const shown = on ?? best, m = months[shown], w = 300 / months.length, h = 84
  return <figure className="ws-months"><figcaption>{top > 1 ? <><b>{monthName(m.month, 'long')}</b> {rupees(m.value_paise)} from {m.orders} {m.orders === 1 ? 'order' : 'orders'}{on === null && ', the best month'}</> : 'No sales in the last 12 months'}</figcaption>
    <svg viewBox={`0 0 300 ${h + 16}`} aria-hidden onPointerLeave={() => setOn(null)}><line x1="0" x2="300" y1={h} y2={h} className="axis" />
      {months.map((x, i) => { const tall = values[i] ? Math.max(3, values[i] / top * (h - 6)) : 0, left = i * w + (w - 15) / 2
        return <g key={x.month} onPointerEnter={() => setOn(i)} onPointerDown={() => setOn(i)}><rect x={i * w} y="0" width={w} height={h + 16} fill="transparent" />
          {tall > 0 && <path className={i === shown ? 'fill-accent' : 'fill-c1'} d={`M${left} ${h}v${-(tall - 3)}q0 -3 3 -3h9q3 0 3 3v${tall - 3}z`} />}
          <text x={i * w + w / 2} y={h + 13}>{monthName(x.month).slice(0, 3)}</text></g> })}</svg>
    <table className="ws-hidden"><caption>{label}</caption><tbody>{months.map((x) => <tr key={x.month}><th scope="row">{monthName(x.month, 'long')}</th><td>{rupees(x.value_paise)}</td></tr>)}</tbody></table></figure>
}

/** One bar split into its parts, with a key that carries the numbers. */
export function Split({ parts, legend = true, label }: { parts: Part[]; legend?: boolean; label: string }) {
  const total = parts.reduce((sum, p) => sum + p.value, 0) || 1
  return <div className="ws-split"><div className="ws-split-bar" role="img" aria-label={`${label}: ${parts.map((p) => `${p.name} ${p.value}`).join(', ')}`}>
    {parts.filter((p) => p.value > 0).map((p) => <i key={p.name} title={`${p.name}: ${p.value} of ${total}`} className={`fill-${p.tone}`} style={{ flexGrow: p.value }} />)}</div>
    {legend && <ul>{parts.map((p) => <li key={p.name}><i className={`fill-${p.tone}`} />{p.name} <b>{p.text ?? p.value}</b></li>)}</ul>}</div>
}

export function Meter({ value, tone = 'c1' }: { value: number; tone?: Tone }) {
  return <i className="ws-meter" aria-hidden><i className={`fill-${tone}`} style={{ width: value > 0 ? `${Math.max(2, Math.min(100, value * 100))}%` : 0 }} /></i>
}

/** Ranked bars, one per row. The longest fills the width, unless `of` gives the full amount: pass 1 for shares. */
export function Bars({ rows, of }: { of?: number; rows: { name: string; value: number; text: string; tone?: Tone }[] }) {
  const top = of ?? Math.max(...rows.map((r) => r.value), 1e-9)
  return <ul className="ws-bars">{rows.map((r) => <li key={r.name}><span>{r.name}</span><b>{r.text}</b><Meter value={r.value / top} tone={r.tone} /></li>)}</ul>
}

/** A star plot: one arm for each reason, longer when that reason is stronger. */
export function StarPlot({ arms, label }: { arms: { name: string; value: number }[]; label: string }) {
  const cx = 150, cy = 100, r = 66
  const at = (i: number, size: number) => { const a = (i / arms.length) * 2 * Math.PI - Math.PI / 2; return [cx + Math.cos(a) * r * size, cy + Math.sin(a) * r * size] }
  const ring = (size: number) => arms.map((_, i) => at(i, size).join(',')).join(' ')
  return <svg className="ws-star" viewBox="-14 -6 328 206" role="img" aria-label={`${label}: ${arms.map((a) => `${a.name} ${Math.round(a.value * 100)}%`).join(', ')}`}>
    {[1 / 3, 2 / 3, 1].map((size) => <polygon key={size} points={ring(size)} className="grid" />)}
    {arms.map((a, i) => { const [x, y] = at(i, 1); return <line key={a.name} x1={cx} y1={cy} x2={x} y2={y} className="grid" /> })}
    <polygon points={arms.map((a, i) => at(i, Math.max(.03, Math.min(1, a.value))).join(',')).join(' ')} className="shape" />
    {arms.map((a, i) => { const [x, y] = at(i, Math.max(.03, Math.min(1, a.value))), [tx, y1] = at(i, 1.17), ty = i === 0 ? y1 - 9 : y1, side = Math.abs(tx - cx) < 6 ? 'middle' : tx > cx ? 'start' : 'end'
      return <g key={a.name}><circle cx={x} cy={y} r="4" className="dot" /><text x={tx} y={ty} textAnchor={side}>{a.name}</text><text x={tx} y={ty + 13} textAnchor={side} className="strong">{Math.round(a.value * 100)}%</text></g> })}
  </svg>
}

export interface Spoke { id: string | number; name: string; note: string; strength: number; state: 'on' | 'maybe' | 'off' }
/** A star graph: separate records or sources, all joined to the one thing they describe. */
export function StarGraph({ centre, under, spokes, label }: { centre: string; under: string; spokes: Spoke[]; label: string }) {
  const id = useId(), [on, setOn] = useState<Spoke['id'] | null>(null)
  const shown = spokes.slice(0, 10), cx = 180, cy = 150
  const cut = (text: string, n: number) => text.length > n ? `${text.slice(0, n - 1).trimEnd()}…` : text
  return <figure className="ws-graph"><svg viewBox="-10 0 380 304" role="img" aria-labelledby={id}><title id={id}>{`${label}: ${spokes.map((s) => `${s.name}, ${s.note}`).join('; ')}`}</title>
    {shown.map((s, i) => { const a = (i + .5) / shown.length * 2 * Math.PI - Math.PI / 2, x = cx + Math.cos(a) * 112, y = cy + Math.sin(a) * 106
      const below = Math.sin(a) > -.2, turn = Math.cos(a)
      // Labels near the top and bottom grow away from the middle, so neighbours do not collide.
      const side = Math.abs(turn) > .5 || Math.abs(turn) < .05 ? 'middle' : turn > 0 ? 'start' : 'end', tx = side === 'middle' ? x : x - Math.sign(turn) * 9
      return <g key={s.id} className={`spoke ${s.state}`} opacity={on !== null && on !== s.id ? .35 : 1} onPointerEnter={() => setOn(s.id)} onPointerLeave={() => setOn(null)}>
        <line x1={cx} y1={cy} x2={x} y2={y} strokeWidth={1.5 + s.strength * 4} /><circle cx={x} cy={y} r="24" fill="transparent" /><circle cx={x} cy={y} r="9" className="node" />
        <text x={tx} y={below ? y + 23 : y - 28} textAnchor={side}>{cut(s.name, 22)}</text><text x={tx} y={below ? y + 36 : y - 15} textAnchor={side} className="soft">{cut(s.note, 26)}</text></g> })}
    <circle cx={cx} cy={cy} r="42" className="hub" /><text x={cx} y={cy + 1} className="hub-big">{centre}</text><text x={cx} y={cy + 16} className="hub-small">{under}</text></svg>
    {spokes.length > shown.length && <figcaption>{spokes.length - shown.length} more are listed below.</figcaption>}</figure>
}

/** Where a company is on the way to an order. Empty steps when nobody knows. */
export function StageTrack({ step, name }: { step: number; name: string | null }) {
  return <span className="ws-stage"><span aria-hidden>{[1, 2, 3, 4].map((n) => <i key={n} className={n <= step ? 'on' : ''} />)}</span><b>{name ?? 'Unknown'}</b></span>
}

/** Signal bars, as on a phone: one, two or three. */
export function Strength({ level }: { level: 1 | 2 | 3 }) {
  return <span className="ws-strength" aria-hidden>{[1, 2, 3].map((n) => <i key={n} className={n <= level ? 'on' : ''} />)}</span>
}

/** Last order, expected order and today on one line, so being late can be seen. */
export function ReorderLine({ since, gap }: { since: number; gap: number }) {
  const late = since > gap, end = Math.max(since, gap, 1), at = (days: number) => `${days / end * 100}%`, near = Math.abs(since - gap) / end < .22, early = !late && since / end < .35
  return <div className={`ws-reorder ${late ? 'late' : ''} ${near ? 'near' : ''} ${early ? 'early' : ''}`} role="img" aria-label={`Last order ${since} days ago. Usually orders every ${gap} days.`}>
    <div><i style={{ width: at(Math.min(since, gap)) }} />{late && <i className="over" style={{ left: at(gap), width: at(since - gap) }} />}
      <b style={{ left: 0 }} /><b className="due" style={{ left: at(gap) }} /><b className="now" style={{ left: at(since) }} /></div>
    <p><span>Last order<b>{since} days ago</b></span><span className="due" style={{ left: at(gap) }}>Expected<b>every {gap} days</b></span><span className="now" style={{ left: at(since) }}>Today</span></p>
  </div>
}

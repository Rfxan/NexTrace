import { useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { RankedProduct } from '../api/workspace'
import { day } from './format'

const recordWords = { order: 'Order', website_action: 'Website', public_signal: 'Public record', project: 'Project' }
const signed = (value: number) => `${value > 0 ? '+' : ''}${value.toFixed(2)}`
const parts = [['why', 'Why this product?'], ['sum', 'How it adds up'], ['proof', 'Evidence'], ['next', 'Why ahead?']] as const
const could: Record<string, string> = { project: 'a current project or tender that needs this product.', browsing: 'a view, enquiry or quote request for it. Only the strongest one counts.',
  history: 'an order for it, or for something in the same product group.', external: 'recent public news about this kind of product.', peers: 'similar customers buying it from you.' }
const fades: Record<string, string> = { browsing: 'counts half as much after 60 days.', history: 'counts half as much after 180 days.' }
type Part = (typeof parts)[number][0]

/** Four short answers about one suggestion, one at a time. Every number comes from the server. */
export function Explain({ pitch, company, start = '' }: { pitch: RankedProduct; company: number; start?: Part | '' }) {
  const [open, setOpen] = useState<Part | ''>(start)
  return <div className="nx-explain">
    <div className="nx-explain-tabs" role="group" aria-label={`Explain ${pitch.product}`}>{parts.map(([id, name]) =>
      <button key={id} type="button" aria-expanded={open === id} onClick={() => setOpen(open === id ? '' : id)}>{name}</button>)}</div>
    {open && <div className="nx-explain-body">{open === 'why' ? <Why pitch={pitch} /> : open === 'sum' ? <Sum pitch={pitch} /> : open === 'proof' ? <Proof pitch={pitch} company={company} /> : <Ahead pitch={pitch} />}</div>}
  </div>
}

function Why({ pitch }: { pitch: RankedProduct }) {
  const found = pitch.factors.filter((f) => f.value).sort((a, b) => b.earned_points - a.earned_points)
  const none = pitch.factors.filter((f) => !f.value)
  return <><ul className="nx-explain-list">{found.map((f) => <li key={f.key}><strong>{f.label}</strong><span>{f.basis}{f.halved_by_conflict && '. Halved, because sources disagree'}</span></li>)}</ul>
    <details className="nx-explain-more"><summary>What would change this score?</summary><ul>
      {none.map((f) => <li key={f.key}><b>{f.label}, up to {Math.round(f.max_points)} points:</b> {could[f.key]}</li>)}
      {found.filter((f) => fades[f.key]).map((f) => <li key={f.key}><b>{f.label}:</b> {fades[f.key]}</li>)}
      {pitch.identity_confidence < .995 && <li><b>Being surer who they are:</b> the total is multiplied by {pitch.identity_confidence.toFixed(3)}. A matching GSTIN, phone or email raises that.</li>}
    </ul></details></>
}

/** One bar per kind of evidence: what it earned out of the most it can earn. */
function Sum({ pitch }: { pitch: RankedProduct }) {
  const taken = pitch.score - pitch.points_before_confidence
  return <>
    <ul className="nx-sum">{pitch.factors.map((f) => <li key={f.key} className={f.value ? '' : 'none'}>
      <strong>{f.label}</strong><span className="nx-sell-track" aria-hidden><i style={{ width: `${f.value * 100}%` }} /></span>
      <b>{f.earned_points.toFixed(2)} <small>of {Math.round(f.max_points)}</small></b>
      <small>{f.basis ?? pitch.missing.find((m) => m.factor === f.key)?.reason}</small></li>)}</ul>
    <dl className="nx-sum-total">
      <div><dt>Evidence, added up</dt><dd>{pitch.points_before_confidence.toFixed(2)}</dd></div>
      <div><dt>We are {(pitch.identity_confidence * 100).toFixed(0)}% sure these records are theirs, so × {pitch.identity_confidence.toFixed(3)}</dt><dd>{signed(taken)}</dd></div>
      <div className="all"><dt>Score out of 100</dt><dd>{pitch.score.toFixed(2)}</dd></div>
    </dl>
    <p>Figures are rounded to two decimals. A score ranks products. It is not a chance of buying.</p>
  </>
}

function Proof({ pitch, company }: { pitch: RankedProduct; company: number }) {
  const rows = pitch.factors.flatMap((f) => f.evidence.map((r) => ({ ...r, factor: f.label }))), more = pitch.factors.reduce((n, f) => n + f.evidence_total - f.evidence.length, 0)
  const peers = pitch.factors.find((f) => f.key === 'peers' && f.value)
  return <><div className="nx-sell-rec-links">{rows.map((r) => <Link key={`${r.kind}-${r.record_id}`} to={`/accounts/${company}?tab=evidence`}>
    <span><b>{recordWords[r.kind]}</b> {r.detail}, {r.source}</span><span>{day(r.date)} <ArrowUpRight size={12} aria-hidden /></span></Link>)}</div>
    {!rows.length && <p>No record of their own. This comes from similar customers.</p>}
    {more > 0 && <p>And {more} older {more === 1 ? 'record' : 'records'}.</p>}
    {peers && <p>{peers.basis}. Other customers’ records are counted, never shown.</p>}</>
}

function Ahead({ pitch }: { pitch: RankedProduct }) {
  const gap = pitch.ahead_of
  if (!gap) return <p>Nothing is ranked below it.</p>
  return <><p><strong>{gap.tied ? `Same score as ${gap.second}` : `${gap.difference.toFixed(2)} points ahead of ${gap.second}`}</strong>{gap.tied && '. The lower product number is listed first.'}</p>
    <div className="nx-sell-diff-chips">{gap.factors.map((f) => <span key={f.key} className={f.difference > .004 ? 'up' : f.difference < -.004 ? 'down' : ''}>{f.label} {Math.abs(f.difference) < .005 ? 'equal' : signed(f.difference)}</span>)}</div></>
}

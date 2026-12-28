import { Meter } from '../../workspace/charts'
import { pointsFor, reasons, sureOf, type Point, type Scored } from '../../lib/needPoints'
import './pictures.css'

/** One bar as long as the score, split by the reasons that earned it. */
export function NeedPoints({ points, score, max = 100 }: { points: Point[] | null; score: number; max?: number }) {
  return <i className="need-points" aria-hidden><i style={{ width: `${Math.max(2, score / Math.max(max, 1) * 100)}%` }}>{points ? points.filter((p) => p.points > 0).map((p) => <i key={p.key} className={`fill-${p.tone}`} style={{ flexGrow: p.points }} />) : <i className="fill-c1" style={{ flexGrow: 1 }} />}</i></i>
}

/** What each colour in the score bars stands for. */
export function NeedKey() {
  return <ul className="need-key" aria-label="What the colours mean">{reasons.map((r) => <li key={r.key}><i className={`fill-${r.tone}`} />{r.name}</li>)}</ul>
}

/** The whole sum, one line for each reason. */
export function NeedSum({ value }: { value: Scored }) {
  const points = pointsFor(value)
  if (value.score === null) return null
  if (!points) return <p className="pic-note">Saved score {value.score.toFixed(1)} out of 100. Its working was not saved.</p>
  const sum = points.reduce((n, p) => n + p.points, 0)
  return <div className="need-sum"><ul>{points.map((p) => <li key={p.key} className={p.points ? '' : 'none'}><span><i className={`fill-${p.tone}`} />{p.name}</span><b>{p.points.toFixed(1)}<small> of {p.weight}</small></b><Meter value={p.points / p.weight} tone={p.tone} /></li>)}</ul>
    <p><span>{sum.toFixed(1)}<small>points</small></span><em>×</em><span>{Math.round(sureOf(value.confidence!, points.map((p) => p.strength)) * 100)}%<small>sure who they are</small></span><em>=</em><span className="total">{value.score.toFixed(1)}<small>out of 100</small></span></p></div>
}

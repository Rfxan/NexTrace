import type { Tone } from '../workspace/shares'

/** The saved Next needs formula: 100 × how sure we are × the five weighted reasons. */
export const reasons: { key: string; name: string; weight: number; tone: Tone }[] = [
  { key: 'project', name: 'Current project', weight: 30, tone: 'c1' }, { key: 'browsing', name: 'Looked online', weight: 25, tone: 'c2' },
  { key: 'history', name: 'Past orders', weight: 15, tone: 'c3' }, { key: 'peers', name: 'Similar customers', weight: 15, tone: 'c4' },
  { key: 'external', name: 'Public news', weight: 15, tone: 'c5' },
]
export interface Scored { score: number | null; confidence: number | null; components: object }
export interface Point { key: string; name: string; weight: number; tone: Tone; strength: number; points: number }

/** The saved confidence is how sure we are of the company times its strongest reason, so dividing gives the first back. */
export const sureOf = (confidence: number, strengths: number[]) => Math.min(1, confidence / Math.max(...strengths, 1e-9))

/** Null when the saved score does not follow this formula, so a sum that is wrong is never shown. */
export function pointsFor({ score, confidence, components }: Scored): Point[] | null {
  if (score === null || confidence === null) return null
  const stored = components as Record<string, unknown>
  if (!reasons.every((r) => typeof stored[r.key] === 'number')) return null
  const points = reasons.map((r) => { const strength = stored[r.key] as number; return { ...r, strength, points: strength * r.weight } })
  return Math.abs(points.reduce((sum, p) => sum + p.points, 0) * sureOf(confidence, points.map((p) => p.strength)) - score) < 0.06 ? points : null
}

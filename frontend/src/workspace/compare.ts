import type { Lead } from '../api/workspace'

/** Preserve the server's priority order even when the table is sorted by another column. */
export function comparisonIds(leads: Lead[], query: string | null, priority = '') {
  const ids = new Set(query?.split(',').map(Number))
  return leads.filter(l => query === 'top' ? !priority || priority === l.priority : ids.has(l.id))
    .slice(0, 3).map(l => l.id)
}

/** Why the first of two leads is shown first when their scores are equal. The order matches the server's. */
export function tieBreak(a: Lead, b: Lead) {
  if (a.components[0].points !== b.components[0].points) return 'higher buying intent'
  if ((a.last_activity?.date ?? '') !== (b.last_activity?.date ?? '')) return 'more recent eligible activity'
  if (a.signal_count !== b.signal_count) return 'more eligible public signals'
  if (a.engagement_count !== b.engagement_count) return 'more product interactions'
  return null
}

export const RUNS = 2000, SWING = .25

/** Change every weight at random by up to a quarter, many times, and see how much of the order survives. */
export function steadiness(leads: Lead[]) {
  const shares = leads.map(l => l.components.map(c => c.points / c.maximum))
  const weights = leads[0]?.components.map(c => c.maximum) ?? []
  const size = Math.min(5, leads.length)
  let seed = 20261229, first = 0, kept = 0
  const random = () => (seed = seed * 48271 % 2147483647) / 2147483647  // the same tests every time
  for (let run = 0; run < RUNS; run++) {
    const tried = weights.map(w => w * (1 - SWING + 2 * SWING * random()))
    const top = shares.map((s, i) => [s.reduce((sum, x, k) => sum + x * tried[k], 0), i])
      .sort((a, b) => b[0] - a[0] || a[1] - b[1]).slice(0, size)
    first += Number(top[0]?.[1] === 0)
    kept += top.filter(([, i]) => i < size).length
  }
  return { first, kept: kept / RUNS, size }
}

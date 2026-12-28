import type { Lead } from '../api/workspace'

/** Preserve the server's priority order even when the table is sorted by another column. */
export function comparisonIds(leads: Lead[], query: string | null, priority = '') {
  const ids = new Set(query?.split(',').map(Number))
  return leads.filter(l => query === 'top' ? !priority || priority === l.priority : ids.has(l.id))
    .slice(0, 3).map(l => l.id)
}

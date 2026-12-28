import type { Lead } from '../api/workspace'
import { ago } from './format'

/** One point for each kind of evidence, and one more for asking in the last 30 days. The server ranks leads the same way. */
export const points = (lead: Lead) => lead.reasons.length + (lead.asked ? 1 : 0)
export const MOST_POINTS = 4
const clues = (n: number) => `${n} ${n === 1 ? 'point' : 'points'}`

/** Why the first lead is listed above the second: the first rule, in the server's order, that tells them apart. */
export function whyAhead(a: Lead, b: Lead): string {
  if (a.fit !== b.fit) return `it has ${clues(points(a))} of evidence and ${b.name} has ${points(b)}`
  if (a.asked !== b.asked) return `it asked you about buying in the last 30 days, and ${b.name} did not`
  if (a.last_seen_days !== b.last_seen_days) return a.last_seen_days >= 9999 ? 'its evidence is stronger' : `its latest activity is newer: ${ago(a.last_seen_days)}, against ${b.last_seen_days >= 9999 ? 'none for' : `${ago(b.last_seen_days)} for`} ${b.name}`
  if (a.signal_count !== b.signal_count) return `it has more current public signals (${a.signal_count} against ${b.signal_count})`
  if (a.event_count !== b.event_count) return `it was more active on your website (${a.event_count} actions against ${b.event_count})`
  return 'they are equal, so the older account is listed first'
}

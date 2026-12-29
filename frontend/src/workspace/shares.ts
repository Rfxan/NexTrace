export type Tone = 'c1' | 'c2' | 'c3' | 'c4' | 'c5' | 'rest' | 'good' | 'warn' | 'bad' | 'accent' | 'tier1' | 'tier2' | 'tier3' | 'tier4'
export interface Part { name: string; value: number; tone: Tone; text?: string; to?: string }
const tones: Tone[] = ['c1', 'c2', 'c3', 'c4', 'c5']

/** The largest groups by value, with the rest folded into one. */
export function shares(rows: { name: string; value: number }[], limit = 4): Part[] {
  const totals = new Map<string, number>()
  for (const row of rows) totals.set(row.name, (totals.get(row.name) ?? 0) + row.value)
  const unknown = totals.get('Unknown') ?? 0  // always last and grey: not knowing is not a group
  totals.delete('Unknown')
  const sorted = [...totals].sort((a, b) => b[1] - a[1]), rest = sorted.slice(limit).reduce((sum, [, value]) => sum + value, 0)
  return [...sorted.slice(0, limit).map(([name, value], i) => ({ name, value, tone: tones[i] })), ...(rest > 0 ? [{ name: 'Others', value: rest, tone: unknown > 0 ? 'c5' as const : 'rest' as const }] : []), ...(unknown > 0 ? [{ name: 'Unknown', value: unknown, tone: 'rest' as const }] : [])]
}

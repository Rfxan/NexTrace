import type { ReactNode } from 'react'
import { Hint } from './LeadInfo'
import { exact, compact } from './format'

export function Money({ value, label }: { value: string; label: string }) {
  return <Hint label={label + ' completed sales · ' + exact(value)} trigger={compact(value)}>{exact(value)}</Hint>
}

export function Points({ value, words = false }: { value: number; words?: boolean }) {
  return <span className={'ir-points ' + (value ? 'ir-good' : 'ir-warn')}>{value ? '+' : ''}{value}{words && ' points'}</span>
}

export function Metrics({ items }: { items: [string, ReactNode, string?][] }) {
  return <dl className="ir-metrics">{items.map(([label, value, hint]) => <div key={label}>
    <dt>{label}{hint && <Hint label={label}>{hint}</Hint>}</dt><dd>{value}</dd>
  </div>)}</dl>
}

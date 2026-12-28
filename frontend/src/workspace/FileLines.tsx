import type { Lines } from '../api/workspace'
import { Notice } from './parts'

const count = (n: number, one: string, many: string) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`

/** Why lines of a file cannot be used. A long list is counted by reason, so it can be read in a few seconds. */
export function FileLines({ checked }: { checked: Lines }) {
  const long = checked.problem_count > 10, urgent = checked.warnings.filter((w) => w.important), minor = checked.warnings.filter((w) => !w.important)
  const each = (rows: { line: number; message: string }[]) => <ul className="ws-lines">{rows.map((p, i) => <li key={i}><strong>Line {p.line}</strong> {p.message}</li>)}</ul>
  return <>
    {urgent.map((w) => <Notice key={w.message} tone="warn">{w.message}.</Notice>)}
    {long ? <><ul className="ws-lines">{checked.problem_kinds.map((k) => <li key={k.message}><strong>{count(k.count, 'line', 'lines')}</strong> {k.message} <span>{k.count > 1 ? `First on line ${k.line}` : `Line ${k.line}`}</span></li>)}</ul>
      <details><summary>Show the first {checked.problems.length} lines</summary>{each(checked.problems)}</details></> : checked.problems.length > 0 && each(checked.problems)}
    {minor.length > 0 && <details><summary>{count(minor.length, 'smaller note', 'smaller notes')}</summary>{each(minor)}</details>}
  </>
}

import type { Lines } from '../api/workspace'
import { Notice } from './parts'

const count = (n: number, one: string, many: string) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`

function safeMessage(text: string) {
  return text.replace(/^GSTIN .*? (is not|fails)/, 'GSTIN $1')
    .replace(/phone number down to .*?, so/, 'phone number, so')
    .replace(/^Order .*? (was imported before|already appears)/, 'This invoice $1')
}

function fix(message: string) {
  if (/not in your catalogue/i.test(message)) return 'Use an existing product name or add it to Products first.'
  if (/date|time/i.test(message)) return 'Check the date against the workspace cutoff and use DD-MM-YYYY for dates.'
  if (/quantity/i.test(message)) return 'Enter a whole number from 1 to 1,000,000 for a sale.'
  if (/price/i.test(message)) return 'Enter a numeric price in rupees.'
  if (/was imported before|already appears/i.test(message)) return 'Check the original invoice number, date and customer before retrying.'
  return 'Correct this row in the original file and select the file again.'
}

/** Why lines of a file cannot be used. A long list is counted by reason, so it can be read in a few seconds. */
export function FileLines({ checked }: { checked: Lines }) {
  const long = checked.problem_count > 10 && checked.problem_kinds.length > 0, urgent = checked.warnings.filter((w) => w.important), minor = checked.warnings.filter((w) => !w.important)
  const each = (rows: { line: number; message: string }[]) => <ul className="ws-lines">{rows.map((p, i) => <li key={i}><strong>Line {p.line}</strong> {safeMessage(p.message)}{rows === checked.problems && <div>{fix(p.message)}</div>}</li>)}</ul>
  return <>
    {urgent.map((w) => <Notice key={w.message} tone="warn">{safeMessage(w.message)}.</Notice>)}
    {long ? <><ul className="ws-lines">{checked.problem_kinds.map((k) => <li key={safeMessage(k.message)}><strong>{count(k.count, 'line', 'lines')}</strong> {k.message} <span>{k.count > 1 ? `First on line ${k.line}` : `Line ${k.line}`}</span></li>)}</ul>
      <details><summary>Show the first {checked.problems.length} lines</summary>{each(checked.problems)}</details></> : checked.problems.length > 0 && each(checked.problems)}
    {minor.length > 0 && <details><summary>{count(minor.length, 'smaller note', 'smaller notes')}</summary>{each(minor)}</details>}
  </>
}

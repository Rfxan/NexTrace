import { Building2, Eye, FolderKanban, ShoppingBag, type LucideIcon } from 'lucide-react'
import './pictures.css'

const marks: { icon: LucideIcon; on: string; off: string; has: string[] }[] = [
  { icon: ShoppingBag, on: 'Bought', off: 'Not bought', has: ['completed_customer', 'repeat_purchase'] },
  { icon: Eye, on: 'Looked online', off: 'No visits', has: ['engagement'] },
  { icon: FolderKanban, on: 'Has a project', off: 'No project', has: ['project_requirement'] },
  { icon: Building2, on: 'Buys elsewhere', off: 'No other supplier', has: ['competitor_customer', 'competitor_purchase'] },
]
/** The same four questions in the same order on every row, so rows can be compared by eye. */
export function WhyMarks({ found }: { found: string[] }) {
  return <ul className="why-marks" aria-label="Evidence we have">{marks.map(({ icon: Icon, on, off, has }) => { const yes = has.some((h) => found.includes(h)); return <li key={on} className={yes ? 'on' : 'off'}><Icon size={15} aria-hidden />{yes ? on : off}</li> })}</ul>
}

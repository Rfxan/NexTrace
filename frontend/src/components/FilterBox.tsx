import { useState, type ReactNode } from 'react'
import { SlidersHorizontal } from 'lucide-react'

const KEY = 'nextrace-filters'
/** Filters stay out of the way until asked for, but always say what is switched on. */
export function FilterBox({ active, clear, children }: { active: (string | undefined | null | false)[]; clear: () => void; children: ReactNode }) {
  const [open, setOpen] = useState(() => sessionStorage.getItem(KEY) === 'open')
  const on = active.filter(Boolean)
  return <section className="filter-box" aria-label="Filters">
    <div className="filter-bar">
      <button type="button" className="ws-button quiet small" aria-expanded={open} onClick={() => { sessionStorage.setItem(KEY, open ? 'closed' : 'open'); setOpen(!open) }}>
        <SlidersHorizontal size={16} aria-hidden /> Filters{on.length > 0 && ` (${on.length})`}</button>
      {on.map((name) => <span className="filter-chip" key={String(name)}>{name}</span>)}
      {(on.length > 0 || open) && <button type="button" className="filter-clear" onClick={clear}>Clear filters</button>}
    </div>
    <div className="filter-body" hidden={!open}>{children}</div>
  </section>
}

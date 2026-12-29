import { useEffect, useId, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import './SearchableMultiChoice.css'

const OPEN_EVENT = 'nextrace:multichoice-open'

export function MultiChoice({
  title,
  choices,
  selected,
  choose,
  emptyLabel = 'All available',
  clearLabel = 'Use all / clear selection',
}: {
  emptyLabel?: string
  clearLabel?: string
  title: string
  choices: Array<{ id: string; label: string }>
  selected: string[]
  choose: (ids: string[]) => void
}) {
  const id = useId()
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDetailsElement>(null)
  const summaryRef = useRef<HTMLElement>(null)

  useEffect(() => {
    const onOtherOpen = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== id) {
        setOpen(false)
      }
    }
    window.addEventListener(OPEN_EVENT, onOtherOpen)
    return () => window.removeEventListener(OPEN_EVENT, onOtherOpen)
  }, [id])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        setOpen(false)
        summaryRef.current?.focus()
      }
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const filtered = choices.filter(c => c.label.toLowerCase().includes(query.trim().toLowerCase()))

  const handleToggle = (event: React.SyntheticEvent<HTMLDetailsElement>) => {
    const nextOpen = event.currentTarget.open
    setOpen(nextOpen)
    if (nextOpen) {
      window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: id }))
    }
  }

  return (
    <details
      ref={rootRef}
      className="need-multi"
      open={open}
      data-has-selection={selected.length > 0 ? 'true' : undefined}
      onToggle={handleToggle}
    >
      <summary ref={summaryRef}>
        <span className="need-multi-label">
          {title} · {selected.length ? `${selected.length} selected` : emptyLabel}
        </span>
        <ChevronDown className="need-multi-chevron" size={16} aria-hidden="true" />
      </summary>
      <div className="need-multi-body">
        <div className="need-multi-controls">
          <input
            type="search"
            aria-label={`Search ${title.toLowerCase()}`}
            value={query}
            placeholder={`Filter ${title.toLowerCase()}…`}
            onChange={e => setQuery(e.target.value)}
          />
          <div className="need-multi-meta">
            <span>
              {selected.length} of {choices.length} selected
            </span>
            <button
              type="button"
              className="need-multi-clear"
              disabled={selected.length === 0}
              onClick={() => choose([])}
            >
              {clearLabel}
            </button>
          </div>
        </div>
        <div className="need-check-list" role="group" aria-label={title}>
          {filtered.length > 0 ? (
            filtered.map(c => {
              const checked = selected.includes(c.id)
              return (
                <label key={c.id} className={checked ? 'is-checked' : undefined}>
                  <input
                    type="checkbox"
                    aria-label={`Select ${title.toLowerCase()} ${c.label}`}
                    checked={checked}
                    onChange={() =>
                      choose(checked ? selected.filter(x => x !== c.id) : [...selected, c.id])
                    }
                  />
                  <span>{c.label}</span>
                </label>
              )
            })
          ) : (
            <p className="need-multi-empty">No matching options.</p>
          )}
        </div>
      </div>
    </details>
  )
}

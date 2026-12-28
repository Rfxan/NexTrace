import { useLayoutEffect, useRef, useState } from 'react'
import { Bolt, Boxes, Cable, Check, ChevronLeft, ChevronRight, CircuitBoard, Cog, Cpu, Factory, Package, Plane, Printer, Radar, Search, X } from 'lucide-react'
import type { Choice } from '../api/leadTypes'

const icons: Record<string, typeof Package> = {
  Robotics: Cog, Sensors: Radar, 'Industrial automation': Factory, Motors: Bolt,
  Controllers: Cpu, 'Electronic components': CircuitBoard, 'Power systems': Cable,
  Drones: Plane, '3D printing': Printer,
}

export function ProductCatalogue({ products, ids, categories, onChange }: {
  products: Choice[]; ids: string[]; categories: string[]; onChange: (ids: string[]) => void
}) {
  const [query, setQuery] = useState('')
  const strip = useRef<HTMLDivElement>(null)
  const [back, setBack] = useState(false)
  const [forward, setForward] = useState(false)
  const selected = products.filter(p => ids.includes(p.id) || (p.category && categories.includes(p.category)))
  const selectedIds = new Set(selected.map(p => p.id))
  const visible = products.filter(p => [p.label, p.category].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  useLayoutEffect(() => {
    const el = strip.current!
    function sync() {
      setBack(el.scrollLeft > 1)
      setForward(el.scrollWidth - el.clientWidth - el.scrollLeft > 1)
    }
    sync()
    const resize = new ResizeObserver(sync)
    resize.observe(el)
    el.addEventListener('scroll', sync)
    return () => { resize.disconnect(); el.removeEventListener('scroll', sync) }
  }, [visible.length])
  const all = !ids.length && !categories.length
  function reset() {
    setQuery('')
    strip.current?.scrollTo(0, 0)
    onChange([])
  }
  function toggle(id: string) {
    // Expand any category selections into explicit products when editing individual cards.
    onChange(selectedIds.has(id) ? [...selectedIds].filter(key => key !== id) : [...selectedIds, id])
  }
  function move(direction: number) {
    const el = strip.current
    if (!el) return
    el.scrollBy({ left: direction * el.clientWidth * 0.85, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
  }
  return <section className="catalogue" aria-label="Product catalogue">
    <header>
      <div><h2>What do you want to sell?</h2>
        <p aria-live="polite">{all ? 'Choose one or more products to see matching companies.' : selected.length + ' selected · Choose again to remove a product.'}</p>
      </div>
      <div className="cat-actions">
        <label><Search size={16}/><input type="search" aria-label="Search catalogue" placeholder="Search products" value={query}
          onChange={e => { setQuery(e.target.value); strip.current?.scrollTo(0, 0) }}/></label>
        <button aria-label="Previous products" disabled={!back} onClick={() => move(-1)}><ChevronLeft size={18}/></button>
        <button aria-label="Next products" disabled={!forward} onClick={() => move(1)}><ChevronRight size={18}/></button>
      </div>
    </header>
    <div className="cat-strip" ref={strip}>
      <button className="cat-choice cat-all" aria-pressed={all} onClick={reset}>
        <span><Boxes size={21}/></span><b>All products</b><small>{products.length} in catalogue</small>
      </button>
      {visible.map(p => {
        const Icon = icons[p.category || ''] || Package
        const active = selectedIds.has(p.id)
        const [name, variant] = p.label.split(' - demo variant ')
        return <button key={p.id} className="cat-choice" aria-pressed={active} aria-label={p.label}
          disabled={selected.length > 50 || (!active && selected.length === 50)} onClick={() => toggle(p.id)}>
          <span><Icon size={21}/>{active && <Check size={17}/>}</span>
          <b>{name}</b><small>{p.category || 'Product'}{variant && ' · V' + variant}</small>
        </button>
      })}
      {!visible.length && <p role="status">No products found. Try a different name or category.</p>}
    </div>
    {selected.length >= 50 && <p role="status">You can pick up to 50 individual products. Choose All products to reset.</p>}
    {!all && <div className="cat-picked">
      {selected.map(p => <button key={p.id} aria-label={'Remove ' + p.label} disabled={selected.length > 50} onClick={() => toggle(p.id)}>{p.label.replace(' - demo variant ', ' · V')}<X size={13}/></button>)}
      <button onClick={reset}>Clear selection</button>
    </div>}
  </section>
}

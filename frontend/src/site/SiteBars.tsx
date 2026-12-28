/** Bars on one scale, so two amounts can be compared at a glance. */
export function SiteBars({ rows, of }: { of?: number; rows: { name: string; value: number; text: string; quiet?: boolean }[] }) {
  const top = of ?? Math.max(...rows.map((row) => row.value), 1e-9)
  return <ul className="site-bars">{rows.map((row) => <li key={row.name}><span>{row.name}</span><b>{row.text}</b>
    <i aria-hidden><i className={`${row.quiet ? 'quiet' : ''} nx-meter-fill`.trim()} style={{ width: `${Math.max(row.value > 0 ? 1 : 0, row.value / top * 100)}%` }} /></i></li>)}</ul>
}

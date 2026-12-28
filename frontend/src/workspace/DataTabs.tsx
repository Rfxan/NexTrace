import { NavLink } from 'react-router-dom'

const tabs = [['/data', 'Sources'], ['/data/orders', 'Add records'], ['/data/accuracy', 'Accuracy'], ['/data/people', 'Personal data'], ['/review', 'Review matches'], ['/how-it-works', 'How it works']]
export function DataTabs() {
  return <nav className="ws-tabs" aria-label="Your data">{tabs.map(([to, name]) => <NavLink key={to} to={to} end>{name}</NavLink>)}</nav>
}

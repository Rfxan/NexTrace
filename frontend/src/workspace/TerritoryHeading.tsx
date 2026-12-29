import { NavLink } from 'react-router-dom'
import { Map, Rows3 } from 'lucide-react'
import './segments.css'

/** One heading for both views, so the list and the map read as one place. */
export function TerritoryHeading() {
  return <header className="sg-head"><div><h1>Territory &amp; Segments</h1><p>See where your customers and leads are, and open any group.</p></div>
    <nav className="sg-switch" aria-label="Groups or map">
      <NavLink to="/segments"><Rows3 size={16} aria-hidden /> Groups</NavLink><NavLink to="/territory"><Map size={16} aria-hidden /> Map</NavLink></nav></header>
}

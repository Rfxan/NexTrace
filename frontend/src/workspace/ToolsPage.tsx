import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useTitle } from './format'
import { Heading } from './parts'
import { tools } from './tools'
import './tools.css'

export default function ToolsPage() {
  useTitle('Advanced tools')
  return <>
    <Heading title="Advanced tools">Look deeper into a company, a product or a new lead.</Heading>
    <ul className="tl-cards">{tools.map(({ to, name, icon: Icon, about }) => <li key={to}>
      <Link to={to} aria-label={name} aria-describedby={`tool${to.replace('/', '-')}`}>
        <span className="tl-icon"><Icon size={22} aria-hidden /></span>
        <h2>{name}<ArrowRight size={17} aria-hidden /></h2>
        <p id={`tool${to.replace('/', '-')}`}>{about}</p>
      </Link></li>)}</ul>
  </>
}

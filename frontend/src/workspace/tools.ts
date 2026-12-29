import { Building2, ChartNoAxesColumn, Compass, Globe, History, PackageSearch } from 'lucide-react'

/** The detailed tools, in the order they appear on the Advanced tools page. */
export const tools = [
  { to: '/accounts', name: 'Account explorer', icon: Building2, about: 'Find any company and see everything known about it.' },
  { to: '/leads', name: 'Lead analysis', icon: ChartNoAxesColumn, about: 'See which companies match your products, and why.' },
  { to: '/next-need', name: 'Next needs', icon: PackageSearch, about: 'See what one customer may need next, and why.' },
  { to: '/pathfinder', name: 'Pathfinder', icon: Compass, about: 'Describe what you sell, step by step, and see which companies may want it.' },
  { to: '/trajectory', name: 'Account history', icon: History, about: 'See one company’s past, present and what may come next.' },
  { to: '/collect', name: 'Read a website', icon: Globe, about: 'Add facts from a company’s own website. Each fact keeps its source.' },
]

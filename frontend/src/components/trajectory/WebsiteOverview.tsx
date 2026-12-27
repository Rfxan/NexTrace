import { ArrowRight, History, Radio, Sparkles } from 'lucide-react'
import type { WebsiteData } from '../account/WebsiteInsights'
import type { TrajectoryView } from '../../lib/trajectoryQuery'

export function WebsiteOverview({ website, timelineCount, select }: {
  website: WebsiteData
  timelineCount: number
  select: (view: TrajectoryView) => void
}) {
  const cards = [
    {
      view: 'past', icon: History, title: 'Evidence collected',
      note: 'Reviewed observations retained from company websites.',
      count: website.evidence, unit: 'website observations',
      caption: 'Includes evidence from earlier imports',
      rows: [['Source domains', website.sources], ['Timeline records', timelineCount]],
      action: 'Explore recorded history',
    },
    {
      view: 'present', icon: Radio, title: 'Reported capabilities',
      note: 'What the company says it does, as of the selected reference.',
      count: website.capabilities, unit: 'capabilities',
      caption: 'Self-reported claims · unverified',
      rows: [['Website announcements', website.signals.length || 'None captured'],
        ...website.signals.slice(0, 2).map(signal => [signal.kind, signal.value.length > 85 ? signal.value.slice(0, 82) + "..." : signal.value])],
      action: 'Inspect capabilities and signals',
    },
    {
      view: 'future', icon: Sparkles, title: 'Sales conversations',
      note: 'Possible product fits to confirm with the company.',
      count: website.matches.length, unit: 'product matches',
      caption: website.sample ? 'Example catalogue · illustrative matches' : 'Supplier catalogue · purchase intent unknown',
      rows: website.matches.slice(0, 3).map(match => [match.product, match.term]),
      action: 'Review product matches',
    },
  ] as const

  return <div className="trajectory-stack">
    <div className="trajectory-perspective-cards website-perspectives">
      {cards.map(({ view, icon: Icon, title, note, count, unit, caption, rows, action }, index) =>
        <section key={view} className={`trajectory-perspective-card ${view}`}>
          <div className="trajectory-card-kicker"><Icon size={17} /> {view.toUpperCase()} <span>0{index + 1}</span></div>
          <h3>{title}</h3>
          <p>{note}</p>
          <strong className="trajectory-big-value">{count}<small> {unit}</small></strong>
          <span className="trajectory-caption">{caption}</span>
          <dl>{rows.map(([name, value], i) => <div key={i}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
          <button onClick={() => select(view)}>{action} <ArrowRight size={14} /></button>
        </section>)}
    </div>
    <p className="trajectory-interpretation">Collection dates show when the website was reviewed. Confirm event dates and purchasing needs with the company. Orders and browsing history are unavailable for this account.</p>
  </div>
}

import { Bar, BarChart, XAxis, YAxis } from 'recharts'
import { ChartBar, RotateCcw } from 'lucide-react'
import type { Discovery, Lead, Priority } from '../api/workspace'
import { IndustryPanel } from './IndustryReport'
import { Hint } from './LeadInfo'

export function LeadAnalytics({ data, population, priority, choose, industry, filter, explore }: {
  industry: string; filter: (name: string) => void; explore: () => void
  data: Discovery; population: Lead[]; priority: string; choose: (name: string) => void
}) {
  const { bands } = data
  const names = Object.keys(bands) as Priority[]
  const total = population.length
  const groups = names.map((name, index) => {
    const count = population.filter(l => l.priority === name).length
    return { name, count, share: total ? 100 * count / total : 0,
      range: (bands[name] || 1) + '–' + (index ? bands[names[index - 1]] - 1 : 100) }
  })
  return <>
    <section className="ld-stats" aria-label="Lead summary">
      <div><span>Total Leads<Hint label="Total leads">All companies with a positive score after non-priority filters. Any recorded order with this supplier or an unknown seller excludes a company.</Hint></span><b>{total}</b></div>
      {groups.map(g => <div key={g.name} data-priority={g.name}><span><i />{g.name}
        <Hint label={'About ' + g.name}>{g.range} points out of 100. {g.name === 'Limited Evidence' ? 'Few recorded signals. The opportunity may still be worth exploring.' : 'This reflects the available evidence, independent of pipeline stage.'}</Hint></span>
        <b>{g.count}</b></div>)}
    </section>
    <div className="ld-analytics">
      <section>
        <header className="ld-line"><h2><ChartBar size={18} />Score distribution
          <Hint label="Score distribution">Each share uses all {total} matching companies before the priority filter. Select a bar to filter, or select it again to reset.</Hint></h2>
          <button className="ld-text" disabled={!priority} onClick={() => choose('')}><RotateCcw size={13} /> Reset</button></header>
        <p>{total ? 'Select a priority to filter the lead list.' : 'No leads match these filters.'}</p>
        {groups.map(g => <button key={g.name} className="ld-bar" data-priority={g.name} aria-pressed={priority === g.name}
          onClick={() => choose(priority === g.name ? '' : g.name)}>
          <span>{g.name}</span><span className="ld-muted">{g.range}</span>
          <div className="ld-plot" aria-hidden>
            <BarChart responsive width="100%" height={10} layout="vertical" data={[g]} accessibilityLayer={false} margin={{ top: 0, right: 0, bottom: 0, left: 0 }}>
              <XAxis type="number" domain={[0, 100]} hide /><YAxis type="category" dataKey="name" hide />
              <Bar dataKey="share" fill="var(--band)" barSize={10} radius={4} isAnimationActive={false} />
            </BarChart>
          </div><b>{g.count}</b><span>{Number(g.share.toFixed(1))}%</span>
        </button>)}
      </section>
      <IndustryPanel data={data} industry={industry} filter={filter} explore={explore} />
    </div>
  </>
}

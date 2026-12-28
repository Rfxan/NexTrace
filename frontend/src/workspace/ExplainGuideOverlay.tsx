import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Compass, HelpCircle, Sparkles, X } from 'lucide-react'
import { useLocation } from 'react-router-dom'

interface Explanation {
  kind: string
  title: string
  body: string
  how?: string
}

interface TargetBox {
  top: number
  left: number
  width: number
  height: number
}

interface ActiveGuide {
  el: HTMLElement
  box: TargetBox
  info: Explanation
}

const ROUTE_EXPLANATIONS: { prefix: string; title: string; body: string; how?: string }[] = [
  {
    prefix: '/today',
    title: 'Today — Daily Call List',
    body: 'Shows who your sales team should call first today, grouped into urgent buying signals, overdue repeat orders, and new leads.',
    how: 'Prioritises direct quote requests first, then customers past 1.25× their usual gap between orders.',
  },
  {
    prefix: '/customers/',
    title: 'Customer Brief',
    body: 'A single-page briefing for one customer: their order rhythm, what they buy, why they might need more, and how to pitch them.',
    how: 'Combines orders, website interest, project signals, and similar-industry peer patterns.',
  },
  {
    prefix: '/customers',
    title: 'Customers Directory',
    body: 'Everyone who has already bought from you, sorted by total sales value so you can spot your biggest and most overdue buyers.',
    how: 'Status is Active (normal), Reorder due (>1.25× median gap), or Gone quiet (>max(180d, 3× gap)).',
  },
  {
    prefix: '/prospects',
    title: 'Leads (Prospects)',
    body: 'Companies that have not bought from you yet, ranked by how strong the buying evidence is right now.',
    how: 'Points: +2 direct enquiry ≤30d, +1 browsing ≤90d, +1 top-5 industry peers, +1 current public signal.',
  },
  {
    prefix: '/visits',
    title: 'Field Visits Planner',
    body: 'Groups nearby customers and leads by PIN code or city so field sales reps can plan efficient day trips.',
  },
  {
    prefix: '/review',
    title: 'Review Queue',
    body: 'Possible duplicate company records where NexTrace is not yet 80% sure they belong together. A person confirms or rejects each pair once.',
    how: 'Prevents risky auto-merges between sister units, shared offices, or conflicting PAN/GSTIN numbers.',
  },
  {
    prefix: '/data/accuracy',
    title: 'Accuracy Benchmarks',
    body: 'Shows how well NexTrace matches real Indian company names and messy test records before trusting it in production.',
    how: 'Tested on 13,429 real register records plus 834 deliberately hard synthetic records.',
  },
  {
    prefix: '/data/orders',
    title: 'Orders Import & Check',
    body: 'View imported sales orders and check whether any rows had missing or malformed columns.',
  },
  {
    prefix: '/data/people',
    title: 'People & Privacy Removal',
    body: 'Search for an individual contact by name, email, or phone and remove their personal details without erasing company order history.',
  },
  {
    prefix: '/data',
    title: 'Data Sources & Health',
    body: 'Shows what data is loaded, how many records exist, and which items need attention or import.',
  },
  {
    prefix: '/how-it-works',
    title: 'How It Works',
    body: 'An interactive beginner guide with a live fuzzy-match simulator, the 5-step data lifecycle, and every formula NexTrace uses.',
  },
  {
    prefix: '/accounts/',
    title: 'Deep Account Workspace',
    body: 'Full evidence-backed view of one account across 9 focused tabs: Brief, Identity, Purchases, Activity, Signals, Opportunities, Graph, Evidence, and Trajectory.',
  },
  {
    prefix: '/accounts',
    title: 'Account Explorer',
    body: 'Every resolved company entity in the database with its identity confidence score and verification status.',
    how: 'Confidence reflects how strongly linked records (GSTIN, PAN, phone, domain, name, address) agree.',
  },
  {
    prefix: '/territory',
    title: 'Territory Map',
    body: 'Geographic map of India showing where customers, leads, and product demand are concentrated by state, city, and PIN code.',
  },
  {
    prefix: '/leads',
    title: 'Lead Analysis',
    body: 'Deep-dive lead scoring tool that filters prospects by industry, product interest, date, and evidence type.',
  },
  {
    prefix: '/next-need',
    title: 'Next Needs',
    body: 'Inspects one customer at a time to show which products they may need next, backed by past purchases, site visits, and project matches.',
  },
  {
    prefix: '/pathfinder',
    title: 'Pathfinder',
    body: 'Multi-step guided query builder to find the best companies to target for a specific product or category.',
  },
  {
    prefix: '/trajectory',
    title: 'Account History (Trajectory)',
    body: 'Pick any company to see how its orders, signals, and recommendation scores evolved over time.',
  },
  {
    prefix: '/collect',
    title: 'Read a Website',
    body: 'Previews and extracts public facts (name, industry, capabilities) from a company website while keeping source URLs and quotes.',
  },
  {
    prefix: '/enquiry',
    title: 'Add Enquiry',
    body: 'Logs a new inbound enquiry or quote request and immediately checks if it matches an existing company.',
  },
  {
    prefix: '/ask',
    title: 'Natural Language Search Results',
    body: 'Answers plain-English questions like "customers in Pune" or "who should I call today" by filtering live workspace records.',
  },
]

const NAV_EXPLANATIONS: Record<string, Explanation> = {
  '/today': {
    kind: 'Navigation',
    title: 'Today',
    body: 'Opens your daily call list — the fastest way to see which customers need a call right now.',
    how: 'Orders buying requests first, then overdue reorders, then fresh opportunities.',
  },
  '/customers': {
    kind: 'Navigation',
    title: 'Customers',
    body: 'Opens the list of existing buyers sorted by total revenue, with quick filters for Active, Reorder due, and Gone quiet.',
  },
  '/prospects': {
    kind: 'Navigation',
    title: 'Leads',
    body: 'Opens prospects that have not bought yet, scored by enquiry, website browsing, peer fit, and public news.',
  },
  '/visits': {
    kind: 'Navigation',
    title: 'Visits',
    body: 'Groups customers and leads by city or PIN code so you can plan in-person visits efficiently.',
  },
  '/review': {
    kind: 'Navigation',
    title: 'Review',
    body: 'Opens uncertain duplicate company pairs waiting for a quick human yes/no decision.',
    how: 'The badge number shows how many pairs sit below the 80% automatic-join threshold.',
  },
  '/data': {
    kind: 'Navigation',
    title: 'Data',
    body: 'Inspects data sources, order imports, accuracy benchmarks, and privacy controls for removing personal contacts.',
  },
  '/how-it-works': {
    kind: 'Navigation',
    title: 'How it works',
    body: 'Opens the interactive guide where you can test fuzzy name matching, inspect formulas, and see how records flow.',
  },
  '/accounts': {
    kind: 'Deep analysis',
    title: 'Account explorer',
    body: 'Searchable directory of every company record with confidence scores and access to the full 9-tab dossier.',
  },
  '/territory': {
    kind: 'Deep analysis',
    title: 'Territory map',
    body: 'Visualises demand across Indian states, cities, and PIN codes to spot regional opportunities.',
  },
  '/leads': {
    kind: 'Deep analysis',
    title: 'Lead analysis',
    body: 'Advanced multi-filter workspace to inspect why specific prospects match your products.',
  },
  '/next-need': {
    kind: 'Deep analysis',
    title: 'Next needs',
    body: 'Predicts and explains which products a chosen customer is most likely to need next.',
  },
  '/pathfinder': {
    kind: 'Deep analysis',
    title: 'Pathfinder',
    body: 'Step-by-step targeting wizard to discover the right companies for a specific product or goal.',
  },
  '/trajectory': {
    kind: 'Deep analysis',
    title: 'Account history',
    body: 'Timeline view showing how a company’s purchases, signals, and scores changed across past dates.',
  },
  '/collect': {
    kind: 'Deep analysis',
    title: 'Read a website',
    body: 'Collects structured facts from a company’s official website while attaching source URLs and quotes.',
  },
  '/': {
    kind: 'Navigation',
    title: 'NexTrace Home',
    body: 'Returns to the public overview page explaining what NexTrace does, pricing, and benchmark results.',
  },
}

const KEYWORD_EXPLANATIONS: { match: RegExp; info: Explanation }[] = [
  {
    match: /add enquiry/i,
    info: {
      kind: 'Action button',
      title: 'Add enquiry',
      body: 'Opens a quick drawer to log a new phone call, email, or quote request without leaving your current page.',
      how: 'Runs the same fuzzy matcher in real time to spot if the company already exists in NexTrace.',
    },
  },
  {
    match: /dark mode|light mode/i,
    info: {
      kind: 'Theme switch',
      title: 'Light / Dark mode',
      body: 'Switches the workspace palette between light and dark mode with a smooth circular reveal animation.',
      how: 'Your preference is saved automatically in your browser (localStorage).',
    },
  },
  {
    match: /sign out/i,
    info: {
      kind: 'Account',
      title: 'Sign out',
      body: 'Ends your current workspace session and returns to the sign-in screen.',
    },
  },
  {
    match: /sample data/i,
    info: {
      kind: 'Data badge',
      title: 'Sample data',
      body: 'Indicates this workspace is displaying fictional companies, orders, and signals for safe exploration.',
    },
  },
  {
    match: /as of /i,
    info: {
      kind: 'Reference date',
      title: 'Reference date ("As of")',
      body: 'All recency checks, overdue labels, and timelines are calculated relative to this snapshot date.',
      how: 'Change it in Deep analysis pages to "time travel" and inspect what the data looked like earlier.',
    },
  },
  {
    match: /deep analysis/i,
    info: {
      kind: 'Sidebar group',
      title: 'Deep analysis tools',
      body: 'Expandable section holding advanced investigation screens like the Territory map, Next needs, Pathfinder, and Account history.',
    },
  },
  {
    match: /show charts|hide charts/i,
    info: {
      kind: 'View toggle',
      title: 'Show / Hide charts',
      body: 'Toggles visual summary charts on or off so you can focus strictly on the list when you want less clutter.',
    },
  },
  {
    match: /compare/i,
    info: {
      kind: 'Comparison',
      title: 'Compare leads',
      body: 'Selects two or more companies so you can compare their buying signals, strength scores, and product fits side by side.',
    },
  },
  {
    match: /reorder due/i,
    info: {
      kind: 'Status filter',
      title: 'Reorder due',
      body: 'Filters to repeat buyers who have gone longer than usual since their last order.',
      how: 'Triggered when days since last order > 1.25 × the customer’s median gap between orders.',
    },
  },
  {
    match: /gone quiet/i,
    info: {
      kind: 'Status filter',
      title: 'Gone quiet',
      body: 'Filters to past buyers who have not ordered for a very long time and may have switched suppliers.',
      how: 'Triggered when gap exceeds max(180 days, 3 × usual median order gap).',
    },
  },
  {
    match: /\bactive\b/i,
    info: {
      kind: 'Status filter',
      title: 'Active customers',
      body: 'Buyers who are ordering within their normal expected rhythm.',
    },
  },
  {
    match: /strong|buying now/i,
    info: {
      kind: 'Signal badge',
      title: 'Strong / Buying now',
      body: 'Highest-priority buying signal — usually backed by a recent quote request, enquiry, or multiple agreeing sources.',
      how: 'Lead strength ≥ 3 points: +2 enquiry ≤30d, +1 browsing ≤90d, +1 top-5 industry peers, +1 public signal.',
    },
  },
  {
    match: /catalogue & date filters|extra filters|more filters|filters/i,
    info: {
      kind: 'Filter panel',
      title: 'Extra filters',
      body: 'Expands optional controls (like supplier, category, date range, or late records) without cluttering the screen by default.',
    },
  },
  {
    match: /clear|reset/i,
    info: {
      kind: 'Reset control',
      title: 'Clear / Reset filters',
      body: 'Removes your active search or filter selections and restores the default view.',
    },
  },
  {
    match: /previous|next/i,
    info: {
      kind: 'Pagination',
      title: 'Page navigation',
      body: 'Moves backward or forward through results so the page stays fast, compact, and easy to scan.',
    },
  },
  {
    match: /search/i,
    info: {
      kind: 'Search',
      title: 'Search',
      body: 'Filters records by name, industry, GSTIN, phone, or plain-English question.',
    },
  },
  {
    match: /see why|open full account|open account|open history/i,
    info: {
      kind: 'Drill-down',
      title: 'Inspect details',
      body: 'Opens the detailed evidence panel or full account page so you can verify the exact reasons and sources.',
    },
  },
  {
    match: /refresh|retry/i,
    info: {
      kind: 'Control',
      title: 'Refresh data',
      body: 'Reloads the latest data from the NexTrace backend for this view.',
    },
  },
]

function normalizeText(el: HTMLElement): string {
  const aria = el.getAttribute('aria-label') || el.getAttribute('title') || ''
  const raw = aria || el.innerText || el.textContent || ''
  return raw.replace(/\s+/g, ' ').trim().slice(0, 80)
}

function getTargetElement(node: EventTarget | null): HTMLElement | null {
  if (!(node instanceof Element)) return null
  const custom = node.closest('[data-explain-body]')
  if (custom instanceof HTMLElement) return custom
  const interactive = node.closest(
    'a, button, summary, input, select, textarea, [role="tab"], [role="button"], .ws-kpi-items > *, .ws-rhythm, .ws-donut, .ws-star, .need-company-card, .need-company-row, .ws-card, .ws-review, th, h1, h2, svg.recharts-surface, article',
  )
  if (interactive instanceof HTMLElement) return interactive
  return node instanceof HTMLElement ? node : null
}

function explainElement(el: HTMLElement, pathname: string): Explanation {
  const customTitle = el.getAttribute('data-explain-title')
  const customBody = el.getAttribute('data-explain-body')
  const customHow = el.getAttribute('data-explain-how') || undefined
  const customKind = el.getAttribute('data-explain-kind') || 'Feature'
  if (customBody) {
    return {
      kind: customKind,
      title: customTitle || normalizeText(el) || 'Element',
      body: customBody,
      how: customHow,
    }
  }

  // Nav link exact lookup
  if (el.tagName === 'A') {
    const href = el.getAttribute('href') || ''
    const pathOnly = href.split('?')[0].split('#')[0]
    if (NAV_EXPLANATIONS[pathOnly]) return NAV_EXPLANATIONS[pathOnly]
    if (pathOnly.startsWith('/customers/')) {
      return {
        kind: 'Customer link',
        title: normalizeText(el) || 'Customer brief',
        body: 'Opens this customer’s full brief with order rhythm, past purchases, pitch tips, and connected sources.',
      }
    }
    if (pathOnly.startsWith('/accounts/')) {
      return {
        kind: 'Account link',
        title: normalizeText(el) || 'Deep account dossier',
        body: 'Opens the 9-tab Deep analysis workspace for this company (Brief, Identity, Purchases, Graph, Evidence, and more).',
      }
    }
  }

  const text = normalizeText(el)
  if (text) {
    for (const rule of KEYWORD_EXPLANATIONS) {
      if (rule.match.test(text)) return rule.info
    }
  }

  // Controls
  if (el.tagName === 'INPUT') {
    const placeholder = el.getAttribute('placeholder') || ''
    return {
      kind: 'Input field',
      title: el.getAttribute('aria-label') || placeholder || 'Text input',
      body: placeholder
        ? `Type here to filter or enter a value (${placeholder.replace(/…$/, '')}).`
        : 'Enter a value here to update the results or simulation on this page.',
    }
  }
  if (el.tagName === 'SELECT') {
    return {
      kind: 'Dropdown menu',
      title: el.getAttribute('aria-label') || 'Choose an option',
      body: 'Lets you pick one option to filter, sort, or switch which record this view displays.',
    }
  }
  if (el.classList.contains('ws-donut') || el.closest('.ws-donut')) {
    return {
      kind: 'Chart',
      title: 'Breakdown donut chart',
      body: 'Shows how your total sales or records split across categories. Hover or click a segment or legend row to highlight it.',
    }
  }
  if (el.classList.contains('ws-rhythm') || el.closest('.ws-rhythm')) {
    return {
      kind: 'Timeline',
      title: 'Order rhythm timeline',
      body: 'Compares days since the last order against this customer’s normal gap between orders.',
      how: 'Safe zone is up to 1.25× median gap. Beyond that turns Reorder due; beyond max(180d, 3× gap) turns Gone quiet.',
    }
  }
  if (el.classList.contains('ws-star') || el.closest('.ws-star')) {
    return {
      kind: 'Chart',
      title: 'Pitch weight breakdown',
      body: 'Visualises why NexTrace recommends this pitch across five weighted evidence areas.',
      how: 'Weights: Projects 30%, Browsing 25%, History 15%, External signals 15%, Peer buyers 15%.',
    }
  }
  if (el.tagName === 'TH') {
    return {
      kind: 'Table column',
      title: text || 'Column header',
      body: `Describes the “${text || 'value'}” field shown for each row in this table.`,
    }
  }
  if (el.tagName === 'BUTTON' || el.getAttribute('role') === 'tab') {
    return {
      kind: el.getAttribute('role') === 'tab' ? 'Tab' : 'Button',
      title: text || 'Action button',
      body: text
        ? `Clicks “${text}” to update, switch, or open this part of the workspace.`
        : 'Triggers the action represented by this control.',
    }
  }
  if (el.tagName === 'SUMMARY') {
    return {
      kind: 'Expandable section',
      title: text || 'Toggle section',
      body: 'Click to expand or collapse extra options and explanations while keeping the page tidy.',
    }
  }
  if (el.classList.contains('need-company-row') || el.classList.contains('need-company-card')) {
    return {
      kind: 'Account picker',
      title: text || 'Select company',
      body: 'Selects this company to load its predicted next product needs, past purchases, website interest, and project matches.',
    }
  }

  // Fallback to current route explanation so every click is genuinely informative
  const route = ROUTE_EXPLANATIONS.find((r) => pathname.startsWith(r.prefix))
  if (route) {
    return {
      kind: text && el.tagName.match(/^H[1-3]$/) ? 'Page heading' : 'Section',
      title: text && text.length < 48 ? text : route.title,
      body: route.body,
      how: route.how,
    }
  }

  return {
    kind: 'Workspace element',
    title: text || 'NexTrace interface',
    body: 'Part of the NexTrace workspace. Click any button, tab, chart, filter, or sidebar item to see how it works.',
  }
}

function measureBox(el: HTMLElement): TargetBox {
  const rect = el.getBoundingClientRect()
  return {
    top: Math.max(0, rect.top - 4),
    left: Math.max(0, rect.left - 4),
    width: Math.min(window.innerWidth, rect.width + 8),
    height: Math.min(window.innerHeight, rect.height + 8),
  }
}

export function ExplainGuideOverlay({ active, onExit }: { active: boolean; onExit: () => void }) {
  const { pathname } = useLocation()
  if (!active) return null
  return <GuideSession key={pathname} pathname={pathname} onExit={onExit} />
}

function GuideSession({ pathname, onExit }: { pathname: string; onExit: () => void }) {
  const [hoverBox, setHoverBox] = useState<TargetBox | null>(null)
  const [selected, setSelected] = useState<ActiveGuide | null>(null)
  const cardRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    document.body.classList.add('nx-guide-active')

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (selected) {
          setSelected(null)
        } else {
          onExit()
        }
      }
    }

    const onPointerMove = (event: PointerEvent) => {
      const target = event.target
      if (target instanceof Element && target.closest('[data-explain-ignore="true"]')) {
        setHoverBox(null)
        return
      }
      const el = getTargetElement(target)
      if (!el || el === document.body || el === document.documentElement) {
        setHoverBox(null)
        return
      }
      setHoverBox(measureBox(el))
    }

    const onClick = (event: MouseEvent) => {
      const target = event.target
      if (target instanceof Element && target.closest('[data-explain-ignore="true"]')) {
        return
      }
      const el = getTargetElement(target)
      if (!el || el === document.body || el === document.documentElement) return

      event.preventDefault()
      event.stopPropagation()

      setSelected({
        el,
        box: measureBox(el),
        info: explainElement(el, pathname),
      })
    }

    const syncBox = () => {
      setSelected((prev) => {
        if (!prev || !document.body.contains(prev.el)) return null
        return { ...prev, box: measureBox(prev.el) }
      })
    }

    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('pointermove', onPointerMove, true)
    document.addEventListener('click', onClick, true)
    window.addEventListener('scroll', syncBox, true)
    window.addEventListener('resize', syncBox)

    return () => {
      document.body.classList.remove('nx-guide-active')
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('pointermove', onPointerMove, true)
      document.removeEventListener('click', onClick, true)
      window.removeEventListener('scroll', syncBox, true)
      window.removeEventListener('resize', syncBox)
    }
  }, [onExit, pathname, selected])

  const vw = window.innerWidth
  const vh = window.innerHeight
  const cardWidth = Math.min(360, vw - 24)
  let cardStyle: React.CSSProperties = { width: cardWidth }

  if (selected) {
    const b = selected.box
    const estimatedHeight = selected.info.how ? 280 : 210
    const spaceBelow = vh - (b.top + b.height) - 72
    const spaceAbove = b.top - 16
    const placeBelow = spaceBelow >= estimatedHeight || (spaceBelow >= spaceAbove && spaceBelow > 160)
    const top = placeBelow
      ? Math.max(16, Math.min(vh - estimatedHeight - 72, b.top + b.height + 12))
      : Math.max(16, Math.min(vh - estimatedHeight - 72, b.top - estimatedHeight - 12))
    const left = Math.max(12, Math.min(vw - cardWidth - 12, b.left))
    cardStyle = { width: cardWidth, top, left, maxHeight: vh - 96, overflowY: 'auto' }
  }

  return createPortal(
    <>
      <div className="nx-guide-banner" data-explain-ignore="true" role="status" aria-live="polite">
        <span className="nx-guide-dot nx-pulse-dot" aria-hidden />
        <Compass size={15} aria-hidden />
        <span>
          <strong>Explain mode is on</strong>
          <small>Click anything to see what it does · Press Esc to exit</small>
        </span>
        <button type="button" className="nx-guide-exit" onClick={onExit}>
          Turn off
        </button>
      </div>

      {hoverBox && (!selected || hoverBox.top !== selected.box.top || hoverBox.left !== selected.box.left) && (
        <div
          className="nx-guide-hover-ring"
          aria-hidden
          style={{
            top: hoverBox.top,
            left: hoverBox.left,
            width: hoverBox.width,
            height: hoverBox.height,
          }}
        />
      )}

      {selected && (
        <>
          <div
            className="nx-guide-selected-ring"
            aria-hidden
            style={{
              top: selected.box.top,
              left: selected.box.left,
              width: selected.box.width,
              height: selected.box.height,
            }}
          />
          <div
            ref={cardRef}
            className="nx-guide-card nx-explain-in"
            data-explain-ignore="true"
            role="dialog"
            aria-label={`Explanation: ${selected.info.title}`}
            style={cardStyle}
          >
            <div className="nx-guide-card-head">
              <span className="nx-guide-kind">
                <HelpCircle size={12} aria-hidden />
                {selected.info.kind}
              </span>
              <button
                type="button"
                className="nx-guide-close"
                aria-label="Close explanation"
                onClick={() => setSelected(null)}
              >
                <X size={15} />
              </button>
            </div>
            <h3>{selected.info.title}</h3>
            <p>{selected.info.body}</p>
            {selected.info.how && (
              <div className="nx-guide-how">
                <Sparkles size={13} aria-hidden />
                <span>
                  <b>How it works:</b> {selected.info.how}
                </span>
              </div>
            )}
            <div className="nx-guide-card-foot">
              <small>Click another item to keep exploring</small>
              <button type="button" onClick={onExit}>
                Exit guide
              </button>
            </div>
          </div>
        </>
      )}
    </>,
    document.body,
  )
}

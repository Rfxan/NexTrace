import {
  loadAccuracy,
  loadBrief,
  loadCustomers,
  loadData,
  loadLeads,
  loadProducts,
  loadToday,
  searchWorkspace,
} from '../api/workspace'
import { ago, day, place, rupees } from './format'
import {
  KNOWLEDGE_BASE,
  findPageGuide,
  type ChatAction,
  type KnowledgeEntry,
} from './chatbotKnowledge'

export interface ChatRecordCard {
  title: string
  subtitle: string
  badge?: string
  badgeTone?: 'good' | 'warn' | 'bad' | 'hot' | 'neutral'
  to: string
}

export interface ChatReply {
  title: string
  summary: string
  points?: string[]
  simpleTip?: string
  cards?: ChatRecordCard[]
  actions?: ChatAction[]
  followUps?: string[]
  sourceNote?: string
}

const STOP_WORDS = new Set([
  'the', 'is', 'are', 'was', 'were', 'a', 'an', 'of', 'to', 'in', 'on', 'for', 'and', 'or', 'at', 'by', 'with',
  'me', 'my', 'i', 'you', 'we', 'it', 'this', 'that', 'these', 'those', 'do', 'does', 'did', 'can', 'could',
  'please', 'tell', 'show', 'give', 'get', 'find', 'check', 'about', 'what', 'whats', 'how', 'who', 'where',
])

const NAV_TARGETS: { pattern: RegExp; label: string; to: string; note: string }[] = [
  { pattern: /\b(today|call list|morning list)\b/i, label: 'Today', to: '/today', note: 'Your morning call list.' },
  { pattern: /\b(customers?|buyers?)\b/i, label: 'Customers', to: '/customers', note: 'Everyone who has bought from you.' },
  { pattern: /\b(lead discovery|prospects?)\b/i, label: 'Lead Discovery', to: '/prospects', note: 'New buyers ranked out of 100.' },
  { pattern: /\b(visits?|field trips?|segments?|groups?)\b/i, label: 'Territory & Segments', to: '/segments', note: 'Customers and leads by city, industry or product type.' },
  { pattern: /\b(review|duplicates? queue)\b/i, label: 'Review', to: '/review', note: 'Possible duplicate records waiting for a yes/no check.' },
  { pattern: /\b(orders?(?: import)?|upload orders?)\b/i, label: 'Orders import', to: '/data/orders', note: 'Upload Excel, Tally, Zoho, or CSV order files.' },
  { pattern: /\b(accuracy|benchmarks?|report card)\b/i, label: 'Accuracy', to: '/data/accuracy', note: 'Matching test results on real and tricky records.' },
  { pattern: /\b(people|privacy|remove person|delete person)\b/i, label: 'People & Privacy', to: '/data/people', note: 'Find and remove a contact’s personal details.' },
  { pattern: /\b(data health|data page|data sources?|\bdata\b)\b/i, label: 'Data', to: '/data', note: 'Connected sources, imports, and data health.' },
  { pattern: /\b(how it works|guide page|handbook|\bhow\b)\b/i, label: 'How it works', to: '/how', note: 'Plain-English guide to every rule and formula.' },
  { pattern: /\b(add enquiry|new enquiry|enquiry|inquiry)\b/i, label: 'Add enquiry', to: '/enquiry', note: 'Log a new call, email, or quote request.' },
  { pattern: /\b(account explorer|all accounts|\baccounts\b)\b/i, label: 'Account explorer', to: '/accounts', note: 'Every company with confidence scores.' },
  { pattern: /\b(territory(?: map)?|india map|\bmap\b)\b/i, label: 'Territory map', to: '/territory', note: 'Where your customers and demand live across India.' },
  { pattern: /\b(lead analysis)\b/i, label: 'Lead analysis', to: '/leads', note: 'Advanced lead scoring filters and source inspection.' },
  { pattern: /\b(next needs?)\b/i, label: 'Next needs', to: '/next-need', note: 'Pick a company to see what products they may need next.' },
  { pattern: /\b(pathfinder)\b/i, label: 'Pathfinder', to: '/pathfinder', note: 'Pick a product to find the best companies to pitch.' },
  { pattern: /\b(account history|trajectory|timeline)\b/i, label: 'Account history', to: '/trajectory', note: 'See how a company changed over time.' },
  { pattern: /\b(read a website|collect|scrape website)\b/i, label: 'Read a website', to: '/collect', note: 'Pull public facts from a company website.' },
  { pattern: /\b(business plan)\b/i, label: 'Business plan', to: '/business', note: 'Business overview and plan.' },
  { pattern: /\b(home|landing|pricing page)\b/i, label: 'Home', to: '/', note: 'Welcome page with overview, pricing, and ROI calculator.' },
]

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s%]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOP_WORDS.has(w))
}

function editDistance(a: string, b: string): number {
  const m = a.length
  const n = b.length
  if (Math.abs(m - n) > 2) return 3
  const dp = Array.from({ length: n + 1 }, (_, j) => j)
  for (let i = 1; i <= m; i++) {
    let prev = dp[0]
    dp[0] = i
    for (let j = 1; j <= n; j++) {
      const temp = dp[j]
      dp[j] = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, dp[j], dp[j - 1])
      prev = temp
    }
  }
  return dp[n]
}

function scoreEntry(entry: KnowledgeEntry, rawLower: string, tokens: string[], pathname: string): number {
  let score = 0
  for (const kw of entry.keywords) {
    const k = kw.toLowerCase()
    if (rawLower.includes(k)) {
      score += k.includes(' ') ? 8 : 4.5
      continue
    }
    const kwTokens = k.split(/\s+/)
    for (const t of tokens) {
      for (const kt of kwTokens) {
        if (t === kt) {
          score += 2.8
        } else if (t.length >= 4 && kt.length >= 4 && editDistance(t, kt) <= (t.length >= 6 ? 2 : 1)) {
          score += 2.1
        } else if (t.length >= 4 && kt.length >= 4 && (kt.startsWith(t.slice(0, 4)) || t.startsWith(kt.slice(0, 4)))) {
          score += 1.4
        }
      }
    }
  }
  if (entry.title.toLowerCase().includes(rawLower) && rawLower.length >= 4) score += 5
  if (entry.routes?.some((r) => pathname.startsWith(r))) score += 1.0
  return score
}

function statusTone(status: string): ChatRecordCard['badgeTone'] {
  if (status === 'Active' || status === 'High Priority') return 'good'
  if (status === 'Reorder due' || status === 'Medium Priority') return 'warn'
  if (status === 'Gone quiet') return 'bad'
  if (status === 'Buying now') return 'hot'
  return 'neutral'
}

export async function answerQuestion(rawInput: string, pathname: string): Promise<ChatReply> {
  const input = rawInput.trim()
  const lower = input.toLowerCase()
  const controller = new AbortController()
  const { signal } = controller

  // 1. Friendly greetings
  if (/^(hi|hello|hey|yo|hii+|good\s+(morning|afternoon|evening)|namaste|help\??)\b[.!]*$/i.test(lower)) {
    const guide = findPageGuide(pathname)
    return {
      title: 'Hi! I’m your NexTrace Helper 👋',
      summary: `I know every page, rule, and live record in NexTrace — and I’ll keep everything super simple. You’re currently on **${guide.name}**.`,
      points: [
        'Ask **"Who should I call today?"** to get your live call list.',
        'Ask **"Tell me about <company>"** or **"Customers in Pune"** to search live data.',
        'Ask **"How are leads scored?"** or **"How does matching work?"** for simple explanations.',
        'Ask **"Turn on dark mode"**, **"Turn on explain mode"**, or **"Open Territory map"** and I’ll do it for you!',
      ],
      followUps: guide.suggestions,
    }
  }

  // 2. Thanks / goodbye
  if (/^(thanks?|thank you|thx|awesome|cool|great|nice|got it|bye)\b/i.test(lower) && input.split(/\s+/).length <= 4) {
    return {
      title: 'Happy to help! 😊',
      summary: 'Anytime you’re unsure about a button, score, or customer, just ask me in plain English.',
      followUps: ['Who should I call today?', 'Give me a sales summary', 'What is this page?'],
    }
  }

  // 3. Theme switch commands (live action!)
  if (/\b(dark mode|dark theme|night mode)\b/i.test(lower) && /\b(turn on|enable|switch|change|make|use|toggle|set|go)\b/i.test(lower)) {
    return {
      title: 'Switching to Dark mode',
      summary: 'Got it! I’m switching the look for you right now with the smooth reveal animation.',
      actions: [{ label: 'Toggle theme again', kind: 'theme', value: 'toggle' }],
      simpleTip: 'Dark mode is easier on your eyes at night, and your browser remembers your choice.',
      followUps: ['Switch to light mode', 'What is this page?'],
    }
  }
  if (/\b(light mode|light theme|day mode)\b/i.test(lower) && /\b(turn on|enable|switch|change|make|use|toggle|set|go)\b/i.test(lower)) {
    return {
      title: 'Switching to Light mode',
      summary: 'All set — flipping back to bright, crisp Light mode.',
      actions: [{ label: 'Toggle theme again', kind: 'theme', value: 'toggle' }],
      followUps: ['Switch to dark mode', 'What is this page?'],
    }
  }

  // 4. Explain mode commands (live action!)
  if (/\b(explain mode|guide mode|click to explain)\b/i.test(lower) && /\b(turn on|enable|start|open|activate|show|use)\b/i.test(lower)) {
    return {
      title: 'Turning on Explain mode',
      summary: 'Explain mode is active! Click **any** button, chart, tab, or menu item on the page to see a super-simple explanation without losing your place.',
      actions: [{ label: 'Turn off Explain mode', kind: 'explain', value: 'off' }],
      simpleTip: 'Press `Esc` or click **Exit explain** in the top bar anytime to return to normal clicking.',
      followUps: ['What is this page?', 'Who should I call today?'],
    }
  }
  if (/\b(explain mode|guide mode)\b/i.test(lower) && /\b(turn off|disable|stop|exit|close|hide)\b/i.test(lower)) {
    return {
      title: 'Turning off Explain mode',
      summary: 'Explain mode is off now — clicking buttons and links works normally again.',
      actions: [{ label: 'Turn on Explain mode', kind: 'explain', value: 'on' }],
      followUps: ['Who should I call today?', 'Show the top leads'],
    }
  }

  // 5. Contextual "what is this page?" / "help me here"
  if (/\b(this page|current page|here|where am i|what am i looking at)\b/i.test(lower)) {
    const guide = findPageGuide(pathname)
    return {
      title: `You’re on ${guide.name}`,
      summary: guide.what,
      points: guide.canDo.map((line) => `• ${line}`),
      simpleTip: 'Want to learn what a specific button here does? Turn on **Explain mode** and click right on it!',
      actions: [{ label: 'Turn on Explain mode', kind: 'explain', value: 'on' }],
      followUps: guide.suggestions,
    }
  }

  // 6. Direct navigation requests ("open X", "go to X", "take me to X", "navigate to X")
  if (/^(open|go to|take me to|navigate to|visit|jump to|launch)\s+/i.test(lower)) {
    const targetText = lower.replace(/^(open|go to|take me to|navigate to|visit|jump to|launch)\s+/i, '')
    if (/compare.*(lead|top)/i.test(targetText)) {
      return {
        title: 'Opening Lead Comparison',
        summary: 'Taking you to **Lead Discovery** with your top 3 leads lined up side by side!',
        actions: [{ label: 'Compare top 3 leads', kind: 'navigate', value: '/prospects?compare=top' }],
        followUps: ['How are leads scored?', 'Show the top leads'],
      }
    }
    const nav = NAV_TARGETS.find((t) => t.pattern.test(targetText))
    if (nav) {
      return {
        title: `Opening ${nav.label}`,
        summary: `${nav.note} I’ve opened **${nav.label}** for you!`,
        actions: [{ label: `Go to ${nav.label}`, kind: 'navigate', value: nav.to }],
        followUps: findPageGuide(nav.to).suggestions,
      }
    }
  }

  // 7. Live data: Compare top leads
  if (/\bcompare\b.*\bleads?\b|\btop\s*3\s*leads?\b/i.test(lower)) {
    return {
      title: 'Compare your top leads side by side',
      summary: 'Comparing puts the best leads next to each other so you can instantly see who has stronger proof and why.',
      actions: [
        { label: 'Compare top 3 leads now', kind: 'navigate', value: '/prospects?compare=top' },
        { label: 'Open Lead Discovery', kind: 'navigate', value: '/prospects' },
      ],
      simpleTip: 'Higher buying intent (like a fresh quote request) always beats passive browsing when scores are close.',
      followUps: ['How are leads scored?', 'Show the top leads'],
    }
  }

  // 8. Live data: Who should I call today?
  if (/\b(call today|who to call|who should i call|morning list|call list|urgent|priority calls?)\b/i.test(lower)) {
    try {
      const today = await loadToday(signal)
      const top = today.actions.slice(0, 5)
      return {
        title: 'Who to call first today',
        summary: top.length
          ? `Here are your **top ${top.length}** calls right now (out of ${today.actions.length} total actions) as of **${day(today.as_of)}**:`
          : 'No urgent calls are queued right now — check your Leads or Customers list for fresh ideas.',
        cards: top.map((a) => ({
          title: a.company,
          subtitle: a.reason,
          badge: a.kind,
          badgeTone: statusTone(a.kind),
          to: a.is_customer ? `/customers/${a.company_id}` : `/prospects`,
        })),
        simpleTip: 'Start at the top! Fresh quote requests come first, then regular buyers who are overdue for their usual order.',
        actions: [{ label: 'Open Today page', kind: 'navigate', value: '/today' }],
        followUps: ['Give me a sales summary', 'Who is overdue for a reorder?', 'Show the top leads'],
        sourceNote: today.sample_data ? 'Live sample data' : 'Live workspace data',
      }
    } catch {
      return offlineFallback('Today', '/today', 'Open **Today** to see who needs a call first.')
    }
  }

  // 9. Live data: Sales / workspace summary
  if (/\b(summary|overview stats|dashboard|sales|revenue|90[- ]?day|numbers|how are we doing|stats)\b/i.test(lower) && !/\bpricing|cost|plan\b/i.test(lower)) {
    try {
      const today = await loadToday(signal)
      const m = today.metrics
      const highPriority = today.lead_priority?.['High Priority'] ?? m.high_priority_leads ?? 0
      return {
        title: 'Quick business snapshot',
        summary: `Here’s how **${today.supplier || 'your workspace'}** looks as of **${day(today.as_of)}**:`,
        points: [
          `**Sales (last 90 days):** ${rupees(m.sales_90_days_paise)} (previous 90 days: ${rupees(m.previous_90_days_paise)})`,
          `**Customers:** ${m.customers} total · **${m.reorder_due}** reorder due · **${m.gone_quiet}** gone quiet`,
          `**Leads:** ${m.leads} active leads · **${highPriority}** High Priority`,
          `**Calls waiting today:** ${today.actions.length} suggested actions`,
        ],
        simpleTip: 'Focus on the **reorder due** customers (easy repeat money!) and **High Priority** leads (hot new buyers).',
        actions: [
          { label: 'Open Today', kind: 'navigate', value: '/today' },
          { label: 'Open Customers', kind: 'navigate', value: '/customers' },
          { label: 'Open Lead Discovery', kind: 'navigate', value: '/prospects' },
        ],
        followUps: ['Who should I call today?', 'Who is overdue for a reorder?', 'Show the top leads'],
        sourceNote: today.sample_data ? 'Live sample data' : 'Live workspace data',
      }
    } catch {
      return offlineFallback('Today', '/today', 'Open **Today** to view your live sales summary.')
    }
  }

  // 10. Live data: Top leads
  if (/\b(top|best|hot|high priority|strongest|recommended)\s+leads?\b|\bwho is a (hot|good|best) lead\b|\blead list\b/i.test(lower)) {
    try {
      const data = await loadLeads(signal)
      const top = data.items.slice(0, 5)
      return {
        title: 'Your strongest leads right now',
        summary: `Showing the **top ${top.length}** leads out of **${data.items.length}** total (scored out of 100):`,
        cards: top.map((l) => ({
          title: `${l.name} · ${l.score}/100`,
          subtitle: l.reasons[0]?.text || l.next_step,
          badge: l.priority,
          badgeTone: statusTone(l.priority),
          to: `/customers/${l.id}`,
        })),
        simpleTip: 'Score **75–100** = High Priority · **50–74** = Medium · **25–49** = Low · **1–24** = Limited Evidence.',
        actions: [
          { label: 'Compare top 3 leads', kind: 'navigate', value: '/prospects?compare=top' },
          { label: 'Open Lead Discovery', kind: 'navigate', value: '/prospects' },
        ],
        followUps: ['How are leads scored?', 'Show top industries', 'Open Lead Discovery'],
        sourceNote: data.sample_data ? 'Live sample data' : 'Live workspace data',
      }
    } catch {
      return offlineFallback('Lead Discovery', '/prospects', 'Open **Lead Discovery** to see your ranked leads.')
    }
  }

  // 11. Live data: Top industries / benchmarks
  if (/\b(top industr|best industr|industry benchmark|industry similarity|industry points|which industr)\b/i.test(lower)) {
    try {
      const data = await loadLeads(signal)
      const eligible = data.benchmarks.filter((b) => b.eligible).slice(0, 5)
      return {
        title: 'Your top industries by sales',
        summary: eligible.length
          ? `Only industries with at least **${data.industry_rules.minimum} customers** earn bonus points for new leads. Here are your top ones:`
          : 'There isn’t enough historical sales data yet to rank industries for similarity points.',
        points: eligible.map(
          (b) => `**#${b.rank} ${b.industry}:** ${rupees(b.sales_paise)} (${b.customers} customers) → **+${b.rank_points} lead pts**`,
        ),
        simpleTip: 'If a new lead works in the same industry as your best customers, they get a small bonus (up to **15 points**) because they’re more likely to fit!',
        actions: [{ label: 'Open Lead Discovery', kind: 'navigate', value: '/prospects' }],
        followUps: ['How are leads scored?', 'Show the top leads'],
        sourceNote: data.sample_data ? 'Live sample data' : 'Live workspace data',
      }
    } catch {
      return offlineFallback('Lead Discovery', '/prospects', 'Open **Lead Discovery** to see industry benchmarks.')
    }
  }

  // 12. Live data: Overdue / reorder due / gone quiet / biggest customers
  if (/\b(overdue|who is late|reorder due|need to reorder|gone quiet|silent customers?|biggest customers?|top customers?)\b/i.test(lower) && !/\bhow|mean|what does|rule|formula|decided\b/i.test(lower)) {
    const mode = /gone quiet|silent/i.test(lower)
      ? 'Gone quiet'
      : /biggest|top customer/i.test(lower)
        ? 'Biggest'
        : 'Reorder due'
    try {
      const query = mode === 'Biggest' ? '' : `status=${encodeURIComponent(mode)}`
      const data = await loadCustomers(query)(signal)
      const items = data.items.slice(0, 5)
      const title =
        mode === 'Biggest'
          ? 'Your biggest customers'
          : mode === 'Gone quiet'
            ? 'Customers who have gone quiet'
            : 'Customers overdue for a reorder'
      return {
        title,
        summary: items.length
          ? `Showing the **top ${items.length}** (out of ${data.items.length}) sorted by total value:`
          : `Good news — there are no customers marked **${mode}** right now!`,
        cards: items.map((c) => ({
          title: `${c.name} · ${rupees(c.value_paise)}`,
          subtitle: `${place(c)} · ${c.days_since_order !== null ? `last order ${ago(c.days_since_order)}` : 'no order date'}${c.usual_gap_days ? ` (usually every ${c.usual_gap_days}d)` : ''}`,
          badge: c.status,
          badgeTone: statusTone(c.status),
          to: `/customers/${c.id}`,
        })),
        simpleTip:
          mode === 'Reorder due'
            ? 'Call these folks first — they already know and trust you!'
            : mode === 'Gone quiet'
              ? 'Check in politely to ask if they moved, switched suppliers, or need updated pricing.'
              : 'Your top customers deserve regular check-ins so they never drift to a competitor.',
        actions: [{ label: 'Open Customers list', kind: 'navigate', value: '/customers' }],
        followUps: ['How is a reorder due decided?', 'Give me a sales summary', 'Who should I call today?'],
        sourceNote: data.sample_data ? 'Live sample data' : 'Live workspace data',
      }
    } catch {
      return offlineFallback('Customers', '/customers', 'Open **Customers** to see your buyer list.')
    }
  }

  // 13. Live data: Review queue count & data status
  if (/\b(how many.*review|review queue|waiting.*review|pending.*review|how many.*sources?|how many.*companies|how many.*records?)\b/i.test(lower)) {
    try {
      const data = await loadData(signal)
      return {
        title: 'Live data & review status',
        summary: `Here’s what is currently stored in NexTrace (as of **${day(data.as_of)}**):`,
        points: [
          `**Companies:** ${data.identity.companies} clean company profiles (built from **${data.identity.records}** raw records)`,
          `**Waiting in Review:** **${data.to_review}** pairs need a quick human Yes/No`,
          `**Data sources:** ${data.sources.length} sources connected`,
          `**Stored facts (evidence):** ${data.evidence.toLocaleString('en-IN')} source-backed items`,
        ],
        simpleTip: data.to_review > 0
          ? 'Whenever you have 2 minutes, check **Review** — each pair only needs a single decision once!'
          : 'Zero items waiting in Review — everything is clean and tidy!',
        actions: [
          { label: 'Open Review queue', kind: 'navigate', value: '/review' },
          { label: 'Open Data health', kind: 'navigate', value: '/data' },
        ],
        followUps: ['How does duplicate matching work?', 'How accurate is NexTrace?'],
        sourceNote: data.sample_data ? 'Live sample data' : 'Live workspace data',
      }
    } catch {
      return offlineFallback('Data', '/data', 'Open **Data** to see your live record counts.')
    }
  }

  // 14. Live data: Accuracy benchmarks
  if (/\b(accurate|accuracy|benchmark|benchmarks|wrong join|false merge|test results?|report card|how good is matching)\b/i.test(lower)) {
    try {
      const acc = await loadAccuracy(signal)
      const real = acc.real_names?.now
      const synth = acc.current
      return {
        title: 'NexTrace’s matching report card',
        summary: 'We test our matcher on real Indian company names AND extra-tricky fake records so there are no surprises:',
        points: [
          ...(real
            ? [
                `**Real Indian companies (${real.companies.toLocaleString('en-IN')} firms):** caught **${Math.round(real.match_rate * 100)}%** automatically, with only **${(real.false_merge_rate * 100).toFixed(1)}%** wrong joins.`,
              ]
            : []),
          `**Hard test set (${synth.records} messy records):** matched **${Math.round(synth.match_rate * 100)}%** automatically, with **${(synth.false_merge_rate * 100).toFixed(1)}%** wrong joins.`,
          '**Everything else** goes safely to **Review** instead of guessing wrong!',
        ],
        simpleTip: 'A wrong join is much worse than asking a human once — because mixing two customers sends a salesperson to the wrong company.',
        actions: [
          { label: 'Open Accuracy page', kind: 'navigate', value: '/data/accuracy' },
          { label: 'Open Matching guide', kind: 'navigate', value: '/how?part=matching' },
        ],
        followUps: ['How does fuzzy matching work?', 'How many need review?'],
      }
    } catch {
      return offlineFallback('Accuracy', '/data/accuracy', 'Open **Data → Accuracy** to view the matching test results.')
    }
  }

  // 15. Live data: Products catalogue
  if (/\b(products?|catalogue|catalog|what do we sell|skus?|categories)\b/i.test(lower) && !/\bnext need|pathfinder|recommend|score\b/i.test(lower)) {
    try {
      const data = await loadProducts(signal)
      const cats = Array.from(new Set(data.items.map((p) => p.category))).sort()
      return {
        title: `Your product catalogue (${data.items.length} products)`,
        summary: `NexTrace tracks **${data.items.length}** products across **${cats.length}** categories:`,
        points: [
          `**Categories:** ${cats.slice(0, 8).join(', ')}${cats.length > 8 ? ` (+${cats.length - 8} more)` : ''}`,
          `**Examples:** ${data.items.slice(0, 5).map((p) => p.name).join(' · ')}`,
        ],
        simpleTip: 'Pick a product in **Pathfinder** to find companies that might buy it, or pick a company in **Next needs** to see which products fit them!',
        actions: [
          { label: 'Open Pathfinder', kind: 'navigate', value: '/pathfinder' },
          { label: 'Open Next needs', kind: 'navigate', value: '/next-need' },
        ],
        followUps: ['How is Pathfinder different from Next needs?', 'How are next needs scored?'],
      }
    } catch {
      return offlineFallback('Pathfinder', '/pathfinder', 'Open **Pathfinder** to browse products and target accounts.')
    }
  }

  // 16. Live search: "customers in Pune", "PIN 411001", "tell me about <company>", "find <name>"
  const lookupMatch = input.match(
    /^(?:tell me about|info on|about|find|search(?: for)?|look up|lookup|where is|check|show me)\s+(.+)$/i,
  )
  const locationOrPin = /\b(customers?|leads?|companies?)\s+in\s+[a-z\s]+/i.test(lower) || /\bpin\s*\d{6}\b|\b\d{6}\b/.test(lower)

  if (lookupMatch || locationOrPin) {
    const query = (lookupMatch ? lookupMatch[1] : input).replace(/[?.!]+$/, '').trim()
    try {
      const res = await searchWorkspace(query)
      if (res.companies.length > 0) {
        // If user asked specifically about 1 exact company, fetch its live brief!
        const first = res.companies[0]
        if (lookupMatch && (res.companies.length === 1 || first.name.toLowerCase().includes(query.toLowerCase()))) {
          try {
            const brief = await loadBrief(String(first.id))(signal)
            const c = brief.company
            return {
              title: c.name,
              summary: `**${c.industry || 'Industry unknown'}** · ${place(c)} · Status: **${c.status}**`,
              points: [
                `**Orders:** ${c.order_count} total · **Value:** ${rupees(c.value_paise)}`,
                `**Last order:** ${c.days_since_order !== null ? ago(c.days_since_order) : 'None yet'}${c.usual_gap_days ? ` (usual gap: ${c.usual_gap_days} days)` : ''}`,
                `**Why call:** ${brief.pitch.why}`,
                ...(brief.pitch.offer ? [`**What to offer:** ${brief.pitch.offer}`] : []),
              ],
              simpleTip: brief.pitch.careful ? `Heads-up: ${brief.pitch.careful}` : `Identity confidence: **${Math.round(c.confidence * 100)}%** sure linked records belong together.`,
              actions: [
                { label: 'Open Customer Brief', kind: 'navigate', value: `/customers/${c.id}` },
                { label: 'Open Full Account File', kind: 'navigate', value: `/accounts/${c.id}` },
                { label: 'See Next needs', kind: 'navigate', value: `/next-need?company_id=${c.id}` },
              ],
              followUps: ['Who should I call today?', 'How are next needs scored?', 'What does confidence % mean?'],
              sourceNote: brief.sample_data ? 'Live sample data' : 'Live workspace data',
            }
          } catch {
            // Fall through to compact search cards below
          }
        }
        return {
          title: `Found ${res.companies.length} match${res.companies.length === 1 ? '' : 'es'} for “${query}”`,
          summary: res.area?.place ? `Located around **${res.area.place}**.` : 'Click any company below to open its full cheat-sheet brief:',
          cards: res.companies.slice(0, 5).map((c) => ({
            title: c.name,
            subtitle: `${c.industry || 'Industry unknown'} · ${place(c)}`,
            badge: `${Math.round(c.confidence * 100)}% match`,
            badgeTone: c.confidence >= 0.8 ? 'good' : 'warn',
            to: `/customers/${c.id}`,
          })),
          actions: [{ label: `View all results for “${query}”`, kind: 'navigate', value: `/ask?q=${encodeURIComponent(query)}` }],
          followUps: ['Who should I call today?', 'How does matching work?'],
        }
      }
      if (res.kind === 'question') {
        return {
          title: `Search results for “${query}”`,
          summary: 'I turned your question into a live workspace filter. Click below to open the full list!',
          actions: [{ label: 'Open search results', kind: 'navigate', value: `/ask?q=${encodeURIComponent(query)}` }],
          followUps: ['Who should I call today?', 'Show the top leads'],
        }
      }
    } catch {
      // Fall through cleanly to knowledge base
    }
  }

  // 17. Knowledge base fuzzy match (covers every concept, formula, workflow, FAQ, pricing, tech)
  const tokens = tokenize(input)
  let best: { entry: KnowledgeEntry; score: number } | null = null
  for (const entry of KNOWLEDGE_BASE) {
    const score = scoreEntry(entry, lower, tokens, pathname)
    if (score > 0 && (!best || score > best.score)) {
      best = { entry, score }
    }
  }

  if (best && best.score >= 2.0) {
    const e = best.entry
    return {
      title: e.title,
      summary: e.summary,
      points: e.points,
      simpleTip: e.simpleTip,
      actions: e.actions,
      followUps: e.followUps,
    }
  }

  // 18. Friendly fallback: explain current page + offer top helpful actions
  const guide = findPageGuide(pathname)
  return {
    title: 'I didn’t quite catch that — here’s how I can help!',
    summary: `Try asking in everyday words. Right now you’re on **${guide.name}**, and I can look up live data, explain any rule, or open pages for you.`,
    points: [
      '**Live data:** "Who should I call today?", "Give me a sales summary", "Show the top leads", "Who is overdue?"',
      '**Find a company:** "Tell me about Robovanta", "Customers in Pune"',
      '**Simple explanations:** "How are leads scored?", "How does fuzzy matching work?", "How much does it cost?"',
      '**Quick actions:** "Turn on dark mode", "Turn on explain mode", "Open Territory map"',
    ],
    actions: [
      { label: 'Turn on Explain mode', kind: 'explain', value: 'on' },
      { label: 'Open How it works', kind: 'navigate', value: '/how' },
    ],
    followUps: guide.suggestions,
  }
}

function offlineFallback(pageName: string, to: string, summary: string): ChatReply {
  return {
    title: `Couldn’t reach live ${pageName} data right now`,
    summary: `${summary} You can check if the backend server is running and try again.`,
    actions: [{ label: `Open ${pageName}`, kind: 'navigate', value: to }],
    followUps: ['Explain NexTrace in 1 minute', 'How are leads scored?', 'How does matching work?'],
  }
}

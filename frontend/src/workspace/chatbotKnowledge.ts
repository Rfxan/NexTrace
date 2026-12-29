/**
 * Complete, plain-English knowledge base for the NexTrace Helper chatbot.
 * Written so a total beginner can understand every page, formula, workflow,
 * pricing plan, and technical detail on the very first read.
 *
 * All numbers and routes match the current `main` branch code (lead_priority_v1,
 * /how, matching weights, signal expiry windows, pricing plans).
 */

export interface ChatAction {
  label: string
  kind: 'navigate' | 'theme' | 'explain' | 'prompt'
  value: string
}

export interface KnowledgeEntry {
  id: string
  title: string
  keywords: string[]
  /** Routes where this entry gets a gentle relevance boost */
  routes?: string[]
  summary: string
  points?: string[]
  simpleTip?: string
  actions?: ChatAction[]
  followUps?: string[]
}

export interface PageGuide {
  prefix: string
  name: string
  what: string
  canDo: string[]
  suggestions: string[]
}

export const PAGE_GUIDES: PageGuide[] = [
  {
    prefix: '/today',
    name: 'Today',
    what: 'Your morning call list! It puts the most urgent customers and hot leads right at the top so you know who to call first.',
    canDo: [
      'Click any company to open their cheat-sheet brief before calling.',
      'Check 90-day sales, overdue reorders, and high-priority leads at a glance.',
      'Use the search bar to ask plain-English questions like "customers in Pune".',
    ],
    suggestions: ['Who should I call today?', 'Give me a sales summary', 'How is a reorder due decided?'],
  },
  {
    prefix: '/customers/',
    name: 'Customer Brief',
    what: 'A single-page cheat sheet for one customer — what they buy, when they last ordered, and what you should pitch next.',
    canDo: [
      'See if they are Active, Reorder due, or Gone quiet.',
      'Read their buying signals, website visits, and suggested next pitch.',
      'Open the Deep Analysis folder for graphs, history, and exact source proof.',
    ],
    suggestions: ['Explain this page simply', 'How are next needs scored?', 'What does Reorder due mean?'],
  },
  {
    prefix: '/customers',
    name: 'Customers',
    what: 'Everyone who has already bought from you before, with your biggest spenders at the top.',
    canDo: [
      'Filter by Active, Reorder due, or Gone quiet.',
      'Click any customer to read their full brief and order history.',
      'Search by name, GST number, phone, or city.',
    ],
    suggestions: ['Who is overdue for a reorder?', 'Who has gone quiet?', 'Show my biggest customers'],
  },
  {
    prefix: '/prospects',
    name: 'Lead Discovery',
    what: 'Companies that have NOT bought from you yet, ranked from 0 to 100 by how strong the clues are that they might buy.',
    canDo: [
      'See why each lead earned points across 4 categories (Intent, Signals, Engagement, Industry).',
      'Compare leads side by side to see why one beats another.',
      'Track each lead’s stage (new, contacted, qualified, quoted, won, lost).',
    ],
    suggestions: ['Show the top leads', 'How are leads scored?', 'Compare top 3 leads'],
  },
  {
    prefix: '/segments',
    name: 'Territory & Segments',
    what: 'Groups your customers and leads by city, industry or product type, and shows who to visit first in each group.',
    canDo: [
      'Click a group to see its customers and leads, or search by city or PIN code.',
      'Choose “Who to visit first” to see the most urgent companies at the top.',
    ],
    suggestions: ['How do I plan visits by PIN code?', 'Search customers in Pune', 'Open Territory map'],
  },
  {
    prefix: '/review',
    name: 'Review Queue',
    what: 'Possible duplicate companies where NexTrace isn’t 80% sure they are the same business. You decide Yes or No once.',
    canDo: [
      'Compare two records side by side (name, GSTIN, phone, address).',
      'Join them if they are the same company, or keep them apart if they are different.',
      'Prevent risky mix-ups like merging two sister units or shared-office firms.',
    ],
    suggestions: ['How many need review?', 'How does duplicate matching work?', 'What if two GST numbers differ?'],
  },
  {
    prefix: '/data/orders',
    name: 'Orders Import',
    what: 'Where you upload sales order spreadsheets (Excel, Tally, Zoho, or CSV) and check for problems before saving.',
    canDo: [
      'Preview every row and see why any bad line is refused.',
      'Avoid duplicates — uploading the same file twice changes nothing.',
      'Undo the last import if you uploaded the wrong file.',
    ],
    suggestions: ['How do I import orders?', 'What happens if I upload the same file twice?', 'Can I undo an import?'],
  },
  {
    prefix: '/data/accuracy',
    name: 'Accuracy Benchmarks',
    what: 'NexTrace’s report card! Proves how accurately it matches messy Indian company names before you trust it.',
    canDo: [
      'See real-world match rate vs. wrong-join rate.',
      'Check how hard, deliberately tricky test records performed.',
    ],
    suggestions: ['How accurate is NexTrace?', 'Why do you test wrong joins?', 'How does matching work?'],
  },
  {
    prefix: '/data/people',
    name: 'People & Privacy',
    what: 'Find a person by name, email, or phone and remove their personal details while keeping the company’s order history intact.',
    canDo: [
      'Search for individual contacts, emails, or phone numbers.',
      'Delete expired personal data safely for privacy compliance.',
    ],
    suggestions: ['How do I remove a person’s data?', 'Where is my data stored?', 'Does NexTrace send data to AI?'],
  },
  {
    prefix: '/data',
    name: 'Data Health',
    what: 'Your control room showing what files and sources are connected, how many companies exist, and what needs review.',
    canDo: [
      'Jump to Orders import, Review queue, Accuracy report card, or People privacy.',
      'Turn individual data sources on/off to see how scores change.',
    ],
    suggestions: ['How many records need review?', 'How do I import Excel orders?', 'Where is my data stored?'],
  },
  {
    prefix: '/how',
    name: 'How it works',
    what: 'The plain-English handbook explaining every rule, score, formula, and piece of tech behind NexTrace.',
    canDo: [
      'Explore 6 short tabs: In one minute, Matching, Leads, Next needs, New and old records, Technology.',
      'Play with the interactive lead score calculator.',
    ],
    suggestions: ['Explain NexTrace in 1 minute', 'How does fuzzy matching work?', 'What tech does NexTrace use?'],
  },
  {
    prefix: '/enquiry',
    name: 'Add Enquiry',
    what: 'Log a brand-new phone call, email, or quote request — NexTrace immediately checks if that company already exists.',
    canDo: [
      'Enter the company name, contact details, and product asked about.',
      'See if it matches an existing customer or opens a new lead.',
    ],
    suggestions: ['How does adding an enquiry work?', 'Show the top leads', 'Open Today'],
  },
  {
    prefix: '/ask',
    name: 'Ask Results',
    what: 'Answers plain-English search questions like "customers in Pune" or "no order in 90 days" using your live records.',
    canDo: [
      'See any spelling fixes NexTrace made automatically.',
      'Click any matching company to open their full brief.',
    ],
    suggestions: ['Search customers in Pune', 'Who is overdue for a reorder?', 'Open Customers'],
  },
  {
    prefix: '/accounts/',
    name: 'Full Account File',
    what: 'The deep-dive folder for one company split into focused tabs (Brief, Purchases, Activity, Signals, Identity, Opportunities, Evidence, Graph, History).',
    canDo: [
      'Trace every single claim back to the exact source file and date.',
      'Explore the Knowledge Graph to see how records connect.',
      'Rewind the clock with Account history.',
    ],
    suggestions: ['What is the Knowledge Graph?', 'What does confidence % mean?', 'Open Account explorer'],
  },
  {
    prefix: '/accounts',
    name: 'Account Explorer',
    what: 'A searchable list of every company in NexTrace along with its identity confidence score.',
    canDo: [
      'Search by name, GSTIN, website domain, or phone number.',
      'Open any company’s deep 9-tab file.',
    ],
    suggestions: ['What does confidence % mean?', 'How does matching work?', 'Open Territory map'],
  },
  {
    prefix: '/territory',
    name: 'Territory Map',
    what: 'An interactive map of India showing where your customers, sales, and demand are concentrated.',
    canDo: [
      'Zoom into states, cities, and PIN codes.',
      'Spot busy hubs and quiet regions with potential buyers.',
    ],
    suggestions: ['How do I use the Territory map?', 'Open Territory & Segments', 'Search customers in Pune'],
  },
  {
    prefix: '/leads',
    name: 'Lead Analysis (Advanced)',
    what: 'The deep-dive version of Lead Discovery with extra filters for industry, product, date, and evidence type.',
    canDo: [
      'Inspect every source backing a lead’s score.',
      'Filter by specific catalogue products or timelines.',
    ],
    suggestions: ['How are leads scored?', 'Show the top leads', 'Open Lead Discovery'],
  },
  {
    prefix: '/next-need',
    name: 'Next Needs',
    what: 'Pick one company and see which products they are most likely to need next — like a smart shopping helper for sales.',
    canDo: [
      'Check past orders, website browsing, and project clues for each product.',
      'Inspect score history over time and exact source records.',
    ],
    suggestions: ['How are next needs scored?', 'What happens when sources disagree?', 'Open Pathfinder'],
  },
  {
    prefix: '/pathfinder',
    name: 'Pathfinder',
    what: 'A step-by-step finder that helps you discover the best companies to target for a specific product or category.',
    canDo: [
      'Pick a product or goal and follow the guided steps.',
      'Review ranked target accounts with reasons and proof.',
    ],
    suggestions: ['How is Pathfinder different from Next needs?', 'Open Next needs', 'Show the top leads'],
  },
  {
    prefix: '/trajectory',
    name: 'Account History',
    what: 'A time machine for any company — see how their orders, signals, and scores changed across past dates.',
    canDo: [
      'Search and pick any company to open its timeline.',
      'Spot when a buyer started heating up or drifting away.',
    ],
    suggestions: ['How do old records work?', 'Open Customers', 'Open Account explorer'],
  },
  {
    prefix: '/collect',
    name: 'Read a Website',
    what: 'Paste a company’s official website link to pull public facts (name, description, and optional AI details) with exact quotes attached.',
    canDo: [
      'Preview facts before importing them into a live database.',
      'Keep source URLs and collection timestamps for trust.',
    ],
    suggestions: ['Does Read a website need an API key?', 'Where is my data stored?', 'Open Data'],
  },
]

export function findPageGuide(pathname: string): PageGuide {
  return (
    PAGE_GUIDES.find((g) => pathname.startsWith(g.prefix)) ?? {
      prefix: '/',
      name: 'NexTrace',
      what: 'NexTrace turns messy orders, website visits, and company news into a simple daily call list — showing who to call, why now, and what to offer.',
      canDo: [
        'Start in Today to see who to call right now.',
        'Browse Customers to spot late repeat buyers.',
        'Use Lead Discovery to find new buyers with proof.',
      ],
      suggestions: ['Explain NexTrace in 1 minute', 'Who should I call today?', 'How much does it cost?'],
    }
  )
}

export const KNOWLEDGE_BASE: KnowledgeEntry[] = [
  {
    id: 'overview',
    title: 'NexTrace in 1 minute',
    keywords: ['what is nextrace', 'explain nextrace', 'overview', 'beginner', 'start', 'getting started', 'new here', 'intro', 'introduction', 'about', 'purpose', 'why', 'summary of app', 'what does this website do', 'what can this app do', 'how to use'],
    summary: 'NexTrace helps businesses that sell parts or equipment to other businesses figure out **who to call next, why right now, and what to offer**.',
    points: [
      '**1. Add records:** Upload orders from Excel, Tally, or Zoho (plus website visits and news).',
      '**2. Join duplicates:** "ABC Pvt Ltd" and "A.B.C. Private Limited" become one clean customer profile.',
      '**3. Connect the dots:** Links every company to its past orders, location, browsing, and news — with proof attached.',
      '**4. Find new leads:** Spots companies that haven’t bought yet but look interested.',
      '**5. Call list every morning:** Shows your team a short, ranked list in **Today**.',
    ],
    simpleTip: 'Think of it as a super-organized notebook that never forgets a customer, catches spelling typos, and reminds you who to call before they buy elsewhere.',
    actions: [
      { label: 'Open Today', kind: 'navigate', value: '/today' },
      { label: 'Open How it works', kind: 'navigate', value: '/how' },
      { label: 'Turn on Explain mode', kind: 'explain', value: 'on' },
    ],
    followUps: ['Who should I call today?', 'How does matching work?', 'How are leads scored?'],
  },
  {
    id: 'matching',
    title: 'How NexTrace matches messy company names (Fuzzy Matching)',
    keywords: ['fuzzy', 'match', 'matching', 'duplicate', 'duplicates', 'join', 'merge', 'spelling', 'typo', 'lakshmi', 'laxmi', 'noisy', '80%', 'weight', 'gst', 'gstin', 'pan', 'phone', 'email', 'sister', 'confidence'],
    routes: ['/review', '/how', '/accounts', '/data/accuracy'],
    summary: 'NexTrace compares two records clue by clue — because a single typo or shared office phone shouldn’t cause a mix-up.',
    points: [
      '**Same GST number:** counts **90%**',
      '**Same PAN inside the GST:** counts **85%**',
      '**Same phone or email:** counts **60%**',
      '**Same website domain:** counts **55%**',
      '**Same name** or **same address:** counts **50%** each',
      '**Similar name** (typos/sound-alikes): counts **40%** · **Same PIN code:** **10%**',
      '**Auto-join rule:** Clues combine (leaving doubt = product of remaining doubts). At **80%+ confidence**, NexTrace joins them automatically!',
    ],
    simpleTip: 'Example: Same name (50% doubt left) + same phone (40% doubt left) → 50% × 40% = 20% doubt left → **80% sure**, so they join! Different GST numbers or sister firms like "Urja 36" vs "Urja 39" are **never** auto-joined.',
    actions: [
      { label: 'Open Review queue', kind: 'navigate', value: '/review' },
      { label: 'See accuracy proof', kind: 'navigate', value: '/data/accuracy' },
      { label: 'Open Matching guide', kind: 'navigate', value: '/how?part=matching' },
    ],
    followUps: ['How many need review?', 'How accurate is NexTrace?', 'What happens in Review?'],
  },
  {
    id: 'lead-scoring',
    title: 'How Lead Discovery scores new buyers (out of 100)',
    keywords: ['lead', 'leads', 'score', 'scoring', 'points', 'formula', 'priority', 'high priority', 'medium priority', 'low priority', 'limited evidence', 'strong', 'good', 'early', 'prospect', 'prospects', 'band', 'tie', 'rank', 'industry similarity'],
    routes: ['/prospects', '/leads', '/how'],
    summary: 'A lead is a company that hasn’t bought from you yet (or seller is unknown) and has positive proof they might want to buy. Points add up to **100**:',
    points: [
      '**Direct buying intent (max 40 pts):** Quote request ≤30d = 40 (≤90d = 25) · Enquiry ≤30d = 30 (≤90d = 20) · Cart add ≤30d = 15. Only the strongest counts.',
      '**Public business signals (max 25 pts):** Current project/tender matching your catalogue = 25 (without match = 15) · Other news/hiring/export = 10.',
      '**Product engagement (max 20 pts):** Views & downloads in last 90 days: 1 = 5 pts, 2 = 10 pts, 3–4 = 15 pts, 5+ = 20 pts (repeats within 1 min count once).',
      '**Industry similarity (max 15 pts):** If ≥3 customers exist in a top-5 industry by sales: Rank 1–2 = 15 pts, Rank 3–4 = 12 pts, Rank 5 = 10 pts.',
      '**Priority labels:** **75–100** = High Priority · **50–74** = Medium · **25–49** = Low · **1–24** = Limited Evidence.',
    ],
    simpleTip: 'Think of points as "how much proof do we have?" — NOT a guaranteed chance of a sale. If two leads tie, higher buying intent wins first, then newer activity.',
    actions: [
      { label: 'Open Lead Discovery', kind: 'navigate', value: '/prospects' },
      { label: 'Compare top 3 leads', kind: 'navigate', value: '/prospects?compare=top' },
      { label: 'Try Lead score calculator', kind: 'navigate', value: '/how?part=leads' },
    ],
    followUps: ['Show the top leads', 'Show top industries', 'What does High Priority mean?'],
  },
  {
    id: 'reorder-rules',
    title: 'Active, Reorder due, and Gone quiet explained',
    keywords: ['reorder', 'reorder due', 'gone quiet', 'active', 'overdue', 'median', 'gap', 'status', 'churn', 'silent', 'late', 'habit', 'frequency', 'rhythm'],
    routes: ['/customers', '/today'],
    summary: 'NexTrace learns each customer’s normal shopping rhythm by finding the **middle (median) gap** between their past orders.',
    points: [
      '**Active (Green):** Ordering on schedule — nothing urgent to worry about.',
      '**Reorder due (Yellow):** More than **1.25×** their usual gap has passed since their last order. Great time for a friendly check-in!',
      '**Gone quiet (Red):** More than **3×** their usual gap AND at least **180 days** (6 months) have passed. They may have switched suppliers.',
    ],
    simpleTip: 'Example: If a shop usually buys every **30 days**, after about **38 days** they turn **Reorder due**. After **180 days**, they turn **Gone quiet**.',
    actions: [
      { label: 'Open Customers', kind: 'navigate', value: '/customers' },
      { label: 'Who should I call today?', kind: 'prompt', value: 'Who should I call today?' },
    ],
    followUps: ['Who is overdue for a reorder?', 'Who has gone quiet?', 'Show my biggest customers'],
  },
  {
    id: 'next-needs',
    title: 'How Next Needs predicts what to offer',
    keywords: ['next need', 'next needs', 'recommend', 'recommendation', 'pitch', 'offer', 'suggest', 'cross sell', 'upsell', 'half life', 'decay', 'disagree', 'star', '30%', '25%', '15%'],
    routes: ['/next-need', '/customers/'],
    summary: 'For each product, NexTrace adds up **5 simple clues** to see if a customer might want it soon:',
    points: [
      '**Their project needs it:** **30%** weight',
      '**They looked at it or asked:** **25%** weight (quote = 100%, cart = 70%, view = 30%)',
      '**They bought it or something similar:** **15%** weight',
      '**Similar customers buy it:** **15%** weight',
      '**Other public news:** **15%** weight',
      '**Final formula:** Score = 100 × (company match confidence) × (weighted clues).',
    ],
    simpleTip: 'Fresh clues matter more: a website visit loses half its strength after **60 days** and a past order after **180 days**. If two sources disagree, project/news clues count half.',
    actions: [
      { label: 'Open Next needs', kind: 'navigate', value: '/next-need' },
      { label: 'Open Pathfinder', kind: 'navigate', value: '/pathfinder' },
    ],
    followUps: ['How is Pathfinder different from Next needs?', 'How do old records work?', 'Open Customers'],
  },
  {
    id: 'data-lifecycle',
    title: 'How records, updates, and old news work',
    keywords: ['record', 'records', 'old', 'new', 'import', 'excel', 'tally', 'zoho', 'csv', 'upload', 'undo', 'expiry', 'expire', 'signal', 'news', 'tender', 'hiring', 'disagree', 'conflict', 'history', 'immutable'],
    routes: ['/data', '/data/orders', '/trajectory'],
    summary: 'NexTrace keeps every piece of history honest and reversible — nothing gets quietly overwritten.',
    points: [
      '**When you upload a file:** Check (spot bad lines) → Match (compare shared details) → Place (join, Review, or new) → Update only affected customers → **Undo** available until the next change.',
      '**Uploading twice is safe:** Duplicate orders are skipped automatically.',
      '**Orders never change:** Past orders stay as permanent history.',
      '**Conflicting facts:** Both versions are kept visible with their source and date.',
      '**Old public news stops counting after:** Project **180d**, Import/export **120d**, News/website **90d**, Hiring **60d**, Tender **45d**.',
    ],
    simpleTip: 'Think of it like a bank statement: you never erase old lines, you just add new ones with dates and sources.',
    actions: [
      { label: 'Open Orders import', kind: 'navigate', value: '/data/orders' },
      { label: 'Open Data health', kind: 'navigate', value: '/data' },
      { label: 'Read Records guide', kind: 'navigate', value: '/how?part=records' },
    ],
    followUps: ['Where is my data stored?', 'How do I remove a person’s data?', 'How do I import orders?'],
  },
  {
    id: 'privacy-storage',
    title: 'Privacy, local storage, and personal data removal',
    keywords: ['privacy', 'private', 'security', 'safe', 'local', 'server', 'cloud', 'ai', 'chatgpt', 'openai', 'claude', 'external', 'delete', 'remove', 'person', 'contact', 'gdpr', 'dpdp', 'where is my data', 'database', 'sqlite', 'store', 'stored'],
    routes: ['/data/people', '/data', '/collect'],
    summary: 'Your customer data stays **100% on your own computer or server** — NexTrace does NOT send your orders to an outside AI service.',
    points: [
      '**Two local database files:** Customer database (companies, orders, visits, signals) + Team database (sign-ins, stages, notes).',
      '**Works offline / without AI:** All matching, scoring, and charts use clear, fixed rules — same data always gives the same answer.',
      '**Easy personal removal:** In **Data → People**, search a name, email, or phone to delete their personal details while keeping company order totals intact.',
      '**Note on Read a website:** Basic metadata extraction needs **no API key**. Optional Claude extraction only works if you manually configure a server API key.',
    ],
    simpleTip: 'Your business secrets never leave your building — you own the database files completely.',
    actions: [
      { label: 'Open People & Privacy', kind: 'navigate', value: '/data/people' },
      { label: 'Open Read a website', kind: 'navigate', value: '/collect' },
    ],
    followUps: ['What tech does NexTrace use?', 'Does Read a website need an API key?', 'How much does it cost?'],
  },
  {
    id: 'pricing',
    title: 'NexTrace pricing plans',
    keywords: ['price', 'pricing', 'cost', 'plan', 'plans', 'starter', 'growth', 'private', 'money', 'fee', 'setup', 'gst', 'subscription', 'buy', 'how much', 'rupees', 'rs', 'inr'],
    routes: ['/'],
    summary: 'Simple monthly pricing per company (not per user), excluding GST:',
    points: [
      '**Starter — ₹9,999/month** (+ ₹25,000 setup): For 1 sales team · 5 people · 2,000 companies · Tally/Zoho/Excel order imports.',
      '**Growth — ₹29,999/month** (+ ₹75,000 setup): For multiple teams/regions · 25 people · 20,000 companies · Scheduled imports · Roles.',
      '**Private — from ₹1,00,000/month** (+ ₹2,00,000 setup): Unlimited people · Runs inside your own network · Custom sources · Named support.',
    ],
    simpleTip: 'You can even test whether it pays for itself using the ROI calculator on the Home page!',
    actions: [
      { label: 'Open Home & Pricing', kind: 'navigate', value: '/' },
      { label: 'Open Business plan', kind: 'navigate', value: '/business' },
    ],
    followUps: ['Where is my data stored?', 'Explain NexTrace in 1 minute'],
  },
  {
    id: 'tech-stack',
    title: 'Technology & algorithms used in NexTrace',
    keywords: ['tech', 'technology', 'stack', 'react', 'typescript', 'python', 'fastapi', 'sqlite', 'sqlalchemy', 'networkx', 'algorithm', 'algorithms', 'code', 'built with', 'architecture', 'how is it built', 'backend', 'frontend'],
    routes: ['/how'],
    summary: 'NexTrace uses fast, reliable, easy-to-audit technology with **fixed, explainable rules** (no black-box AI guessing):',
    points: [
      '**Screens (Frontend):** React + TypeScript — fast on laptops and phones.',
      '**Brain (Backend):** Python + FastAPI — serves data and runs every rule.',
      '**Storage:** SQLite + SQLAlchemy — clean database files stored locally.',
      '**Knowledge Graph:** Linked tables + NetworkX — connects companies, orders, products, places, and signals.',
      '**Key methods:** Fuzzy matching, sound-alike folding (`Lakshmi = Laxmi`), blocking, noisy-OR evidence combining, GST check digit, half-life decay, median order gap, weighted sum.',
    ],
    simpleTip: 'Every score can be explained on paper — there’s no mystery "AI said so" anywhere!',
    actions: [
      { label: 'Open Technology tab', kind: 'navigate', value: '/how?part=technology' },
      { label: 'Open Account explorer', kind: 'navigate', value: '/accounts' },
    ],
    followUps: ['How accurate is NexTrace?', 'How does matching work?', 'Where is my data stored?'],
  },
  {
    id: 'pathfinder-vs-nextneed',
    title: 'Pathfinder vs. Next needs (what’s the difference?)',
    keywords: ['pathfinder', 'difference', 'vs', 'compare tools', 'advanced tools', 'deep analysis', 'which tool'],
    routes: ['/pathfinder', '/next-need'],
    summary: 'Both suggest sales opportunities, just from **opposite starting points**:',
    points: [
      '**Next needs = Start with a COMPANY:** "I’m calling Robovanta Industries — what product should I offer them?"',
      '**Pathfinder = Start with a PRODUCT:** "I want to sell more Sensors — which companies should I call?"',
    ],
    simpleTip: 'Company first → **Next needs**. Product first → **Pathfinder**. Easy!',
    actions: [
      { label: 'Open Next needs', kind: 'navigate', value: '/next-need' },
      { label: 'Open Pathfinder', kind: 'navigate', value: '/pathfinder' },
    ],
    followUps: ['How are next needs scored?', 'Open Lead Discovery'],
  },
  {
    id: 'collect-website',
    title: 'Read a website (Collect public facts)',
    keywords: ['collect', 'website', 'read a website', 'scrape', 'url', 'metadata', 'robots', 'api key', 'claude'],
    routes: ['/collect'],
    summary: 'Paste a company’s official website link (like `https://company.com/about`) and NexTrace pulls public claims while saving the source URL and exact quote.',
    points: [
      '**Metadata mode (free, no API key):** Grabs the company’s published name and description.',
      '**Claude mode (optional):** Can also spot industry, size, projects, tenders, and hiring — only if an API key is configured on the server.',
      '**Respectful & honest:** Respects `robots.txt`, shows quotes before importing, and never invents orders or buyer intent.',
    ],
    simpleTip: 'Use it to quickly fill in a new company’s background while keeping proof of where each line came from.',
    actions: [{ label: 'Open Read a website', kind: 'navigate', value: '/collect' }],
    followUps: ['Where is my data stored?', 'Open Data health'],
  },
  {
    id: 'explain-and-theme',
    title: 'Explain mode & Dark / Light mode',
    keywords: ['explain mode', 'guide mode', 'tooltip', 'click to explain', 'dark mode', 'light mode', 'theme', 'night', 'color', 'colour', 'animation'],
    summary: 'Two quick helpers built right into the workspace to make NexTrace easier on your eyes and brain:',
    points: [
      '**Explain mode (top bar):** Turn it ON, then click literally anything on the page to get a plain-English explanation without accidentally leaving the page. Click **Exit explain** or press `Esc` to turn it off.',
      '**Dark / Light mode (bottom-left):** Switches smoothly between bright daytime mode and dark charcoal mode with a circular reveal animation. Saved automatically in your browser.',
    ],
    simpleTip: 'Want me to flip either one for you right now? Just click a button below!',
    actions: [
      { label: 'Turn on Explain mode', kind: 'explain', value: 'on' },
      { label: 'Toggle Dark / Light mode', kind: 'theme', value: 'toggle' },
    ],
    followUps: ['What is this page?', 'Explain NexTrace in 1 minute'],
  },
  {
    id: 'add-enquiry',
    title: 'How to log a new enquiry or quote request',
    keywords: ['enquiry', 'inquiry', 'quote', 'log', 'add enquiry', 'new enquiry', 'call log', 'inbound', 'request'],
    routes: ['/enquiry'],
    summary: 'When a buyer calls, emails, or asks for a price, log it in **Add enquiry** so NexTrace updates your call list and checks for duplicates immediately.',
    points: [
      'Open the **Add enquiry** page (button below).',
      'Type the company name, contact details, and what product they asked about.',
      'NexTrace checks whether they already exist in your system so you never double-create a customer.',
    ],
    simpleTip: 'A fresh quote request within 30 days gives a lead **+40 priority points** — the single strongest clue in NexTrace!',
    actions: [
      { label: 'Open Add enquiry', kind: 'navigate', value: '/enquiry' },
      { label: 'Open Lead Discovery', kind: 'navigate', value: '/prospects' },
    ],
    followUps: ['How are leads scored?', 'Who should I call today?'],
  },
  {
    id: 'visits-guide',
    title: 'How to plan field visits by PIN code or city',
    keywords: ['visit', 'visits', 'field', 'trip', 'travel', 'pin', 'pincode', 'pin code', 'nearby', 'city', 'route', 'territory', 'map', 'india'],
    routes: ['/segments', '/territory'],
    summary: 'Going out to meet clients? **Territory & Segments** groups customers and leads by city, so you can meet several in one trip.',
    points: [
      'Open **Territory & Segments** and click a city, or type a PIN code.',
      'Set Order by to **Who to visit first** to put the most urgent companies at the top.',
      'Want a visual overview? Switch to **Map** to see your cities across India.',
    ],
    actions: [
      { label: 'Open Territory & Segments', kind: 'navigate', value: '/segments' },
      { label: 'Open Territory map', kind: 'navigate', value: '/territory' },
    ],
    followUps: ['Search customers in Pune', 'Who should I call today?'],
  },
  {
    id: 'knowledge-graph',
    title: 'What is the Knowledge Graph?',
    keywords: ['graph', 'knowledge graph', 'constellation', 'nodes', 'edges', 'connections', 'map of records', 'links', 'network'],
    routes: ['/accounts/'],
    summary: 'Think of the **Knowledge Graph** as a detective’s corkboard with strings connecting one company to every clue about it.',
    points: [
      'Shows the company in the middle linked to its **records, contacts, locations, orders, website visits, projects, and products**.',
      'Dashed/yellow links mean "needs a quick double-check"; solid links mean strong agreement.',
      'Click any dot (node) to see the exact proof and source behind it.',
    ],
    actions: [{ label: 'Open Account explorer', kind: 'navigate', value: '/accounts' }],
    followUps: ['What does confidence % mean?', 'How does matching work?'],
  },
]

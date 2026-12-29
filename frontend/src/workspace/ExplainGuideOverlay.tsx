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
    title: 'Today — Your morning call list',
    body: 'Think of this as your to-do list for the day. It puts the most urgent customers right at the top so you know who to call first.',
    how: 'Scheduled follow-ups come first, then suggested calls based on enquiries, order history and projects. Tick each task after you finish.',
  },
  {
    prefix: '/customers/',
    title: 'Customer page — Everything in one place',
    body: 'This is a quick cheat sheet for one customer before you call them. You can see what they usually buy, when they last ordered, and what to offer next.',
    how: 'It pulls together their past orders, website visits, and news so you never have to dig through spreadsheets.',
  },
  {
    prefix: '/customers',
    title: 'Customers — People who already buy from you',
    body: 'Choose a customer group and open a company to see its buying pattern, call a contact or schedule a follow-up.',
    how: 'Reorder due means the wait is over 25% longer than usual. Gone quiet means more than 180 days and more than three usual cycles have passed.',
  },
  {
    prefix: '/prospects',
    title: 'Leads — Companies that haven’t bought yet',
    body: 'These are potential new customers who look interested. Stronger leads sit higher up so you don’t waste time guessing who to contact.',
    how: 'Buying intent adds up to 40 points, public signals 25, product engagement 20 and industry relevance 15. Open the score to see the evidence.',
  },
  {
    prefix: '/segments',
    title: 'Territory & Segments — Groups of similar companies',
    body: 'Groups your customers and leads by city, industry or product type, highest sales first. Open a group to see who is in it and who to visit first.',
  },
  {
    prefix: '/review',
    title: 'Review — Double-check possible duplicates',
    body: 'Sometimes two records look almost the same — like "Lakshmi Engg" and "Laxmi Engineering". When NexTrace isn’t 100% sure they’re the same company, it puts them here for you to say Yes or No.',
    how: 'You only decide once. NexTrace plays it safe so it never accidentally mixes up two different companies.',
  },
  {
    prefix: '/data/accuracy',
    title: 'Accuracy — How often NexTrace gets it right',
    body: 'Think of this as NexTrace’s report card. It proves how accurately we match messy company names before you trust it with real work.',
    how: 'We tested it on 13,429 real Indian company names with typos and shared offices, plus 834 extra-tricky fake names.',
  },
  {
    prefix: '/data/orders',
    title: 'Orders — Check your sales records',
    body: 'Shows the order spreadsheets loaded into NexTrace and flags any rows that have missing details or typos.',
  },
  {
    prefix: '/data/people',
    title: 'People — Remove a contact’s personal info',
    body: 'Need to delete someone’s name, phone, or email for privacy? Search for them here and remove just their details — the company’s order history stays safe.',
  },
  {
    prefix: '/data',
    title: 'Data — What’s inside NexTrace',
    body: 'Shows a quick health check of all your imported files, how many companies are stored, and if anything needs your attention.',
  },
  {
    prefix: '/how-it-works',
    title: 'How it works — Try it yourself',
    body: 'A beginner-friendly playground! Type two messy company names to watch NexTrace compare them live, and see every simple rule it uses.',
  },
  {
    prefix: '/tools',
    title: 'Advanced tools — Look deeper',
    body: 'One box for each detailed tool, with a line on what it does. Click a box to open that tool.',
  },
  {
    prefix: '/accounts/',
    title: 'Full company file — Every single detail',
    body: 'The deep-dive folder for one company. Everything is split into neat tabs (Brief, Purchases, Activity, Graph, etc.) so nothing feels cramped.',
  },
  {
    prefix: '/accounts',
    title: 'Account explorer — Complete company directory',
    body: 'Every single company in NexTrace, all in one searchable list. The little bar shows how sure we are that merged records really belong to the same company.',
    how: 'Higher bar = more matching clues (like the same tax ID, phone number, website, or address).',
  },
  {
    prefix: '/territory',
    title: 'Territory map — Where your business is',
    body: 'A map of India showing where your customers and sales live. Great for spotting which cities are booming and which areas have untapped buyers.',
  },
  {
    prefix: '/leads',
    title: 'Lead analysis — Dig deeper into new buyers',
    body: 'Like the regular Leads list, but with extra filters so you can narrow down by industry, product type, or date to see exactly why a company made the list.',
  },
  {
    prefix: '/next-need',
    title: 'Next needs — What might they buy next?',
    body: 'Pick one customer and NexTrace suggests products they might need soon — like a smart shopping helper for your sales team.',
    how: 'Based on what they bought before, what pages they browsed on your website, and projects they’re working on.',
  },
  {
    prefix: '/pathfinder',
    title: 'Pathfinder — Find buyers for a specific product',
    body: 'Have a product you want to sell? Answer a few quick steps and Pathfinder hunts down the best companies to pitch it to.',
  },
  {
    prefix: '/trajectory',
    title: 'Account history — Time machine for a company',
    body: 'Pick any company to see how things changed over time — their past orders, website visits, and when their buying interest went up or down.',
  },
  {
    prefix: '/collect',
    title: 'Read a website — Pull public info automatically',
    body: 'Paste a company’s website link and NexTrace grabs public facts (like their name and what they do), saving the exact quote so you can verify it.',
  },
  {
    prefix: '/enquiry',
    title: 'Add enquiry — Log a new call or email',
    body: 'Someone just called or emailed asking for a product? Type it in here and NexTrace immediately checks if they’re already in your system.',
  },
  {
    prefix: '/ask',
    title: 'Search results — Plain-English answers',
    body: 'You typed a question like a normal sentence (for example, "customers in Pune"), and NexTrace found the matching companies for you.',
  },
]

const NAV_EXPLANATIONS: Record<string, Explanation> = {
  '/today': {
    kind: 'Menu',
    title: 'Today',
    body: 'Your morning call list! Shows who to call first so you don’t miss hot buyers or late repeat orders.',
    how: 'Review scheduled follow-ups and suggested calls. Check off tasks as you go.',
  },
  '/customers': {
    kind: 'Menu',
    title: 'Customers',
    body: 'See everyone who already buys from you, biggest spenders first. Great for spotting loyal buyers or anyone drifting away.',
  },
  '/prospects': {
    kind: 'Menu',
    title: 'Leads',
    body: 'See potential new customers who haven’t bought yet, ranked from hottest to coldest so you know where to start.',
  },
  '/segments': {
    kind: 'Menu',
    title: 'Territory & Segments',
    body: 'See customers and leads by city, industry or product type, as a list or on a map.',
  },
  '/review': {
    kind: 'Menu',
    title: 'Review',
    body: 'Check possible duplicate companies that look similar and simply click Yes (same company) or No (different companies).',
    how: 'The little number badge shows how many pairs are waiting for a quick check.',
  },
  '/data': {
    kind: 'Menu',
    title: 'Data',
    body: 'See what files are loaded, check your orders, view accuracy proof, or delete someone’s personal contact info.',
  },
  '/how-it-works': {
    kind: 'Menu',
    title: 'How it works',
    body: 'A fun, hands-on guide that explains how NexTrace matches messy names and picks who to call — no tech skills needed.',
  },
  '/tools': {
    kind: 'Menu',
    title: 'Advanced tools',
    body: 'Opens a page with a box for each detailed tool, so you can pick the one you need.',
  },
  '/accounts': {
    kind: 'Deep analysis',
    title: 'Account explorer',
    body: 'Browse every company stored in NexTrace and open their full, detailed folder.',
  },
  '/territory': {
    kind: 'Deep analysis',
    title: 'Territory map',
    body: 'Look at a map of India to see which cities and states have the most customers and opportunities.',
  },
  '/leads': {
    kind: 'Deep analysis',
    title: 'Lead analysis',
    body: 'A power-user version of Leads with extra filters to see why specific companies look interested.',
  },
  '/next-need': {
    kind: 'Deep analysis',
    title: 'Next needs',
    body: 'Pick one company to see what products they’re most likely to need next — and why.',
  },
  '/pathfinder': {
    kind: 'Deep analysis',
    title: 'Pathfinder',
    body: 'A simple step-by-step helper to find the best companies to sell a specific product to.',
  },
  '/trajectory': {
    kind: 'Deep analysis',
    title: 'Account history',
    body: 'Rewind the clock on any company to see their past orders and how their interest changed over time.',
  },
  '/collect': {
    kind: 'Deep analysis',
    title: 'Read a website',
    body: 'Paste a company website URL to automatically pull basic public info about what they do.',
  },
  '/': {
    kind: 'Menu',
    title: 'NexTrace Home',
    body: 'Takes you back to the main welcome page with the big overview, pricing, and accuracy proof.',
  },
}

const KEYWORD_EXPLANATIONS: { match: RegExp; info: Explanation }[] = [
  {
    match: /add enquiry/i,
    info: {
      kind: 'Button',
      title: 'Add enquiry',
      body: 'Got a new phone call or email from a buyer? Click here to jot it down fast without losing your place.',
      how: 'It automatically checks if that company is already in NexTrace — even if the spelling is slightly off.',
    },
  },
  {
    match: /dark mode|light mode/i,
    info: {
      kind: 'Look & feel',
      title: 'Light / Dark mode',
      body: 'Flips the screen between bright white (great for daytime) and dark charcoal (easier on the eyes at night).',
      how: 'Your browser remembers your choice next time you open NexTrace.',
    },
  },
  {
    match: /sign out/i,
    info: {
      kind: 'Account',
      title: 'Sign out',
      body: 'Logs you out safely when you’re done using the workspace.',
    },
  },
  {
    match: /sample data/i,
    info: {
      kind: 'Heads-up',
      title: 'Sample data',
      body: 'These are pretend companies, orders, and numbers so you can click around and learn safely without breaking anything real.',
    },
  },
  {
    match: /as of /i,
    info: {
      kind: 'Date',
      title: 'Snapshot date ("As of")',
      body: 'Everything you see — like "20 days ago" or "overdue" — is counted from this date.',
      how: 'Think of it as the date printed on top of a newspaper.',
    },
  },
  {
    match: /deep analysis/i,
    info: {
      kind: 'Folder',
      title: 'Deep analysis tools',
      body: 'Extra detective tools for when you want to zoom in — like maps, product suggestions, and company timelines. Click to open or close the list.',
    },
  },
  {
    match: /show charts|hide charts/i,
    info: {
      kind: 'Button',
      title: 'Show / Hide charts',
      body: 'Hides the colorful graphs when you just want a clean, simple list — or brings them back when you want the big picture.',
    },
  },
  {
    match: /compare/i,
    info: {
      kind: 'Button',
      title: 'Compare leads',
      body: 'Lets you put two or more companies side by side to quickly see who is the better prospect to call first.',
    },
  },
  {
    match: /reorder due/i,
    info: {
      kind: 'Filter',
      title: 'Reorder due',
      body: 'Shows regular customers who are running late on their usual order. Good time for a friendly check-in call!',
      how: 'Example: if a shop usually orders every 30 days, after about 38 days we flag them as "Reorder due".',
    },
  },
  {
    match: /gone quiet/i,
    info: {
      kind: 'Filter',
      title: 'Gone quiet',
      body: 'Shows old customers who haven’t bought in a very long time. They might have forgotten about you or switched to another seller.',
      how: 'If someone skips orders for 6+ months (or 3× their usual gap), they show up here.',
    },
  },
  {
    match: /\bactive\b/i,
    info: {
      kind: 'Filter',
      title: 'Active customers',
      body: 'Happy, regular buyers who are ordering right on schedule — nothing urgent to worry about.',
    },
  },
  {
    match: /strong|buying now/i,
    info: {
      kind: 'Priority label',
      title: 'Strong / Buying now',
      body: 'Hot lead! This company showed real signs they want to buy soon, so call them first.',
      how: 'They usually asked for a quote recently, browsed your products, and look a lot like your best buyers.',
    },
  },
  {
    match: /catalogue & date filters|extra filters|more filters|filters/i,
    info: {
      kind: 'Filter menu',
      title: 'Extra filters',
      body: 'Opens optional narrowing tools (like picking a date or category). We keep them tucked away so the screen stays clean.',
    },
  },
  {
    match: /clear|reset/i,
    info: {
      kind: 'Button',
      title: 'Clear / Reset',
      body: 'Wipes away your search or filters and puts everything back to normal.',
    },
  },
  {
    match: /previous|next/i,
    info: {
      kind: 'Page buttons',
      title: 'Previous / Next page',
      body: 'Flips to the earlier or next batch of results so you aren’t stuck scrolling forever.',
    },
  },
  {
    match: /search/i,
    info: {
      kind: 'Search box',
      title: 'Search',
      body: 'Type a company name, phone number, city, or even a simple question to find what you need in a second.',
    },
  },
  {
    match: /see why|open full account|open account|open history/i,
    info: {
      kind: 'Button',
      title: 'Take a closer look',
      body: 'Opens the details behind this item so you can see the actual proof and reasons instead of blindly trusting a score.',
    },
  },
  {
    match: /refresh|retry/i,
    info: {
      kind: 'Button',
      title: 'Refresh',
      body: 'Grabs the newest data from the server, just like refreshing a web page.',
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
      kind: 'Text box',
      title: el.getAttribute('aria-label') || placeholder || 'Type here',
      body: placeholder
        ? `Click here and type what you’re looking for (${placeholder.replace(/…$/, '')}).`
        : 'Type here to change what’s shown on the page.',
    }
  }
  if (el.tagName === 'SELECT') {
    return {
      kind: 'Dropdown',
      title: el.getAttribute('aria-label') || 'Pick an option',
      body: 'Click to open a short list and pick one choice to narrow down what you see.',
    }
  }
  if (el.classList.contains('ws-donut') || el.closest('.ws-donut')) {
    return {
      kind: 'Chart',
      title: 'Pie / Donut chart',
      body: 'Shows how the big total splits into smaller pieces — bigger slice means bigger share! Point at a slice or label to spotlight it.',
    }
  }
  if (el.classList.contains('ws-rhythm') || el.closest('.ws-rhythm')) {
    return {
      kind: 'Timeline',
      title: 'Order rhythm bar',
      body: 'Shows if this customer is buying on time or running late — kind of like a progress bar for their usual shopping habit.',
      how: 'Green zone = right on schedule. Past the line = overdue for a check-in call.',
    }
  }
  if (el.classList.contains('ws-star') || el.closest('.ws-star')) {
    return {
      kind: 'Chart',
      title: 'Why we suggest this',
      body: 'A quick visual showing the 5 reasons behind this pitch — bigger shape means stronger proof.',
      how: 'What counts most: upcoming projects (30%), website visits (25%), past orders (15%), news (15%), and similar buyers (15%).',
    }
  }
  if (el.tagName === 'TH') {
    return {
      kind: 'Column label',
      title: text || 'Column heading',
      body: `This tells you what each row’s “${text || 'item'}” column means.`,
    }
  }
  if (el.tagName === 'BUTTON' || el.getAttribute('role') === 'tab') {
    return {
      kind: el.getAttribute('role') === 'tab' ? 'Tab' : 'Button',
      title: text || 'Clickable button',
      body: text
        ? `Click “${text}” to switch views, filter the list, or open more details.`
        : 'Click this button to run its action.',
    }
  }
  if (el.tagName === 'SUMMARY') {
    return {
      kind: 'Expandable section',
      title: text || 'Click to open',
      body: 'Click to peek inside for extra options — click again to tuck them neatly back away.',
    }
  }
  if (el.classList.contains('need-company-row') || el.classList.contains('need-company-card')) {
    return {
      kind: 'Company',
      title: text || 'Pick a company',
      body: 'Click this company to see what products they might want to buy next, based on their past orders and browsing.',
    }
  }

  // Fallback to current route explanation so every click is genuinely informative
  const route = ROUTE_EXPLANATIONS.find((r) => pathname.startsWith(r.prefix))
  if (route) {
    return {
      kind: text && el.tagName.match(/^H[1-3]$/) ? 'Page title' : 'About this page',
      title: text && text.length < 48 ? text : route.title,
      body: route.body,
      how: route.how,
    }
  }

  return {
    kind: 'Helper',
    title: text || 'NexTrace screen',
    body: 'Click any button, menu item, chart, or filter on this screen and I’ll explain it in plain English.',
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
                  <b>In simple terms:</b> {selected.info.how}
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

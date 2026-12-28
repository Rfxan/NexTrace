import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowRight,
  MessageCircle,
  RotateCcw,
  Send,
  Sparkles,
  X,
} from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'
import { API_BASE_URL } from '../api/client'
import { answerQuestion, type ChatReply } from './chatbotEngine'
import { findPageGuide, type ChatAction } from './chatbotKnowledge'
import './chatbot.css'

interface ClaudeReply extends ChatReply {
  autoAction?: { kind: 'navigate' | 'theme' | 'explain'; value: string } | null
}

interface ChatMessage {
  id: string
  role: 'user' | 'bot'
  text?: string
  reply?: ChatReply
}

const STORAGE_KEY = 'nextrace-helper-history'
let msgSeq = 0
const nextId = (prefix: string) => `${prefix}-${++msgSeq}`

function renderInline(text: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g)
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return <strong key={idx}>{part.slice(2, -2)}</strong>
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return <code key={idx}>{part.slice(1, -1)}</code>
    }
    return part
  })
}

function renderPoint(raw: string): ReactNode {
  const cleaned = raw.replace(/^[•\-*]\s+/, '').trim()
  // Cleanly split "Label: plain value" rows (even when Label is bold)
  const colonIdx = cleaned.indexOf(':')
  if (colonIdx > 0 && colonIdx <= 34) {
    const label = cleaned.slice(0, colonIdx).replace(/\*\*/g, '').trim()
    const rest = cleaned.slice(colonIdx + 1).trim()
    if (label && rest) {
      return (
        <>
          <strong className="nx-chat-pt-label">{label}</strong>
          <span className="nx-chat-pt-val">{renderInline(rest)}</span>
        </>
      )
    }
  }
  return <span className="nx-chat-pt-val">{renderInline(cleaned)}</span>
}

function makeWelcome(pathname: string, id = nextId('welcome')): ChatMessage {
  const guide = findPageGuide(pathname)
  return {
    id,
    role: 'bot',
    reply: {
      title: 'Hi! I’m your NexTrace Helper 👋',
      summary: `Ask me **anything** about NexTrace in plain English — no tech skills needed! I can explain pages, look up live customers & leads, or even open screens and switch modes for you.`,
      simpleTip: `Right now you’re on **${guide.name}**: ${guide.what}`,
      actions: [
        { label: 'Turn on Explain mode', kind: 'explain', value: 'on' },
        { label: 'Toggle Dark / Light', kind: 'theme', value: 'toggle' },
      ],
      followUps: guide.suggestions,
    },
  }
}

function loadSavedMessages(pathname: string): ChatMessage[] {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY)
    if (!raw) return [makeWelcome(pathname)]
    const parsed = JSON.parse(raw) as ChatMessage[]
    if (!Array.isArray(parsed) || !parsed.length) return [makeWelcome(pathname)]
    return parsed.slice(-30)
  } catch {
    return [makeWelcome(pathname)]
  }
}

export function NexTraceChatbot({
  explainMode = false,
  onSetExplainMode,
  onToggleTheme,
}: {
  explainMode?: boolean
  onSetExplainMode?: (next: boolean) => void
  onToggleTheme?: () => void
}) {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [claudeOn, setClaudeOn] = useState(false)
  const [messages, setMessages] = useState<ChatMessage[]>(() => loadSavedMessages(pathname))
  const logRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const guide = findPageGuide(pathname)

  useEffect(() => {
    const controller = new AbortController()
    fetch(`${API_BASE_URL}/chatbot/status`, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { configured?: boolean } | null) => {
        if (!controller.signal.aborted && data) setClaudeOn(Boolean(data.configured))
      })
      .catch(() => { /* fallback stays active */ })
    return () => controller.abort()
  }, [])

  useEffect(() => {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(messages.slice(-30)))
    } catch {
      /* storage may be blocked */
    }
  }, [messages])

  useEffect(() => {
    if (!open) return
    inputRef.current?.focus()
    const el = logRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [open, messages, busy])

  useEffect(() => {
    if (!open) return
    document.body.classList.add('nx-chat-open')
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.body.classList.remove('nx-chat-open')
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  function runAction(action: ChatAction) {
    if (action.kind === 'navigate') {
      navigate(action.value)
      return
    }
    if (action.kind === 'theme') {
      if (onToggleTheme) onToggleTheme()
      else {
        const next = !document.documentElement.classList.contains('dark')
        document.documentElement.classList.toggle('dark', next)
        try { localStorage.setItem('nextrace-theme', next ? 'dark' : 'light') } catch { /* ignore */ }
      }
      return
    }
    if (action.kind === 'explain') {
      if (onSetExplainMode) {
        onSetExplainMode(action.value === 'on' ? true : action.value === 'off' ? false : !explainMode)
      } else {
        navigate('/today')
      }
      return
    }
    if (action.kind === 'prompt') {
      void ask(action.value)
    }
  }

  async function ask(raw: string) {
    const text = raw.trim()
    if (!text || busy) return
    setDraft('')

    const userMsg: ChatMessage = { id: nextId('u'), role: 'user', text }
    setMessages((prev) => [...prev, userMsg])
    setBusy(true)

    const lower = text.toLowerCase()
    try {
      let reply: ClaudeReply | null = null

      if (claudeOn) {
        const history = messages
          .filter((m) => !m.id.startsWith('welcome-'))
          .slice(-8)
          .map((m) => ({
            role: m.role === 'user' ? ('user' as const) : ('assistant' as const),
            content:
              m.role === 'user'
                ? m.text || ''
                : `${m.reply?.title || ''}: ${m.reply?.summary || ''}`.slice(0, 600),
          }))
          .filter((m) => m.content.trim().length > 0)

        try {
          const res = await fetch(`${API_BASE_URL}/chatbot/ask`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-NexTrace-Import': '1',
            },
            body: JSON.stringify({ message: text, pathname, history }),
            signal: AbortSignal.timeout(25_000),
          })
          if (res.ok) {
            reply = (await res.json()) as ClaudeReply
          }
        } catch {
          /* fall through cleanly to local helper */
        }
      }

      if (reply) {
        const auto = reply.autoAction
        if (auto?.kind === 'navigate') {
          navigate(auto.value)
        } else if (auto?.kind === 'theme') {
          const isDark = document.documentElement.classList.contains('dark')
          if (auto.value === 'toggle' || (auto.value === 'dark' && !isDark) || (auto.value === 'light' && isDark)) {
            runAction({ label: '', kind: 'theme', value: 'toggle' })
          }
        } else if (auto?.kind === 'explain') {
          onSetExplainMode?.(auto.value === 'on')
        }
      } else {
        reply = await answerQuestion(text, pathname)

        // Execute safe immediate commands directly when clearly asked (local fallback)
        if (/\b(dark mode|dark theme|night mode)\b/i.test(lower) && /\b(turn on|enable|switch|change|make|use|toggle|set|go)\b/i.test(lower)) {
          if (!document.documentElement.classList.contains('dark')) runAction({ label: '', kind: 'theme', value: 'toggle' })
        } else if (/\b(light mode|light theme|day mode)\b/i.test(lower) && /\b(turn on|enable|switch|change|make|use|toggle|set|go)\b/i.test(lower)) {
          if (document.documentElement.classList.contains('dark')) runAction({ label: '', kind: 'theme', value: 'toggle' })
        } else if (/\b(explain mode|guide mode|click to explain)\b/i.test(lower) && /\b(turn on|enable|start|open|activate|show|use)\b/i.test(lower)) {
          onSetExplainMode?.(true)
        } else if (/\b(explain mode|guide mode)\b/i.test(lower) && /\b(turn off|disable|stop|exit|close|hide)\b/i.test(lower)) {
          onSetExplainMode?.(false)
        } else if (/^(open|go to|take me to|navigate to|visit|jump to|launch)\s+/i.test(lower) && reply.actions?.[0]?.kind === 'navigate') {
          navigate(reply.actions[0].value)
        }
      }

      setMessages((prev) => [
        ...prev,
        { id: nextId('b'), role: 'bot', reply },
      ])
    } finally {
      setBusy(false)
    }
  }

  function resetChat() {
    setMessages([makeWelcome(pathname)])
    inputRef.current?.focus()
  }

  const displayedMessages =
    messages.length === 1 && messages[0].id.startsWith('welcome-')
      ? [makeWelcome(pathname, 'welcome-live')]
      : messages

  return createPortal(
    <>
      {!open && (
        <button
          type="button"
          className="nx-chat-fab"
          data-explain-ignore="true"
          aria-label="Open NexTrace Helper chatbot"
          onClick={() => setOpen(true)}
        >
          <span className="nx-chat-fab-icon" aria-hidden>
            <MessageCircle size={15} />
          </span>
          <span>Ask Helper</span>
        </button>
      )}

      {open && (
        <section
          className="nx-chat-panel"
          data-explain-ignore="true"
          role="dialog"
          aria-label="NexTrace Helper chatbot"
        >
          <header className="nx-chat-head">
            <div className="nx-chat-brand">
              <span className="nx-chat-avatar" aria-hidden>
                <Sparkles size={17} />
              </span>
              <div>
                <strong>NexTrace Helper</strong>
                <small>{claudeOn ? 'Powered by Claude · live data' : 'Plain-English guide & live lookup'}</small>
              </div>
            </div>
            <div className="nx-chat-head-actions">
              <button
                type="button"
                className="nx-chat-icon-btn"
                title="Start a fresh chat"
                aria-label="Reset conversation"
                onClick={resetChat}
              >
                <RotateCcw size={15} />
              </button>
              <button
                type="button"
                className="nx-chat-icon-btn"
                title="Close Helper (Esc)"
                aria-label="Close NexTrace Helper"
                onClick={() => setOpen(false)}
              >
                <X size={17} />
              </button>
            </div>
          </header>

          <div className="nx-chat-context">
            <span>
              Viewing <b>{guide.name}</b>
            </span>
            <button type="button" onClick={() => void ask('What is this page?')}>
              Explain this page
            </button>
          </div>

          <div ref={logRef} className="nx-chat-log" aria-live="polite">
            {displayedMessages.map((msg) =>
              msg.role === 'user' ? (
                <div key={msg.id} className="nx-chat-msg user">
                  <div className="nx-chat-bubble-user">{msg.text}</div>
                </div>
              ) : (
                msg.reply && (
                  <div key={msg.id} className="nx-chat-msg bot">
                    <div className="nx-chat-bubble-bot">
                      <h4>{msg.reply.title}</h4>
                      <p>{renderInline(msg.reply.summary)}</p>

                      {msg.reply.points && msg.reply.points.length > 0 && (
                        <ul className="nx-chat-points">
                          {msg.reply.points.map((pt, i) => (
                            <li key={i}>{renderPoint(pt)}</li>
                          ))}
                        </ul>
                      )}

                      {msg.reply.cards && msg.reply.cards.length > 0 && (
                        <div className="nx-chat-cards">
                          {msg.reply.cards.map((card, i) => (
                            <button
                              key={`${card.to}-${i}`}
                              type="button"
                              className="nx-chat-card"
                              onClick={() => navigate(card.to)}
                            >
                              <span>
                                <strong>{card.title}</strong>
                                <small>{card.subtitle}</small>
                              </span>
                              {card.badge && (
                                <span className={`nx-chat-badge ${card.badgeTone ?? 'neutral'}`}>
                                  {card.badge}
                                </span>
                              )}
                            </button>
                          ))}
                        </div>
                      )}

                      {msg.reply.simpleTip && (
                        <div className="nx-chat-tip">
                          <Sparkles size={13} aria-hidden />
                          <span>{renderInline(msg.reply.simpleTip)}</span>
                        </div>
                      )}

                      {msg.reply.actions && msg.reply.actions.length > 0 && (
                        <div className="nx-chat-actions">
                          {msg.reply.actions.map((action, i) => (
                            <button
                              key={`${action.label}-${i}`}
                              type="button"
                              className="nx-chat-action"
                              onClick={() => runAction(action)}
                            >
                              <span>{action.label}</span>
                              {action.kind === 'navigate' && <ArrowRight size={12} aria-hidden />}
                            </button>
                          ))}
                        </div>
                      )}

                      {msg.reply.sourceNote && (
                        <small className="nx-chat-source">{msg.reply.sourceNote}</small>
                      )}
                    </div>

                    {msg.reply.followUps && msg.reply.followUps.length > 0 && (
                      <div className="nx-chat-followups">
                        {msg.reply.followUps.map((prompt) => (
                          <button
                            key={prompt}
                            type="button"
                            className="nx-chat-chip"
                            onClick={() => void ask(prompt)}
                          >
                            {prompt}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )
              ),
            )}

            {busy && (
              <div className="nx-chat-typing" aria-label="Thinking">
                <span />
                <span />
                <span />
              </div>
            )}
          </div>

          <form
            className="nx-chat-form"
            onSubmit={(event) => {
              event.preventDefault()
              void ask(draft)
            }}
          >
            <input
              ref={inputRef}
              type="text"
              placeholder="Ask anything… e.g. Who should I call?"
              aria-label="Ask NexTrace Helper"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
            />
            <button
              type="submit"
              className="nx-chat-send"
              disabled={!draft.trim() || busy}
              aria-label="Send message"
            >
              <Send size={16} />
            </button>
          </form>
        </section>
      )}
    </>,
    document.body,
  )
}

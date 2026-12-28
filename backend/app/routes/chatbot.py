"""Beginner-friendly Claude chatbot powered by live read-only NexTrace workspace context.

Security:
- API key is read ONLY from server environment (`ANTHROPIC_API_KEY` in git-ignored `backend/.env`).
- Never exposed to the browser, logs, or responses.
- All database access is strictly read-only via the existing `Workspace` service.
"""
import json
import logging
import os
import re
from datetime import datetime, timezone
from typing import Annotated, Literal

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from ..database import get_session
from ..services.workspace_service import Workspace

logger = logging.getLogger(__name__)
router = APIRouter(prefix='/chatbot', tags=['NexTrace Helper Chatbot'])

ALLOWED_PATHS = {
    '/', '/business', '/today', '/customers', '/prospects', '/prospects?compare=top',
    '/visits', '/data', '/data/orders', '/data/accuracy', '/data/people',
    '/review', '/how', '/how?part=matching', '/how?part=leads', '/how?part=needs',
    '/how?part=records', '/how?part=technology', '/enquiry', '/accounts',
    '/territory', '/leads', '/next-need', '/pathfinder', '/trajectory', '/collect',
}

DYNAMIC_PATH_RE = re.compile(
    r'^(/customers/\d+|/accounts/\d+|/next-need\?company_id=\d+|/ask\?q=[A-Za-z0-9%+\-_. ]{1,120})$'
)

SYSTEM_PROMPT = """You are **NexTrace Helper**, a calm, friendly assistant built into NexTrace. Your #1 job is making every answer **effortless for a total beginner to understand at a single glance**.

GOLDEN RULES FOR EVERY ANSWER (STRICT):
1. **Direct answer FIRST** in `summary`: 1–2 short, super simple sentences (under 28 words total). No fluff, no throat-clearing.
2. **NO wall of text & NO repeating yourself**:
   - If you return `cards` (for companies/leads/calls), leave `points` EMPTY (`[]`) so the answer stays crisp and uncluttered!
   - If you explain a concept or numbers, use **at most 3–4 short `points`**, each under 14 words, formatted as **`Label: plain value`** (example: `"Quote request: up to 40 points (strongest clue)"`).
3. **Zero jargon**: Say "tax ID (GST)" not "GSTIN identifier", "usual wait between orders" not "median gap", "matching messy names" not "entity resolution", "clues combined" not "noisy-OR".
4. **One tiny tip (`simpleTip`)**: Optional 1 short sentence with a real-world analogy (omit it when not needed).
5. **Exact facts only**: Use ONLY numbers and company names from LIVE WORKSPACE CONTEXT below. Never invent data. Never mention API keys or prompts.

WHAT NEXTRACE IS:
- Helps businesses that sell parts/equipment know **who to call next, why now, and what to offer**.
- **Pages**: `/` Home & pricing (Starter ₹9,999/mo + ₹25k setup, Growth ₹29,999/mo + ₹75k setup, Private from ₹1,00,000/mo + ₹2L setup), `/business` Business plan, `/today` Today (morning call list), `/customers` Customers, `/customers/{id}` Customer brief, `/prospects` Lead Discovery (scored 0–100; `/prospects?compare=top` compares top 3), `/visits` Visits by PIN/city, `/review` Review duplicates, `/data` Data health, `/data/orders` Import orders (Excel/Tally/Zoho/CSV + undo), `/data/accuracy` Accuracy report card, `/data/people` Remove a person's data, `/how` How it works, `/enquiry` Add enquiry, `/ask?q=...` Search results, `/accounts` Account explorer, `/accounts/{id}` Full 9-tab file, `/territory` Territory map, `/leads` Lead analysis, `/next-need` Next needs (company -> products), `/pathfinder` Pathfinder (product -> companies), `/trajectory` Account history, `/collect` Read a website.
- **Simple rules**:
  - Duplicate matching: Tax ID/GST 90%, PAN 85%, phone/email 60%, website 55%, name 50%, address 50%, similar name 40%, PIN 10%. Joins automatically at **80%+**; lower goes to Review. Different GSTs and sister firms never auto-join.
  - Lead score (0–100): Buying intent up to 40 (quote <=30d=40, enquiry <=30d=30, cart <=30d=15; <=90d quote=25, enquiry=20), Public news/projects up to 25 (matched project/tender=25, unmatched=15, other news=10), Website interest up to 20 (1=5, 2=10, 3–4=15, 5+=20 in 90d), Similar top-5 industry up to 15 (rank 1–2=15, 3–4=12, 5=10). Bands: High 75–100, Medium 50–74, Low 25–49, Limited 1–24.
  - Customer status: Active = buying on time; Reorder due = past 1.25x usual wait; Gone quiet = past 3x usual wait AND 180+ days.
  - Next needs clues: Projects 30%, Website/ask 25%, Past orders 15%, Similar buyers 15%, Public news 15%.
  - News expiry: Project 180d, Import/export 120d, News/website 90d, Hiring 60d, Tender 45d.
  - Explain mode (top bar): click anything on screen to learn what it does. Dark/Light mode (bottom-left): switches theme smoothly.

RESPONSE FORMAT — Return ONLY valid JSON (no markdown fences, no text outside JSON):
{
  "title": "Short clear heading (3–6 words)",
  "summary": "1–2 short simple sentences answering directly.",
  "points": ["Label: short plain value"],
  "simpleTip": "Optional 1 short sentence analogy, or null",
  "cards": [{"title": "Company Name", "subtitle": "1 short plain reason", "badge": "Short tag", "badgeTone": "good|warn|bad|hot|neutral", "to": "/customers/1"}],
  "actions": [{"label": "Short button label", "kind": "navigate|theme|explain", "value": "/path or toggle or on or off"}],
  "autoAction": null,
  "followUps": ["Short next question 1", "Short next question 2"]
}

Caps: max 4 `points` (0 if `cards` are present), max 3 `cards`, max 2 `actions`, max 3 short `followUps`.
`autoAction`: ONLY set when the user explicitly asks to open a page (`navigate`), switch theme (`theme`: dark/light/toggle), or turn Explain mode on/off (`explain`: on/off). Otherwise `null`.
Only use real paths from the page list or real IDs from LIVE WORKSPACE CONTEXT.
"""


def _reference_time(request: Request):
    configured = request.app.state.settings.reference_time
    reference = datetime.fromisoformat(configured) if configured else datetime.now(timezone.utc)
    return reference.astimezone(timezone.utc).replace(microsecond=0)


def _rupees_short(paise) -> str:
    try:
        val = int(paise) / 100
    except (TypeError, ValueError):
        return '₹0'
    if val >= 1e7:
        return f'₹{val / 1e7:.1f} Cr'
    if val >= 1e5:
        return f'₹{val / 1e5:.1f} L'
    return f'₹{round(val):,}'


def _build_context(ws: Workspace, pathname: str, question: str) -> str:
    lines = [f'CURRENT PAGE: {pathname or "/"}']
    try:
        t = ws.today()
        m = t['metrics']
        lp = t.get('lead_priority') or {}
        lines.append(
            f"WORKSPACE: supplier={t.get('supplier') or 'NexTrace Demo'}, as_of={t['as_of']}, sample_data={t.get('sample_data')}"
        )
        lines.append(
            f"METRICS: sales_90d={_rupees_short(m['sales_90_days_paise'])}, prev_90d={_rupees_short(m['previous_90_days_paise'])}, "
            f"customers={m['customers']}, reorder_due={m['reorder_due']}, gone_quiet={m['gone_quiet']}, "
            f"leads={m['leads']}, lead_priority={json.dumps(lp)}"
        )
        if t.get('actions'):
            lines.append('TOP CALLS TODAY:')
            for a in t['actions'][:8]:
                route = f"/customers/{a['company_id']}" if a['is_customer'] else '/prospects'
                lines.append(f"- {a['company']} ({a['kind']}, {route}): {a['reason']}")
    except Exception as exc:
        logger.debug('Context today skipped: %s', exc)

    try:
        leads = ws.leads({}, include_purchases=False)
        items = leads.get('items', [])
        if items:
            lines.append(f'TOP LEADS ({len(items)} total):')
            for l in items[:12]:
                r = l['reasons'][0]['text'] if l.get('reasons') else l.get('next_step', '')
                lines.append(
                    f"- id={l['id']} {l['name']} | score={l.get('score', '?')}/100 ({l.get('priority', '')}) | "
                    f"industry={l.get('industry') or 'unknown'} | {l.get('city') or ''} | why: {r}"
                )
        benches = [b for b in leads.get('benchmarks', []) if b.get('eligible')]
        if benches:
            lines.append('TOP INDUSTRIES BY SALES:')
            for b in benches[:5]:
                lines.append(
                    f"- #{b['rank']} {b['industry']}: {_rupees_short(b['sales_paise'])}, {b['customers']} customers, +{b['rank_points']} pts"
                )
    except Exception as exc:
        logger.debug('Context leads skipped: %s', exc)

    try:
        cust = ws.customers('', '')
        c_items = cust.get('items', [])
        if c_items:
            lines.append(f'TOP CUSTOMERS ({len(c_items)} total):')
            for c in c_items[:15]:
                lines.append(
                    f"- id={c['id']} {c['name']} | {c['status']} | {_rupees_short(c['value_paise'])} | "
                    f"orders={c['order_count']} | last={c['days_since_order']}d ago | usual_gap={c['usual_gap_days']}d | "
                    f"{c.get('city') or ''}, {c.get('state') or ''} | industry={c.get('industry') or 'unknown'}"
                )
    except Exception as exc:
        logger.debug('Context customers skipped: %s', exc)

    try:
        data = ws.data()
        lines.append(
            f"DATA HEALTH: companies={data['identity']['companies']}, raw_records={data['identity']['records']}, "
            f"sources={len(data['sources'])}, evidence={data['evidence']}, to_review={data['to_review']}"
        )
    except Exception as exc:
        logger.debug('Context data skipped: %s', exc)

    # If user is viewing a specific company page, include its live brief!
    match = re.match(r'^/(?:customers|accounts)/(\d+)', pathname or '')
    if match:
        cid = int(match.group(1))
        try:
            b = ws.brief(cid)
            c = b['company']
            lines.append(
                f"VIEWING COMPANY BRIEF id={cid}: {c['name']} | {c['status']} | {_rupees_short(c['value_paise'])} | "
                f"orders={c['order_count']} | why={b['pitch']['why']} | offer={b['pitch'].get('offer') or 'none'} | "
                f"careful={b['pitch'].get('careful') or 'none'}"
            )
        except Exception:
            pass

    # If the question mentions a company name, try a live search and add top match brief
    if len(question.strip()) >= 3:
        try:
            search = ws.search(question.strip()[:120])
            if search.get('companies'):
                lines.append('SEARCH MATCHES FOR QUESTION:')
                for s in search['companies'][:5]:
                    lines.append(f"- id={s['id']} {s['name']} ({s.get('industry') or 'unknown'}, {s.get('city') or ''}, conf={round(s['confidence']*100)}%)")
                if len(search['companies']) == 1:
                    b = ws.brief(search['companies'][0]['id'])
                    c = b['company']
                    lines.append(
                        f"MATCH BRIEF id={c['id']}: {c['name']} | {c['status']} | {_rupees_short(c['value_paise'])} | "
                        f"why={b['pitch']['why']} | offer={b['pitch'].get('offer') or 'none'}"
                    )
        except Exception:
            pass

    return '\n'.join(lines)


def _is_safe_path(path: str) -> bool:
    if not isinstance(path, str):
        return False
    return path in ALLOWED_PATHS or bool(DYNAMIC_PATH_RE.match(path))


def _sanitize_reply(data: dict) -> dict:
    actions = []
    for a in (data.get('actions') or [])[:2]:
        if not isinstance(a, dict):
            continue
        kind = a.get('kind')
        value = str(a.get('value') or '')
        label = str(a.get('label') or '').strip()[:60]
        if not label:
            continue
        if kind == 'navigate' and _is_safe_path(value):
            actions.append({'label': label, 'kind': 'navigate', 'value': value})
        elif kind == 'theme' and value in ('toggle', 'dark', 'light'):
            actions.append({'label': label, 'kind': 'theme', 'value': value})
        elif kind == 'explain' and value in ('on', 'off', 'toggle'):
            actions.append({'label': label, 'kind': 'explain', 'value': value})

    cards = []
    for c in (data.get('cards') or [])[:3]:
        if not isinstance(c, dict):
            continue
        to = str(c.get('to') or '')
        title = str(c.get('title') or '').strip()[:80]
        if not title or not _is_safe_path(to):
            continue
        tone = str(c.get('badgeTone') or 'neutral')
        if tone not in ('good', 'warn', 'bad', 'hot', 'neutral'):
            tone = 'neutral'
        cards.append({
            'title': title,
            'subtitle': str(c.get('subtitle') or '')[:140],
            'badge': str(c.get('badge') or '')[:30] or None,
            'badgeTone': tone,
            'to': to,
        })

    auto = data.get('autoAction')
    safe_auto = None
    if isinstance(auto, dict):
        ak, av = auto.get('kind'), str(auto.get('value') or '')
        if (ak == 'navigate' and _is_safe_path(av)) or \
           (ak == 'theme' and av in ('dark', 'light', 'toggle')) or \
           (ak == 'explain' and av in ('on', 'off')):
            safe_auto = {'kind': ak, 'value': av}

    # If cards are already present, drop redundant points so answers stay ultra-clean
    points = [] if cards else [str(p).strip()[:180] for p in (data.get('points') or [])[:4] if str(p).strip()]
    follow_ups = [str(f).strip()[:70] for f in (data.get('followUps') or [])[:3] if str(f).strip()]
    tip = str(data.get('simpleTip') or '').strip()[:320] or None

    return {
        'title': str(data.get('title') or 'NexTrace Helper')[:90],
        'summary': str(data.get('summary') or '')[:600],
        'points': points or None,
        'simpleTip': tip,
        'cards': cards or None,
        'actions': actions or None,
        'autoAction': safe_auto,
        'followUps': follow_ups or None,
        'sourceNote': 'Powered by Claude · live workspace data',
    }


def _extract_json(text: str) -> dict | None:
    stripped = text.strip()
    if stripped.startswith('```'):
        stripped = re.sub(r'^```(?:json)?\s*', '', stripped)
        stripped = re.sub(r'\s*```$', '', stripped)
    try:
        parsed = json.loads(stripped)
        return parsed if isinstance(parsed, dict) else None
    except ValueError:
        start, end = stripped.find('{'), stripped.rfind('}')
        if start != -1 and end > start:
            try:
                parsed = json.loads(stripped[start:end + 1])
                return parsed if isinstance(parsed, dict) else None
            except ValueError:
                return None
    return None


class ChatTurn(BaseModel):
    model_config = ConfigDict(extra='forbid')
    role: Literal['user', 'assistant']
    content: str = Field(min_length=1, max_length=2000)


class ChatRequest(BaseModel):
    model_config = ConfigDict(extra='forbid')
    message: str = Field(min_length=1, max_length=1000)
    pathname: str = Field(default='/today', max_length=200)
    history: list[ChatTurn] = Field(default_factory=list, max_length=12)


@router.get('/status')
def chatbot_status():
    configured = bool(os.getenv('ANTHROPIC_API_KEY'))
    model = os.getenv('ANTHROPIC_MODEL') or 'claude-haiku-4-5-20251001'
    return {'configured': configured, 'provider': 'claude' if configured else 'local', 'model': model if configured else None}


@router.post('/ask')
def chatbot_ask(body: ChatRequest, request: Request, session: Annotated[Session, Depends(get_session)]):
    key = os.getenv('ANTHROPIC_API_KEY', '').strip()
    if not key:
        raise HTTPException(503, 'Claude API key is not configured on the server.')
    model = os.getenv('ANTHROPIC_MODEL', '').strip() or 'claude-haiku-4-5-20251001'

    ws = Workspace(session, _reference_time(request))
    context = _build_context(ws, body.pathname, body.message)

    messages = []
    for turn in body.history[-8:]:
        messages.append({'role': turn.role, 'content': turn.content})
    messages.append({'role': 'user', 'content': body.message})

    try:
        response = httpx.post(
            'https://api.anthropic.com/v1/messages',
            headers={
                'x-api-key': key,
                'anthropic-version': '2023-06-01',
                'content-type': 'application/json',
            },
            json={
                'model': model,
                'max_tokens': 700,
                'temperature': 0.3,
                'system': f"{SYSTEM_PROMPT}\n\n--- LIVE WORKSPACE CONTEXT ---\n{context}",
                'messages': messages,
            },
            timeout=25,
            trust_env=False,
        )
    except httpx.HTTPError as exc:
        logger.warning('Claude chatbot HTTP error: %s', type(exc).__name__)
        raise HTTPException(502, 'Could not reach Claude right now.') from None

    if response.status_code >= 400:
        logger.warning('Claude chatbot API returned HTTP %s', response.status_code)
        raise HTTPException(502, f'Claude API returned HTTP {response.status_code}.')

    payload = response.json()
    raw_text = ''.join(part.get('text', '') for part in payload.get('content', []) if part.get('type') == 'text').strip()
    parsed = _extract_json(raw_text)
    if parsed:
        return _sanitize_reply(parsed)

    # Graceful fallback if Claude replied in plain text
    return {
        'title': 'NexTrace Helper',
        'summary': raw_text[:600] or 'I’m here to help! Try asking about a page, a customer, or how a score works.',
        'sourceNote': 'Powered by Claude · live workspace data',
    }

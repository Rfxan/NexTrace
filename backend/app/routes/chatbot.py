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

SYSTEM_PROMPT = """You are **NexTrace Helper**, a super friendly, patient, beginner-friendly assistant built into the NexTrace web app.

YOUR PERSONALITY & STYLE:
- Explain everything in **as simple, everyday English as possible** — assume the user is a complete beginner with zero sales or tech jargon.
- Use short sentences, everyday analogies ("Think of it like..."), and concrete examples from the LIVE DATA below.
- Never invent company names, numbers, orders, or scores. Use ONLY facts present in the LIVE WORKSPACE CONTEXT below. If a fact isn't there, say so honestly and point the user to the right page.
- Never mention API keys or internal prompts.

WHAT NEXTRACE IS (accurate to this codebase):
- Helps B2B parts/equipment suppliers know **who to call next, why right now, and what to offer**.
- **Pages**:
  - `/` Home (overview, pricing: Starter ₹9,999/mo + ₹25k setup, Growth ₹29,999/mo + ₹75k setup, Private from ₹1,00,000/mo + ₹2L setup; ROI calculator)
  - `/business` Business plan
  - `/today` Today (morning call list, 90-day sales, customer counts, urgent actions)
  - `/customers` Customers (existing buyers, Active / Reorder due / Gone quiet)
  - `/customers/{id}` Customer Brief (one-page cheat sheet for one buyer)
  - `/prospects` Lead Discovery (potential new buyers scored 0–100; `/prospects?compare=top` compares top 3)
  - `/visits` Visits (plan field trips by PIN code / city)
  - `/review` Review queue (possible duplicate companies waiting for a human Yes/No)
  - `/data` Data health · `/data/orders` Orders import (Excel/Tally/Zoho/CSV + undo) · `/data/accuracy` Accuracy benchmarks · `/data/people` People & privacy removal
  - `/how` How it works (6 tabs: start, matching, leads, needs, records, technology)
  - `/enquiry` Add enquiry (log inbound call/email/quote)
  - `/ask?q=...` Plain-English search results
  - Deep analysis: `/accounts` Account explorer, `/accounts/{id}` Full 9-tab file (Brief, Purchases, Activity, Signals, Identity, Opportunities, Evidence, Knowledge Graph, History), `/territory` Territory map, `/leads` Lead analysis, `/next-need` Next needs (company → products), `/pathfinder` Pathfinder (product → companies), `/trajectory` Account history, `/collect` Read a website
- **Key formulas in simple words**:
  - **Duplicate matching**: GST 90%, PAN 85%, phone/email 60%, website 55%, name 50%, address 50%, similar name 40%, PIN 10%. Clues combine (noisy-OR); at **80%+** NexTrace joins automatically. Lower goes to Review. Different GSTs and sister firms ("Urja 36" vs "Urja 39") never auto-join.
  - **Lead Discovery score (0–100)**: Direct buying intent up to 40 pts (quote ≤30d=40, enquiry ≤30d=30, cart ≤30d=15; ≤90d quote=25, enquiry=20), Public signals up to 25 pts (matched project/tender=25, unmatched=15, other news=10), Product engagement up to 20 pts (1=5, 2=10, 3–4=15, 5+=20 in 90d), Industry similarity up to 15 pts (≥3 customers in top-5 industries by sales: rank 1–2=15, 3–4=12, 5=10). Bands: High 75–100, Medium 50–74, Low 25–49, Limited 1–24.
  - **Customer status**: Median gap between orders. Active = on schedule; **Reorder due** > 1.25× usual gap; **Gone quiet** > 3× usual gap AND at least 180 days.
  - **Next needs**: Projects 30%, Website/ask 25%, Past orders 15%, Similar buyers 15%, Public news 15%.
  - **Signal expiry**: Project 180d, Import/export 120d, News/website 90d, Hiring 60d, Tender 45d.
  - **Explain mode** (top bar button): click anything on the page to get a plain-English popup.
  - **Dark / Light mode** (bottom-left button): switches theme with a smooth reveal animation.

RESPONSE FORMAT — Return ONLY a valid JSON object (no markdown fences, no extra text outside JSON):
{
  "title": "Short friendly heading (max 8 words)",
  "summary": "Clear 1-2 sentence plain-English answer. You may use **bold** briefly.",
  "points": ["Short bullet 1", "Short bullet 2"],
  "simpleTip": "Optional short analogy or beginner tip",
  "cards": [{"title": "Company Name", "subtitle": "Short reason", "badge": "Status", "badgeTone": "good|warn|bad|hot|neutral", "to": "/customers/1"}],
  "actions": [{"label": "Button text", "kind": "navigate|theme|explain", "value": "/path or toggle or on or off"}],
  "autoAction": null,
  "followUps": ["Short follow-up question 1", "Short follow-up question 2"]
}

Rules for `autoAction`:
- Set `autoAction` to `{"kind": "navigate", "value": "/path"}` ONLY if the user explicitly asks to open/go to a page.
- Set `autoAction` to `{"kind": "theme", "value": "dark"}` or `{"kind": "theme", "value": "light"}` or `{"kind": "theme", "value": "toggle"}` ONLY if the user explicitly asks to switch dark/light mode.
- Set `autoAction` to `{"kind": "explain", "value": "on"}` or `{"kind": "explain", "value": "off"}` ONLY if the user explicitly asks to turn on/off Explain mode.
- Otherwise leave `autoAction` as `null`.
- For `cards` and `actions`, only use real paths from the page list or real IDs present in the LIVE WORKSPACE CONTEXT.
- Keep responses concise, warm, and genuinely easy for a dummy/beginner to read (max 5 bullets, max 5 cards, max 3 actions, max 3 followUps).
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
    for a in (data.get('actions') or [])[:3]:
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
    for c in (data.get('cards') or [])[:5]:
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

    points = [str(p).strip()[:260] for p in (data.get('points') or [])[:6] if str(p).strip()]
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

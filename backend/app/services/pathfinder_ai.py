"""Optional, grounded Claude assistant for Opportunity Pathfinder.

Security & trust guarantees:
- API key is read ONLY from server environment (`ANTHROPIC_API_KEY`).
- Never computes, alters, or invents scores, ranks, confidence weights, or evidence.
- Never receives raw contact PII (emails, phones, GSTIN, PAN) or private customer orders.
- All intent-parsing outputs are strictly validated against live PathfinderMetadata.
- Summarization and outreach drafting load authoritative results server-side.
"""
from collections import Counter, defaultdict, deque
import json
import logging
import os
import re
import threading
import time
from typing import Any

import httpx
from fastapi import HTTPException

logger = logging.getLogger(__name__)

DEFAULT_MODEL = 'claude-haiku-4-5-20251001'
_RATE_LIMIT_MAX = 20
_RATE_LIMIT_WINDOW_S = 60.0
_rate_lock = threading.Lock()
_rate_hits: dict[str, deque[float]] = defaultdict(deque)


def ai_config() -> tuple[str, str]:
    key = os.getenv('ANTHROPIC_API_KEY', '').strip()
    model = (
        os.getenv('PATHFINDER_CLAUDE_MODEL', '').strip()
        or os.getenv('ANTHROPIC_MODEL', '').strip()
        or DEFAULT_MODEL
    )
    return key, model


def ai_status() -> dict[str, Any]:
    key, model = ai_config()
    configured = bool(key)
    return {
        'configured': configured,
        'model': model if configured else None,
        'provider': 'claude' if configured else 'disabled',
    }


def _check_rate_limit(client_key: str) -> None:
    now = time.monotonic()
    with _rate_lock:
        hits = _rate_hits[client_key]
        while hits and now - hits[0] > _RATE_LIMIT_WINDOW_S:
            hits.popleft()
        if len(hits) >= _RATE_LIMIT_MAX:
            raise HTTPException(429, 'Too many AI requests. Please wait a minute and try again.')
        hits.append(now)


def _extract_json(raw: str) -> dict[str, Any] | None:
    text = (raw or '').strip()
    if not text:
        return None
    fenced = re.search(r'```(?:json)?\s*(\{.*\})\s*```', text, re.DOTALL)
    if fenced:
        text = fenced.group(1).strip()
    if not text.startswith('{'):
        start = text.find('{')
        end = text.rfind('}')
        if start == -1 or end <= start:
            return None
        text = text[start:end + 1]
    try:
        parsed = json.loads(text)
    except json.JSONDecodeError:
        return None
    return parsed if isinstance(parsed, dict) else None


def _call_claude(system: str, user_prompt: str, client_key: str, *, max_tokens: int = 900, temperature: float = 0.2) -> tuple[dict[str, Any], str]:
    key, model = ai_config()
    if not key:
        raise HTTPException(503, 'Claude API key is not configured on the server.')
    _check_rate_limit(client_key)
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
                'max_tokens': max_tokens,
                'temperature': temperature,
                'system': system,
                'messages': [{'role': 'user', 'content': user_prompt}],
            },
            timeout=25,
            trust_env=False,
        )
    except httpx.HTTPError as exc:
        logger.warning('Pathfinder Claude HTTP error: %s', type(exc).__name__)
        raise HTTPException(502, 'Could not reach Claude right now.') from None

    if response.status_code >= 400:
        logger.warning('Pathfinder Claude API returned HTTP %s', response.status_code)
        raise HTTPException(502, f'Claude API returned HTTP {response.status_code}.')

    payload = response.json()
    raw_text = ''.join(
        part.get('text', '') for part in payload.get('content', []) if part.get('type') == 'text'
    ).strip()
    parsed = _extract_json(raw_text)
    if not parsed:
        raise HTTPException(502, 'Claude returned an unreadable answer. Please try again.')
    return parsed, model


def _trim_words(text: str, max_len: int) -> str:
    clean = str(text).strip()
    if len(clean) <= max_len:
        return clean
    clipped = clean[:max_len - 1].rsplit(' ', 1)[0].rstrip('.,;:')
    return (clipped or clean[:max_len - 1]) + '…'


def _clean_str_list(value: Any, limit: int = 6, max_len: int = 300) -> list[str]:
    if not isinstance(value, list):
        return []
    out: list[str] = []
    for item in value:
        text = _trim_words(item, max_len)
        if text:
            out.append(text)
        if len(out) >= limit:
            break
    return out


def parse_intent(metadata: Any, query: str, current_supplier_id: str | None, client_key: str) -> dict[str, Any]:
    """Map a plain-English search request strictly onto real PathfinderMetadata options."""
    businesses = [
        {'id': b.id, 'name': b.name, 'industry': b.industry}
        for b in metadata.businesses
        if b.id is not None
    ]
    current_supplier = next((b for b in metadata.businesses if b.id == current_supplier_id), None)
    catalogue_source = current_supplier.products if current_supplier else metadata.products
    products = [{'id': p.id, 'label': p.label, 'category': p.category} for p in catalogue_source]
    categories = sorted({p['category'] for p in products if p.get('category')}) if current_supplier else list(metadata.categories)
    states = [{'id': s.id, 'name': s.name} for s in metadata.states]
    cities = [{'id': c.id, 'name': c.name, 'state_id': c.state_id} for c in metadata.cities]

    catalog_json = json.dumps(
        {
            'current_supplier_id': current_supplier_id,
            'businesses': businesses,
            'categories': categories,
            'products': products,
            'capabilities': metadata.capabilities,
            'industries': metadata.industries,
            'regions': metadata.regions,
            'states': states,
            'cities': cities,
        },
        ensure_ascii=True,
    )

    system = (
        'You convert a sales user\'s plain-English search request into valid JSON filters for NexTrace Pathfinder.\n'
        'RULES:\n'
        '- Return ONLY a single JSON object (no markdown commentary).\n'
        '- Use ONLY exact values/IDs present in <<<CATALOG>>>. Never invent IDs or names.\n'
        '- If the user mentions a location/product/capability not in <<<CATALOG>>>, put it in "unmatched" instead of guessing.\n'
        '- Leave "product_ids": [] unless the user names specific product models; when the user mentions a category, put it in "categories" only.\n'
        '- Set "strict_required": false unless the user explicitly says strict / must be confirmed / exclude unknown.\n'
        '- "min_score" is on a 0 to 100 scale (NOT 0 to 1). Default to 0 unless the user gives a score cutoff.\n'
        '- Categories narrow products: only include product_ids inside the chosen categories (or leave categories empty).\n'
        '- Keep "objective" concise (5-14 words, plain English).\n'
        '- Do NOT change supplier_id unless the user clearly names a different supplier from "businesses".\n'
        '- JSON schema:\n'
        '{"supplier_id": string|null, "objective": string, "categories": [string], "product_ids": [string], '
        '"required_capabilities": [string], "strict_required": boolean, "target_industries": [string], '
        '"target_regions": [string], "result_state_id": string|null, "result_city_id": string|null, '
        '"min_score": number, "limit": 10|20|50, "unmatched": [string], "explanation": string}\n\n'
        f'<<<CATALOG>>>\n{catalog_json}\n<<<END_CATALOG>>>'
    )

    raw, model = _call_claude(system, query.strip(), client_key, max_tokens=700, temperature=0.0)

    # Strictly validate EVERY field against live metadata so hallucinated values never enter the UI.
    valid_businesses = {b.id: b for b in metadata.businesses if b.id is not None}
    supplier_id = str(raw['supplier_id']).strip() if raw.get('supplier_id') else current_supplier_id
    unmatched = _clean_str_list(raw.get('unmatched'), limit=10, max_len=120)
    if supplier_id and supplier_id not in valid_businesses:
        unmatched.append(f'Supplier "{supplier_id}"')
        supplier_id = current_supplier_id

    chosen_supplier = valid_businesses.get(supplier_id) if supplier_id else None
    allowed_products = {p.id: p for p in (chosen_supplier.products if chosen_supplier else metadata.products)}
    allowed_categories = {p.category for p in allowed_products.values() if p.category} if chosen_supplier else set(metadata.categories)

    cat_lookup = {c.casefold(): c for c in allowed_categories}
    categories_out: list[str] = []
    for item in _clean_str_list(raw.get('categories'), limit=20, max_len=120):
        match = cat_lookup.get(item.casefold())
        if match and match not in categories_out:
            categories_out.append(match)
        elif not match:
            unmatched.append(item)

    product_ids_out: list[str] = []
    for pid in _clean_str_list(raw.get('product_ids'), limit=50, max_len=60):
        prod = allowed_products.get(pid)
        if not prod:
            unmatched.append(f'Product "{pid}"')
            continue
        if categories_out and prod.category not in categories_out:
            continue
        if pid not in product_ids_out:
            product_ids_out.append(pid)

    cap_lookup = {c.casefold(): c for c in metadata.capabilities}
    caps_out: list[str] = []
    for item in _clean_str_list(raw.get('required_capabilities'), limit=10, max_len=120):
        match = cap_lookup.get(item.casefold())
        if match and match not in caps_out:
            caps_out.append(match)
        elif not match:
            unmatched.append(item)

    ind_lookup = {i.casefold(): i for i in metadata.industries}
    industries_out: list[str] = []
    for item in _clean_str_list(raw.get('target_industries'), limit=13, max_len=120):
        match = ind_lookup.get(item.casefold())
        if match and match not in industries_out:
            industries_out.append(match)
        elif not match:
            unmatched.append(item)

    reg_lookup = {r.casefold(): r for r in metadata.regions}
    regions_out: list[str] = []
    for item in _clean_str_list(raw.get('target_regions'), limit=20, max_len=120):
        match = reg_lookup.get(item.casefold())
        if match and match not in regions_out:
            regions_out.append(match)
        elif not match:
            unmatched.append(item)

    state_ids = {s.id for s in metadata.states}
    city_map = {c.id: c for c in metadata.cities}
    state_id = str(raw['result_state_id']).strip() if raw.get('result_state_id') else None
    if state_id and state_id not in state_ids:
        unmatched.append(f'State "{state_id}"')
        state_id = None
    city_id = str(raw['result_city_id']).strip() if raw.get('result_city_id') else None
    if city_id and city_id not in city_map:
        unmatched.append(f'City "{city_id}"')
        city_id = None
    elif city_id:
        city_state = city_map[city_id].state_id
        if state_id and city_state and city_state != state_id:
            city_id = None
        elif not state_id and city_state:
            state_id = city_state

    raw_limit = raw.get('limit')
    limit = raw_limit if raw_limit in (10, 20, 50) else 20
    raw_min = raw.get('min_score')
    try:
        min_score = float(raw_min) if raw_min is not None else 0.0
    except (TypeError, ValueError):
        min_score = 0.0
    min_score = max(0.0, min(100.0, min_score))

    objective = str(raw.get('objective') or query).strip()[:500]
    if len(objective) < 4:
        objective = 'Find potential industrial customers'

    explanation = str(raw.get('explanation') or 'Filled matching filters from your request. Review before running.').strip()[:320]

    # Deduplicate unmatched cleanly while preserving order.
    dedup_unmatched = list(dict.fromkeys(unmatched))

    return {
        'applied': {
            'supplier_id': supplier_id,
            'objective': objective,
            'categories': categories_out,
            'product_ids': product_ids_out,
            'required_capabilities': caps_out,
            'strict_required': bool(raw.get('strict_required', False)),
            'target_industries': industries_out,
            'target_regions': regions_out,
            'result_state_id': state_id,
            'result_city_id': city_id,
            'min_score': min_score,
            'limit': limit,
        },
        'unmatched': dedup_unmatched,
        'explanation': explanation,
        'model': model,
        'grounding_note': 'Suggested by Claude · validated against live catalogue & metadata',
    }


def summarize_evaluation(evaluation: Any, client_key: str) -> dict[str, Any]:
    """Generate a plain-English executive summary grounded in authoritative evaluation output."""
    exclusion_counts = Counter(e.reason for e in evaluation.exclusions)
    top_candidates = [
        {
            'rank': c.original_rank,
            'name': c.name,
            'industry': c.industry,
            'score': round(c.score, 2),
            'confidence': round(c.confidence, 4),
            'cities': sorted({loc.city for loc in c.locations if loc.city})[:3],
            'classifications': c.classifications,
            'strengths': c.strengths[:3],
            'limitations': c.limitations[:2],
            'missing_information': c.missing_information[:3],
            'factors': [
                {
                    'name': f.name,
                    'value': round(f.value, 3) if f.value is not None else None,
                    'weight': round(f.weight, 2),
                    'contribution': round(f.score_contribution, 2) if f.score_contribution is not None else None,
                }
                for f in c.factors
            ],
        }
        for c in evaluation.candidates[:8]
    ]

    context = json.dumps(
        {
            'supplier': evaluation.supplier.name,
            'objective': evaluation.objective,
            'method': evaluation.method,
            'companies_in_dataset': evaluation.companies_in_dataset,
            'ranked_pool_count': evaluation.ranked_pool_count,
            'returned_count': evaluation.returned_count,
            'post_filter_excluded_count': evaluation.post_filter_excluded_count,
            'exclusion_summary': [
                {'reason': reason, 'count': count}
                for reason, count in exclusion_counts.most_common(6)
            ],
            'top_candidates': top_candidates,
        },
        ensure_ascii=True,
    )

    system = (
        'You are a plain-English B2B sales analyst explaining deterministic NexTrace Pathfinder results to a beginner.\n'
        'RULES:\n'
        '- Return ONLY a single JSON object.\n'
        '- Ground EVERY number, company name, and reason strictly in <<<DATA>>>. Never invent facts or probabilities.\n'
        '- Explicitly never describe scores as purchase probability or chance of winning.\n'
        '- Write crisp, beginner-friendly sentences with zero backend jargon.\n'
        '- JSON schema:\n'
        '{"headline": string, "takeaways": [string], "top_comparison": string, '
        '"exclusions_summary": string, "confidence_caveats": [string]}\n\n'
        f'<<<DATA>>>\n{context}\n<<<END_DATA>>>'
    )

    raw, model = _call_claude(system, 'Summarize these Pathfinder results clearly for a salesperson.', client_key, max_tokens=750, temperature=0.2)

    return {
        'headline': _trim_words(raw.get('headline') or f'{evaluation.returned_count} opportunities ranked for {evaluation.supplier.name}.', 220),
        'takeaways': _clean_str_list(raw.get('takeaways'), limit=4, max_len=300),
        'top_comparison': _trim_words(raw.get('top_comparison') or '', 420),
        'exclusions_summary': _trim_words(raw.get('exclusions_summary') or '', 300),
        'confidence_caveats': _clean_str_list(raw.get('confidence_caveats'), limit=4, max_len=280),
        'model': model,
        'grounding_note': 'Assisted by Claude · scores and ranks remain deterministic',
    }


def draft_outreach(detail: Any, client_key: str) -> dict[str, Any]:
    """Draft a grounded sales call brief and outreach messages from non-PII PathfinderDetail."""
    c = detail.candidate
    context = json.dumps(
        {
            'company_name': c.name,
            'industry': c.industry,
            'cities': sorted({loc.city for loc in c.locations if loc.city})[:3],
            'rank': c.original_rank,
            'score': round(c.score, 2),
            'confidence': round(c.confidence, 4),
            'classifications': c.classifications,
            'strengths': c.strengths[:4],
            'limitations': c.limitations[:3],
            'missing_information': c.missing_information[:4],
            'products': [
                {
                    'name': p.name,
                    'category': p.category,
                    'events': p.event_count,
                    'requirement_matches': p.requirement_match_count,
                }
                for p in c.products[:5]
            ],
            'signals': [
                {
                    'title': s.title,
                    'category': s.category,
                    'status': s.effective_status,
                    'eligible': s.eligible,
                }
                for s in detail.signals[:5]
            ],
            'requirements': [
                {'category': r.category, 'reason': r.reason}
                for r in detail.requirements[:4]
            ],
            'capabilities': [
                {'name': cap.name, 'state': cap.state}
                for cap in detail.capabilities[:6]
            ],
            'review_action': detail.review_action,
        },
        ensure_ascii=True,
    )

    system = (
        'You help a B2B salesperson prepare a grounded first call and short outreach draft using ONLY verified NexTrace context.\n'
        'RULES:\n'
        '- Return ONLY a single JSON object.\n'
        '- Mention ONLY facts, products, signals, and capabilities present in <<<DATA>>>. Never fabricate prices, names, or promises.\n'
        '- Keep tone warm, practical, and concise (never pushy or robotic).\n'
        '- Flag uncertainties cleanly in discovery_questions.\n'
        '- JSON schema:\n'
        '{"reason_to_call": string, "discovery_questions": [string], "email_subject": string, '
        '"email_body": string, "whatsapp_draft": string}\n\n'
        f'<<<DATA>>>\n{context}\n<<<END_DATA>>>'
    )

    raw, model = _call_claude(system, f'Prepare a short call brief and outreach draft for {c.name}.', client_key, max_tokens=850, temperature=0.3)

    return {
        'reason_to_call': _trim_words(raw.get('reason_to_call') or detail.review_action, 320),
        'discovery_questions': _clean_str_list(raw.get('discovery_questions'), limit=4, max_len=240),
        'email_subject': _trim_words(raw.get('email_subject') or f'Quick question for {c.name}', 140),
        'email_body': _trim_words(raw.get('email_body') or '', 1000),
        'whatsapp_draft': _trim_words(raw.get('whatsapp_draft') or '', 480),
        'model': model,
        'grounding_note': 'Drafted by Claude · grounded in verified records · nothing sent',
    }

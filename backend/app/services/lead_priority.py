"""Read-only, supplier-scoped commercial evidence. Never rescore stored recommendations."""
from collections import Counter, defaultdict
from datetime import datetime, timedelta

METHOD = 'lead_priority_v1'
FACTORS = {
    'intent': ('Direct buying intent', 40, 'Within 30 days a quotation request earns 40, an enquiry 30 and a cart addition 15. Up to 90 days a quote earns 25 and an enquiry 20. Only the strongest counts.'),
    'signals': ('Public business signals', 25, 'A current project or tender earns 25 with a catalogue requirement match or 15 without. Other eligible updates earn 10. Only the strongest counts.'),
    'engagement': ('Product engagement', 20, 'Views and downloads in 90 days earn 5 for one, 10 for two, 15 for three or four, and 20 for five or more. Repeats within a minute count once.'),
    'industry': ('Industry similarity', 15, 'At least three customers in a top-five industry by completed sales. Ranks 1–2 earn 15, 3–4 earn 12 and 5 earns 10.'),
}
BANDS = {'High Priority': 75, 'Medium Priority': 50, 'Low Priority': 25, 'Limited Evidence': 0}
# Deprecated wire aliases for clients that still accept just three names.
LEGACY = {'High Priority': 'Strong', 'Medium Priority': 'Good', 'Low Priority': 'Good', 'Limited Evidence': 'Early'}
INTENT = {'quote_request': (40, 25), 'enquiry': (30, 20), 'add_to_cart': (15, 0)}
LABELS = {'quote_request': 'Quotation request', 'enquiry': 'Direct enquiry', 'add_to_cart': 'Cart addition',
          'view': 'Product view', 'download': 'Download'}
ENGAGEMENT = ((5, 20), (3, 15), (2, 10), (1, 5))
MATCHED_PROJECT, UNMATCHED_PROJECT, BUSINESS_UPDATE = 25, 15, 10
PROJECTS = {'Tender', 'Project'}
OTHER_SIGNALS = {'Hiring', 'Import/export', 'News', 'Website update'}
RANK_POINTS = (15, 15, 12, 12, 10)
MIN_CUSTOMERS = 3
SHORT = timedelta(days=30)
WINDOW = timedelta(days=90)
INSUFFICIENT = 'Not enough historical sales data to establish this benchmark.'


def classify(score):
    return next((label for label, minimum in BANDS.items() if score > 0 and score >= minimum), None)


def factor(key, points, reason, records):
    name, maximum, rule = FACTORS[key]
    return dict(key=key, name=name, maximum=maximum, rule=rule, points=points, reason=reason,
                missing=not points, records=records)


def industries(workspace, companies):
    """Only current, source-backed company classifications can earn similarity credit."""
    observations = defaultdict(list)
    for row in workspace.rows("""SELECT e.entity_id, e.observed_value value, e.observed_at date, s.name source,
            e.verification_status status FROM evidence e JOIN sources s ON s.id=e.source_id
            WHERE e.attribute_name='industry' AND julianday(e.observed_at)<=julianday(:now)
            AND lower(trim(e.observed_value)) NOT IN ('unknown','not stated','')
            ORDER BY e.observed_at DESC,e.id""", now=workspace.as_of):
        observations[row['entity_id']].append(row)
    result = {}
    for cid, company in companies.items():
        name, rows = company['industry'], observations[cid]
        values = {r['value'].strip().casefold() for r in rows if r['status'] != 'rejected'}
        if company['industry_guessed']:
            issue = 'Industry inferred from the name. Confirm it with the company.'
        elif len(values) > 1 or any(r['status'] in ('conflicting', 'disputed') for r in rows):
            issue = 'Industry records conflict. Check with the company.'
        elif not name or name.strip().casefold() not in values:
            issue = 'No supported industry on record. Ask which industry they serve.'
        else:
            issue = None
        result[cid] = (issue, [dict(text=r['value'], source=r['source'], date=r['date']) for r in rows if r['status'] != 'rejected'])
    return result


def industry_rules():
    """Expose the same rank schedule the scorer uses, grouped for display."""
    tiers = []
    for rank, points in enumerate(RANK_POINTS, 1):
        if tiers and tiers[-1]['points'] == points:
            tiers[-1]['last'] = rank
        else:
            tiers.append(dict(first=rank, last=rank, points=points))
    return dict(tiers=tiers, minimum=MIN_CUSTOMERS, limit=len(RANK_POINTS),
                maximum=FACTORS['industry'][1], score_maximum=sum(f[1] for f in FACTORS.values()))


def eligible_orders(companies, history, support, seller, now):
    """Workspace.orders has already checked completion and trusted record links."""
    seen = set()
    for cid, orders in history.items():
        if cid not in companies or support[cid][0] or seller is None:
            continue
        industry = companies[cid]['industry'].strip()
        for o in orders:
            if (o['id'] in seen or o['seller_company_id'] != seller or o['currency'] != 'INR'
                    or datetime.fromisoformat(o['observed_at']) > now or datetime.fromisoformat(o['order_date']) > now):
                continue
            seen.add(o['id'])
            yield industry, cid, o


def benchmarks(companies, history, support, seller, now, include_purchases=True):
    totals, buyers, purchases = Counter(), defaultdict(dict), defaultdict(list)
    for name, cid, order in eligible_orders(companies, history, support, seller, now):
        amount, date = order['total_paise'], order['order_date']
        totals[name] += amount
        customer = companies[cid]['name']
        company = buyers[name].setdefault(cid, dict(customer_id=cid, customer=customer,
            first=date, latest=date, orders=0, total=0))
        company['first'] = min(company['first'], date)
        company['latest'] = max(company['latest'], date)
        company['orders'] += 1
        company['total'] += amount
        if include_purchases:
            purchases[name].append(dict(customer_id=cid, customer=customer, date=date, paise=str(amount)))

    top = sorted(totals, key=lambda i: (-totals[i], i.casefold(), i))[:len(RANK_POINTS)]
    result = []
    for rank, name in enumerate(top, 1):
        customers = sorted(buyers[name].values(), key=lambda c: (-c['total'], c['customer_id']))
        count = len(customers)
        eligible = count >= MIN_CUSTOMERS
        points = RANK_POINTS[rank-1] if eligible else 0
        reason = f"{name} ranks #{rank} by completed sales with {count} distinct customer{'s' if count != 1 else ''}. "
        reason += (f"It qualifies for {points} lead points." if eligible else
                   f"At least {MIN_CUSTOMERS} customers are required to contribute lead points.")
        for customer in customers:
            customer['sales_paise'] = str(customer.pop('total'))
        row = dict(industry=name, rank=rank, sales_paise=str(totals[name]), customers=count,
                   orders=sum(c['orders'] for c in customers), customer_summaries=customers,
                   eligible=eligible, reason=reason, points=points, rank_points=RANK_POINTS[rank-1])
        if include_purchases:
            row['purchases'] = purchases[name]
        result.append(row)
    return result


def industry_impact(total, contribution):
    """Remove only this evaluation's actual award. Zero has no priority band."""
    without = total - contribution
    priority = classify(without)
    return dict(points=contribution, without_score=without, without_priority=priority,
                changed=priority != classify(total))


def catalogue_matches(workspace):
    """Batch equivalent of the active requirement and rejected-edge checks in TerritoryData."""
    result = defaultdict(list)
    for row in workspace.rows("""SELECT DISTINCT r.signal_id,p.id,p.name FROM project_requirements r
            JOIN requirement_product_matches m ON m.requirement_id=r.id
            JOIN company_offerings f ON f.product_id=m.product_id AND f.company_id=:seller
            JOIN products p ON p.id=m.product_id
            LEFT JOIN graph_edges g ON g.evidence_id=m.evidence_id AND g.confidence_status='rejected'
              AND ((g.source_entity_id=r.id AND g.target_entity_id=p.id)
                OR (g.source_entity_id=r.signal_id AND g.target_entity_id=r.id))
            WHERE g.id IS NULL AND julianday(r.valid_from)<=julianday(:now)
              AND julianday(m.created_at)<=julianday(:now) AND julianday(f.last_verified)<=julianday(:now)
              AND (r.valid_to IS NULL OR julianday(r.valid_to)>julianday(:now))
            ORDER BY r.signal_id,p.name,p.id""", now=workspace.as_of, seller=workspace.seller_id):
        result[row['signal_id']].append(row['name'])
    return result


def activity(events, now):
    """Collapse repeated tracking of the same action on one product within a minute."""
    direct, browsing, seen = [], [], {}
    for event in sorted(events, key=lambda e: datetime.fromisoformat(e['event_time']), reverse=True):
        kind, product = event['event_type'], event['product']
        when = datetime.fromisoformat(event['event_time'])
        age = now - when
        if kind not in LABELS or not timedelta(0) <= age <= WINDOW:
            continue
        key = kind, event['product_id']
        if key in seen and seen[key] - when < timedelta(minutes=1):
            continue
        seen[key] = when
        record = dict(text=LABELS[kind] + (f' · {product}' if product else ''), product=product,
                      source=event['source'], date=event['event_time'], kind=kind)
        if kind in INTENT:
            points = INTENT[kind][int(age > SHORT)]
            if points:
                direct.append(dict(**record, points=points))
        elif product:
            browsing.append(record)
    direct.sort(key=lambda r: -r['points'])
    return direct, browsing


def public_signals(signals, matches, now):
    live, excluded = [], set()
    for s in signals:
        if datetime.fromisoformat(s['last_seen']) > now:
            continue
        if not s['current'] or s['status'] != 'active':
            excluded.add(s['status'])
            continue
        if s['source_status'] != 'available':
            excluded.add('source ' + s['source_status'])
            continue
        kind = s['type']
        if kind not in PROJECTS | OTHER_SIGNALS:
            continue
        products = matches.get(s['id'], []) if kind in PROJECTS else []
        points = (MATCHED_PROJECT if products else UNMATCHED_PROJECT) if kind in PROJECTS else BUSINESS_UPDATE
        title = s['title'] if s['title'].casefold().startswith(kind.casefold()) else f"{kind} · {s['title']}"
        live.append(dict(text=title, source=s['source'], date=s['last_seen'],
                         kind=kind, points=points, products=products))
    live.sort(key=lambda r: (-r['points'], -datetime.fromisoformat(r['date']).timestamp(), r['text']))
    return live, sorted(excluded)


def score(company, events, signals, matches, support, ranks, now):
    direct, browsing = activity(events, now)
    live, excluded = public_signals(signals, matches, now)
    best = direct[0] if direct else None
    reason = 'No qualifying request in 90 days or cart addition in 30 days.'
    if best:
        recent_request = now - datetime.fromisoformat(best['date']) <= SHORT
        reason = best['text'] + (' within 30 days.' if recent_request else ' over 30 and up to 90 days ago.')
    intent = factor('intent', best['points'] if best else 0, reason, direct)
    reason = 'No eligible public business signal.'
    if live:
        reason = live[0]['text']
        if live[0]['kind'] in PROJECTS:
            reason += ' · catalogue requirement matched.' if live[0]['products'] else ' · no confirmed catalogue match.'
    if excluded:
        reason = reason.rstrip('.') + '. Excluded records (' + ', '.join(excluded) + ').'
    public = factor('signals', live[0]['points'] if live else 0, reason, live)
    count = len(browsing)
    engagement = factor('engagement', next((p for n, p in ENGAGEMENT if count >= n), 0),
                        f'{count} distinct product interaction{"s" if count != 1 else ""} in 90 days.' if count
                        else 'No recorded product views or downloads in 90 days.', browsing)
    issue, observations = support
    rank = ranks.get((company['industry'] or '').strip())
    if issue:
        reason = issue
    elif rank:
        reason = f"{rank['industry']} ranks #{rank['rank']} by sales with {rank['customers']} distinct customers."
        if not rank['points']:
            reason += f' At least {MIN_CUSTOMERS} are needed.'
    elif not any(r['points'] for r in ranks.values()):
        reason = INSUFFICIENT
    else:
        reason = 'This industry is outside the top five by sales.'
    industry = factor('industry', rank['points'] if rank and not issue else 0, reason, observations)
    components = [intent, public, engagement, industry]
    total = sum(c['points'] for c in components)
    recent = max(direct + browsing + live, key=lambda x: datetime.fromisoformat(x['date']), default=None)
    offers = {}
    for event in direct + browsing:
        if event['product']:
            offers.setdefault(event['product'], dict(name=event['product'], basis='Observed', evidence=event))
    for signal in live:
        for product in signal['products']:
            # Do not repeat the full product list inside each suggestion.
            evidence = {k: signal[k] for k in ('source', 'date', 'text')}
            offers.setdefault(product, dict(name=product, basis='Inferred', evidence=evidence))
    action = {'quote_request': 'Respond to the quotation request. Check quantity and delivery timing.',
              'enquiry': 'Reply to the enquiry and confirm the required specifications.',
              'add_to_cart': 'Check whether they need help completing their selection.'}
    if best:
        next_step = action[best['kind']]
    elif live and live[0]['kind'] in PROJECTS:
        next_step = 'Confirm the project scope, deadline and technical fit.'
    elif browsing:
        next_step = 'Ask which product specifications they need.'
    elif live:
        next_step = 'Check whether the public update creates a purchasing need.'
    else:
        next_step = 'Monitor for activity before suggesting a product.'
    missing = [c['reason'] for c in components if c['missing']]
    if 0 < count < 3:
        missing.append('Limited product activity. Ask whether the items meet a current need.')
    if excluded and live:
        missing.append('Confirm excluded public records (' + ', '.join(excluded) + ') before relying on them.')
    if not offers:
        missing.append('No specific product is supported. Ask what they need.')
    return dict(score=total, priority=classify(total), method=METHOD, evaluated_at=now.isoformat(),
                industry_impact=industry_impact(total, industry['points']),
                components=components, signal_count=len(live), engagement_count=count, event_count=len(direct) + count,
                asked=bool(best and best['kind'] != 'add_to_cart' and now - datetime.fromisoformat(best['date']) <= SHORT),
                last_activity=recent, offers=list(offers.values()), interest=next(iter(offers), None),
                missing=missing, next_step=next_step, industry_issue=issue)


def ranking(row):
    latest = row['last_activity']
    return (-row['score'], -row['components'][0]['points'],
            -datetime.fromisoformat(latest['date']).timestamp() if latest else float('inf'),
            -row['signal_count'], -row['engagement_count'], row['id'])


def evaluate(workspace, companies, history, events, signals, include_purchases=False):
    ordered = {r['company_id'] for r in workspace.rows("""SELECT DISTINCT l.company_id FROM orders o
        JOIN record_links l ON l.record_id=o.record_id
        WHERE julianday(o.order_date)<=julianday(:now) AND julianday(o.observed_at)<=julianday(:now)
        AND (:seller IS NULL OR o.seller_company_id=:seller OR o.seller_company_id IS NULL)""",
        now=workspace.as_of, seller=workspace.seller_id)}
    support = industries(workspace, companies)
    top = benchmarks(companies, history, support, workspace.seller_id, workspace.now, include_purchases)
    ranks = {r['industry']: r for r in top}
    matches = catalogue_matches(workspace)
    nearby = Counter(companies[i]['city'] for i in history if i in companies and companies[i]['city'])
    rows = []
    for cid, company in companies.items():
        if cid in ordered or cid == workspace.seller_id:
            continue
        result = score(company, events.get(cid, []), signals.get(cid, []), matches, support[cid], ranks, workspace.now)
        if not result['score']:
            continue
        reasons = [dict(kind='Asked you' if c['key'] == 'intent' and result['asked'] else c['name'], text=c['reason'])
                   for c in sorted(result['components'], key=lambda c: -c['points']) if c['points']]
        last = result['last_activity']
        rows.append({**company, **result, 'fit': LEGACY[result['priority']], 'reasons': reasons,
                     'nearby_customers': nearby[company['city']], 'last_seen_days': workspace.days_since(last['date']) if last else 9999})
    rows.sort(key=ranking)
    return dict(items=rows, benchmarks=top, industry_rules=industry_rules(), bands=BANDS, method=METHOD, supplier_id=workspace.seller_id,
                factors=[dict(name=n, maximum=m, rule=r) for n, m, r in FACTORS.values()])

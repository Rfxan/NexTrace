"""Explain the shared next-need calculation for one customer and one supplier. No scoring happens here."""
from datetime import datetime, timezone

from nextrace.analytics import MINIMUM_SCORE, MOST_SUGGESTIONS, POLICY_VERSION, WEIGHTS, rank_products

from ..schemas import product_ranking as p

SHOWN, REFS = 3, 5  # SHOWN: the shortlist whose changes are reported
ORDER = ('project', 'browsing', 'history', 'external', 'peers')
LABELS = {'history': 'Their past orders', 'browsing': 'Their browsing', 'peers': 'Similar customers',
          'external': 'Public signals', 'project': 'Project match'}
ACTIONS = {'view': 'Viewed it', 'search': 'Searched for it', 'download': 'Downloaded its details', 'add_to_cart': 'Added it to the cart',
           'enquiry': 'Sent an enquiry', 'quote_request': 'Asked for a quote'}
STOCK = {'in_stock': (True, 'Listed as in stock'), 'backorder': (False, 'On backorder'), 'discontinued': (False, 'Discontinued')}
SORT = 'score, highest first, rounded to two decimals'
TIE_BREAK = 'lower product ID first'
SORTS = [p.SortOption(id='score', label='Best fit', tie_break=TIE_BREAK),
         p.SortOption(id='intent', label='Buying interest', tie_break='then the latest visit or enquiry, then best fit'),
         p.SortOption(id='spend', label='Past spending with you', tie_break='then best fit')]
ASKED = {'quote_request': 'asked for a quote', 'enquiry': 'sent an enquiry', 'add_to_cart': 'added it to the cart'}
# Worked out earlier, when records were imported or reviewed, and read as they are.
STORED_INPUTS = ['which records belong to the customer, and its identity confidence', 'which website visits belong to the customer',
                 'which products match a project or tender', 'source reliability, and the confidence and relevance of public signals']


def availability(status):
    known, label = STOCK.get(status, (None, f"Stock status: {status.replace('_', ' ')}"))
    return p.Availability(status=status, available=known, label=label)


class Ranked:
    def __init__(self, workspace, company_id):
        self.w, self.company_id = workspace, company_id
        self.result = rank_products(workspace.s, company_id, workspace.as_of, workspace.seller_id)
        self.own_scope = 'this_supplier' if workspace.seller_id else 'every_supplier'
        self.top = self.result['chosen'][:MOST_SUGGESTIONS]
        ids = [item['product'].id for item in self.top]
        self.elsewhere = self.per_product('''SELECT i.product_id, COUNT(DISTINCT CASE WHEN o.seller_company_id IS NOT NULL THEN o.id END) other,
            COUNT(DISTINCT CASE WHEN o.seller_company_id IS NULL THEN o.id END) unknown FROM order_items i JOIN orders o ON o.id=i.order_id
            JOIN record_links l ON l.record_id=o.record_id AND l.confidence_status IN ('verified','probable')
            WHERE l.company_id=:id AND :seller IS NOT NULL AND (o.seller_company_id IS NULL OR o.seller_company_id!=:seller) AND o.status IN ('paid','fulfilled')
            AND julianday(o.order_date)<=julianday(:now) AND julianday(o.observed_at)<=julianday(:now) GROUP BY i.product_id''', ids)
        self.spent = self.per_product('''SELECT i.product_id,SUM(i.subtotal_paise) paise FROM order_items i JOIN orders o ON o.id=i.order_id
            JOIN record_links l ON l.record_id=o.record_id AND l.confidence_status IN ('verified','probable')
            WHERE l.company_id=:id AND (:seller IS NULL OR o.seller_company_id=:seller) AND o.status IN ('paid','fulfilled')
            AND julianday(o.order_date)<=julianday(:now) AND julianday(o.observed_at)<=julianday(:now) GROUP BY i.product_id''', ids)
        self.saved = self.per_product('''SELECT product_id,score,status,as_of,generated_at FROM opportunities
            WHERE company_id=:id AND julianday(as_of)<=julianday(:now)''', ids)
        entities = {x['order_id'] for item in self.top for x in item['own'] or item['related']} | {x['id'] for item in self.top for x in item['browsing']} \
            | {x.id for item in self.top for x in item['signals']}
        self.proof = {}
        for start in range(0, len(entities), 500):
            part = sorted(entities)[start:start + 500]
            names = ','.join(f':e{n}' for n in range(len(part)))
            self.proof |= {r['entity_id']: r['id'] for r in workspace.rows(f'''SELECT entity_id,MAX(id) id FROM evidence WHERE entity_id IN ({names})
                AND julianday(first_seen)<=julianday(:now) GROUP BY entity_id''', now=workspace.as_of, **{f'e{n}': v for n, v in enumerate(part)})}

    def per_product(self, sql, ids):
        return {r['product_id']: r for r in self.w.rows(sql, id=self.company_id, now=self.w.as_of, seller=self.w.seller_id) if r['product_id'] in ids}

    def ref(self, kind, record_id, evidence_id, detail, date, source_id):
        source = self.result['sources'][source_id]
        return p.EvidenceRef(kind=kind, record_id=record_id, evidence_id=evidence_id, detail=detail, date=date, source=source.name, source_status=source.status)

    def evidence(self, key, item):
        """This customer's own records behind one factor, newest first."""
        if key == 'history':
            found = {x['order_id']: self.ref('order', x['order_id'], self.proof.get(x['order_id']), 'Completed order', x['order_date'], x['source_id'])
                     for x in item['own'] or item['related']}.values()
        elif key == 'browsing':
            found = [self.ref('website_action', x['id'], self.proof.get(x['id']), ACTIONS[x['event_type']], x['event_time'], x['source_id']) for x in item['browsing']]
        elif key == 'external':
            found = [self.ref('public_signal', x.id, self.proof.get(x.id), x.title, x.published_at, x.source_id) for x in item['signals']]
        elif key == 'project':
            dates = {r['id']: r['published_at'] for r in self.w.rows('SELECT id,published_at FROM business_signals')} if item['projects'] else {}
            found = {x['signal_id']: self.ref('project', x['signal_id'], x['evidence_id'], x['signal_title'], dates[x['signal_id']], x['source_id'])
                     for x in reversed(item['projects'])}.values()
        else:
            found = []  # another customer's order is never referenced, only counted
        return sorted(found, key=lambda r: (r.date, r.record_id), reverse=True)

    def basis(self, key, item):
        buyers = len({x['company_id'] for x in item['peer_orders']})
        return {'history': 'Bought this product before' if item['own'] else 'Bought other products of this type, which counts for 30%',
                'browsing': 'The strongest recent website action counts', 'external': 'Current public signals for this product type',
                'project': 'The best matching current project or tender counts',
                'peers': f"{buyers} of {item['peers_considered']} similar customers bought it"}[key]

    def missing(self, key, item):
        seller = 'you' if self.w.seller_id else 'any supplier'
        return {'history': f'No completed order from {seller} for this product or its type.', 'browsing': 'No website visit or enquiry about this product.',
                'external': 'No current public signal for this product type.', 'project': 'No current project or tender matches this product.',
                'peers': 'No similar customer has bought it.' if item['peers_considered'] else 'There are no similar customers to compare with.'}[key]

    def advice(self, item, customer, waiting, browsing, signals):
        """When to call and what to do next. Worked out apart from the score, which never uses it."""
        w, own, product_id = self.w, item['own'], item['product'].id
        recent = [e for e in waiting if e['product_id'] == product_id and w.days_since(e['event_time']) <= 30]
        asked = next((e for kind in ASKED for e in recent if e['event_type'] == kind), None)
        seen = next((e for e in browsing if e['product_id'] == product_id), None)
        if asked:
            urgency = ('Immediate', f"{ASKED[asked['event_type']].capitalize()} {w.ago(asked['event_time'])}")
        elif own and customer['status'] == 'Reorder due':
            urgency = ('Due now', f"Past their usual {customer['usual_gap_days']}-day gap between orders")
        elif seen and w.days_since(seen['event_time']) <= 30:
            urgency = ('Recent activity', f"Last website action {w.ago(seen['event_time'])}")
        elif any(s['current'] and w.days_since(s['last_seen']) <= 30 for s in signals):
            urgency = ('Recent signal', 'Current public update seen in the last 30 days')
        else:
            urgency = ('Low urgency', 'No recent reason to call about it')
        if asked:
            action = 'Reply with a price and delivery time.'
        elif own and customer['status'] == 'Reorder due':
            action = 'Check stock and offer a repeat order at their usual quantity.'
        else:
            action = 'Ask about the next order at your next check-in.' if own else 'Confirm it suits them before quoting. They have not bought it from you yet.' if w.seller_id else 'Confirm it suits them before quoting.'
        return dict(purchase_type='repeat' if own else 'new', past_spend_paise=str(self.spent.get(product_id, {}).get('paise') or 0),
                    intent_date=(asked or seen or {}).get('event_time'), urgency=p.Urgency(label=urgency[0], detail=urgency[1]), next_action=action)

    def product(self, rank, item, *context):
        product, parts, confidence = item['product'], item['components'], self.result['company'].identity_confidence
        factors, names = [], set()
        for key in ORDER:
            refs = self.evidence(key, item) if parts[key] else []
            own_sales = key in ('history', 'peers')
            sources = sorted({r.source for r in refs} | ({self.result['sources'][x['source_id']].name for x in item['peer_orders']} if key == 'peers' else set()))
            names |= set(sources)
            factors.append(p.RankingFactor(key=key, label=LABELS[key], scope=self.own_scope if own_sales else 'whole_account', weight=WEIGHTS[key], value=parts[key],
                max_points=100 * WEIGHTS[key], earned_points=100 * WEIGHTS[key] * parts[key], basis=self.basis(key, item) if parts[key] else None,
                halved_by_conflict=bool(item['conflicts']) and key in ('external', 'project') and bool(parts[key]),
                latest_date=refs[0].date if refs else None, sources=sources, evidence=refs[:REFS], evidence_total=len(refs)))
        because = [LABELS[k] for k in LABELS if parts[k]]
        last = max((x['order_date'] for x in item['own']), default=None)
        saved, elsewhere = self.saved.get(product.id), self.elsewhere.get(product.id, {'other': 0, 'unknown': 0})
        return p.RankedProduct(product=product.name, category=product.category, price_paise=str(product.unit_price_paise), because=because,
            parts={k: round(parts[k], 3) for k in LABELS}, sources=sorted(names), strength='Strong' if len(because) >= 3 else 'Fair' if len(because) == 2 else 'Weak',
            **self.advice(item, *context), product_id=product.id, rank=rank, score=item['score'], points_before_confidence=100 * sum(WEIGHTS[k] * v for k, v in parts.items()),
            identity_confidence=confidence, factors=factors, missing=[p.MissingEvidence(factor=k, reason=self.missing(k, item)) for k in ORDER if not parts[k]],
            availability=availability(product.stock_status),
            purchases=p.SupplierPurchases(orders=len({x['order_id'] for x in item['own']}), last_order=last, days_since=self.w.days_since(last) if last else None),
            account_context=p.AccountContext(other_supplier_orders=elsewhere['other'], unknown_supplier_orders=elsewhere['unknown']),
            ahead_of=None, stored=p.StoredSnapshot(**{k: v for k, v in saved.items() if k != 'product_id'}) if saved else None)

    def empty_reason(self):
        weak, outside = len(self.result['weak']), len(self.result['outside'])
        if self.result['chosen']:
            return None
        if weak:
            return f"{weak} of your products {'has' if weak == 1 else 'have'} some evidence, but too little to suggest."
        if outside:
            return f"The evidence is only about {outside} product{'' if outside == 1 else 's'} outside your catalogue."
        return 'No orders, website visits, projects or public signals point to one of your products yet.'

    @staticmethod
    def comparison(a, b):
        """What puts one product ahead of the next, in final points."""
        return p.Comparison(first=a.product, second=b.product, difference=round(a.score - b.score, 2), tied=a.score == b.score,
            factors=[p.FactorDifference(key=x.key, label=x.label, difference=a.identity_confidence * (x.earned_points - y.earned_points)) for x, y in zip(a.factors, b.factors)])

    def answer(self, sort, *context):
        w = self.w
        products = [self.product(n, item, *context) for n, item in enumerate(self.top, 1)]
        for a, b in zip(products, products[1:]):
            a.ahead_of = self.comparison(a, b)
        comparison = products[0].ahead_of if products else None
        interest = lambda x: next(f.earned_points for f in x.factors if f.key == 'browsing')
        # Another order of the same list. Each product keeps its rank and score.
        if sort == 'intent':
            products.sort(key=lambda x: (-interest(x), -datetime.fromisoformat(x.intent_date).timestamp() if x.intent_date else 0, x.rank))
        elif sort == 'spend':
            products.sort(key=lambda x: (-int(x.past_spend_paise), x.rank))
        return [x.model_dump() for x in products], p.Ranking(active_sort=sort, sorts=SORTS, comparison=comparison,
           
            calculated_at=datetime.now(timezone.utc).isoformat(timespec='seconds'), input_cutoff=w.as_of, policy_version=POLICY_VERSION,
            weights={k: WEIGHTS[k] for k in ORDER}, minimum_score=MINIMUM_SCORE, supplier_id=w.seller_id, supplier=w.seller['name'] if w.seller else None,
            sales_scope=self.own_scope, sort=SORT, tie_break=TIE_BREAK, eligible_products=len(self.result['chosen']),
            excluded=p.Excluded(not_in_catalogue=len(self.result['outside']), too_little_evidence=len(self.result['weak'])),
            empty_reason=self.empty_reason(), uses_stored=STORED_INPUTS).model_dump()

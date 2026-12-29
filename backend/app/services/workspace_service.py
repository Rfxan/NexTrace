"""Plain-language sales workspace over the shared customer graph.

Every figure is computed from stored records at the reference time. Orders,
prospects and pitches are scoped to one supplier: the business using NexTrace.
"""
import json
import re
from collections import Counter, defaultdict
from datetime import datetime, time, timedelta
from difflib import SequenceMatcher
from statistics import median

from sqlalchemy import text

from app.services import questions, lead_priority
from app.services.product_ranking import Ranked, availability
from nextrace import models as m
from nextrace.facts import company_facts
from nextrace.freshness import INDIA, india_day, signal_state
from nextrace.industries import guess_industry
from nextrace.matching import GENERIC_DOMAINS, clean_phone, gstin_relation, name_key
from nextrace.pincodes import check_pin, city_in, place_for, place_of_city
from nextrace.scripts import sounds_like, to_latin

COMPLETED = "('paid','fulfilled')"
TRUSTED = "('verified','probable')"
INTENT = {'quote_request': 'asked for a quote', 'enquiry': 'sent an enquiry', 'add_to_cart': 'added items to cart'}
STAGES = ('Planning', 'Looking', 'Comparing', 'Ready to buy')
SIGNAL_WORDS = {'tender': 'Tender', 'project': 'Project', 'hiring': 'Hiring', 'import_export': 'Import/export',
                'news': 'News', 'website_update': 'Website update'}


def in_words(day):
    """2026-12-29 as 29 Dec 2026."""
    return f'{datetime.fromisoformat(day):%d %b %Y}'.lstrip('0')


class Workspace:
    def __init__(self, session, reference):
        self.s = session
        self.now = reference
        self.as_of = reference.isoformat()
        # The business named at setup; in the sample data, the supplier with the most orders.
        seller = self.rows("""SELECT c.id,c.legal_name name FROM companies c JOIN company_roles r ON r.company_id=c.id
            JOIN evidence e ON e.id=r.evidence_id JOIN sources s ON s.id=e.source_id WHERE s.reference='nextrace:setup' LIMIT 1""") or self.rows(f'''SELECT
            o.seller_company_id id, c.legal_name name FROM orders o JOIN companies c ON c.id=o.seller_company_id WHERE o.status IN {COMPLETED}
            AND julianday(o.order_date)<=julianday(:now) AND julianday(o.observed_at)<=julianday(:now)
            GROUP BY o.seller_company_id ORDER BY COUNT(*) DESC, o.seller_company_id LIMIT 1''', now=self.as_of)
        self.seller = seller[0] if seller else None
        self.seller_id = self.seller['id'] if self.seller else None

    def rows(self, sql, **params):
        return [dict(r) for r in self.s.execute(text(sql), params).mappings()]

    def days_since(self, value):
        return max(0, (india_day(self.as_of) - india_day(value)).days)

    def info(self):
        kinds = {r['v'] for r in self.rows('SELECT DISTINCT verification_status v FROM companies')}
        return {'as_of': self.as_of, 'supplier': self.seller['name'] if self.seller else None,
                'sample_data': kinds == {'synthetic'}}

    def companies(self):
        result = {}
        for r in self.rows("SELECT id,legal_name name,industry,company_size,identity_confidence confidence FROM companies WHERE status!='removed'"):
            if r['id'] != self.seller_id:
                guess = None if r['industry'] else guess_industry(r['name'])
                result[r['id']] = {**r, 'industry': guess[0] if guess else r['industry'], 'industry_guessed': bool(guess), 'city': None, 'state': None, 'pin_code': None}
        for r in self.rows('SELECT company_id,city,state,pin_code FROM locations ORDER BY is_primary DESC,id'):
            company = result.get(r['company_id'])
            if company and company['city'] is None:
                company.update(city=r['city'], state=r['state'], pin_code=r['pin_code'])
        return result

    def orders(self, company_id=None):
        """Completed sales by this supplier; every completed order when no supplier is recorded."""
        grouped = defaultdict(list)
        for r in self.rows(f'''SELECT l.company_id,o.id,o.order_date,o.total_paise,o.observed_at,o.currency,o.seller_company_id FROM orders o
                JOIN record_links l ON l.record_id=o.record_id AND l.confidence_status IN {TRUSTED}
                WHERE o.status IN {COMPLETED} AND o.order_date<=:now AND julianday(o.observed_at)<=julianday(:now) AND (:seller IS NULL OR o.seller_company_id=:seller)
                AND (:company IS NULL OR l.company_id=:company) ORDER BY o.order_date''',
                now=self.as_of, seller=self.seller_id, company=company_id):
            grouped[r['company_id']].append(r)
        return grouped

    def intent(self, company_id=None, days=90):
        since = (self.now - timedelta(days=days)).isoformat()
        grouped = defaultdict(list)
        for r in self.rows('''SELECT w.company_id,e.event_type,e.event_time,e.product_id,p.name product,p.category,w.confidence sure,w.resolution_reason how,x.name source
                FROM activity_events e JOIN sessions w ON w.id=e.session_id JOIN sources x ON x.id=w.source_id LEFT JOIN products p ON p.id=e.product_id
                WHERE w.company_id IS NOT NULL AND julianday(e.event_time)<=julianday(:now) AND julianday(e.event_time)>=julianday(:since)
                AND (:company IS NULL OR w.company_id=:company) AND (:seller IS NULL OR e.product_id IS NULL OR EXISTS
                (SELECT 1 FROM company_offerings f WHERE f.company_id=:seller AND f.product_id=e.product_id AND julianday(f.last_verified)<=julianday(:now))) ORDER BY e.event_time DESC,e.id''',
                now=self.as_of, since=since, company=company_id, seller=self.seller_id):
            grouped[r['company_id']].append(r)
        return grouped

    def signals(self, company_id=None):
        grouped = defaultdict(list)
        query = self.s.query(m.BusinessSignal, m.Source).join(m.Source, m.Source.id == m.BusinessSignal.source_id)
        if company_id is not None:
            query = query.filter(m.BusinessSignal.company_id == company_id)
        for signal, source in query:
            state = signal_state(signal, source, self.as_of)
            if signal.company_id is None or state['effective_status'] == 'not_yet_observed':
                continue
            grouped[signal.company_id].append({
                'id': signal.id, 'type': SIGNAL_WORDS.get(signal.signal_type, signal.signal_type), 'title': signal.title,
                'category': None if signal.category == 'Not stated' else signal.category, 'published_at': signal.published_at, 'last_seen': signal.last_seen,
                'status': state['effective_status'], 'current': state['eligible'],
                'source': source.name, 'source_status': source.status, 'confidence': signal.confidence})
        for items in grouped.values():
            items.sort(key=lambda item: item['published_at'], reverse=True)
        return grouped

    @staticmethod
    def rhythm(orders):
        """Median days between distinct order days; needs three orders to describe a habit."""
        dates = sorted({india_day(o['order_date']) for o in orders})
        if len(dates) < 3:
            return None
        return round(median((b - a).days for a, b in zip(dates, dates[1:])))

    def customer(self, company, orders):
        value = sum(o['total_paise'] for o in orders)
        last = orders[-1]['order_date'] if orders else None
        return {**company, 'order_count': len(orders), 'value_paise': str(value), 'last_order': last,
                'days_since_order': self.days_since(last) if last else None, 'usual_gap_days': self.rhythm(orders)}

    @staticmethod
    def status(row):
        if not row['order_count']:
            return 'No orders'
        gap = row['usual_gap_days']
        if row['days_since_order'] > max(180, 3 * (gap or 0)):
            return 'Gone quiet'
        if gap and row['days_since_order'] > 1.25 * gap:
            return 'Reorder due'
        return 'Active'

    def lately(self, events):
        since = self.now - lead_priority.SHORT
        return {i: [e for e in items if datetime.fromisoformat(e['event_time']) >= since] for i, items in events.items()}

    def today(self, saved=None, customer_calls=None):
        companies, orders, events, signals = self.companies(), self.orders(), self.intent(), self.signals()
        intent = self.lately(events)
        statuses = Counter()
        for company_id in set(orders) | set(intent) | set(signals):
            if company_id in companies:
                row = self.customer(companies[company_id], orders.get(company_id, []))
                if row['order_count']:
                    statuses[self.status(row)] += 1
        actions = self.reasons_now(companies, orders, intent, signals)
        seen, chosen, per_kind = set(), [], Counter()
        # Keep scheduled calls ahead of suggestions, including ones outside the ranked shortlist.
        today = india_day(self.as_of).isoformat()
        for cid, entry in sorted((saved or {}).items(), key=lambda pair: (pair[1]['follow_up'] or '', pair[0])):
            due = entry['follow_up']
            if not due or due > today or cid not in companies or entry['stage'] in ('won', 'lost'):
                continue
            seen.add(cid)
            company = companies[cid]
            chosen.append({'company_id': cid, 'company': company['name'], 'city': company['city'],
                           'is_customer': bool(orders.get(cid)), 'kind': 'Due today' if due == today else 'Overdue',
                           'reason': 'Follow-up scheduled for ' + in_words(due) + (f" · {entry['owner']}" if entry['owner'] else ''),
                           'next_step': entry['note'] or 'Call to agree on the next step.'})
        for cid, due in (customer_calls or {}).items():
            if due > today or cid not in companies or not orders.get(cid) or cid in seen:
                continue
            seen.add(cid)
            company = companies[cid]
            chosen.append({'company_id': cid, 'company': company['name'], 'city': company['city'],
                           'is_customer': True, 'kind': 'Due today' if due == today else 'Overdue',
                           'reason': 'Customer follow-up scheduled for ' + in_words(due),
                           'next_step': 'Check what they need next and agree on a delivery date.'})
        chosen.sort(key=lambda item: item['kind'] != 'Overdue')
        for action in actions:  # one action per company, and a mix of reasons
            kind = action['kind'] if not action['kind'].startswith('New') else 'New'
            if action['company_id'] not in seen and per_kind[kind] < 3:
                seen.add(action['company_id'])
                per_kind[kind] += 1
                chosen.append({k: v for k, v in action.items() if k not in ('urgency', 'weight')})
        recent, earlier = self.window(orders, 90, 0), self.window(orders, 180, 90)
        prospects = self.prospects(companies, orders, events, signals)
        fits = Counter(p['fit'] for p in prospects)
        priorities = Counter(p['priority'] for p in prospects)
        completed = [o for rows in orders.values() for o in rows]
        return {**self.info(), 'actions': chosen, 'months': self.months(completed),
                'sales_periods': self.sales_periods(completed),
                'statuses': {name: statuses[name] for name in ('Active', 'Reorder due', 'Gone quiet')},
                'lead_priority': {name: priorities[name] for name in lead_priority.BANDS},
                'lead_fit': {name: fits[name] for name in ('Strong', 'Good', 'Early')}, 'metrics': {
            'sales_90_days_paise': str(recent), 'previous_90_days_paise': str(earlier),
            'customers': sum(statuses.values()), 'reorder_due': statuses['Reorder due'],
            'gone_quiet': statuses['Gone quiet'], 'leads': len(prospects),
            'high_priority_leads': priorities['High Priority'], 'strong_leads': priorities['High Priority']}}

    def unanswered(self, intent, company_id=None):
        """Leaves out requests for a product the company has since bought from this supplier: that call is done."""
        bought = {(r['company_id'], r['product_id']): r['last'] for r in self.rows(f'''SELECT l.company_id,i.product_id,MAX(o.order_date) last FROM order_items i
            JOIN orders o ON o.id=i.order_id JOIN record_links l ON l.record_id=o.record_id AND l.confidence_status IN {TRUSTED}
            WHERE o.status IN {COMPLETED} AND o.order_date<=:now AND julianday(o.observed_at)<=julianday(:now) AND (:seller IS NULL OR o.seller_company_id=:seller)
            AND (:company IS NULL OR l.company_id=:company) GROUP BY 1,2''', now=self.as_of, seller=self.seller_id, company=company_id)}

        def answered(owner, event):
            last = bought.get((owner, event['product_id'])) if event['event_type'] in INTENT else None
            if last is None:
                return False
            order, asked = datetime.fromisoformat(last).astimezone(INDIA), datetime.fromisoformat(event['event_time']).astimezone(INDIA)
            # An order file gives a day without a time, stored as midnight, so it answers a request made that same day.
            return order >= asked or order.date() == asked.date() and order.time() == time.min
        return {owner: [e for e in events if not answered(owner, e)] for owner, events in intent.items()}

    @staticmethod
    def request(events):
        """The one direct request to act on: a quote before an enquiry, then the newest."""
        return next((e for kind in ('quote_request', 'enquiry') for e in events if e['event_type'] == kind), None)

    def reasons_now(self, companies, orders, intent, signals):
        """Every reason to contact a company now, most urgent first."""
        intent = self.unanswered(intent)
        found = [a for i in set(orders) | set(intent) | set(signals) if i in companies
                 for a in self.actions_for(self.customer(companies[i], orders.get(i, [])), intent.get(i, []), signals.get(i, []))]
        return sorted(found, key=lambda a: (-a['urgency'], -a['weight'], a['company_id']))

    def stage(self, events, signals):
        """How close a company is to buying, from what it did lately. Unknown when nothing recent says so."""
        recent = [e for e in events if self.days_since(e['event_time']) <= 30]
        about = lambda e: f" {e['product']}" if e['product'] else ' a product'
        ready = next((e for e in recent if e['event_type'] in ('quote_request', 'add_to_cart')), None)
        asked = next((e for e in recent if e['event_type'] in ('enquiry', 'download')), None)
        counts = Counter(e['category'] for e in recent if e['category'])
        repeated = next((e for e in recent if counts[e['category']] >= 3), None) if counts else None
        if ready:
            step, seen, why = 4, ready, f"{'Asked for a quote for' if ready['event_type'] == 'quote_request' else 'Put in the cart'}{about(ready)}"
        elif asked:
            step, seen, why = 3, asked, f"{'Sent an enquiry about' if asked['event_type'] == 'enquiry' else 'Downloaded details of'}{about(asked)}"
        elif repeated:
            step, seen, why = 3, repeated, f"Looked at {repeated['category'].lower()} {counts[repeated['category']]} times in 30 days"
        elif recent:
            step, seen, why = 2, recent[0], f"Looked at{about(recent[0])}"
        else:
            plan = next((x for x in signals if x['current'] and x['type'] in ('Tender', 'Project', 'Hiring', 'Import/export')), None)
            if plan is None:
                return {'name': None, 'step': 0, 'why': 'No website visits in 30 days and no current public news', 'seen': None, 'source': None, 'confidence': None, 'how': None}
            return {'name': STAGES[0], 'step': 1, 'why': plan['title'], 'seen': plan['last_seen'], 'source': plan['source'], 'confidence': plan['confidence'],
                    'how': 'Public record. It shows a plan, not a wish to buy from you'}
        return {'name': STAGES[step - 1], 'step': step, 'why': why, 'seen': seen['event_time'], 'source': seen['source'], 'confidence': seen['sure'], 'how': seen['how']}

    def actions_for(self, row, events, signals):
        """Reasons to contact this company now, each with one next step."""
        actions = []
        if self.status(row) == 'Reorder due':
            actions.append(self.action(row, 'Reorder due', 2,
                f"Usually orders every {'day' if row['usual_gap_days'] == 1 else str(row['usual_gap_days']) + ' days'}. Last order was {row['days_since_order']} days ago.",
                'Call to check stock and offer a repeat order.', int(row['value_paise'])))
        best = self.request(events)
        if best:
            item = f" for {best['product']}" if best['product'] else ''
            actions.append(self.action(row, 'Buying now', 3 if best['event_type'] == 'quote_request' else 2.5,
                f"{INTENT[best['event_type']].capitalize()}{item} {self.ago(best['event_time'])}.",
                'Reply with price and delivery time.', int(row['value_paise'])))
        found = next((x for x in signals if x['current'] and x['type'] in ('Tender', 'Project')), None)
        if found:
            actions.append(self.action(row, f"New {found['type'].lower()}", 1,
                f"{found['title']}. Seen {self.ago(found['last_seen'])} in {found['source']}.",
                f"Ask what {(found['category'] or 'equipment').lower()} they need.", int(row['value_paise'])))
        return actions

    def sales_periods(self, orders):
        """Calendar periods in India. The final period only includes sales through the workspace date."""
        today = india_day(self.as_of)
        monday = today - timedelta(days=today.weekday())
        starts = {
            'Daily': [today - timedelta(days=i) for i in reversed(range(7))],
            'Weekly': [monday - timedelta(weeks=i) for i in reversed(range(12))],
            'Yearly': [today.replace(year=today.year - i, month=1, day=1) for i in reversed(range(5))],
        }
        totals = {name: {start: [0, 0] for start in dates} for name, dates in starts.items()}
        for order in orders:
            day = india_day(order['order_date'])
            if day > today:
                continue
            for name, start in (('Daily', day), ('Weekly', day - timedelta(days=day.weekday())),
                                ('Yearly', day.replace(month=1, day=1))):
                bucket = totals[name].get(start)
                if bucket is not None:
                    bucket[0] += order['total_paise']
                    bucket[1] += 1
        return {name: [{'start': start.isoformat(), 'value_paise': str(value), 'orders': count}
                       for start, (value, count) in series.items()] for name, series in totals.items()}

    def months(self, orders):
        """Sales in each of the last twelve calendar months, empty months included."""
        year, month = india_day(self.as_of).year, india_day(self.as_of).month
        keys = [f'{(year * 12 + month - 1 - back) // 12}-{(year * 12 + month - 1 - back) % 12 + 1:02d}' for back in range(11, -1, -1)]
        totals = {key: [0, 0] for key in keys}
        for order in orders:
            if (total := totals.get(f"{india_day(order['order_date']):%Y-%m}")) is not None:
                total[0] += order['total_paise']
                total[1] += 1
        return [{'month': key, 'value_paise': str(value), 'orders': count} for key, (value, count) in totals.items()]

    def window(self, orders, start, end):
        low, high = (self.now - timedelta(days=start)).isoformat(), (self.now - timedelta(days=end)).isoformat()
        return sum(o['total_paise'] for rows in orders.values() for o in rows if low < o['order_date'] <= high)

    def ago(self, value):
        days = self.days_since(value)
        return 'today' if days == 0 else 'yesterday' if days == 1 else f'{days} days ago'

    @staticmethod
    def action(row, kind, urgency, reason, next_step, weight):
        return {'company_id': row['id'], 'company': row['name'], 'city': row['city'], 'kind': kind, 'reason': reason,
                'next_step': next_step, 'urgency': urgency, 'weight': weight, 'is_customer': bool(row['order_count'])}

    def prospects(self, companies, orders, intent, signals):
        return lead_priority.evaluate(self, companies, orders, intent, signals)['items']

    def leads(self, saved, include_purchases=True):
        result = lead_priority.evaluate(self, self.companies(), self.orders(), self.intent(), self.signals(), include_purchases)
        for row in result['items']:
            row['pipeline'] = saved.get(row['id'], {'stage': 'new', 'owner': '', 'note': '', 'follow_up': None, 'updated_at': None})
        return {**self.info(), **result}

    def industry_orders(self, industry, company_id, offset, limit):
        """Recheck eligibility at the report cutoff. Fetch line items only for this page."""
        companies = self.companies()
        support = lead_priority.industries(self, companies)
        history = self.orders()
        ranks = lead_priority.benchmarks(companies, history, support, self.seller_id, self.now, False)
        benchmark = next((b for b in ranks if b['industry'] == industry), None)
        if not benchmark:
            return None
        summary = next((c for c in benchmark['customer_summaries'] if c['customer_id'] == company_id), None)
        if not summary:
            return None
        eligible = lead_priority.eligible_orders(companies, {company_id: history[company_id]}, support, self.seller_id, self.now)
        orders = sorted((o for _, _, o in eligible), key=lambda o: (o['order_date'], o['id']), reverse=True)
        ids = [o['id'] for o in orders[offset:offset+limit]]
        # One header value per order, regardless of line count. Expose only the business reference.
        records = {}
        for row in self.rows("""SELECT o.id, o.order_number reference, o.order_date date, o.status,
                CAST(o.total_paise AS TEXT) paise, s.name source, p.name product, i.quantity
                FROM orders o JOIN sources s ON s.id=o.source_id
                LEFT JOIN order_items i ON i.order_id=o.id LEFT JOIN products p ON p.id=i.product_id
                WHERE o.id IN (SELECT value FROM json_each(:ids))
                ORDER BY o.order_date DESC,o.id DESC,i.line_number""", ids=json.dumps(ids)):
            oid, product, quantity = row.pop('id'), row.pop('product'), row.pop('quantity')
            record = records.setdefault(oid, {**row, 'products': []})
            if product:
                record['products'].append(dict(name=product, quantity=quantity))
        return dict(as_of=self.as_of, industry=industry, customer=summary, items=list(records.values()),
                    industry_sales_paise=benchmark['sales_paise'], industry_orders=benchmark['orders'])

    def customers(self, query='', status=''):
        companies, orders = self.companies(), self.orders()
        if query:
            allowed = set(self.find(query, companies))
        rows = []
        for company_id, history in orders.items():
            if company_id in companies and (not query or company_id in allowed):
                row = self.customer(companies[company_id], history)
                row['status'] = self.status(row)
                rows.append(row)
        bought = defaultdict(list)
        for item in self.rows(f'''SELECT DISTINCT l.company_id,p.name FROM orders o
                JOIN record_links l ON l.record_id=o.record_id AND l.confidence_status IN {TRUSTED}
                JOIN order_items i ON i.order_id=o.id JOIN products p ON p.id=i.product_id
                WHERE o.status IN {COMPLETED} AND o.order_date<=:now AND (:seller IS NULL OR o.seller_company_id=:seller)
                ORDER BY p.name''', now=self.as_of, seller=self.seller_id):
            bought[item['company_id']].append(item['name'])
        for row in rows:
            row['purchased'] = bought[row['id']]
        counts = Counter(r['status'] for r in rows)
        rows = [r for r in rows if not status or r['status'] == status]
        rows.sort(key=lambda r: (-int(r['value_paise']), r['id']))
        return {**self.info(), 'items': rows, 'counts': counts}

    def find(self, query, companies, spoken=False):
        """Company ids for a name, GSTIN, PAN, email, website or phone, best match first."""
        query = query.strip()
        low, code = query.lower(), query.upper().replace(' ', '')
        records = self.rows(f"""SELECT l.company_id id,r.raw_name name,r.gstin,r.raw_email email,r.domain,r.phone FROM company_records r
            JOIN record_links l ON l.record_id=r.id AND l.confidence_status IN {TRUSTED}""")
        records += [{'id': i, 'name': c['name'], 'gstin': None, 'email': None, 'domain': None, 'phone': None} for i, c in companies.items()]
        records += [{**r, 'name': to_latin(r['name'])} for r in records if r['name'] and not r['name'].isascii()]  # a name kept in Hindi
        digits = clean_phone(query) if re.fullmatch(r'[+\d][\d\s\-()]{7,}', query) else None
        site = re.sub(r'^(https?://)?(www\.)?', '', low).split('/')[0]
        site = site.rpartition('@')[2]
        scores = {}
        key = name_key(query)
        for r in records:
            score = 0
            if digits:
                score = 100 if r['phone'] == digits else 0
            elif '@' in low and (r['email'] or '').lower() == low:
                score = 100
            elif '.' in site and ' ' not in low and r['domain'] == site and site not in GENERIC_DOMAINS:
                score = 95
            elif len(code) >= 10 and r['gstin'] and (r['gstin'].startswith(code) or r['gstin'][2:12] == code):
                score = 100
            elif key and r['name'] and not digits:
                other = name_key(r['name'])
                if other == key:
                    score = 90
                elif len(key) >= 2 and other.startswith(key):
                    score = 80
                elif len(key) >= 3 and key in other:
                    score = 70
                elif len(key) >= 5:
                    near = max(SequenceMatcher(None, key, other).ratio(), SequenceMatcher(None, key, other[:len(key)]).ratio())
                    score = 60 * near if near >= .82 else 0
                if not score and spoken:
                    alike = sounds_like(query, ' '.join(r['name'].split()[:len(query.split())]))
                    score = 60 * alike if alike >= .8 else 0
            if score > scores.get(r['id'], 0):
                scores[r['id']] = score
        if max(scores.values(), default=0) >= 70:  # a clear match hides the vague ones
            scores = {i: score for i, score in scores.items() if score >= 60}
        return [i for i, _ in sorted(scores.items(), key=lambda x: (-x[1], x[0])) if i in companies]

    def waiting(self, query):
        """Records under this name, phone or email that no company has been given yet."""
        key, phone, low = name_key(query), clean_phone(query), query.lower()
        rows = self.rows('SELECT r.raw_name name,r.raw_email email,r.phone FROM company_records r WHERE NOT EXISTS (SELECT 1 FROM record_links l WHERE l.record_id=r.id)')
        return sum(bool((key and name_key(r['name'] or '') == key) or (phone and r['phone'] == phone) or (r['email'] or '').lower() == low) for r in rows)

    def search(self, query):
        """One box for a company, a PIN code or a plain question such as 'customers in Pune'."""
        typed, query = query.strip(), to_latin(query.strip())
        empty = {'kind': 'company', 'pin_code': None, 'companies': [], 'suggestions': [], 'question': None, 'area': None, 'waiting': 0}
        if re.fullmatch(r'[1-9]\d{2} ?\d{3}', query):
            query = query.replace(' ', '')
            pins = sorted({r['pin_code'] for r in self.rows('SELECT DISTINCT pin_code FROM locations WHERE pin_code IS NOT NULL')})
            if query in pins:
                return {**empty, 'kind': 'pin', 'pin_code': query}
            # A single mistyped digit still leads somewhere useful, but is never silently corrected.
            close = [p for p in pins if len(p) == 6 and sum(a != b for a, b in zip(p, query)) == 1]
            return {**empty, 'kind': 'pin_unknown', 'pin_code': query, 'suggestions': close, 'area': self.area(query, pins)}
        if re.fullmatch(r'[1-9]\d{1,4}', query) and self.rows('SELECT 1 FROM locations WHERE pin_code LIKE :start LIMIT 1', start=query + '%'):
            return {**empty, 'kind': 'pin', 'pin_code': query}  # the first digits of a PIN are an area
        companies = self.companies()
        ids = self.find(query, companies, spoken=typed != query)
        words = self.words(companies)
        if not ids:  # a company named inside a question, such as "what should I pitch to Lakshmi Automation"
            ids, city = questions.mentioned(query, words)
            if not ids and len(query.split()) > 2:
                ids, city = questions.mentioned(query, words, loose=True)
            ids = [i for i in ids if i in companies]
            ids = [i for i in ids if companies[i]['city'] == city] or ids
            if ids:
                return {**empty, 'companies': [companies[i] for i in ids][:8]}
        asked = questions.understand(query, words)
        # "Tata Motors" is a company nobody has recorded, not a question about motors.
        one_guess = asked and asked['corrected'] and len(query.split()) == 1  # "Indora" may be a company, so only offer Indore
        if asked and not one_guess and (asked['certain'] or asked['asks']) and (not ids or (len(query.split()) >= 3 and asked['certain'])):
            return {**empty, 'kind': 'question', 'question': asked['title']}
        return {**empty, 'companies': [companies[i] for i in ids][:8], 'question': asked['title'] if asked and asked['certain'] else None,
                'waiting': self.waiting(query)}

    def area(self, pin, pins):
        """Where an unrecorded PIN is, and the closest recorded area. Nearby PINs share their first digits."""
        found = place_for(pin)
        counts = Counter(r['pin_code'] for r in self.rows('SELECT DISTINCT company_id,pin_code FROM locations WHERE pin_code IS NOT NULL'))
        near = next(((size, total) for size in (3, 2) if (total := sum(n for p, n in counts.items() if p[:size] == pin[:size]))), None)
        return {'place': ', '.join(dict.fromkeys(x for x in (found['city'], found['state']) if x)) if found else None,
                'near': {'pin': pin[:near[0]], 'companies': near[1]} if near else None}

    def words(self, companies):
        """The places, trades, products and names on record, for reading a question."""
        column = lambda sql: {r['v'] for r in self.rows(sql) if r['v']}
        cities = column('SELECT DISTINCT city v FROM locations')
        names = self.rows(f'SELECT l.company_id id,r.raw_name name FROM company_records r JOIN record_links l ON l.record_id=r.id AND l.confidence_status IN {TRUSTED}')
        return questions.Words(cities, column('SELECT DISTINCT district v FROM locations') - cities, column('SELECT DISTINCT state v FROM locations'),
                               {c['industry'] for c in companies.values() if c['industry']}, column('SELECT DISTINCT category v FROM products'),
                               sorted(column('SELECT DISTINCT name v FROM products')), sorted(column('SELECT DISTINCT address_line v FROM locations')),
                               [(i, c['name']) for i, c in companies.items()] + [(r['id'], r['name']) for r in names if r['name']])

    def ask(self, query):
        """Answer a plain question with a ranked list, and say how it was understood."""
        companies = self.companies()
        asked = questions.understand(to_latin(query.strip()), self.words(companies))
        if asked is None:
            return {**self.info(), 'title': None, 'ignored': [], 'corrected': [], 'missing': None, 'order': None, 'items': []}
        said = {k: asked[k] for k in ('title', 'ignored', 'corrected', 'missing')}
        f = asked['filters']
        said['order'] = 'most urgent first' if f.get('plan') else 'highest lead score first' if f['kind'] == 'leads' else 'highest value first'
        if asked['missing'] and 'cities' not in f:
            return {**self.info(), **said, 'items': []}
        rows = self.matching(f, companies)
        if 'opposite' in f:  # "not hiring": everyone else who fits the rest of the question
            hits = {r['id'] for r in rows}
            rest = {k: v for k, v in f.items() if k not in f['opposite'] and k not in ('opposite', 'limit') and not (k == 'since_days' and 'activity' in f['opposite'])}
            rows = [r for r in self.matching(rest, companies) if r['id'] not in hits]
        return {**self.info(), **said, 'items': rows[:f.get('limit', len(rows))]}

    def matching(self, f, companies):
        """Companies that fit every filter, in the order the answer gives them."""
        found = {}
        for city in f.get('cities', ['']):
            found |= {r['id']: r for r in self.visits(f.get('pin', ''), city, f.get('district', ''), f.get('industry', ''), '', f.get('stage', ''))['items'] if r['id'] not in found}
        rows = sorted(found.values(), key=lambda r: (-int(r['value_paise']), r['days_since_order'] if r['days_since_order'] is not None else 10 ** 6, r['id']))
        if f.get('plan') is True:
            todo = {a['company_id']: a['reason'] for a in self.today()['actions']}
            return [{**found[i], 'context': why} for i, why in todo.items() if i in found]
        value = lambda r: int(r['value_paise'])
        region = questions.REGIONS[f['region']].split('|') if 'region' in f else None
        rows = [r for r in rows if r['state'] == f.get('state', r['state']) and (region is None or r['state'] in region) and r['status'] in f.get('status', (r['status'],)) and (f['kind'] == 'any' or (f['kind'] == 'customers') == bool(r['order_count']))
                and value(r) >= f.get('at_least', 0) and ('at_most' not in f or r['order_count'] and value(r) <= f['at_most'])
                and ('quiet_days' not in f or r['order_count'] and r['days_since_order'] >= f['quiet_days'])]
        if 'area' in f:
            here = {r['id'] for r in self.rows('SELECT company_id id FROM locations WHERE LOWER(address_line) LIKE :area', area=f"%{f['area'].lower()}%")}
            rows = [r for r in rows if r['id'] in here]
        rows = self.narrow(rows, f)
        if f['kind'] == 'leads':
            why = {p['id']: p for p in self.prospects(companies, self.orders(), self.intent(), self.signals()) if p['priority'] == f.get('fit', p['priority'])}
            rows = [{**r, 'context': r['context'] if 'signal' in f or 'activity' in f else why[r['id']]['reasons'][0]['text']} for r in rows if r['id'] in why]
            positions = {cid: i for i, cid in enumerate(why)}
            rows.sort(key=lambda r: positions[r['id']])
        if f.get('plan'):  # "who should I call in Pune": everyone there, those with a reason today first
            todo = {a['company_id']: a['reason'] for a in reversed(self.reasons_now(companies, self.orders(), self.intent(days=30), self.signals()))}
            rank = {i: n for n, i in enumerate(reversed(todo))}
            rows = sorted([{**r, 'context': todo.get(r['id'], r['context'])} for r in rows], key=lambda r: rank.get(r['id'], len(rank)))
        return rows

    def narrow(self, rows, f):
        """Keep companies whose orders, website visits or public news fit the question, and say which one did."""
        since, goods = f.get('since_days'), 'category' in f or 'product' in f
        wanted = set(questions.stems(f['product'])) if 'product' in f else None
        fits = lambda x: (x.get('category') == f['category'] if 'category' in f else wanted <= set(questions.stems(x['product'] or '')) if wanted else True)
        fresh = lambda when: since is None or self.days_since(when) <= since
        if 'signal' in f:
            found = {i: x for i, news in self.signals().items() for x in reversed(news) if x['type'] == f['signal'] and x['current'] and fresh(x['last_seen'])}
            rows = [{**r, 'context': f"{found[r['id']]['title']} ({found[r['id']]['source']})"} for r in rows if r['id'] in found]
        if 'first' in f:
            started = {i: o[0]['order_date'] for i, o in self.orders().items() if o}
            return [{**r, 'context': f"First order {self.ago(started[r['id']])}"} for r in rows if r['id'] in started and fresh(started[r['id']])]
        if 'without' in f:
            what, value = f['without']
            theirs = {r['id'] for r in self.visits(category=value)['items']} if what == 'category' else {r['id'] for r in rows if value in (r['industry'], r['city'], r['state'])}
            rows = [r for r in rows if r['id'] not in theirs]
        if not goods and since is None and 'activity' not in f or 'signal' in f and not goods and 'activity' not in f:
            return rows
        seen = {i: e for i, events in self.intent().items() for e in reversed(events) if fits(e) and fresh(e['event_time']) and f.get('activity', 'any') in ('any', e['event_type'])}
        if 'activity' in f:
            did = {'view': 'Looked at', 'search': 'Searched for', 'download': 'Downloaded details of', 'enquiry': 'Sent an enquiry about', 'quote_request': 'Asked for a quote for', 'add_to_cart': 'Put in the cart'}
            return [{**r, 'context': f"{did.get(seen[r['id']]['event_type'], 'Looked at')} {seen[r['id']]['product'] or 'the website'} {self.ago(seen[r['id']]['event_time'])}"} for r in rows if r['id'] in seen]
        bought = {}
        for x in self.rows(f'''SELECT l.company_id id,p.name product,p.category,o.order_date FROM order_items i JOIN orders o ON o.id=i.order_id
                JOIN record_links l ON l.record_id=o.record_id AND l.confidence_status IN {TRUSTED} JOIN products p ON p.id=i.product_id
                WHERE o.status IN {COMPLETED} AND o.order_date<=:now AND (:seller IS NULL OR o.seller_company_id=:seller) ORDER BY o.order_date''', now=self.as_of, seller=self.seller_id):
            if fits(x) and fresh(x['order_date']):
                bought[x['id']] = f"Bought {x['product']} {self.ago(x['order_date'])}"
        return [{**r, 'context': bought.get(r['id'], r['context'])} for r in rows if r['id'] in bought or goods and since is None and 'bought' not in f and r['id'] in seen]

    def visits(self, pin='', city='', district='', industry='', category='', stage=''):
        companies, orders = self.companies(), self.orders()
        intent, signals = self.intent(), self.signals()
        places = defaultdict(list)
        locations = self.rows('SELECT company_id,city,district,state,pin_code,address_line FROM locations')
        pins = {r['pin_code'] for r in locations if r['pin_code']}
        for r in locations:
            places[r['company_id']].append(r)
            # A mistyped PIN must not hide a company from its real area, so the address is searched too.
            doubt = check_pin(r['pin_code'], r['address_line'], None, pins)
            if doubt and (real := place_of_city(city_in(r['address_line']))):
                for likely in doubt['suggestions'] or [None]:
                    places[r['company_id']].append({**real, 'pin_code': likely, 'doubt': f"PIN on record is {r['pin_code']}, but the address says {real['city']}. Check it before you go"})
        bought = defaultdict(set)
        for r in self.rows(f'''SELECT DISTINCT l.company_id,p.category FROM order_items i JOIN orders o ON o.id=i.order_id
                JOIN record_links l ON l.record_id=o.record_id AND l.confidence_status IN {TRUSTED}
                JOIN products p ON p.id=i.product_id WHERE o.status IN {COMPLETED} AND o.order_date<=:now
                AND (:seller IS NULL OR o.seller_company_id=:seller)''', now=self.as_of, seller=self.seller_id):
            bought[r['company_id']].add(r['category'])
        same = lambda a, b: (a or '').casefold() == b.casefold()
        nowhere = None if pin or city or district else dict.fromkeys(('city', 'state', 'pin_code', 'district'))  # no address is no reason to hide a customer
        rows = []
        for company_id, company in companies.items():
            match = next((p for p in places[company_id] if (not pin or (p['pin_code'] or '').startswith(pin))
                          and (not city or same(p['city'], city)) and (not district or same(p['district'], district))), nowhere)
            interest = bought[company_id] | {e['category'] for e in intent.get(company_id, []) if e['category']}
            if not match or (industry and not same(company['industry'], industry)) or (category and category not in interest):
                continue
            row = self.customer({**company, 'city': match['city'], 'state': match['state'], 'pin_code': match['pin_code'],
                                 'district': match['district']}, orders.get(company_id, []))
            row['status'] = self.status(row)
            row['categories'] = sorted(interest)
            row['cities'] = sorted({p['city'] for p in places[company_id] if p['city']})
            events, live = intent.get(company_id, []), [x for x in signals.get(company_id, []) if x['current']]
            row['context'] = (f"{INTENT[events[0]['event_type']].capitalize()} {self.ago(events[0]['event_time'])}"
                              if events and events[0]['event_type'] in INTENT else
                              f"{live[0]['type']}: {live[0]['title']}" if live else
                              f"Browsed {self.ago(events[0]['event_time'])}" if events else 'No website visits or news')
            buying = self.stage(events, live)
            row['stage'] = buying['name']
            if stage and row['stage'] != stage:
                continue
            if match.get('doubt'):
                row['context'] = row['doubt'] = match['doubt']
            elif buying['step'] >= 2:
                row['context'] = f"{buying['why']} {self.ago(buying['seen'])}"
            rows.append(row)
        rows.sort(key=lambda r: (-int(r['value_paise']), r['days_since_order'] if r['days_since_order'] is not None else 10 ** 6, r['id']))
        everywhere = [p for items in places.values() for p in items]
        options = lambda name: sorted({p[name] for p in everywhere if p[name]})
        return {**self.info(), 'items': rows, 'options': {
            'stages': list(reversed(STAGES)), 'cities': options('city'), 'districts': options('district'), 'pins': options('pin_code'),
            'industries': sorted({c['industry'] for c in companies.values() if c['industry']}),
            'categories': sorted({r['category'] for r in self.rows('SELECT DISTINCT category FROM products') if r['category']})}}

    def segments(self, **filters):
        """Companies in a territory or segment, each with its lead score and today's reason to contact it."""
        result = self.visits(**filters)
        companies, orders, events, signals = self.companies(), self.orders(), self.intent(), self.signals()
        scores = {p['id']: p['score'] for p in self.prospects(companies, orders, events, signals)}
        actions = {}
        for rank, a in enumerate(self.reasons_now(companies, orders, self.lately(events), signals)):
            actions.setdefault(a['company_id'], {'rank': rank, 'kind': a['kind'], 'reason': a['reason'], 'next_step': a['next_step']})
        for row in result['items']:
            row['lead_score'], row['action'] = scores.get(row['id']), actions.get(row['id'])
        return result

    def brief(self, company_id, sell_sort='score'):
        company = self.companies().get(company_id)
        if company is None:
            return None
        history = self.orders(company_id).get(company_id, [])
        row = self.customer(company, history)
        row['status'] = self.status(row)
        scope = dict(id=company_id, now=self.as_of, seller=self.seller_id)
        products = self.rows(f'''SELECT p.id product_id,p.name,p.category,SUM(i.quantity) quantity,COUNT(DISTINCT o.id) orders,MAX(o.order_date) last_order,
            SUM(i.subtotal_paise) value_paise,SUM(SUM(i.subtotal_paise)) OVER () all_paise
            FROM order_items i JOIN orders o ON o.id=i.order_id JOIN record_links l ON l.record_id=o.record_id AND l.confidence_status IN {TRUSTED}
            JOIN products p ON p.id=i.product_id WHERE l.company_id=:id AND o.status IN {COMPLETED} AND o.order_date<=:now
            AND julianday(o.observed_at)<=julianday(:now) AND (:seller IS NULL OR o.seller_company_id=:seller) GROUP BY p.id ORDER BY SUM(i.subtotal_paise) DESC,orders DESC,p.id''', **scope)
        all_products = str(products[0]['all_paise']) if products else '0'
        products = [{**{k: v for k, v in p.items() if k != 'all_paise'}, 'value_paise': str(p['value_paise'])} for p in products]
        browsing, signals = self.intent(company_id).get(company_id, []), self.signals(company_id).get(company_id, [])
        records = self.records(company_id)
        unsure = self.rows('''SELECT DISTINCT r.id,r.raw_name name,s.name source,x.score confidence FROM identity_matches x
            JOIN record_links l ON l.record_id IN (x.record_a,x.record_b)
            JOIN company_records r ON r.id=CASE WHEN l.record_id=x.record_a THEN x.record_b ELSE x.record_a END
            JOIN sources s ON s.id=r.source_id WHERE l.company_id=:id AND x.status='needs_review'
            AND NOT EXISTS (SELECT 1 FROM record_links k WHERE k.record_id=r.id) ORDER BY x.score DESC''', id=company_id)
        possible = list({r['id']: r for r in reversed(unsure)}.values())[::-1][:5]
        contacts = self.rows('SELECT full_name name,designation role,work_email email,phone FROM contacts WHERE company_id=:id ORDER BY id LIMIT 3', id=company_id)
        facts = company_facts(self.s, company_id, self.as_of)
        warnings = self.warnings(company_id, records, facts, possible)
        waiting = self.unanswered({company_id: browsing}, company_id)[company_id]
        pitches, ranking = Ranked(self, company_id).answer(sell_sort, row, waiting, browsing, signals)
        return {**self.info(), 'company': row, 'contacts': contacts, 'products': products[:4], 'products_total_paise': all_products, 'pitches': pitches, 'ranking': ranking,
                'months': self.months(history),
                'signals': signals[:4], 'facts': facts, 'warnings': warnings,
                'pitch': self.pitch(row, products, sorted(pitches, key=lambda p: p['rank']), signals, [e for e in waiting if self.days_since(e['event_time']) <= 30], facts, warnings),
                'stage': self.stage(browsing, signals),
                'browsing': [{k: e[k] for k in ('event_type', 'event_time', 'product', 'sure', 'how', 'source')} for e in browsing if e['product']][:4],
                'browsing_total': len(browsing), 'records': records, 'possible_records': possible}

    def records(self, company_id):
        """Every source record joined to a company, why it was joined, and what it brought with it."""
        rows = self.rows(f"""SELECT r.id,r.raw_name name,r.gstin,r.raw_email email,r.raw_phone phone,r.raw_address address,r.pin_code,s.name source,s.status source_status,
            l.confidence,l.confidence_status status,l.explanation reason,r.observed_at,
            (SELECT COUNT(*) FROM orders o WHERE o.record_id=r.id AND o.status IN {COMPLETED} AND o.order_date<=:now AND (:seller IS NULL OR o.seller_company_id=:seller)) orders,
            (SELECT CAST(COALESCE(SUM(o.total_paise),0) AS TEXT) FROM orders o WHERE o.record_id=r.id AND o.status IN {COMPLETED} AND o.order_date<=:now
                AND (:seller IS NULL OR o.seller_company_id=:seller)) value_paise
            FROM company_records r JOIN record_links l ON l.record_id=r.id JOIN sources s ON s.id=r.source_id
            WHERE l.company_id=:id ORDER BY l.confidence DESC,r.id""", id=company_id, now=self.as_of, seller=self.seller_id)
        return rows

    def warnings(self, company_id, records, facts, possible):
        """What a salesperson should double-check before relying on this page."""
        found = []
        review = self.review(company_id)
        for item in review['items'] + review['kept_apart']:
            if item['kind'] == 'wrong_join' and item['current']['company_id'] == company_id:
                found.append({'kind': 'join', 'text': f"The {item['record']['source']} record may belong to another business. {item['question']}", 'record_id': item['record']['id']})
            elif item['kind'] == 'related':
                other = next(c['company'] for c in item['candidates'] if c['company_id'] != company_id) if any(c['company_id'] != company_id for c in item['candidates']) else item['current']['company']
                found.append({'kind': 'related', 'text': f"Shares contact details with {other}, but is kept as a separate company.", 'record_id': item['record']['id']})
        pins = [r['pin_code'] for r in self.rows('SELECT DISTINCT pin_code FROM company_records WHERE pin_code IS NOT NULL UNION SELECT DISTINCT pin_code FROM locations WHERE pin_code IS NOT NULL')]
        for r in records:
            wrong = check_pin(r['pin_code'], r['address'], r['gstin'], pins)
            if wrong:
                close = wrong['suggestions']
                found.append({'kind': 'pin', 'text': wrong['reason'] + '.' + (f" Did they mean {' or '.join(close[:2])}?" if close else ''), 'record_id': r['id']})
        for fact in facts:
            if fact['state'] == 'disputed':
                says = ', '.join(f"{v['sources'][0]['name']} says {v['value']}" for v in fact['values'][:3])
                found.append({'kind': 'fact', 'text': f"{fact['label']}: {says}.", 'record_id': None})
        lost = sorted({r['source'] for r in records if r['source_status'] != 'available'})
        if lost:
            found.append({'kind': 'source', 'text': f"{' and '.join(lost)} cannot be reached, so its details may be out of date.", 'record_id': None})
        if possible:
            found.append({'kind': 'waiting', 'text': f"{len(possible)} more record{'s' if len(possible) > 1 else ''} may belong here. Not counted until someone decides.", 'record_id': possible[0]['id']})
        order = ['join', 'pin', 'fact', 'waiting', 'source', 'related']
        return sorted(found, key=lambda w: order.index(w['kind']))

    def pitch(self, row, products, pitches, signals, events, facts, warnings):
        """The visit in four lines: why now, what to offer, what to ask, what to be careful about."""
        actions = sorted(self.actions_for(row, events, signals), key=lambda a: -a['urgency'])
        if actions:
            why = actions[0]['reason']
        elif row['order_count']:
            why = f"Last ordered {self.ago(row['last_order'])}. {'No order for a long time, so find out why.' if self.status(row) == 'Gone quiet' else 'No urgent reason today.'}"
        else:
            why = 'Has never ordered from you.'
        wanted = self.request([e for e in events if e['product']])
        sold = {r['product_id'] for r in self.rows('SELECT product_id FROM company_offerings WHERE company_id=:seller AND julianday(last_verified)<=julianday(:now)',
                                                   seller=self.seller_id, now=self.as_of)} if self.seller_id else {p['product_id'] for p in products}
        usual = [p for p in products if p['product_id'] in sold]
        repeat = max(usual, key=lambda p: (p['orders'], p['quantity'], -p['product_id'])) if usual and self.status(row) == 'Reorder due' else None
        top, note, basis, chosen = pitches[0] if pitches else None, None, None, None
        if wanted:
            basis, chosen = 'request', wanted['product_id']
            offer = f"{wanted['product']}. They asked about it {self.ago(wanted['event_time'])}."
        elif repeat:
            basis, chosen = 'reorder', repeat['product_id']
            offer = f"{repeat['name']} again. Bought in {repeat['orders']} order{'s' if repeat['orders'] > 1 else ''}."
        elif top:
            basis, chosen = 'ranking', top['product_id']
            offer = f"{top['product']}. Based on {' and '.join(b.lower() for b in top['because'][:2])}."
        else:
            offer = None
        if top and chosen != top['product_id']:
            note = f"{'They asked for it' if wanted else 'Their usual order is due'}, so it comes before {top['product']}, which ranks first in What to sell."
        elif basis == 'ranking' and not actions and top['purchases']['orders'] and self.status(row) == 'Active':
            note = f"Last bought {self.ago(top['purchases']['last_order'])}. It suits them, but that is not a reason to call today."
        if chosen:
            stock = availability(self.rows('SELECT stock_status status FROM products WHERE id=:id', id=chosen)[0]['status'])
            if stock.available is not True:
                note = f"{stock.label}. Check before you offer it.{f' {note}' if note else ''}"
        disputed = next((f for f in facts if f['state'] == 'disputed'), None)
        missing = next((f for f in facts if f['state'] in ('unknown', 'guess', 'old', 'weak')), None)
        guess = next((f['values'][0]['value'].lower() for f in facts if f['state'] == 'guess'), None)
        questions = {'company_size': 'How many people work there now?', 'industry': f'Are they in {guess}? Their name suggests it.' if guess else 'What do they make or do?', 'gstin': 'Which GSTIN should invoices use?',
                     'name': 'What is the registered company name?', 'website': 'Which website is current?', 'city': 'Which address should deliveries go to?'}
        live = next((s for s in signals if s['current']), None)
        ask = questions.get((disputed or missing or {}).get('attribute')) or (f"Is the {live['type'].lower()} still going ahead?" if live else 'What are they planning to buy this quarter?')
        return {'why': why, 'offer': offer, 'ask': ask, 'careful': warnings[0]['text'] if warnings else None, 'contact_now': bool(actions),
                'contact_reason': actions[0]['kind'] if actions else None, 'offer_basis': basis, 'offer_product_id': chosen, 'offer_note': note}

    def review(self, company_id=None):
        """Matches a person should decide, with the money waiting on each, and look-alikes that can never be one business."""
        waiting = f"""(SELECT CAST(COALESCE(SUM(o.total_paise),0) AS TEXT) FROM orders o WHERE o.record_id=r.id AND o.status IN {COMPLETED} AND o.order_date<=:now
                       AND (:seller IS NULL OR o.seller_company_id=:seller))"""
        records = {r['id']: r for r in self.rows(f"""SELECT r.id,r.raw_name name,r.gstin,r.raw_email email,r.raw_phone phone,r.raw_address address,r.pin_code,s.name source,
            r.observed_at,l.company_id,l.method,c.legal_name company,{waiting} value_paise FROM company_records r JOIN sources s ON s.id=r.source_id
            LEFT JOIN record_links l ON l.record_id=r.id LEFT JOIN companies c ON c.id=l.company_id""", now=self.as_of, seller=self.seller_id)}
        public = lambda r: {k: r[k] for k in ('id', 'name', 'gstin', 'email', 'phone', 'address', 'pin_code', 'source', 'observed_at', 'value_paise')}
        # A person's answer is about the two companies, so it also covers their other records and later ones.
        answered = {(x['a'], x['b']) for x in self.rows('''SELECT DISTINCT p.company_id a,q.company_id b FROM identity_matches i JOIN record_links p ON p.record_id=i.record_a
            JOIN record_links q ON q.record_id=i.record_b WHERE i.status='rejected' AND i.reviewed_at IS NOT NULL''')}
        groups = {}
        for x in self.rows("SELECT record_a a,record_b b,score,reasons FROM identity_matches WHERE status='needs_review' ORDER BY score DESC,id"):
            a, b = records[x['a']], records[x['b']]
            reasons = x['reasons'] if isinstance(x['reasons'], dict) else json.loads(x['reasons'])
            if a['company_id'] == b['company_id']:
                continue  # already together, or both still waiting
            rule = reasons.get('rule', '')
            if a['company_id'] and b['company_id']:
                wrong = rule == 'A joined record has a different GSTIN'
                # The record that arrived without its own GSTIN is the one in doubt.
                subject, other = (a, b) if (a['gstin'] is None, a['method'] != 'new_account', a['id']) > (b['gstin'] is None, b['method'] != 'new_account', b['id']) else (b, a)
                kind = 'wrong_join' if wrong and subject['method'] != 'new_account' else 'related'
            else:
                subject, other, kind = (b, a, 'unplaced') if a['company_id'] else (a, b, 'unplaced')
            if company_id is not None and company_id not in (subject['company_id'], other['company_id']):
                continue
            if kind == 'related' and answered & {(a['company_id'], b['company_id']), (b['company_id'], a['company_id'])}:
                continue
            key = (kind, subject['id']) if kind != 'related' else ('related', *sorted((subject['company_id'], other['company_id'])))
            item = groups.setdefault(key, {'kind': kind, 'record': public(subject), 'candidates': [],
                                           'current': {'company_id': subject['company_id'], 'company': subject['company']} if subject['company_id'] else None,
                                           'question': {'unplaced': 'Which customer is this?', 'wrong_join': f"Does it belong to {other['name']} with GSTIN {other['gstin']} instead?",
                                                        'related': 'Are these one business or two?'}[kind]})
            if other['company_id'] != (item['current'] or {}).get('company_id') and all(c['company_id'] != other['company_id'] for c in item['candidates']):
                item['candidates'].append({'company_id': other['company_id'], 'company': other['company'], 'record': public(other), 'confidence': x['score'], 'rule': rule,
                                           'same': reasons.get('shared', []) + (['gstin'] if reasons.get('gstin_match') in ('same', 'same_pan') else []),
                                           'name_match': reasons.get('name_match', 'unknown'), 'gstin_conflict': bool(reasons.get('gstin_conflict'))})
        rank = {'wrong_join': 0, 'unplaced': 1, 'related': 2}
        items = sorted(groups.values(), key=lambda i: (rank[i['kind']], -int(i['record']['value_paise']), -i['candidates'][0]['confidence'], i['record']['id']))
        numbers = defaultdict(set)
        for r in records.values():
            if r['company_id'] and r['gstin']:
                numbers[r['company_id']].add(r['gstin'])
        # Two pages whose GSTINs belong to different businesses cannot be joined, so there is nothing to decide.
        differ = lambda i: i['kind'] == 'related' and any(gstin_relation(x, y) == 'conflict' for x in numbers[i['current']['company_id']] for y in numbers[i['candidates'][0]['company_id']])
        apart = sorted((i for i in items if differ(i)), key=lambda i: -len(i['candidates'][0]['same']))
        items = [i for i in items if not differ(i)]
        return {**self.info(), 'items': items, 'kept_apart': apart, 'value_waiting_paise': str(sum(int(i['record']['value_paise']) for i in items if i['kind'] == 'unplaced'))}

    def products(self):
        return self.rows("""SELECT p.id,p.sku,p.name,p.category,CAST(p.unit_price_paise AS TEXT) price_paise FROM products p WHERE :seller IS NULL OR EXISTS
            (SELECT 1 FROM company_offerings f WHERE f.company_id=:seller AND f.product_id=p.id) ORDER BY p.name""", seller=self.seller_id)

    def privacy(self):
        """What personal data is held, why, and for how long."""
        held = self.rows("""SELECT 'People' what,purpose,COUNT(*) total,MIN(retain_until) next_expiry,SUM(retain_until<:now) expired FROM contacts GROUP BY purpose
            UNION ALL SELECT 'Website visits',purpose,COUNT(*),MIN(retain_until),SUM(retain_until<:now) FROM sessions GROUP BY purpose""", now=self.as_of)
        done = self.rows('SELECT completed_at,deleted_contacts,redacted_sessions deleted_visits FROM privacy_requests ORDER BY id DESC LIMIT 5')
        return {'held': held, 'requests': done}

    def data(self):
        counts = defaultdict(dict)
        for label, table in [('companies', 'company_records'), ('orders', 'orders'), ('visits', 'sessions'), ('signals', 'business_signals')]:
            for r in self.rows(f'SELECT source_id,COUNT(*) n FROM {table} GROUP BY source_id'):
                counts[r['source_id']][label] = r['n']
        sources = [{**r, 'records': counts.get(r['id'], {})} for r in self.rows(
            "SELECT id,name,status,reliability,collected_at FROM sources WHERE kind!='internal' OR (reference LIKE 'nextrace:%' AND reference!='nextrace:setup') ORDER BY id")]
        one = lambda sql: self.rows(sql)[0]['n']
        return {**self.info(), 'sources': sources, 'identity': {
            'records': one('SELECT COUNT(*) n FROM company_records'), 'linked': one('SELECT COUNT(*) n FROM record_links'),
            'companies': one('SELECT COUNT(*) n FROM companies'),
            'uncertain': one('SELECT COUNT(*) n FROM company_records r WHERE NOT EXISTS (SELECT 1 FROM record_links l WHERE l.record_id=r.id)')},
            'evidence': one('SELECT COUNT(*) n FROM evidence'), 'people': one('SELECT COUNT(*) n FROM contacts'),
            'to_review': len(self.review()['items']), 'privacy': self.privacy(),
            'imports': self.rows('''SELECT s.name source,r.status,r.processed,r.completed_at FROM ingestion_runs r JOIN sources s ON s.id=r.source_id
                WHERE r.completed_at IS NOT NULL ORDER BY r.id DESC LIMIT 5''')}

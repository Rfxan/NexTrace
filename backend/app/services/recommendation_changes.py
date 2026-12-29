"""Compare What to sell before and after one saved change. The scores come from nextrace.analytics; none are worked out here."""
import logging
from contextlib import contextmanager
from datetime import datetime, timezone

from sqlalchemy.orm import Session

from nextrace import models as m
from nextrace.analytics import MINIMUM_SCORE, POLICY_VERSION, WEIGHTS, ScoringInputs, best_first, refresh_opportunities, score_products
from nextrace.db import among

from ..schemas.recommendation_change import ProductStanding, RecommendationChange
from .product_ranking import ACTIONS, LABELS, ORDER, SHOWN

CHANGE, VERSION = 'recommendation_change', 'workspace_version'  # kept in change_log, so undoing an import takes its changes out too
MOST_COMPARED, MOST_STORED, MOST_PRODUCTS, KEPT = 200, 20, 30, 200
log = logging.getLogger(__name__)


class Side:
    """Every product's place for a customer, on one side of the change."""
    def __init__(self, s, as_of, seller_id):
        self.s, self.data, self.done = s, ScoringInputs(s, as_of, None, seller_id), {}

    def places(self, company_id):
        if company_id not in self.done:
            company, places = self.s.get(m.Company, company_id), {}
            if company is not None and company.status != 'removed':
                found = score_products(self.data, company)
                points = lambda item: {k: 100 * WEIGHTS[k] * v * company.identity_confidence for k, v in item['components'].items()}
                for rank, item in enumerate(sorted(found['chosen'], key=best_first), 1):
                    places[item['product'].id] = {'rank': rank, 'score': item['score'], 'points': points(item), 'why': None}
                for item in found['weak']:
                    places[item['product'].id] = {'rank': None, 'score': item['score'], 'points': points(item), 'why': f'Too little evidence. A score of {MINIMUM_SCORE} is needed'}
                for i in found['outside']:
                    places[i] = {'rank': None, 'score': None, 'points': {}, 'why': 'Not in your catalogue'}
            self.done[company_id] = places
        return self.done[company_id]


NOWHERE = {'rank': None, 'score': None, 'points': {}, 'why': 'No evidence for it'}


def movement(old, new):
    if old is None or new is None:
        return 'unavailable' if old == new else 'new' if old is None else 'removed'
    return 'same' if old == new else 'up' if new < old else 'down'


def same_reason(kind, new):
    """Why the score of a product stayed the same although the saved record names it. Follows the rules in score_products."""
    if new['why'] == 'Not in your catalogue':
        return 'It is not in your catalogue, so it is not scored'
    if kind == 'order':
        return 'A later order of it already counts, and only the latest one does'
    if kind in ('quote_request', 'enquiry', 'website_action'):
        return 'An action at least as strong already counts, and only the strongest one does'
    return 'This record added nothing that counts for it'


def standing(workspace, company_id, product_id):
    """One product's place for a customer now, from the same calculation. None when either is not yours."""
    s, product = workspace.s, workspace.s.get(m.Product, product_id)
    company = s.get(m.Company, company_id)
    if product is None or company_id not in workspace.companies() or product_id not in {p['id'] for p in workspace.products()}:
        return None
    places = Side(s, workspace.as_of, workspace.seller_id).places(company_id)
    place = places.get(product_id, NOWHERE)
    return ProductStanding(product_id=product.id, product=product.name, category=product.category, sku=product.sku, price_paise=str(product.unit_price_paise),
        rank=place['rank'], score=place['score'], reason=place['why'], ranked_products=sum(1 for p in places.values() if p['rank']),
        factors=[{'key': k, 'label': LABELS[k], 'points': place['points'].get(k, 0), 'most': 100 * WEIGHTS[k] * company.identity_confidence} for k in ORDER],
        supplier_id=workspace.seller_id, policy_version=POLICY_VERSION, input_cutoff=workspace.as_of)


def compare(before, after, named, names, kinds=None):
    """Products the record names, then those that moved most, then today's best three for context."""
    at = lambda side, i: side.get(i, NOWHERE)
    moved = {i for i in before.keys() | after.keys() if (at(before, i)['rank'], at(before, i)['score']) != (at(after, i)['rank'], at(after, i)['score'])}
    size = lambda i: abs((at(after, i)['score'] or 0) - (at(before, i)['score'] or 0))
    best = sorted((i for i, x in after.items() if x['rank'] and x['rank'] <= SHOWN), key=lambda i: after[i]['rank'])
    chosen = list(dict.fromkeys([*sorted(named, key=lambda i: (-size(i), i)), *sorted(moved, key=lambda i: (-size(i), i)), *best]))[:MOST_PRODUCTS]
    rows = []
    for i in chosen:
        old, new = at(before, i), at(after, i)
        rows.append({'product_id': i, 'product': names[i], 'movement': movement(old['rank'], new['rank']), 'rank_before': old['rank'], 'rank_after': new['rank'],
                     'score_change': round(new['score'] - old['score'], 2) if old['score'] is not None and new['score'] is not None else None,
                     'same_reason': same_reason((kinds or {}).get(i), new) if i in named and old['score'] == new['score'] else None,
                     'score_before': old['score'], 'score_after': new['score'], 'unranked_reason': new['why'], 'triggered': i in named,
                     'factors': [{'key': k, 'label': LABELS[k], 'before': old['points'].get(k, 0), 'after': new['points'].get(k, 0)} for k in ORDER
                                 if old['points'].get(k, 0) or new['points'].get(k, 0)]})
    return rows, bool(moved)


class Comparison:
    def __init__(self, seller_id, as_of, cause):
        self.seller_id, self.as_of, self.cause = seller_id, as_of, cause
        self.direct, self.changes, self.compared, self.not_compared = [], [], 0, 0

    def touching(self, company_ids):
        self.direct = sorted({i for i in company_ids if i})

    def result(self):
        """For the person who made the change: their own customers first, whether or not anything moved."""
        return None if self.changes is None else {'items': self.changes, 'compared': self.compared, 'not_compared': self.not_compared}


def new_records(s, last, seller_id, company_ids):
    """What this change saved for each customer, newest first, from entity numbers given out since."""
    found = {}
    linked = s.query(m.RecordLink.company_id, m.Order).join(m.Order, m.Order.record_id == m.RecordLink.record_id).filter(
        m.Order.id > last, among(m.RecordLink.company_id, company_ids), m.RecordLink.confidence_status.in_(('verified', 'probable')))
    orders = {}
    for company_id, order in linked:
        if seller_id is None or order.seller_company_id == seller_id:
            orders[order.id] = company_id, order
    items = {}
    for order_id, product_id in s.query(m.OrderItem.order_id, m.OrderItem.product_id).filter(among(m.OrderItem.order_id, orders)):
        items.setdefault(order_id, set()).add(product_id)
    for company_id, order in orders.values():
        found.setdefault(company_id, []).append(('order', f'Order {order.order_number}', order.id, order.order_date, items.get(order.id, set())))
    for company_id, event in s.query(m.WebSession.company_id, m.ActivityEvent).join(m.ActivityEvent, m.ActivityEvent.session_id == m.WebSession.id).filter(
            m.ActivityEvent.id > last, among(m.WebSession.company_id, company_ids)):
        kind = event.event_type if event.event_type in ('quote_request', 'enquiry') else 'website_action'
        label = {'quote_request': 'Quote request', 'enquiry': 'Enquiry'}.get(kind) or f'Website: {ACTIONS[event.event_type].lower()}'
        found.setdefault(company_id, []).append((kind, label, event.id, event.event_time, {event.product_id} - {None}))
    for signal in s.query(m.BusinessSignal).filter(m.BusinessSignal.id > last, among(m.BusinessSignal.company_id, company_ids)):
        found.setdefault(signal.company_id, []).append(('public_signal', signal.title, signal.id, signal.published_at, set()))
    strongest = {'order': 0, 'quote_request': 0, 'enquiry': 1}
    return {i: sorted(rows, key=lambda r: (-strongest.get(r[0], 2), r[3], r[2]), reverse=True) for i, rows in found.items()}


CAUSES = {'identity': 'Records joined or separated', 'answer': 'Your team answered a question', 'source': 'A source was switched on or off',
          'products': 'Your product list changed', 'records': 'Customer details changed'}


def finish(engine, old, last, seen):
    """After the change is saved: score both sides, keep what moved, and refresh stored suggestions of other customers it reached."""
    with Session(engine) as s:
        before, after = Side(old, seen.as_of, seen.seller_id), Side(s, seen.as_of, seen.seller_id)
        known = {c.id: c for c in s.query(m.Company).filter(m.Company.status != 'removed') if c.id != seen.seller_id}
        earlier = {c.id: c for c in old.query(m.Company)}
        same_catalogue = before.data.catalogue == after.data.catalogue
        direct = [i for i in seen.direct if i in known]
        others = []
        if before.data.purchases != after.data.purchases or seen.cause in ('identity', 'answer'):
            # Similar customers share a trade or purchases. The value that makes a customer count as one is a median of everybody.
            trades = {c.industry for i in seen.direct for c in (known.get(i), earlier.get(i)) if c}
            all_of_them = before.data.cutoff != after.data.cutoff
            others = [i for i, c in known.items() if i not in seen.direct and (all_of_them or c.industry is None or c.industry in trades)]
        elif not same_catalogue:
            others = [i for i in known if i not in seen.direct]
        everyone = direct + others
        seen.compared, seen.not_compared = min(len(everyone), MOST_COMPARED), max(0, len(everyone) - MOST_COMPARED)
        everyone = everyone[:MOST_COMPARED]
        records, names = new_records(s, last, seen.seller_id, direct), {p.id: p.name for p in s.query(m.Product)}
        names |= {p.id: p.name for p in old.query(m.Product) if p.id not in names}
        at, rows, reached = datetime.now(timezone.utc).isoformat(timespec='seconds'), [], []
        for i in everyone:
            mine, own = records.get(i, []), i in seen.direct
            named = set().union(*(r[4] for r in mine)) if mine else set()
            products, changed = compare(before.places(i), after.places(i), named, names, {p: r[0] for r in reversed(mine) for p in r[4]})
            if not changed and not own:
                continue
            if not own:
                reached.append(i)
            if mine:
                kind, label, record_id, date, _ = mine[0]
            elif own or not same_catalogue and seen.cause == 'products':
                kind, label, record_id, date = seen.cause, CAUSES[seen.cause], None, None
            else:
                kind, label, record_id, date = 'similar_customers', 'Sales to similar customers changed', None, None
            rows.append({'id': None, 'company_id': i, 'company': known[i].legal_name, 'supplier_id': seen.seller_id, 'saved_at': at, 'input_cutoff': seen.as_of,
                         'policy_version': POLICY_VERSION, 'same_catalogue': same_catalogue, 'changed': changed, 'products': products,
                         'trigger': {'kind': kind, 'label': label, 'record_id': record_id, 'record_date': date, 'more': max(0, len(mine) - 1)}})
    biggest = lambda r: (r['company_id'] not in seen.direct, -max((abs((p['score_after'] or 0) - (p['score_before'] or 0)) for p in r['products']), default=0), r['company_id'])
    rows = sorted(rows, key=biggest)[:MOST_STORED]
    with Session(engine) as s, s.begin():
        if reached:
            refresh_opportunities(s, seen.as_of, company_ids=reached)
        for row in rows:
            if row['changed']:  # the name is left out, so renaming or deleting a customer leaves nothing behind
                kept = m.ChangeLog(entity_id=row['company_id'], field_name=CHANGE, new_value={k: v for k, v in row.items() if k not in ('id', 'company')}, changed_at=at)
                s.add(kept)
                s.flush()
                row['id'] = kept.id
        extra = [i for i, in s.query(m.ChangeLog.id).filter(m.ChangeLog.field_name == CHANGE).order_by(m.ChangeLog.id.desc()).offset(KEPT)]
        if extra:
            s.query(m.ChangeLog).filter(among(m.ChangeLog.id, extra)).delete(synchronize_session=False)
    seen.changes = rows


@contextmanager
def comparing(engine, seller_id, as_of, cause):
    """Hold the workspace as it was, let the change be saved, then compare. A change that fails is never compared or kept."""
    seen = Comparison(seller_id, as_of, cause)
    with engine.connect() as connection:
        connection.exec_driver_sql('BEGIN')  # readers keep the state they first read, even after others save
        last = connection.exec_driver_sql('SELECT COALESCE(MAX(id),0) FROM entities').scalar_one()
        with Session(connection) as old:
            yield seen
            if not seen.direct and cause != 'products':
                return
            try:
                finish(engine, old, last, seen)
            except Exception:  # the change itself is already saved, so it must not be reported as failed
                log.exception('The change was saved, but its effect on What to sell could not be compared')
                seen.changes = None


def recent(workspace, company_id=None, limit=10):
    """Kept changes that can still be compared with today's list: same supplier, same policy."""
    names, items = {i: c['name'] for i, c in workspace.companies().items()}, []
    query = workspace.s.query(m.ChangeLog).filter(m.ChangeLog.field_name == CHANGE)
    if company_id is not None:
        query = query.filter(m.ChangeLog.entity_id == company_id)
    for row in query.order_by(m.ChangeLog.id.desc()).limit(KEPT):
        value = row.new_value
        if value['supplier_id'] == workspace.seller_id and value['policy_version'] == POLICY_VERSION and row.entity_id in names:
            items.append(RecommendationChange(**{**value, 'id': row.id, 'company': names[row.entity_id]}))
        if len(items) == limit:
            break
    return {'items': items}


def version(session):
    at = session.query(m.ChangeLog.changed_at).filter(m.ChangeLog.field_name == VERSION).order_by(m.ChangeLog.id.desc()).limit(1).scalar()
    return {'version': at, 'saved_at': at}


def stamp(db):
    """Say that saved records are different now. One row, replaced each time."""
    owner = db.execute('SELECT MIN(id) FROM entities').fetchone()[0]
    if owner is not None:
        db.execute('DELETE FROM change_log WHERE field_name=?', (VERSION,))
        db.execute('INSERT INTO change_log(entity_id,field_name,changed_at) VALUES (?,?,?)', (owner, VERSION, datetime.now(timezone.utc).isoformat()))
        db.commit()

"""Customers -> What to sell: the right products, for this customer, this supplier and this moment.

Every test builds a small workspace of its own, or uses a temporary copy of the sample. Amounts are chosen so that
the expected score can be worked out by hand.
"""
import shutil
import sqlite3
from contextlib import closing
from datetime import datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.config import Settings
from app.main import create_app
from nextrace import models as m
from nextrace.analytics import WEIGHTS, rank_products, refresh_opportunities
from nextrace.db import add_entity, connect
from nextrace.projects import sync_project_requirements

NOW = '2026-12-28T12:00:00+00:00'


def ago(days):
    return (datetime.fromisoformat(NOW) - timedelta(days=days)).isoformat()


class World:
    """Two suppliers, one customer and three products, with nothing to say about any of them yet."""
    def __init__(self, path):
        self.path, self.n = path, 0
        self.engine = connect(path)
        with Session(self.engine) as s, s.begin():
            for name, reliability, group in (('ERP', 1, 'a'), ('Web store', .8, 'b'), ('Bulletin', .5, 'c')):
                s.add(m.Source(name=name, kind='synthetic', reference=f'test:{name}', independence_group=group, reliability=reliability))
        self.source = {name: self.one('SELECT id FROM sources WHERE name=?', name) for name in ('ERP', 'Web store', 'Bulletin')}
        self.us, self.rival = self.company('Our Supplies', trade=None), self.company('Rival Supplies', trade=None)
        self.buyer = self.company('Buyer Works', confidence=.9)
        self.a, self.b, self.c = (self.product(name) for name in ('Alpha', 'Beta', 'Gamma'))

    def one(self, sql, *args):
        with closing(sqlite3.connect(self.path)) as db:
            row = db.execute(sql, args).fetchone()
            db.commit()
            return row and row[0]

    def add(self, model, **values):
        with Session(self.engine) as s, s.begin():
            self.n += 1
            return add_entity(s, model, **values).id

    def company(self, name, trade='Kilns', confidence=1.0):
        cid = self.add(m.Company, legal_name=name, normalized_name=name.lower(), industry=trade, identity_confidence=confidence)
        record = self.add(m.CompanyRecord, source_id=1, external_key=name, raw_name=name, normalized_name=name.lower(), observed_at=ago(900))
        with Session(self.engine) as s, s.begin():
            s.add(m.RecordLink(record_id=record, company_id=cid, confidence=1, method='test', explanation='Test', confidence_status='verified'))
        return cid

    def offer(self, supplier, product, verified=None):
        with Session(self.engine) as s, s.begin():
            proof = m.Evidence(entity_id=supplier, source_id=1, attribute_name='offers', observed_value=str(product), supporting_text='Catalogue', confidence=1,
                               verification_status='synthetic', observed_at=ago(900), first_seen=ago(900), last_seen=ago(900))
            s.add(proof)
            s.flush()
            s.add(m.CompanyOffering(company_id=supplier, product_id=product, evidence_id=proof.id, last_verified=verified or ago(900)))

    def product(self, name, category=None, sellers=('us', 'rival'), stock='in_stock', verified=None):
        pid = self.add(m.Product, sku=name, name=name, category=category or name + 's', specifications={}, unit_price_paise=10000, stock_status=stock)
        for seller in sellers:
            self.offer(getattr(self, seller), pid, verified)
        return pid

    def order(self, buyer, product, days, seller='us', status='fulfilled', observed=None, trust='verified', record=None):
        record = record or self.one('SELECT record_id FROM record_links WHERE company_id=?', buyer)
        seller = getattr(self, seller) if seller else None
        oid = self.add(m.Order, record_id=record, seller_company_id=seller, source_id=1, external_key=f'O{self.n}', order_number=f'O{self.n}',
                       order_date=ago(days), observed_at=observed or ago(days), status=status, total_paise=10000)
        with Session(self.engine) as s, s.begin():
            s.add(m.OrderItem(order_id=oid, product_id=product, line_number=1, quantity=1, unit_price_paise=10000, subtotal_paise=10000))
        return oid

    def event(self, product, days, kind='view', buyer=None):
        web = self.add(m.WebSession, company_id=buyer or self.buyer, source_id=self.source['Web store'], external_key=f'S{self.n}', started_at=ago(days), ended_at=ago(days),
                       resolution_status='resolved', resolution_reason='Test', confidence=1, retain_until=ago(-900))
        return self.add(m.ActivityEvent, session_id=web, product_id=product, external_key='1', event_type=kind, event_time=ago(days), details={})

    def signal(self, category, days, kind='news', source='Bulletin', **more):
        return self.add(m.BusinessSignal, company_id=more.pop('buyer', self.buyer), source_id=self.source[source], external_key=f'N{self.n}', signal_type=kind, title='Plant notice',
                        description='Plain text', category=category, source_url='https://example.test', published_at=ago(days), discovered_at=more.pop('discovered', ago(days)),
                        last_seen=ago(days), confidence=.8, relevance=.5, **more)

    def stored(self, product, score, status='inferred', as_of=NOW, buyer=None):
        with Session(self.engine) as s, s.begin():
            s.add(m.Opportunity(company_id=buyer or self.buyer, product_id=product, score=score, category='high', confidence=.9, reasons=[], components={'history': 1},
                                generated_at=as_of, as_of=as_of, status=status))

    def rank(self, seller='us', buyer=None):
        with Session(self.engine) as s:
            return rank_products(s, buyer or self.buyer, NOW, getattr(self, seller) if seller else None)

    def brief(self, buyer=None):
        # The business using NexTrace is the one named at setup.
        if not self.one("SELECT 1 FROM sources WHERE reference='nextrace:setup'"):
            with Session(self.engine) as s, s.begin():
                setup = m.Source(name='Setup', kind='synthetic', reference='nextrace:setup', independence_group='setup', reliability=1)
                s.add(setup)
                s.flush()
                proof = m.Evidence(entity_id=self.us, source_id=setup.id, attribute_name='role', observed_value='supplier', supporting_text='Setup', confidence=1,
                                   verification_status='synthetic', observed_at=ago(900), first_seen=ago(900), last_seen=ago(900))
                s.add(proof)
                s.flush()
                s.add(m.CompanyRole(company_id=self.us, role='supplier', evidence_id=proof.id, confidence=1, last_verified=ago(900)))
        with TestClient(create_app(Settings(self.path, reference_time=NOW))) as client:
            answer = client.get(f'/api/workspace/customers/{buyer or self.buyer}')
            assert answer.status_code == 200, answer.text
            return answer.json()


@pytest.fixture
def world(tmp_path):
    made = World(tmp_path / 'world.sqlite')
    yield made
    made.engine.dispose()


def names(page):
    return [p['product'] for p in page['pitches']]


def test_superseded_and_stored_scores_never_enter_the_list(world):
    world.event(world.a, 1)
    world.stored(world.b, 99, status='inactive')
    world.stored(world.c, 98)  # still marked current, but no record supports it
    world.stored(world.a, 77, as_of=ago(30))
    page = world.brief()
    assert names(page) == ['Alpha']
    first = page['pitches'][0]
    assert first['score'] != 77 and page['ranking']['origin'] == 'fresh' and page['ranking']['input_cutoff'] == NOW
    assert (first['stored']['origin'], first['stored']['score'], first['stored']['as_of'], first['stored']['policy_version']) == ('cached', 77, ago(30), None)


def test_a_score_can_be_worked_out_by_hand(world):
    """Alpha: bought 180 days ago (value 1/2), viewed 60 days ago, one fresh signal, one of two similar customers bought it."""
    one, two = world.company('Peer One'), world.company('Peer Two')
    world.order(world.buyer, world.a, 180)
    world.order(one, world.a, 10)
    world.order(two, world.b, 10)
    world.event(world.a, 60)
    world.signal('Alphas', 0)
    first = world.brief()['pitches'][0]
    history, browsing, external, peers = .5, .3 * .5 * .8, .8 * .5 * .5, .5
    expected = 100 * .9 * (.15 * history + .25 * browsing + .15 * external + .15 * peers)
    assert first['product'] == 'Alpha' and first['score'] == round(expected, 2) == 18.9
    assert {f['key']: f['value'] for f in first['factors']} == pytest.approx({'project': 0, 'browsing': browsing, 'history': history, 'external': external, 'peers': peers})


def test_points_add_up_and_missing_evidence_is_named(world):
    world.order(world.buyer, world.a, 20)
    world.event(world.a, 3, 'enquiry')
    page = world.brief()
    first = page['pitches'][0]
    assert [f['max_points'] for f in first['factors']] == [30, 25, 15, 15, 15]
    assert all(f['earned_points'] == pytest.approx(f['value'] * f['max_points']) for f in first['factors'])
    assert sum(f['earned_points'] for f in first['factors']) == pytest.approx(first['points_before_confidence'])
    assert first['score'] == round(first['points_before_confidence'] * first['identity_confidence'], 2)
    assert {x['factor'] for x in first['missing']} == {'project', 'external', 'peers'} == {f['key'] for f in first['factors'] if not f['value']}
    assert page['ranking']['weights'] == WEIGHTS and page['ranking']['policy_version'] == 'next_need_v1'


def test_a_project_counts_and_conflicting_sources_halve_it(world):
    world.event(world.product('Lidar', category='Sensors'), 1, 'enquiry')  # enough to stay on the list once halved
    world.signal('Sensors', 0, kind='project')
    with Session(world.engine) as s, s.begin():
        sync_project_requirements(s)
    project = lambda: next(f for f in world.brief()['pitches'][0]['factors'] if f['key'] == 'project')
    before = project()
    assert before['value'] == pytest.approx(.95 * .8 * .5 * .5) and before['evidence'][0]['kind'] == 'project' and not before['halved_by_conflict']
    world.signal('Sensors', 0, status='conflicting')
    after = project()
    assert after['value'] == pytest.approx(before['value'] / 2) and after['halved_by_conflict']


def test_two_suppliers_of_one_product_keep_their_own_sales(world):
    peer = world.company('Peer One')
    world.order(world.buyer, world.a, 5, seller='rival')
    world.order(world.buyer, world.a, 6, seller=None)
    world.order(world.buyer, world.b, 5)
    world.order(peer, world.a, 5, seller='rival')
    assert [x['product'].name for x in world.rank('us')['chosen']] == ['Beta']
    assert [x['product'].name for x in world.rank('rival')['chosen']] == ['Alpha']
    world.event(world.a, 1, 'quote_request')
    page = world.brief()
    alpha = next(p for p in page['pitches'] if p['product'] == 'Alpha')
    assert alpha['parts']['history'] == alpha['parts']['peers'] == 0 and alpha['purchases']['orders'] == 0
    assert alpha['account_context'] == {'other_supplier_orders': 1, 'unknown_supplier_orders': 1}
    assert {f['key']: f['scope'] for f in alpha['factors']}['browsing'] == 'whole_account' and page['ranking']['sales_scope'] == 'this_supplier'


def test_nothing_from_the_future_counts(world):
    world.order(world.buyer, world.a, -1)
    world.order(world.buyer, world.a, 5, observed=ago(-1))  # an old order that was recorded later
    world.event(world.a, -1, 'quote_request')
    world.signal('Alphas', 5, discovered=ago(-1))
    world.order(world.buyer, world.c, 5)
    late = world.product('Delta', sellers=('us',), verified=ago(-1))
    world.event(late, 1, 'enquiry')
    page = world.brief()
    assert names(page) == ['Gamma'] and page['company']['order_count'] == 1
    assert page['ranking']['excluded'] == {'not_in_catalogue': 1, 'too_little_evidence': 0}


def test_only_trusted_links_and_completed_orders_count(world):
    world.order(world.buyer, world.a, 5, status='cancelled')
    world.order(world.buyer, world.a, 5, status='draft')
    unsure = world.add(m.CompanyRecord, source_id=1, external_key='maybe', raw_name='Maybe', normalized_name='maybe', observed_at=ago(9))
    with Session(world.engine) as s, s.begin():
        s.add(m.RecordLink(record_id=unsure, company_id=world.buyer, confidence=.5, method='test', explanation='Test', confidence_status='uncertain'))
    world.order(world.buyer, world.b, 5, record=unsure)
    page = world.brief()
    assert page['pitches'] == [] and page['pitch']['offer'] is None and page['pitch']['offer_product_id'] is None
    assert page['ranking']['empty_reason'].startswith('No orders, website visits')


def test_an_empty_list_says_why(world):
    world.event(world.a, 200)
    assert world.brief()['ranking']['empty_reason'] == '1 of your products has some evidence, but too little to suggest.'
    elsewhere, other = world.company('Other Works'), world.product('Rivet', sellers=('rival',))
    world.event(other, 1, 'enquiry', buyer=elsewhere)
    page = world.brief(elsewhere)
    assert page['pitches'] == [] and page['ranking']['empty_reason'] == 'The evidence is only about 1 product outside your catalogue.'


def test_the_catalogue_is_applied_before_the_best_are_taken(world):
    for n in range(35):  # more than are ever stored for one customer
        world.event(world.product(f'Rival {n}', sellers=('rival',)), 1, 'quote_request')
    world.event(world.a, 30)
    world.event(world.a, 1)
    assert names(world.brief()) == ['Alpha']


def test_duplicate_records_do_not_raise_a_score_or_repeat_a_product(world):
    world.order(world.buyer, world.a, 10)
    world.event(world.a, 5)
    before = world.brief()['pitches']
    twin = world.add(m.CompanyRecord, source_id=1, external_key='twin', raw_name='Buyer Works', normalized_name='buyer works', observed_at=ago(9))
    with Session(world.engine) as s, s.begin():
        s.add(m.RecordLink(record_id=twin, company_id=world.buyer, confidence=1, method='test', explanation='Test', confidence_status='verified'))
    world.order(world.buyer, world.a, 10, record=twin)
    world.event(world.a, 5)
    after = world.brief()['pitches']
    assert [(p['product'], p['score']) for p in after] == [(p['product'], p['score']) for p in before] and len(after) == 1
    history = next(f for f in after[0]['factors'] if f['key'] == 'history')
    assert history['evidence_total'] == 2 == len({e['record_id'] for e in history['evidence']})


def test_equal_scores_always_come_in_the_same_order(world):
    for product in (world.c, world.a, world.b):
        world.event(product, 5, 'enquiry')
    pages = [world.brief() for _ in range(3)]
    assert len({p['score'] for p in pages[0]['pitches']}) == 1
    assert all([p['product_id'] for p in page['pitches']] == sorted((world.a, world.b, world.c)) for page in pages)
    assert [p['rank'] for p in pages[0]['pitches']] == [1, 2, 3] and pages[0]['ranking']['tie_break'] == 'lower product ID first'


def test_similar_customers_are_counted_and_never_shown(world):
    peer = world.company('Secret Peer')
    theirs = world.order(peer, world.a, 5)
    their_event = world.event(world.a, 1, 'quote_request', buyer=peer)
    page = world.brief()
    peers = next(f for f in page['pitches'][0]['factors'] if f['key'] == 'peers')
    assert peers['value'] == 1 and peers['basis'] == '1 of 1 similar customers bought it' and peers['evidence'] == [] and peers['latest_date'] is None
    shown = {e['record_id'] for p in page['pitches'] for f in p['factors'] for e in f['evidence']}
    assert not shown & {theirs, their_event} and 'Secret Peer' not in str(page)


def test_products_that_cannot_be_supplied_are_flagged(world):
    gone, late = world.product('Old', stock='discontinued'), world.product('Late', stock='backorder')
    world.event(gone, 1, 'enquiry')
    world.event(late, 2, 'enquiry')
    page = world.brief()
    assert {p['product']: p['availability'] for p in page['pitches']} == {
        'Old': {'status': 'discontinued', 'available': False, 'label': 'Discontinued'}, 'Late': {'status': 'backorder', 'available': False, 'label': 'On backorder'}}
    assert page['pitch']['offer_note'].startswith('Discontinued. Check before you offer it.')


def test_a_direct_request_comes_first_and_says_so(world):
    for days in (1, 2, 3):
        world.order(world.buyer, world.a, days)
    world.event(world.a, 1, 'add_to_cart')
    world.event(world.b, 20, 'enquiry')
    page = world.brief()
    assert names(page)[0] == 'Alpha' and page['pitch']['offer'].startswith('Beta.')
    assert (page['pitch']['offer_basis'], page['pitch']['offer_product_id'], page['pitch']['contact_now']) == ('request', world.b, True)
    assert page['pitch']['offer_note'] == 'They asked for it, so it comes before Alpha, which ranks first in What to sell.'


def test_the_reason_to_call_and_the_offer_are_the_same_request(world):
    world.event(world.a, 9, 'quote_request')
    world.event(world.b, 1, 'enquiry')
    page = world.brief()
    assert 'Alpha' in page['pitch']['why'] and page['pitch']['offer'].startswith('Alpha.')


def test_a_due_reorder_comes_first_and_says_so(world):
    for days in (160, 130, 100):
        world.order(world.buyer, world.a, days)
    world.event(world.b, 1, 'add_to_cart')
    page = world.brief()
    assert names(page)[0] == 'Beta' and page['pitch']['offer'].startswith('Alpha again.') and page['pitch']['offer_basis'] == 'reorder'
    assert page['pitch']['offer_note'].startswith('Their usual order is due, so it comes before Beta')


def test_a_purchase_is_not_a_reason_to_call_again(world):
    world.event(world.a, 5, 'quote_request')
    assert world.brief()['pitch']['contact_now'] is True
    world.order(world.buyer, world.a, 1)
    page = world.brief()
    assert names(page) == ['Alpha']  # it still suits them
    assert page['pitch']['contact_now'] is False and page['pitch']['contact_reason'] is None and page['pitch']['why'].endswith('No urgent reason today.')
    assert page['pitch']['offer_basis'] == 'ranking' and 'not a reason to call today' in page['pitch']['offer_note']
    with TestClient(create_app(Settings(world.path, reference_time=NOW))) as client:
        assert client.get('/api/workspace/today').json()['actions'] == []
    world.event(world.a, .5, 'quote_request')  # a new request after the order is a reason again
    assert world.brief()['pitch']['contact_now'] is True


def test_the_stored_refresh_uses_the_same_calculation(world):
    world.order(world.buyer, world.a, 20)
    world.order(world.buyer, world.b, 20, seller='rival')
    world.event(world.a, 2)
    with Session(world.engine) as s, s.begin():
        refresh_opportunities(s, NOW)
    with closing(sqlite3.connect(world.path)) as db:
        stored = dict(db.execute("SELECT product_id,score FROM opportunities WHERE company_id=? AND status='inferred'", (world.buyer,)))
    assert stored == {x['product'].id: x['score'] for x in world.rank(None)['chosen']}


@pytest.fixture(scope='module')
def sample(tmp_path_factory):
    from enhancement.prepare_showcase import prepare
    path = tmp_path_factory.mktemp('ranking') / 'sample.sqlite'
    prepare(path, today=datetime.fromisoformat(NOW))
    return path


def manual(db, buyer, seller):
    """The published policy written out again from raw rows, sharing no code with the application."""
    q = lambda sql, *a: db.execute(sql, a).fetchall()
    old = lambda moment: (datetime.fromisoformat(NOW) - datetime.fromisoformat(moment)).total_seconds() / 86400
    good = {'available': 1, 'unreachable': .5, 'retired': .2}
    trade, sure = q('SELECT industry,identity_confidence FROM companies WHERE id=?', buyer)[0]
    sales = q("""SELECT l.company_id,o.id,o.order_date,o.total_paise FROM orders o JOIN record_links l ON l.record_id=o.record_id WHERE l.confidence_status IN ('verified','probable')
        AND o.status IN ('paid','fulfilled') AND o.seller_company_id=? AND julianday(o.order_date)<=julianday(?) AND julianday(o.observed_at)<=julianday(?)""", seller, NOW, NOW)
    lines = {}
    for order, product in q('SELECT order_id,product_id FROM order_items'):
        lines.setdefault(order, set()).add(product)
    totals, bought = {}, {}
    for company, order, date, paise in sales:
        totals[company] = totals.get(company, 0) + paise
        for product in lines.get(order, ()):
            bought.setdefault((company, product), []).append(old(date))
    middle = sorted(totals.values())[len(totals) // 2]
    basket = {p for c, p in bought if c == buyer}
    trades = dict(q('SELECT id,industry FROM companies'))
    if trade:
        peers = {c for c, v in totals.items() if c != buyer and v >= middle and trades[c] == trade}
    else:
        peers = {c for c, v in totals.items() if c != buyer and v >= middle and len(basket & {p for d, p in bought if d == c}) >= max(2, len(basket) / 2)}
    groups = dict(q('SELECT p.id,p.category FROM products p JOIN company_offerings f ON f.product_id=p.id WHERE f.company_id=?', seller))
    every_group = dict(q('SELECT id,category FROM products'))
    keep = {'tender': 45, 'project': 180, 'hiring': 60, 'import_export': 120, 'news': 90, 'website_update': 90}
    signals = []
    for sid, kind, category, published, found, seen, status, ends, stage, conf, rel, trust, up, group in q("""SELECT b.id,b.signal_type,b.category,b.published_at,b.discovered_at,b.last_seen,
            b.status,b.expires_at,b.project_status,b.confidence,b.relevance,s.reliability,s.status,s.independence_group FROM business_signals b JOIN sources s ON s.id=b.source_id WHERE b.company_id=?""", buyer):
        age, checked = old(published), max(0, old(seen))
        if age < 0 or old(found) < 0 or stage in ('completed', 'withdrawn', 'cancelled', 'awarded') or status == 'expired' or ends and old(ends) >= 0 or age >= keep.get(kind, 90) or checked >= 90:
            continue
        weight = round(conf * rel * trust * good[up] * .5 ** (age / {'tender': 21, 'project': 90}.get(kind, 60)) * .5 ** (checked / 90), 6)
        signals.append((sid, category, status, weight, group))
    result = {}
    for product, category in groups.items():
        own = bought.get((buyer, product), [])
        related = [d for (c, p), ds in bought.items() if c == buyer and every_group[p] == category and category != 'Other' for d in ds]
        history = .5 ** (min(own) / 180) if own else .3 * .5 ** (min(related) / 180) if related else 0
        browsing = max(({'view': .3, 'search': .35, 'download': .4, 'add_to_cart': .7, 'enquiry': .8, 'quote_request': 1}[kind] * .5 ** (old(when) / 60) * trust * good[up]
            for kind, when, trust, up in q("""SELECT e.event_type,e.event_time,s.reliability,s.status FROM activity_events e JOIN sessions w ON w.id=e.session_id JOIN sources s ON s.id=w.source_id
            WHERE w.company_id=? AND e.product_id=? AND julianday(e.event_time)<=julianday(?)""", buyer, product, NOW)), default=0)
        best = {}
        for _, c, status, weight, group in signals:
            if c == category and status == 'active':
                best[group] = max(best.get(group, 0), weight)
        left = 1
        for weight in best.values():
            left *= 1 - weight
        external = 1 - left
        live = {sid: weight for sid, _, status, weight, _ in signals if status == 'active'}
        project = max((round(match * live[sid], 6) for sid, match in q("""SELECT r.signal_id,x.relevance FROM requirement_product_matches x JOIN project_requirements r ON r.id=x.requirement_id
            WHERE x.product_id=? AND (r.valid_to IS NULL OR r.valid_to>?) AND r.valid_from<=? AND NOT EXISTS (SELECT 1 FROM graph_edges g WHERE g.evidence_id=x.evidence_id AND g.confidence_status='rejected'
            AND ((g.source_entity_id=r.id AND g.target_entity_id=x.product_id) OR (g.source_entity_id=r.signal_id AND g.target_entity_id=r.id)))""", product, NOW, NOW) if sid in live), default=0)
        if any(c == category and status == 'conflicting' for _, c, status, _, _ in signals):
            external, project = external / 2, project / 2
        similar = len({c for c in peers if (c, product) in bought}) / max(1, len(peers))
        score = round(100 * sure * (.30 * project + .25 * browsing + .15 * history + .15 * external + .15 * similar), 2)
        if score >= 5 and (own or browsing or external or project or similar):
            result[product] = score
    return sorted(result.items(), key=lambda x: (-x[1], x[0]))


def test_every_sample_customer_matches_a_separate_calculation(sample, tmp_path):
    """On a copy with every earlier suggestion deleted, so nothing already scored can be read back."""
    path = shutil.copyfile(sample, tmp_path / 'withheld.sqlite')
    with closing(sqlite3.connect(path)) as db:
        for table in ('opportunity_evidence', 'sales_actions', 'opportunity_revisions', 'opportunities'):
            db.execute(f'DELETE FROM {table}')
        db.commit()
        with TestClient(create_app(Settings(path, reference_time=NOW))) as client:
            buyers = client.get('/api/workspace/visits').json()['items']
            checked = 0
            for buyer in buyers:
                page = client.get(f"/api/workspace/customers/{buyer['id']}").json()
                expected = manual(db, buyer['id'], page['ranking']['supplier_id'])
                assert [(p['product_id'], p['score']) for p in page['pitches']] == [(i, pytest.approx(v, abs=.011)) for i, v in expected[:30]], buyer['name']
                assert page['ranking']['eligible_products'] == len(expected) and all(p['stored'] is None for p in page['pitches'])
                checked += len(page['pitches'])
    assert len(buyers) > 100 and checked > 250

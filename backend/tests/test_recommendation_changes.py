"""One saved change, and what it does to What to sell. Every test works on its own temporary copy."""
import shutil
import sqlite3
from contextlib import closing
from datetime import datetime

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from app.services import recommendation_changes

NOW = '2026-12-28T12:00:00+00:00'
W, APP = '/api/workspace', {'x-nextrace-import': '1'}


@pytest.fixture(scope='module')
def sample(tmp_path_factory):
    from enhancement.prepare_showcase import prepare
    path = tmp_path_factory.mktemp('changes') / 'sample.sqlite'
    prepare(path, today=datetime.fromisoformat(NOW))
    return path


@pytest.fixture
def path(sample, tmp_path):
    return shutil.copyfile(sample, tmp_path / 'work.sqlite')


@pytest.fixture
def app(path):
    with TestClient(create_app(Settings(path, reference_time=NOW, allow_changes=True)), headers=APP) as client:
        yield client


def get(app, url, **params):
    answer = app.get(W + url, params=params)
    assert answer.status_code == 200, answer.text
    return answer.json()


def post(app, url, body=None, status=200):
    answer = app.post(W + url, json=body)
    assert answer.status_code == status, answer.text
    return answer.json()


def scalar(path, sql, *args):
    with closing(sqlite3.connect(path)) as db:
        return db.execute(sql, args).fetchone()[0]


def contact(page):
    record = next(r for r in page['records'] if r['email'] or r['phone'])
    return {'customer_name': record['name'], 'phone': record['phone'] or '', 'email': record['email'] or '', 'gstin': record['gstin'] or '', 'pin_code': record['pin_code'] or ''}


@pytest.fixture
def chosen(app):
    """The first customer with three suggestions who has never looked at some product of ours. Nobody is named here."""
    products = get(app, '/products')['items']
    for row in get(app, '/customers')['items']:
        page = get(app, f"/customers/{row['id']}")
        seen = {b['product'] for b in page['browsing']} | {p['product'] for p in page['pitches']}
        spare = next((p for p in products if p['name'] not in seen), None)
        if len(page['pitches']) >= 3 and spare and any(r['email'] or r['phone'] for r in page['records']):
            return page, spare
    raise AssertionError('The sample has no such customer')


def mine(result, company_id):
    return next(c for c in result['recommendations']['items'] if c['company_id'] == company_id)


def quote(app, page, product, status=200):
    return post(app, '/enquiries', {**contact(page), 'product_id': product['id']}, status)


def invoice(app, page, product, number='PR-1', day='28-12-2026', qty=2):
    who = contact(page)
    return {'text': f"Order No,Date,Customer,GSTIN,Mobile,Email,PIN,Item,Qty\n{number},{day},{who['customer_name']},{who['gstin']},{who['phone']},{who['email']},{who['pin_code']},{product['name']},{qty}\n"}


def test_a_quote_changes_browsing_and_the_order_of_the_list(app, chosen):
    page, product = chosen
    before = {p['product_id']: p for p in page['pitches']}
    result = quote(app, page, product)
    change = mine(result, page['company']['id'])
    row = next(p for p in change['products'] if p['product_id'] == product['id'])
    after = get(app, f"/customers/{page['company']['id']}")
    assert change['trigger']['kind'] == 'quote_request' and change['trigger']['record_date'] == NOW == change['input_cutoff'] and row['triggered']
    browsing = next(f for f in row['factors'] if f['key'] == 'browsing')
    assert browsing['after'] > browsing['before'] and [f['key'] for f in row['factors'] if f['before'] != f['after']] == ['browsing']
    assert row['score_after'] == pytest.approx(sum(f['after'] for f in row['factors']), abs=.006)
    # The numbers shown for the change are the numbers What to sell shows before and after it.
    now = {p['product_id']: p for p in after['pitches']}
    for p in change['products']:
        for shown, rank, score in ((before, p['rank_before'], p['score_before']), (now, p['rank_after'], p['score_after'])):
            if p['product_id'] in shown:
                assert (shown[p['product_id']]['rank'], shown[p['product_id']]['score']) == (rank, score)
    assert after['pitch']['offer_basis'] == 'request' and after['pitch']['offer_product_id'] == product['id']
    kept = get(app, '/changes')['items'][0]
    assert kept == change and get(app, '/changes', company_id=page['company']['id'])['items'] == [change]


def test_the_same_invoice_twice_counts_once(app, path, chosen):
    page, product = chosen
    company = page['company']['id']
    first = mine(post(app, '/orders/import', invoice(app, page, product)), company)
    row = next(p for p in first['products'] if p['product_id'] == product['id'])
    assert first['trigger']['kind'] == 'order' and 'PR-1' in first['trigger']['label']
    history = next(f for f in row['factors'] if f['key'] == 'history')
    assert history['after'] > history['before']
    settled, version = get(app, f'/customers/{company}'), get(app, '/version')
    orders, kept = scalar(path, 'SELECT COUNT(*) FROM orders'), get(app, '/changes', limit=50)
    again = post(app, '/orders/import', invoice(app, page, product))
    assert again['orders'] == 0 and again['recommendations'] == {'items': [], 'compared': 0, 'not_compared': 0}
    assert scalar(path, 'SELECT COUNT(*) FROM orders') == orders and get(app, '/changes', limit=50) == kept and get(app, '/version') == version
    assert [(p['product_id'], p['score']) for p in get(app, f'/customers/{company}')['pitches']] == [(p['product_id'], p['score']) for p in settled['pitches']]


def test_an_invoice_after_a_quote_closes_the_call(app, chosen):
    page, product = chosen
    quote(app, page, product)
    assert get(app, f"/customers/{page['company']['id']}")['pitch']['contact_now'] is True
    post(app, '/orders/import', invoice(app, page, product))
    after = get(app, f"/customers/{page['company']['id']}")['pitch']
    assert after['offer_basis'] != 'request' and after['contact_reason'] not in ('Quote requested', 'Buying now')


def test_similar_customers_are_compared_too(app, chosen):
    page, _ = chosen
    company = page['company']['id']
    # A product this customer never bought, so buying it changes the share of similar customers who did.
    bought = {p['name'] for p in get(app, f'/customers/{company}')['products']}
    product = next(p for p in get(app, '/products')['items'] if p['name'] not in bought)
    pages = {r['id']: get(app, f"/customers/{r['id']}")['pitches'] for r in get(app, '/visits')['items']}
    result = post(app, '/orders/import', invoice(app, page, product, qty=5000))['recommendations']
    others = [c for c in result['items'] if c['company_id'] != company]
    assert others and result['not_compared'] == 0 and all(c['trigger'] == {'kind': 'similar_customers', 'label': 'Sales to similar customers changed', 'record_id': None, 'record_date': None, 'more': 0} for c in others)
    moved = {i for i, old in pages.items() if [(p['product_id'], p['score']) for p in old] != [(p['product_id'], p['score']) for p in get(app, f'/customers/{i}')['pitches']]}
    # Nobody whose first three moved was left out of the comparison.
    assert len(result['items']) == recommendation_changes.MOST_STORED or moved <= {c['company_id'] for c in result['items']}
    assert page['company']['name'] not in str([c['trigger'] for c in others])


def test_a_product_can_change_score_and_keep_its_place(app, chosen):
    page, _ = chosen
    top = page['pitches'][0]
    result = quote(app, page, {'id': top['product_id']})
    row = next(p for p in mine(result, page['company']['id'])['products'] if p['product_id'] == top['product_id'])
    assert (row['movement'], row['rank_before'], row['rank_after']) == ('same', 1, 1) and row['score_after'] > row['score_before']


def test_an_enquiry_without_a_product_moves_nothing(app, chosen):
    page, _ = chosen
    change = mine(post(app, '/enquiries', contact(page)), page['company']['id'])
    assert change['changed'] is False and change['id'] is None and {p['movement'] for p in change['products']} == {'same'}
    assert get(app, '/changes')['items'] == []


def test_a_company_with_no_evidence_gets_its_first_place(app):
    product = get(app, '/products')['items'][0]
    body = {'customer_name': 'Quillon Dunes Fabrication', 'email': 'desk@quillondunes.example', 'phone': '55598 70611', 'pin_code': '411026'}
    opened = post(app, '/enquiries', body)['recommendations']['items'][0]
    assert opened['products'] == [] and opened['changed'] is False
    change = post(app, '/enquiries', {**body, 'customer_name': 'Quillon Dunes Fabrication Pvt Ltd', 'product_id': product['id']})['recommendations']['items'][0]
    row = change['products'][0]
    assert (row['movement'], row['rank_before'], row['score_before'], row['rank_after']) == ('new', None, None, 1)


def test_ranks_that_do_not_exist_are_said_so():
    side = lambda **ranks: {i: {'rank': r, 'score': s, 'points': {}, 'why': None if r else 'Too little evidence'} for i, (r, s) in ((int(k[1:]), v) for k, v in ranks.items())}
    rows, changed = recommendation_changes.compare(side(p1=(1, 30), p2=(2, 20), p3=(None, 2)), side(p1=(2, 30), p3=(None, 4), p4=(1, 40)), {3}, {i: f'P{i}' for i in range(1, 5)})
    found = {r['product_id']: r['movement'] for r in rows}
    assert changed and found == {1: 'down', 2: 'removed', 3: 'unavailable', 4: 'new'} and rows[0]['product_id'] == 3
    assert next(r for r in rows if r['product_id'] == 2)['unranked_reason'] == 'No evidence for it'


def test_a_failed_change_leaves_nothing(app, path, chosen, monkeypatch):
    page, product = chosen
    version, before = get(app, '/version'), get(app, f"/customers/{page['company']['id']}")['pitches']
    post(app, '/enquiries', {**contact(page), 'product_id': 999_999_999}, 422)
    post(app, '/enquiries', {'customer_name': '  ', 'product_id': product['id']}, 422)
    assert get(app, '/version') == version and get(app, '/changes')['items'] == []
    assert [p['score'] for p in get(app, f"/customers/{page['company']['id']}")['pitches']] == [p['score'] for p in before]


def test_a_comparison_that_fails_does_not_undo_what_was_saved(app, path, chosen, monkeypatch):
    page, product = chosen
    monkeypatch.setattr(recommendation_changes, 'compare', lambda *_: 1 / 0)
    events = scalar(path, 'SELECT COUNT(*) FROM activity_events')
    assert quote(app, page, product)['recommendations'] is None
    assert scalar(path, 'SELECT COUNT(*) FROM activity_events') == events + 1


def test_only_people_who_may_change_the_workspace_can(path, chosen):
    page, product = chosen
    with TestClient(create_app(Settings(path, reference_time=NOW)), headers=APP) as reader:
        quote(reader, page, product, 403)
        assert get(reader, '/changes')['items'] == [] and get(reader, '/version')['version'] is None
    with TestClient(create_app(Settings(path, reference_time=NOW, allow_changes=True))) as elsewhere:  # no sign that the app asked
        quote(elsewhere, page, product, 403)


def test_the_version_moves_with_every_saved_change_and_returns_after_undo(app, chosen):
    page, product = chosen
    seen = [get(app, '/version')['version']]
    quote(app, page, product)
    seen.append(get(app, '/version')['version'])
    post(app, '/orders/import', invoice(app, page, product))
    seen.append(get(app, '/version')['version'])
    get(app, '/today'), get(app, f"/customers/{page['company']['id']}")  # reading is not a change
    assert get(app, '/version')['version'] == seen[2] and len(set(seen)) == 3
    kept = len(get(app, '/changes', limit=50)['items'])
    post(app, '/last-import/undo')
    assert get(app, '/version')['version'] == seen[1] and len(get(app, '/changes', limit=50)['items']) < kept  # the import's changes left with it


def test_joining_records_and_answers_are_followed(app, chosen):
    page = next(p for p in (get(app, f"/customers/{r['id']}") for r in get(app, '/customers')['items']) if len(p['records']) > 1 and any(r['orders'] for r in p['records'][1:]) and p['pitches'])
    record = next(r for r in page['records'][1:] if r['orders'])
    post(app, f"/review/{record['id']}", {'action': 'split', 'reason': 'Not the same company'})
    items = get(app, '/changes', limit=50)['items']
    assert any(c['trigger']['kind'] == 'identity' for c in items)
    post(app, f"/customers/{page['company']['id']}/answers", {'attribute': 'industry', 'value': 'Lighthouse keeping'})
    latest = get(app, '/changes', company_id=page['company']['id'])['items'][0]
    assert latest['trigger']['kind'] in ('answer', 'identity')


def test_a_new_product_is_not_demand(app, chosen):
    page, _ = chosen
    before = get(app, f"/customers/{page['company']['id']}")['pitches']
    done = post(app, '/files/products/import', {'text': 'SKU,Product,Price,Category\nZZ-1,Quite new thing,500,Brand new group\n'})
    assert done['products'] == 1 and done['recommendations']['items'] == [] and done['recommendations']['compared'] > 100
    assert [(p['product_id'], p['score']) for p in get(app, f"/customers/{page['company']['id']}")['pitches']] == [(p['product_id'], p['score']) for p in before]


def test_scores_age_when_read_later(path, chosen):
    page, _ = chosen
    with TestClient(create_app(Settings(path, reference_time='2027-02-28T12:00:00+00:00'))) as later:
        aged = get(later, f"/customers/{page['company']['id']}")
    assert aged['ranking']['input_cutoff'].startswith('2027-02-28') and aged['pitches'][0]['score'] != page['pitches'][0]['score']


def test_a_practice_copy_starts_again_and_the_original_is_only_read(sample, tmp_path):
    source, copy = shutil.copyfile(sample, tmp_path / 'saved.sqlite'), shutil.copyfile(sample, tmp_path / 'practice.sqlite')
    original = source.read_bytes()
    with TestClient(create_app(Settings(copy, reference_time=NOW, allow_changes=True, practice_of=source)), headers=APP) as app:
        assert get(app, '/info')['practice'] is True
        customer, product = get(app, '/customers')['items'][0]['id'], get(app, '/products')['items'][0]
        page = get(app, f'/customers/{customer}')
        for _ in range(2):  # the same steps give the same result each time
            quote(app, page, product)
            seen = get(app, f'/customers/{customer}')['pitches']
            assert get(app, '/changes')['items'] and post(app, '/practice/restart') == {'restarted': True}
            assert get(app, '/changes')['items'] == [] and [p['score'] for p in get(app, f'/customers/{customer}')['pitches']] == [p['score'] for p in page['pitches']]
            first = seen if _ == 0 else first
        assert [p['score'] for p in first] == [p['score'] for p in seen]
    assert source.read_bytes() == original


def test_a_saved_workspace_cannot_be_started_again(app, path, chosen):
    page, product = chosen
    quote(app, page, product)
    assert 'Only a practice copy' in post(app, '/practice/restart', status=422)['detail']
    assert get(app, '/info')['practice'] is False and get(app, '/changes')['items']


def where(app, page, product):
    return get(app, f"/customers/{page['company']['id']}/products/{product['id']}")


def scores(app, page):
    return [(p['product_id'], p['rank'], p['score']) for p in get(app, f"/customers/{page['company']['id']}")['pitches']]


def work_email(app):
    """A customer whose own email domain says who they are, so a visit can be tied to them, and a product they have no score for."""
    for row in get(app, '/customers')['items']:
        page = get(app, f"/customers/{row['id']}")
        for record in page['records']:
            for product in get(app, '/products')['items'] if record['email'] else ():
                if where(app, page, product)['score'] is None:
                    text = visit('probe', NOW, 'view', record['email'], product)
                    done = post(app, '/files/visits/import', {'text': text})
                    post(app, '/last-import/undo')
                    if page['company']['id'] in done['company_ids']:
                        return page, product, record['email']
                    break
    raise AssertionError('The sample has no such customer')


def visit(key, at, action, email, product):
    return f"Visit ID,Time,Action,Email,Product\n{key},{at},{action},{email},{product['name']}\n"


def test_one_product_stands_where_the_list_says(app, chosen):
    page, spare = chosen
    listed = page['pitches'][1]
    found = where(app, page, {'id': listed['product_id']})
    assert (found['rank'], found['score'], found['reason']) == (listed['rank'], listed['score'], None)
    assert sum(f['points'] for f in found['factors']) == pytest.approx(found['score'], abs=.006) and all(0 <= f['points'] <= f['most'] + 1e-9 for f in found['factors'])
    unlisted = next(x for x in (where(app, page, p) for p in get(app, '/products')['items']) if x['rank'] is None)
    assert unlisted['reason']
    for url in (f"/customers/{page['company']['id']}/products/999999999", f"/customers/999999999/products/{spare['id']}"):
        assert app.get(W + url).status_code == 404


def test_each_product_says_what_puts_it_ahead_of_the_next(chosen):
    pitches = chosen[0]['pitches']
    for a, b in zip(pitches, pitches[1:]):
        assert (a['ahead_of']['first'], a['ahead_of']['second']) == (a['product'], b['product'])
        assert a['ahead_of']['difference'] == pytest.approx(a['score'] - b['score'], abs=.006)
        assert sum(f['difference'] for f in a['ahead_of']['factors']) == pytest.approx(a['score'] - b['score'], abs=.03)
    assert pitches[-1]['ahead_of'] is None


def test_the_same_request_again_changes_nothing_and_says_why(app, chosen):
    page, product = chosen
    first = next(p for p in mine(quote(app, page, product), page['company']['id'])['products'] if p['product_id'] == product['id'])
    assert first['same_reason'] is None
    second = next(p for p in mine(quote(app, page, product), page['company']['id'])['products'] if p['product_id'] == product['id'])
    assert second['score_before'] == second['score_after'] == first['score_after'] and second['score_change'] == 0 and 'strongest' in second['same_reason']


def test_a_view_then_an_enquiry_then_a_quote_each_count_for_more(app):
    page, product, email = work_email(app)
    company, seen = page['company']['id'], [0]
    for action in ('view', 'enquiry', 'quote'):
        text = visit(f'live-{action}', NOW, action, email, product)
        row = next(p for p in mine(post(app, '/files/visits/import', {'text': text}), company)['products'] if p['product_id'] == product['id'])
        assert row['triggered'] and [f['key'] for f in row['factors'] if f['before'] != f['after']] == ['browsing']
        seen.append(next(f['after'] for f in row['factors'] if f['key'] == 'browsing'))
    assert seen == sorted(set(seen))
    settled = scores(app, page)
    assert post(app, '/files/visits/check', {'text': text})['already_imported'] == 1
    assert post(app, '/files/visits/import', {'text': text})['recommendations']['items'] == [] and scores(app, page) == settled


def test_a_visit_from_the_future_is_turned_down(app):
    page, product, email = work_email(app)
    before = scores(app, page)
    text = visit('live-later', '2027-01-05T10:00:00+00:00', 'quote', email, product)
    check = post(app, '/files/visits/check', {'text': text})
    assert check['rows'] == 0 and 'future' in check['problems'][0]['message'] and scores(app, page) == before


def test_undoing_an_import_takes_its_effect_with_it(app, chosen):
    page, product = chosen
    before, stood = scores(app, page), where(app, page, product)
    post(app, '/orders/import', invoice(app, page, product))
    assert scores(app, page) != before and get(app, '/changes')['items']
    post(app, '/last-import/undo')
    assert scores(app, page) == before and where(app, page, product) == stood and get(app, '/changes')['items'] == []


def test_a_current_public_record_counts_and_an_expired_one_does_not(app, chosen):
    page, product = chosen
    category, who = where(app, page, product)['category'], contact(page)
    record = lambda title, day: {'text': 'Company,Type,Title,Date,Last seen,Source,Product type,GSTIN,Email,Phone,PIN code\n' + ','.join(
        [who['customer_name'], 'Tender', title, day, day, 'Test register', category, who['gstin'], who['email'], who['phone'], who['pin_code']]) + '\n'}
    before = scores(app, page)
    old = post(app, '/files/records/import', record('Very old tender', '01-01-2020'))
    assert old['records'] == 1 and scores(app, page) == before
    post(app, '/files/records/import', record('Current tender', '28-12-2026'))
    assert where(app, page, product)['score'] > 0 and scores(app, page) != before


def test_a_new_price_never_moves_a_score(app, chosen):
    page, _ = chosen
    before, best = scores(app, page), where(app, page, {'id': page['pitches'][0]['product_id']})
    done = post(app, '/files/products/import', {'text': f"Name,SKU,Price\n{best['product']},{best['sku']},123456\n"})
    assert done['updated'] == 1 and scores(app, page) == before
    assert where(app, page, {'id': best['product_id']})['price_paise'] == '12345600'


def leads(app):
    return {r['id']: (n, r['score']) for n, r in enumerate(get(app, '/leads')['items'], 1)}


def test_a_lead_before_and_after_is_what_lead_discovery_shows(app):
    before = leads(app)
    chosen = next(r for r in get(app, '/leads')['items'][::-1] if r['components'][0]['points'] < 40 and any(x['email'] or x['phone'] for x in get(app, f"/customers/{r['id']}")['records']))
    page, product = get(app, f"/customers/{chosen['id']}"), get(app, '/products')['items'][0]
    result = quote(app, page, product)
    row, after = result['leads']['items'][0], leads(app)
    assert row['company_id'] == chosen['id'] and (row['rank_before'], row['score_before']) == before[chosen['id']] and (row['rank_after'], row['score_after']) == after[chosen['id']]
    assert row['score_change'] == row['score_after'] - row['score_before'] == sum(f['after'] - f['before'] for f in row['factors']) > 0
    assert result['leads']['shifted'] == sum(1 for i in before if i != chosen['id'] and i in after and before[i] != after[i] and before[i][1] == after[i][1])
    # Their first order makes them a customer, so there is no rank left to compare.
    bought = post(app, '/orders/import', invoice(app, page, product))['leads']['items'][0]
    assert (bought['company_id'], bought['movement'], bought['rank_after'], bought['score_change']) == (chosen['id'], 'customer', None, None)
    post(app, '/last-import/undo')
    assert leads(app) == after


def test_a_customers_quote_does_not_move_leads(app, chosen):
    page, product = chosen
    assert quote(app, page, product)['leads']['items'] == []

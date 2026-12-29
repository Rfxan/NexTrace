"""The sales workspace, end to end over the API, on the deliberately conflicting sample accounts."""
import json
import csv
import io
import shutil
import sqlite3
import zipfile
from contextlib import closing
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import PROJECT_ROOT
from app.config import Settings
from app.main import create_app
from app.services import people
from app.access import team_path

NOW = '2026-12-28T12:00:00+00:00'
W = '/api/workspace'
APP = {'x-nextrace-import': '1'}


@pytest.fixture(scope='session')
def sample(tmp_path_factory):
    import sys
    sys.path.insert(0, str(PROJECT_ROOT))
    from enhancement.prepare_showcase import prepare
    path = tmp_path_factory.mktemp('sample') / 'sample.sqlite'
    prepare(path, today=datetime.fromisoformat(NOW))
    return path


@pytest.fixture
def path(sample, tmp_path):
    return shutil.copyfile(sample, tmp_path / 'workspace.sqlite')


@pytest.fixture
def app(path):
    with TestClient(create_app(Settings(path, reference_time=NOW, allow_changes=True)), headers=APP) as client:
        yield client


@pytest.fixture(scope='session')
def reader(sample):
    with TestClient(create_app(Settings(sample, reference_time=NOW)), headers=APP) as client:
        yield client


def get(client, url, **params):
    response = client.get(W + url, params=params)
    assert response.status_code == 200, response.text
    return response.json()


def post(client, url, body=None, status=200):
    response = client.post(W + url, json=body)
    assert response.status_code == status, response.text
    return response.json()


def find(client, name):
    return get(client, '/search', q=name)['companies'][0]['id']


def brief(client, name):
    return get(client, f'/customers/{find(client, name)}')


def count(path, sql, *args):
    with closing(sqlite3.connect(path)) as db:
        return db.execute(sql, args).fetchone()[0]


def fact(page, attribute):
    return next(f for f in page['facts'] if f['attribute'] == attribute)


# Finding a customer ------------------------------------------------------------------------------
@pytest.mark.parametrize('query', ['Lakshmi Automation', 'laxmi automations', 'LAXMI', '55512 30418', '+91 55512-30418', '055512 30418',
                                   'lakshmiautomation.example', 'https://www.lakshmiautomation.example/contact', 'laxmiautomations.blr@gmail.com', 'AALXL4821K'])
def test_one_customer_is_found_by_any_detail(reader, query):
    assert get(reader, '/search', q=query)['companies'][0]['name'] == 'Lakshmi Automation Pvt Ltd'


def test_a_personal_mail_provider_is_not_a_customer(reader):
    assert get(reader, '/search', q='gmail.com')['companies'] == []


def test_pin_search_offers_but_never_applies_a_correction(reader):
    assert get(reader, '/search', q='411026')['kind'] == 'pin'
    wrong = get(reader, '/search', q='411025')
    assert wrong['kind'] == 'pin_unknown' and wrong['suggestions'] == ['411026'] and wrong['companies'] == []


@pytest.mark.parametrize('question,title,check', [
    ('customers in Pune', 'Customers in Pune', lambda r: r['city'] == 'Pune' and r['order_count']),
    ('customers in Bangalore', 'Customers in Bengaluru', lambda r: r['city'] == 'Bengaluru'),
    ('who has gone quiet in Tamil Nadu', 'Companies in Tamil Nadu, Gone quiet', lambda r: r['state'] == 'Tamil Nadu' and r['status'] == 'Gone quiet'),
    ('automotive leads', 'Leads, Automotive', lambda r: r['industry'] == 'Automotive' and not r['order_count'])])
def test_plain_questions(reader, question, title, check):
    assert get(reader, '/search', q=question)['question'] == title
    answer = get(reader, '/ask', q=question)
    assert answer['title'] == title and answer['ignored'] == [] and answer['items'] and all(check(r) for r in answer['items'])


def test_words_it_does_not_understand_are_reported(reader):
    assert get(reader, '/ask', q='profitable customers in Pune')['ignored'] == ['profitable']
    assert get(reader, '/ask', q='cheese')['title'] is None


def test_only_completed_orders_from_this_supplier_count(reader, sample):
    with closing(sqlite3.connect(sample)) as db:
        expected = {i: (n, str(v)) for i, n, v in db.execute('''SELECT l.company_id,COUNT(*),SUM(o.total_paise) FROM orders o JOIN record_links l USING(record_id)
            WHERE o.status IN ('paid','fulfilled') AND l.confidence_status IN ('verified','probable') AND o.order_date<=?
            AND o.seller_company_id=(SELECT id FROM companies WHERE legal_name='Arcvale Components') GROUP BY 1''', (NOW,))}
        assert db.execute("SELECT COUNT(*) FROM orders WHERE status IN ('cancelled','draft')").fetchone()[0] > 50
    shown = {c['id']: (c['order_count'], c['value_paise']) for c in get(reader, '/customers')['items']}
    assert shown == expected
    for i in list(expected)[:15]:
        records = get(reader, f'/customers/{i}')['records']
        assert (sum(r['orders'] for r in records), str(sum(int(r['value_paise']) for r in records))) == expected[i]


# What the brief says -----------------------------------------------------------------------------
def test_one_customer_written_four_ways(reader):
    page = brief(reader, 'Lakshmi Automation')
    assert {r['name'] for r in page['records']} == {'Lakshmi Automation Pvt Ltd', 'Laxmi Automations', 'LAKSHMI AUTOMATION PRIVATE LIMITED', 'M/s Lakshmi Automation'}
    assert page['company']['order_count'] == 5 == sum(r['orders'] for r in page['records'])
    assert all(r['reason'] and .8 <= r['confidence'] < 1 for r in page['records'])


def test_disagreement_is_shown_and_lowers_confidence(reader):
    page = brief(reader, 'Lakshmi Automation')
    size = fact(page, 'company_size')
    assert size['state'] == 'disputed' and [v['value'] for v in size['values']] == ['51-200', '11-50']
    assert size['values'][0]['confidence'] < fact(brief(reader, 'Kaveri Robotics'), 'company_size')['values'][0]['confidence']
    assert fact(page, 'gstin')['state'] == 'confirmed'  # two states, one PAN: not a conflict
    assert page['pitch']['ask'] and page['pitch']['careful'].startswith('Industry:')


def test_independent_agreement_raises_confidence(reader):
    industry = fact(brief(reader, 'Meru Instruments'), 'industry')
    assert industry['state'] == 'confirmed' and len(industry['values'][0]['sources']) == 2
    assert industry['values'][0]['confidence'] > max(s['weight'] for s in industry['values'][0]['sources'])


def test_unknown_old_and_weak_facts_say_so(reader):
    assert fact(brief(reader, 'Meru Instruments'), 'company_size')['state'] in ('weak', 'old')
    assert fact(brief(reader, 'Surya Test'), 'industry')['state'] == 'weak'


def test_mistyped_pin_is_questioned(reader):
    assert 'Did they mean 411026?' in brief(reader, 'Surya Test')['warnings'][0]['text']


def test_shared_office_address_never_identifies_a_visitor(sample):
    with closing(sqlite3.connect(sample)) as db:
        visits = dict((k, (c, r)) for k, c, r in db.execute("SELECT external_key,company_id,resolution_reason FROM sessions WHERE external_key LIKE 'story-v%'"))
    assert visits['story-v3'] == (None, 'The internet address is shared by 2 companies')
    assert visits['story-v4'][0] == visits['story-v1'][0]


def test_visits_and_leads_only_count_this_suppliers_products(reader, sample):
    offered = {p['name'] for p in get(reader, '/products')['items']}
    for lead in get(reader, '/leads')['items'][:10]:
        page = get(reader, f"/customers/{lead['id']}")
        assert page['company']['order_count'] == 0 and {b['product'] for b in page['browsing']} <= offered


def test_segments_agree_with_leads_today_and_their_own_filters(reader):
    everyone = get(reader, '/visits')['items']
    assert {r['id']: r['lead_score'] for r in everyone if r['lead_score']} == {r['id']: r['score'] for r in get(reader, '/leads')['items']}
    assert not any(r['order_count'] and r['lead_score'] for r in everyone)
    reasons = {r['id']: r['action'] for r in everyone if r['action']}
    # Today shows a mix of reasons, so only its first is always the most urgent one for that company.
    today = get(reader, '/today')['actions']
    assert {a['company_id'] for a in today} <= set(reasons)
    first = reasons[today[0]['company_id']]
    assert (first['rank'], first['kind'], first['reason']) == (0, today[0]['kind'], today[0]['reason'])
    for name, field in (('city', 'cities'), ('category', 'categories')):
        value = next(r[field][0] for r in everyone if r[field])
        assert {r['id'] for r in get(reader, '/visits', **{name: value})['items']} == {r['id'] for r in everyone if value in r[field]}


# Decisions by a person ---------------------------------------------------------------------------
def test_buyer_order_waits_until_someone_decides(app):
    queue = get(app, '/review')
    item = next(i for i in queue['items'] if i['record']['name'] == 'Rakesh Kumar')
    assert item['kind'] == 'unplaced' and item['candidates'][0]['same'] and int(queue['value_waiting_paise']) >= int(item['record']['value_paise']) > 0
    target, before = item['candidates'][0]['company_id'], brief(app, 'Meru Instruments')['company']
    result = post(app, f"/review/{item['record']['id']}", {'action': 'join', 'company_id': target, 'reason': 'Rakesh is their buyer'})
    after = get(app, f'/customers/{target}')
    assert result['company_id'] == target and after['company']['order_count'] == before['order_count'] + 1
    assert int(after['company']['value_paise']) == int(before['value_paise']) + int(item['record']['value_paise'])
    assert next(r for r in after['records'] if r['name'] == 'Rakesh Kumar')['status'] == 'verified'
    assert all(i['record']['id'] != item['record']['id'] for i in get(app, '/review')['items'])
    post(app, f"/review/{item['record']['id']}", {'action': 'join', 'company_id': target, 'reason': 'again'}, 422)


def test_keeping_a_record_separate_is_remembered(app, path):
    item = next(i for i in get(app, '/review')['items'] if i['record']['name'] == 'Rakesh Kumar')
    target = item['candidates'][0]['company_id']
    result = post(app, f"/review/{item['record']['id']}", {'action': 'separate', 'company_id': target, 'reason': 'Personal purchase'})
    assert result['company_id'] not in (None, target) and result['company'] == 'Rakesh Kumar'
    assert count(path, "SELECT COUNT(*) FROM identity_matches WHERE status='needs_review' AND ? IN (record_a,record_b)", item['record']['id']) == 0


def test_a_wrong_join_is_recognised_and_moved(app):
    item = get(app, '/review')['items'][0]
    assert item['kind'] == 'wrong_join' and item['record']['name'] == 'Nandi Machines'
    wrong, right = item['current']['company_id'], item['candidates'][0]['company_id']
    before, page = get(app, f'/customers/{right}')['company'], get(app, f'/customers/{wrong}')
    assert page['warnings'][0]['kind'] == 'join'
    post(app, f"/review/{item['record']['id']}", {'action': 'move', 'company_id': right, 'reason': 'Same phone and address as the dealer'})
    after = get(app, f'/customers/{right}')['company']
    assert after['order_count'] == before['order_count'] + 2
    fixed = get(app, f'/customers/{wrong}')
    assert fixed['company']['order_count'] == page['company']['order_count'] - 2 and all(w['kind'] != 'join' for w in fixed['warnings'])


def test_splitting_moves_the_orders_and_survives_new_imports(app, path):
    page = brief(app, 'Lakshmi Automation')
    hosur = next(r for r in page['records'] if r['pin_code'] == '635109')
    result = post(app, f"/review/{hosur['id']}", {'action': 'split', 'reason': 'Run by a different owner'})
    assert result['company_id'] != page['company']['id']
    assert count(path, "SELECT COUNT(*) FROM identity_matches WHERE ? IN (record_a,record_b) AND status='rejected' AND reviewed_at IS NOT NULL", hosur['id']) == 3
    assert count(path, "SELECT COUNT(*) FROM identity_matches WHERE ? IN (record_a,record_b) AND status='accepted'", hosur['id']) == 0
    post(app, '/orders/import', {'text': 'Order no,Date,Customer,Product,Qty\nN-1,28-12-2026,Unrelated Pumps,' + get(app, '/products')['items'][0]['name'] + ',1'})
    assert get(app, f"/customers/{page['company']['id']}")['company']['order_count'] == 4
    assert get(app, f"/customers/{result['company_id']}")['company']['order_count'] == 1


def test_only_real_decisions_are_asked(app):
    review = get(app, '/review')
    assert {i['record']['name'] for i in review['items']} == {'Nandi Machines', 'Rakesh Kumar'} and get(app, '/data')['to_review'] == 2
    assert any('Kaveri' in i['record']['name'] for i in review['kept_apart'])
    for i in review['kept_apart']:
        assert i['current']['company_id'] not in {c['company_id'] for c in i['candidates']}


def test_look_alikes_get_pages_at_once_and_one_answer_settles_the_pair(app):
    product = get(app, '/products')['items'][0]['name']
    lines = [f'L-{n},27-12-2026,{name},{phone},"{address}",641021,{product},1' for n, (name, phone, address) in enumerate([
        ('Tejaswini Robotics', '9811100001', '4 Mill Road, Coimbatore'), ('Tejaswni Robotics Pvt Ltd', '9811100002', '90 Lake View, Coimbatore'), ('M/s Tejaswini Robotics', '9811100001', '')])]
    done = post(app, '/orders/import', {'text': 'Order no,Date,Customer,Phone,Address,PIN,Product,Qty\n' + '\n'.join(lines)})
    assert [c['outcome'] for c in done['customers']].count('review') == 0
    pairs = lambda: [i for i in get(app, '/review')['items'] if i['record']['name'].startswith(('Tejas', 'M/s Tejas'))]
    pair, = pairs()
    assert pair['kind'] == 'related'
    body = {'items': [{'record_id': pair['record']['id'], 'company_id': pair['candidates'][0]['company_id']}]}
    assert post(app, '/review/separate', body) == {'settled': 1, 'already_decided': 0, 'new_pages': 0}
    assert not pairs()
    post(app, '/orders/import', {'text': f'Order no,Date,Customer,Phone,Address,PIN,Product,Qty\nL-9,28-12-2026,TEJASWINI ROBOTICS PVT LTD,9811100001,,641021,{product},1'})
    assert not pairs()  # a later record of the same customer does not bring the question back


def test_different_gstins_cannot_be_joined_by_hand(app):
    pair = next(i for i in get(app, '/review')['kept_apart'] if 'Kaveri' in i['record']['name'])
    post(app, f"/review/{pair['record']['id']}", {'action': 'join', 'company_id': pair['candidates'][0]['company_id'], 'reason': 'try'}, 422)


# New orders and enquiries ------------------------------------------------------------------------
def test_sample_file_shows_every_outcome(app):
    text = app.get(W + '/orders/sample').text
    assert len(list(csv.reader(io.StringIO(text)))) == 7
    checked = post(app, '/orders/check', {'text': text})
    assert checked['orders'] == 4 and [p['line'] for p in checked['problems']] == [6, 7] and 'Did you mean' in checked['problems'][0]['message']
    lakshmi = brief(app, 'Lakshmi Automation')['company']
    result = post(app, '/orders/import', {'text': text})
    outcomes = {c['written_as']: c for c in result['customers']}
    assert outcomes['M/s Laxmi Automation']['outcome'] == 'joined' and outcomes['M/s Laxmi Automation']['company'] == 'Lakshmi Automation Pvt Ltd'
    assert outcomes['Vayuna Drone Labs Pvt Ltd']['outcome'] == 'opened' and outcomes['Suresh Patil']['outcome'] == 'review'
    change = outcomes['M/s Laxmi Automation']
    assert (change['before']['orders'], change['after']['orders']) == (lakshmi['order_count'], lakshmi['order_count'] + 1)
    new = brief(app, 'Vayuna Drone Labs')
    assert new['company']['city'] == 'Pune' and new['company']['order_count'] == 1 and new['company']['status'] == 'Active'
    assert (fact(new, 'industry')['state'], fact(new, 'industry')['values'][0]['value']) == ('guess', 'Drones')
    assert fact(new, 'company_size') == {'attribute': 'company_size', 'label': 'Number of people', 'state': 'unknown', 'values': [], 'note': 'No source has told us this yet'}
    again = post(app, '/orders/import', {'text': text})
    assert again['orders'] == 0 and brief(app, 'Lakshmi Automation')['company']['order_count'] == lakshmi['order_count'] + 1


def test_import_reaches_other_accounts_only_through_similar_customers(app, path):
    product = get(app, '/products')['items'][0]['name']
    def kept():
        with closing(sqlite3.connect(path)) as db:
            rows = db.execute("SELECT company_id,product_id,components FROM opportunities WHERE company_id<1100 AND status='inferred' ORDER BY 1,2").fetchall()
        return {(c, p): {k: v for k, v in json.loads(parts).items() if k != 'peers'} for c, p, parts in rows}
    before = kept()
    post(app, '/orders/import', {'text': f'Order no,Date,Customer,Phone,Product,Qty\nN-1,28-12-2026,Unrelated Pumps,55533 11111,{product},1'})
    after = kept()
    both = before.keys() & after.keys()
    # A new customer can move the value that makes others count as similar. Everything else about another account only ages:
    # the sample was scored at the start of the day and this import is at noon.
    assert len(both) > .9 * len(before)
    assert all(before[k][part] * .5 ** (.5 / 20) <= after[k][part] <= before[k][part] for k in both for part in before[k])


@pytest.mark.parametrize('text,message', [
    ('', None), ('a,b\n1,2', 'Missing column: order number, order date, customer name, product, quantity'), ('Date,Qty\n', 'Missing column')])
def test_unusable_files(app, text, message):
    response = app.post(W + '/orders/check', json={'text': text})
    assert response.status_code == 422 and (message is None or message in response.json()['detail'])


def test_bad_lines_are_refused_with_reasons(app):
    product = get(app, '/products')['items'][0]['name']
    rows = ['Invoice No;Invoice Date;Party Name;GST No;Item;Qty;Rate', f'1;29-12-2026;Future Co;;{product};1;10', f'2;1/2/2026;;;{product};1;10', f'3;1/2/2026;Zero Co;;{product};0;10',
            f'4;1/2/2026;Good Co;29ABCDE1234F1Z5;{product};2 Nos;₹1,250.50', f'5;1/2/2026;Odd Co;;{product};1;ten', '5;1/2/2026;Odd Co;;Nothing like it;1;10']
    checked = post(app, '/orders/check', {'text': '\n'.join(rows)})
    assert checked['orders'] == 1 and checked['value_paise'] == '250100' and {p['line'] for p in checked['problems']} == {2, 3, 4, 6, 7}
    assert 'check digit' in checked['warnings'][0]['message']
    post(app, '/orders/import', {'text': '\n'.join(rows)})
    changed = post(app, '/orders/check', {'text': rows[0] + f'\n4;1/2/2026;Good Co;;{product};9;1250.50'})
    assert changed['orders'] == 0 and 'imported before' in changed['problems'][0]['message']


def test_an_enquiry_reaches_the_right_account_at_once(app):
    product = get(app, '/products')['items'][3]
    body = {'customer_name': 'Kaveri Robotics', 'phone': '055514 77120', 'email': 'office@kaverirobotics.example', 'product_id': product['id']}
    result = post(app, '/enquiries', body)
    page = brief(app, 'Kaveri Robotics')
    assert result['customers'][0]['company_id'] == page['company']['id'] and product['name'] in page['pitch']['why'] and 'today' in page['pitch']['why']
    unsure = post(app, '/enquiries', {'customer_name': 'Meena Iyer', 'phone': '55514 77120', 'address': '2nd Floor, 88 Industrial Suburb, Mysuru', 'product_id': product['id']})
    assert unsure['customers'][0]['outcome'] == 'review' and unsure['customers'][0]['company_id'] is None
    post(app, '/enquiries', {'customer_name': 'Test Co', 'product_id': 999999}, 422)


# Sources and people ------------------------------------------------------------------------------
def test_an_unreachable_source_lowers_confidence_and_recovers(app):
    before = brief(app, 'Lakshmi Automation')
    erp = next(s for s in get(app, '/data')['sources'] if s['name'] == 'ERP A')
    set_status = lambda status: app.put(f"{W}/sources/{erp['id']}", json={'status': status})
    assert set_status('unreachable').json()['companies_affected'] > 50
    during = brief(app, 'Lakshmi Automation')
    assert fact(during, 'gstin')['values'][0]['confidence'] < fact(before, 'gstin')['values'][0]['confidence']
    assert any(w['kind'] == 'source' for w in during['warnings']) and during['company']['order_count'] == before['company']['order_count']
    set_status('available')
    assert fact(brief(app, 'Lakshmi Automation'), 'gstin') == fact(before, 'gstin')
    assert set_status('broken').status_code == 422


def test_a_person_is_found_and_fully_deleted(app, path):
    email = 'laxmiautomations.blr@gmail.com'
    assert email.encode() in path.read_bytes()
    before, others = brief(app, 'Lakshmi Automation')['company'], count(path, 'SELECT COUNT(*) FROM opportunities')
    assert [f['kind'] for f in post(app, '/people/find', {'query': email.upper()})['items']] == ['record']
    assert post(app, '/people/delete', {'query': email})['cleaned_records'] == 1
    assert post(app, '/people/find', {'query': email})['items'] == []
    for suffix in ('', '-wal'):
        file = path.with_name(path.name + suffix)
        assert not file.exists() or email.encode() not in file.read_bytes()
    assert brief(app, 'Lakshmi Automation')['company']['order_count'] == before['order_count']
    assert count(path, 'SELECT COUNT(*) FROM opportunities') >= others - 5
    post(app, '/people/delete', {'query': email}, 422)


HEADINGS = 'Order number,Date,Customer name,GSTIN,Phone,Email,Address,PIN,Shipping address,Shipping PIN,Product,Quantity,Unit price\n'


def left_of(path, *words):
    """Tables, in either database, that still hold any of these words."""
    found = set()
    for file in (path, path.with_suffix('.workspace.sqlite')):
        if file.exists():
            with closing(sqlite3.connect(file)) as db:
                for name, in db.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall():
                    if any(w in ' '.join(map(str, row)).casefold() for row in db.execute(f'SELECT * FROM "{name}"') for w in words):
                        found.add(name)
    return found


def test_a_real_shaped_export_is_read_by_item_code(app, path):
    """Lessons from 541,909 real invoice lines: codes with several names, shared names, returns, times in dates and lines with no customer."""
    listed = 'Item Code,Item Name,Rate\nRX-1,Relay board,250\nRX-2,Relay board,310\nRX-3,Panel meter,900\nrx-3,Panel meter old,850\n'
    checked = post(app, '/files/products/check', {'text': listed})
    assert checked['rows'] == 3 and checked['problem_count'] == 1 and 'already on line 4' in checked['problems'][0]['message']
    post(app, '/files/products/import', {'text': listed})
    heads = 'Invoice No,Invoice Date,Party Name,Mobile,PIN Code,Item Code,Item Name,Qty,Rate\n'
    lines = ['R1,03-12-2026 08:26,Kiran Panels,9811100011,560058,RX-2,wrongly marked carton,2,310', 'R1,03-12-2026 08:27,Kiran Panels,9811100011,560058,RX-1,RELAY BOARD GREEN,1,250',
             'R2,04-12-2026 10:00,Kiran Panels,9811100011,560058,RX-3,Panel meter,-1,900'] + [f'R{n},05-12-2026,,,,RX-1,Relay board,1,250' for n in range(3, 15)]
    checked = post(app, '/orders/check', {'text': heads + '\n'.join(lines)})
    assert (checked['orders'], checked['value_paise'], checked['problem_count']) == (1, '87000', 12)
    assert [(k['count'], k['line'], k['message']) for k in checked['problem_kinds']] == [(12, 5, 'Customer name is missing')]
    assert checked['warnings'][0]['important'] and '0 of 1 line' in checked['warnings'][0]['message'] and 'do not subtract' in checked['warnings'][0]['message']
    # Without the code, a name two products share is refused, never guessed.
    checked = post(app, '/orders/check', {'text': 'Invoice No,Invoice Date,Party Name,Item Name,Qty\nS1,03-12-2026,Kiran Panels,Relay board,1\n'})
    assert checked['orders'] == 0 and '2 products have this name' in checked['problems'][0]['message']


def test_returns_come_off_the_order_they_belong_to(app):
    item, other = (p['name'] for p in get(app, '/products')['items'][:2])
    line = lambda n, day, name, product, quantity, price=100: f'{n},{day:02d}-12-2026,{name},9811100044,"{product}",{quantity},{price}\n'
    text = 'Invoice No,Invoice Date,Party Name,Mobile,Item,Qty,Rate\n' + line('T1', 1, 'Asha Fittings', item, 10) + line('T1', 1, 'Asha Fittings', other, 1) \
        + line('T2', 5, 'Asha Fittings', item, 4) + line('T3', 6, 'Asha Fittings', other, 80995) \
        + line('CR1', 6, 'Asha Fittings', other, -80995) + line('CR2', 7, 'ASHA FITTINGS', item, -5) + line('CR3', 2, 'Someone Else', item, -1) + line('CR4', 8, 'Asha Fittings', item, -50)
    checked = post(app, '/orders/check', {'text': text})
    # T3 was cancelled the same day. Five came back: the four from T2 first, then one from T1. The rest fit nothing.
    assert [(o['order_number'], o['value_paise']) for o in checked['preview']] == [('T1', '100000')]
    note = checked['warnings'][0]['message']
    assert '2 of 4 lines were taken off' in note and '2 orders were cancelled in full' in note and 'The other 2 fit no order' in note
    assert post(app, '/orders/import', {'text': text})['orders'] == 1
    assert post(app, '/orders/check', {'text': text})['already_imported'] == 1  # the same file again changes nothing


def export(*rows):
    out = io.StringIO()
    csv.writer(out).writerows(rows)
    return out.getvalue()


def test_exports_from_shopify_zoho_and_tally_become_one_customer(app):
    """The column names each system really uses. The same buyer comes from all three, with a cancelled order in each."""
    from nextrace.matching import gstin_checksum
    one, two = (p['name'] for p in get(app, '/products')['items'][:2])
    gstin = '29AAAXK1234A1Z' + gstin_checksum('29AAAXK1234A1Z')
    shop = ['Name', 'Email', 'Financial Status', 'Created at', 'Lineitem quantity', 'Lineitem name', 'Lineitem price', 'Lineitem sku', 'Billing Name', 'Billing Street', 'Billing Company',
            'Billing Zip', 'Billing Phone', 'Shipping Street', 'Shipping Zip', 'Cancelled at']
    buyer = ['Rakesh Kumar', 'Plot 5, Peenya', 'Kaveri Shapes Pvt Ltd', "'560058", '+91 98111 00061', 'Gate 2, Bommasandra', "'560099"]
    shopify = export(shop, ['#1001', 'buy@kaverishapes.example', 'paid', '2026-12-01 11:02:00 +0530', '2', one, '1500.00', '', *buyer, ''],
                     ['#1001', 'buy@kaverishapes.example', '', '2026-12-01 11:02:00 +0530', '1', two, '1000.00', '', *[''] * 8],
                     ['#1002', 'buy@kaverishapes.example', 'voided', '2026-12-02 09:00:00 +0530', '9', one, '1500.00', '', *buyer, '2026-12-02 10:00:00 +0530'])
    books = ['Invoice Date', 'Invoice Number', 'Invoice Status', 'Customer Name', 'GST Identification Number (GSTIN)', 'Item Name', 'Quantity', 'Item Price', 'HSN/SAC', 'Billing Address',
             'Billing Code', 'Shipping Code', 'Primary Contact EmailID', 'Primary Contact Mobile']
    person = ['Plot 5, Peenya', '560058', '560099', 'buy@kaverishapes.example', '9811100061']
    zoho = export(books, ['2026-12-03', 'INV-1', 'Closed', 'KAVERI SHAPES PRIVATE LIMITED', gstin, one, '3.00', '1400.000', '', *person], ['2026-12-04', 'INV-2', 'Void', 'KAVERI SHAPES PRIVATE LIMITED', gstin, one, '7.00', '1400.000', '', *person])
    register = ['Date', 'Particulars', 'Voucher Type', 'Voucher No.', 'GSTIN/UIN', 'Quantity', 'Rate', 'Value', 'Gross Total', 'C GST']
    tally = export(['Arcvale Components'], ['Sales Register'], ['1-Apr-26 to 31-Dec-26'], [], register, ['5-Dec-26', 'Kaveri Shapes', 'Sales', '101', gstin, '5 Nos', '', '7,000.00', '8,260.00', '630.00'],
                   ['', one, '', '', '', '4 Nos', '1,500.00/Nos', '6,000.00', '', ''], ['', two, '', '', '', '1 Nos', '1,000.00/Nos', '1,000.00', '', ''], ['', 'CGST 9%', '', '', '', '', '', '630.00', '', ''],
                   ['6-Dec-26', '(cancelled )', 'Sales', '102', *[''] * 6], ['7-Dec-26', 'Kaveri Shapes', 'Sales', '103', gstin, '', '', '', '500.00', ''], ['', 'Grand Total', '', '', '', '5 Nos', '', '7,000.00', '8,760.00', ''])
    for text, value in ((shopify, 400000), (zoho, 420000), (tally, 700000)):
        checked = post(app, '/orders/check', {'text': text})
        assert (checked['orders'], checked['value_paise']) == (1, str(value)), checked
        assert '1 order is marked cancelled, void, draft or refunded' in checked['warnings'][0]['message']
        assert [p['message'][:27] for p in checked['problems']] == (['This invoice lists no items'] if text is tally else [])
        post(app, '/orders/import', {'text': text})
    rows = [c for c in get(app, '/customers')['items'] if 'shapes' in c['name'].lower()]
    assert [(c['order_count'], c['value_paise']) for c in rows] == [(3, '1520000')]
    # Voided after it was imported: it still counts, and the check says so.
    voided = post(app, '/orders/check', {'text': shopify.replace('paid', 'voided')})
    assert '1 of them came in earlier as sales' in voided['warnings'][0]['message']


def test_excel_workbooks_are_read_like_any_other_file(app):
    """A price list and a Tally register as .xlsx, with dates and '2 Nos' kept as formatted numbers and title rows on top."""
    files = Path(__file__).parent / 'files'
    read = lambda raw: app.post(W + '/files/excel', content=raw)
    prices, register = (read((files / f).read_bytes()).json() for f in ('price-list.xlsx', 'tally-register.xlsx'))
    assert (prices['sheet'], prices['other_sheets']) == ('Price list', []) and register['other_sheets'] == ['Notes']  # a hidden sheet is not mentioned
    assert post(app, '/files/products/import', {'text': prices['text']})['products'] == 2
    checked = post(app, '/orders/check', {'text': register['text']})
    assert (checked['orders'], checked['value_paise'], checked['problems'], [o['order_date'] for o in checked['preview']]) == (2, '850000', [], ['2026-12-01', '2026-12-12'])
    # Problems are named by Excel's own row numbers.
    assert post(app, '/orders/check', {'text': register['text'].replace('Sheet clamp', 'Sheet hinge')})['problems'][0]['line'] == 8
    good = (files / 'tally-register.xlsx').read_bytes()
    entity = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(good)) as old, zipfile.ZipFile(entity, 'w') as new:
        for name in old.namelist():
            new.writestr(name, b'<!DOCTYPE a [<!ENTITY a "aa">]><worksheet>&a;</worksheet>' if name.endswith('sheet1.xml') else old.read(name))
    for raw, words in ((good[:2000], 'damaged or protected'), (b'PK\x03\x04workbook', 'damaged or protected'), (entity.getvalue(), 'not a normal Excel file')):
        answer = read(raw)
        assert answer.status_code == 422 and words in answer.json()['detail']


def contents(path):
    """Every table and row, to compare a workspace before and after."""
    with closing(sqlite3.connect(path)) as db:
        return list(db.iterdump())


def copies(path):
    return sorted(f.name for f in path.parent.glob('*.before-import*'))


@pytest.mark.parametrize('kind', ['orders', 'products', 'visits', 'records'])
def test_the_last_file_can_be_undone_completely(app, path, kind):
    route = '/orders' if kind == 'orders' else f'/files/{kind}'
    from nextrace.db import connect_for_changes
    connect_for_changes(path).dispose()  # adds the indexes that the first change of any kind adds
    before = contents(path)
    assert get(app, '/last-import') == {'import': None}
    text = app.get(W + route + '/sample').text
    post(app, route + '/import', {'text': text})
    assert contents(path) != before
    added = get(app, '/last-import')['import']
    assert added['kind'] == kind and added['count'] > 0
    assert post(app, '/last-import/undo')['count'] == added['count']
    assert contents(path) == before and copies(path) == [] and get(app, '/last-import') == {'import': None}
    assert 'no import to undo' in post(app, '/last-import/undo', status=422)['detail']
    post(app, route + '/import', {'text': text})  # the right file can go in afterwards


def test_undo_is_offered_only_until_something_else_changes(app, path):
    text = app.get(W + '/orders/sample').text
    result = post(app, '/orders/import', {'text': text})
    post(app, '/orders/import', {'text': text})  # nothing new in it, so the first import can still be undone
    assert get(app, '/last-import')['import']['count'] == result['orders']
    # A lead note on a company that the undo removes must not pass to a later company with the same number.
    new = next(c['company_id'] for c in result['customers'] if c['outcome'] == 'opened')
    assert app.put(W + f'/leads/{new}', json={'stage': 'contacted', 'owner': 'Asha', 'note': 'called', 'follow_up': None}).status_code == 200
    post(app, '/last-import/undo')
    with closing(sqlite3.connect(path.with_suffix('.workspace.sqlite'))) as db:
        assert db.execute('SELECT COUNT(*) FROM leads WHERE company_id=?', (new,)).fetchone()[0] == 0
    post(app, '/orders/import', {'text': text})
    post(app, '/enquiries', {'customer_name': 'Undo Test Works', 'phone': '9811100099'})
    assert get(app, '/last-import') == {'import': None} and copies(path) == []


def test_a_connected_system_ends_the_undo_only_when_it_adds_something(app, path):
    key = {'authorization': 'Bearer ' + post(app, '/connections', {'name': 'Store'})['key']}
    send = lambda sku: app.post('/api/connect/products', json={'rows': [{'name': f'Undo part {sku}', 'sku': sku, 'price': 900}]}, headers=key).json()['added']
    assert send('UL-1') == 1
    post(app, '/orders/import', {'text': app.get(W + '/orders/sample').text})
    assert send('UL-1') == 0 and get(app, '/last-import')['import']
    assert send('UL-2') == 1 and get(app, '/last-import') == {'import': None}


def test_a_deleted_person_is_not_kept_in_the_undo_copy(app, path):
    post(app, '/orders/import', {'text': app.get(W + '/orders/sample').text})
    assert len(copies(path)) == 2
    post(app, '/people/delete', {'query': 'suresh.p.sample@gmail.com', 'whole_customer': True})
    assert copies(path) == [] and left_of(path, 'suresh.p.sample@gmail.com') == set()


def test_a_failed_import_leaves_no_undo_copy(app, path, monkeypatch):
    from nextrace import updates
    text = app.get(W + '/orders/sample').text
    def broken(*_, **__):
        raise ValueError('the disk is full')
    monkeypatch.setattr(updates, 'import_orders', broken)
    post(app, '/orders/import', {'text': text}, 422)
    assert copies(path) == [] and get(app, '/last-import') == {'import': None}


def test_a_change_that_is_refused_keeps_the_undo(app, path):
    text = app.get(W + '/orders/sample').text
    post(app, '/orders/import', {'text': text})
    offered = get(app, '/last-import')
    record = next(i['record']['id'] for i in get(app, '/review')['items'])
    post(app, '/orders/check', {'text': text})
    get(app, '/review'), get(app, '/evaluation/what-to-sell')
    post(app, '/enquiries', {'customer_name': '  '}, 422)
    post(app, '/enquiries', {'customer_name': 'Undo Test Works', 'phone': '9811100099', 'product_id': 999_999_999}, 422)
    post(app, f'/review/{record}', {'action': 'join', 'company_id': 999_999_999, 'reason': 'No such customer'}, 422)
    assert offered['import'] and get(app, '/last-import') == offered and len(copies(path)) == 2
    post(app, '/last-import/undo')


def test_a_second_import_that_fails_keeps_the_first_undo(app, path, monkeypatch):
    from nextrace import updates
    post(app, '/orders/import', {'text': app.get(W + '/orders/sample').text})
    before, offered = contents(path), get(app, '/last-import')
    with monkeypatch.context() as broken:
        broken.setattr(updates, 'import_products', lambda *_, **__: (_ for _ in ()).throw(ValueError('the disk is full')))
        post(app, '/files/products/import', {'text': 'SKU,Product,Price\nQQ-1,Not stored,500\n'}, 422)
    assert contents(path) == before and get(app, '/last-import') == offered and len(copies(path)) == 2
    post(app, '/files/products/import', {'text': 'SKU,Product,Price\nQQ-1,Stored,500\n'})
    assert get(app, '/last-import')['import']['kind'] == 'products'
    post(app, '/last-import/undo')
    assert contents(path) == before  # only the second file came out


def test_an_undo_set_aside_by_a_crash_is_never_used(app, path):
    from app.services import undo
    post(app, '/orders/import', {'text': app.get(W + '/orders/sample').text})
    undo.files(path)[1].replace(undo.held_note(path))  # the program stopped while saving something else
    assert get(app, '/last-import') == {'import': None}
    post(app, '/last-import/undo', status=422)
    post(app, '/enquiries', {'customer_name': 'After A Crash Works', 'phone': '9811100098'})
    assert copies(path) == []


def test_the_sample_workspace_never_locks_its_owner_out(path):
    import start
    from app.services import people
    settings = Settings(path, reference_time=NOW, allow_changes=True)
    store = team_path(settings)
    first, second = start.sample_sign_in(store, True), start.sample_sign_in(store, True)
    assert first != second and len(second) >= 12
    with TestClient(create_app(settings), headers=APP) as client:
        assert client.get(W + '/today').status_code == 401
        assert client.post('/api/session', json={'name': 'demo', 'password': first}).status_code == 401
        assert client.post('/api/session', json={'name': 'demo', 'password': second}).status_code == 200
        assert start.sample_sign_in(store, False) is None and not people.has_people(store)
        client.cookies.clear()
        assert client.get(W + '/today').status_code == 200  # opened on this computer again, with no password
        people.set_person(store, 'Asha', 'correct horse', 'manager')
        start.sample_sign_in(store, False)
        assert client.get(W + '/today').status_code == 401  # someone's own account is kept


@pytest.mark.parametrize('taken', ['127.0.0.1', '0.0.0.0'])
def test_two_copies_never_share_a_port(taken):
    import socket
    import start
    with socket.socket() as busy:
        busy.bind((taken, 0))
        busy.listen()
        port = busy.getsockname()[1]
        assert start.free_port(port) != port


def test_a_tally_day_book_counts_only_sales(app):
    """Purchases, receipts and sales orders sit beside the invoices, and a credit note is written with a positive quantity."""
    post(app, '/files/products/import', {'text': 'Item Name,Rate\nDay book bracket,1500\n'})
    voucher = lambda day, who, kind, number, qty: f'{day}-12-2026,{who},{kind},{number},{qty} Nos,,\n,Day book bracket,,,{qty} Nos,1500.00/Nos,\n'
    book = 'Date,Particulars,Vch Type,Vch No.,Quantity,Rate,Value\n' + ''.join((
        voucher('01', 'Daybook Sheets Pvt Ltd', 'Sales', 'DB1', 3), voucher('02', 'Steel Supplier Pvt Ltd', 'Purchase - Local', 'DB1', 10),
        '03-12-2026,Daybook Sheets Pvt Ltd,Receipt,DB2,,,4500\n', voucher('04', 'Daybook Sheets Pvt Ltd', 'Credit Note', 'DB3', 1),
        voucher('05', 'Daybook Works Pvt Ltd', 'Sales Order', 'DB4', 2), voucher('06', 'Daybook Works Pvt Ltd', 'Tax Invoice', 'DB4', 2)))
    checked = post(app, '/orders/check', {'text': book})
    assert [(o['customer'], o['order_date']) for o in checked['preview']] == [('Daybook Sheets Pvt Ltd', '2026-12-01'), ('Daybook Works Pvt Ltd', '2026-12-06')]
    assert (checked['value_paise'], checked['problems']) == ('600000', [])  # (3 - 1) and 2, at Rs 1,500
    notes = ' '.join(w['message'] for w in checked['warnings'])
    assert '3 vouchers are not sales and were left out: Purchase - Local, Receipt, Sales Order' in notes and '1 of 1 line was taken off' in notes
    # A sales order book on its own is a list of orders.
    only = book.splitlines()[0] + '\n' + voucher('05', 'Daybook Works Pvt Ltd', 'Sales Order', 'DB4', 2)
    assert post(app, '/orders/check', {'text': only})['orders'] == 1


def test_a_register_without_items_says_what_to_change_in_tally(app):
    ask = lambda text: app.post(W + '/orders/check', json={'text': text})
    plain = ask('Date,Particulars,Voucher Type,Voucher No.,GSTIN/UIN,Gross Total,Sale of Brackets\n01-12-2026,Daybook Sheets,Sales,1,,4500,4500\n')
    assert plain.status_code == 422 and 'press F12' in plain.json()['detail'] and 'Show Inventory Details to Yes' in plain.json()['detail']
    bought = ask('Date,Particulars,GSTIN/UIN,Voucher No.,Supplier Invoice No.,Taxable Value\n01-12-2026,Steel Supplier,,1,55,4500\n')
    assert bought.status_code == 422 and 'purchase register' in bought.json()['detail']


def test_later_items_of_a_shopify_order_may_leave_the_date_blank(app):
    post(app, '/files/products/import', {'text': 'Item Name,Rate\nBlank date bracket,100\nBlank date clamp,200\n'})
    checked = post(app, '/orders/check', {'text': 'Name,Created at,Lineitem quantity,Lineitem name,Lineitem price,Billing Name\n'
                   '#BD1,2026-12-01 10:00:00 +0530,1,Blank date bracket,100.00,Daybook Sheets\n#BD1,,2,Blank date clamp,200.00,\n'})
    assert (checked['orders'], checked['value_paise'], checked['problems']) == (1, '50000', [])


def test_product_lists_from_shopify_and_zoho(app):
    shopify = export(['Handle', 'Title', 'Vendor', 'Product Category', 'Option1 Name', 'Option1 Value', 'Variant SKU', 'Variant Price', 'Image Src'],
                     ['cable', 'Shape cable', 'S', 'Electronics', 'Length', '1 m', 'SHP-1', '100.00', 'a'], ['cable', '', '', '', '', '2 m', 'SHP-2', '180.00', ''], ['cable', '', '', '', '', '', '', '', 'b'],
                     ['plate', 'Shape plate', 'S', 'Hardware', 'Title', 'Default Title', 'SHP-3', '90.00', ''])
    zoho = export(['Item ID', 'Item Name', 'SKU', 'HSN/SAC', 'Description', 'Rate', 'Product Type', 'Status'], ['1', 'Shape bracket', 'SHP-4', '7326', 'Steel', 'INR 250.00', 'goods', 'Active'])
    for text, names in ((shopify, ['Shape cable - 1 m', 'Shape cable - 2 m', 'Shape plate']), (zoho, ['Shape bracket'])):
        checked = post(app, '/files/products/check', {'text': text})
        assert not checked['problems'], checked
        post(app, '/files/products/import', {'text': text})
        assert set(names) <= {p['name'] for p in get(app, '/products')['items']}
    assert 'goods' not in {p['category'] for p in get(app, '/products')['items']}


def test_sister_firms_and_names_in_hindi_get_their_own_pages(app):
    item = get(app, '/products')['items'][0]['name']
    names = ['Kaveri Urja 36 Pvt Ltd', 'Kaveri Urja 39 Pvt Ltd', 'M/s KAVERI URJA 36 PRIVATE LIMITED', 'श्री गणेश ट्रेडर्स', 'महालक्ष्मी इंजीनियरिंग', 'श्री गणेश ट्रेडर्स प्राइवेट लिमिटेड']
    phones = ['9811100077'] * 3 + ['9811100088', '9811100099', '9811100088']
    text = 'Order No,Date,Customer,Mobile,Item,Qty\n' + ''.join(f'H{i},0{i + 1}-12-2026,{n},{p},"{item}",2\n' for i, (n, p) in enumerate(zip(names, phones)))
    post(app, '/orders/import', {'text': text})
    orders = {c['name']: c['order_count'] for c in get(app, '/customers')['items'] if 'Urja' in c['name'] or not c['name'].isascii()}
    assert sorted(orders.values()) == [1, 1, 2, 2] and len(orders) == 4, orders
    for typed, found in (('गणेश', 'श्री गणेश ट्रेडर्स'), ('Shree Ganesh', 'श्री गणेश ट्रेडर्स'), ('Mahalakshmi', 'महालक्ष्मी इंजीनियरिंग'), ('महालक्ष्मी इंजीनियरिंग', 'महालक्ष्मी इंजीनियरिंग'), ('Kaveri Urja 39', 'Kaveri Urja 39 Pvt Ltd')):
        assert get(app, '/search', q=typed)['companies'][0]['name'].startswith(found), typed


def test_lists_longer_than_sqlite_allows(app):
    """A first load can bring more customers than SQLite takes as separate values in one query."""
    from nextrace import models as m
    from nextrace.db import among, connect
    with Session(connect(Path(app.app.state.settings.database_path))) as s:
        real = list(s.scalars(select(m.CompanyRecord.id)))
        assert set(s.scalars(select(m.CompanyRecord.id).where(among(m.CompanyRecord.id, [*real[:3], *range(10 ** 6, 10 ** 6 + 40_000)])))) == set(real[:3])
        assert list(s.scalars(select(m.CompanyRecord.id).where(among(m.CompanyRecord.id, set())))) == []
        key = s.scalar(select(m.CompanyRecord.external_key))
        assert key in s.scalars(select(m.CompanyRecord.external_key).where(among(m.CompanyRecord.external_key, {key: 1, "it's \"quoted\"": 2}))).all()


def test_dates_with_the_month_first_are_noticed(app):
    item = get(app, '/products')['items'][0]['name']
    text = lambda *days: 'Order No,Date,Customer,Mobile,Item,Qty\n' + ''.join(f'M{n},{d},Month First Traders,9811100022,"{item}",1\n' for n, d in enumerate(days))
    american = post(app, '/orders/check', {'text': text('12/1/2026', '11/23/2026')})
    assert [o['order_date'] for o in american['preview']] == ['2026-12-01', '2026-11-23'] and 'month first' in american['warnings'][0]['message']
    assert [o['order_date'] for o in post(app, '/orders/check', {'text': text('1/12/2026', '23/11/2026')})['preview']] == ['2026-12-01', '2026-11-23']


def test_a_large_catalogue_keeps_a_readable_number_of_suggestions(app, path):
    listed = 'Item Code,Item Name,Rate\n' + ''.join(f'L-{n},Lamp model {n},{100 + n}\n' for n in range(120))
    post(app, '/files/products/import', {'text': listed})
    lines = ''.join(f'K{who}-{n},0{who + 1}-12-2026,Lamp House {"ABCD"[who]} Stores,98111000{who}5,56005{who},L-{n},x,3,{100 + n}\n' for who in range(4) for n in range(60))
    made = post(app, '/orders/import', {'text': 'Invoice No,Invoice Date,Party Name,Mobile,PIN Code,Item Code,Item Name,Qty,Rate\n' + lines})
    ids = [c['company_id'] for c in made['customers'] if c['company_id']]
    assert ids and all(count(path, "SELECT COUNT(*) FROM opportunities WHERE company_id=? AND status!='inactive'", i) <= 30 for i in ids)
    # No product group was given, so buying one lamp is not taken as interest in every other product.
    assert count(path, "SELECT COUNT(*) FROM opportunities o JOIN products p ON p.id=o.product_id WHERE p.category='Other' AND o.company_id=? AND o.is_product_gap=1 AND json_extract(o.components,'$.history')>0", ids[0]) == 0


def test_a_customer_trading_in_their_own_name_is_fully_deleted(app, path):
    item = get(app, '/products')['items'][0]['name']
    line = lambda n, name, tail='': f'{n},2026-12-0{n[-1]},{name},{tail},"{item}",2,1500\n'
    text = HEADINGS + line('RK-1', 'RAMESH KUMARASWAMY', ',98450 12377,ramesh.k@gmail.com,14 Rose Garden Road Bengaluru,560079,"7 Lotus Court, Bengaluru",560001') \
        + line('RK-2', 'Ramesh Kumarswamy', ',9845012377,ramesh.k@gmail.com,14 Rose Garden Road Bengaluru,560079,,')
    placed = post(app, '/orders/import', {'text': text})['customers']
    company, = {c['company_id'] for c in placed}
    post(app, '/enquiries', {'customer_name': 'Ramesh Kumaraswamy', 'phone': '9845012377'})
    assert app.put(f'{W}/leads/{company}', json={'stage': 'contacted', 'owner': 'Asha', 'note': 'Ask for Ramesh', 'follow_up': None}).status_code == 200
    held = ('kumaraswamy', 'kumarswamy', '9845012377', '98450 12377', 'ramesh', 'rose garden', 'lotus court')
    assert {'companies', 'company_records', 'locations', 'leads'} <= left_of(path, *held)
    sales = get(app, '/today')['metrics']['sales_90_days_paise']
    # Found by phone, the screen asks whether the shop is the person. Found by name, it is.
    assert {f['customer'] for f in post(app, '/people/find', {'query': '9845012377'})['items'] if f['kind'] == 'record'} == {'maybe'}
    assert 'theirs' in {f['customer'] for f in post(app, '/people/find', {'query': 'ramesh kumaraswamy'})['items']}
    assert post(app, '/people/delete', {'query': 'ramesh kumaraswamy'})['closed_customers'] == 1
    assert left_of(path, *held) == set()
    for suffix in ('', '-wal'):
        file = path.with_name(path.name + suffix)
        assert not file.exists() or not any(w.encode() in file.read_bytes().lower() for w in held)
    assert get(app, '/today')['metrics']['sales_90_days_paise'] == sales
    assert app.get(f'{W}/customers/{company}').status_code == 404
    assert all('Removed' not in c['name'] for c in get(app, '/customers')['items'] + get(app, '/visits')['items'] + get(app, '/leads')['items'])
    assert get(app, '/review')['items'] is not None
    # The same file again brings nobody back. A new order is a new customer.
    post(app, '/orders/import', {'text': text})
    assert left_of(path, *held) == set()
    again, = post(app, '/orders/import', {'text': HEADINGS + line('RK-3', 'Ramesh Kumaraswamy', ',9845012377,,,560079,,')})['customers']
    assert again['company_id'] != company and again['outcome'] == 'opened'


def test_deleting_a_phone_number_keeps_a_business_unless_it_is_the_person(app, path):
    item = get(app, '/products')['items'][0]['name']
    text = HEADINGS + ''.join(f'{n},2026-12-05,{name},{gstin},{phone},,12 Mill Road Pune,411001,,,"{item}",1,900\n' for n, name, gstin, phone in (
        ('BK-1', 'Bhavani Tools Pvt Ltd', '', '9822011223'), ('BK-2', 'Sunil Deshmukhkar', '', '9822044556')))
    firm, person = (c['company_id'] for c in sorted(post(app, '/orders/import', {'text': text})['customers'], key=lambda c: c['written_as']))
    assert post(app, '/people/find', {'query': 'Bhavani Tools Pvt Ltd'})['items'] == []  # a registered company is not a person
    post(app, '/people/delete', {'query': 'Bhavani Tools Pvt Ltd'}, 422)
    assert post(app, '/people/delete', {'query': '9822011223', 'whole_customer': True})['closed_customers'] == 0
    assert get(app, f'/customers/{firm}')['company']['name'] == 'Bhavani Tools Pvt Ltd' and left_of(path, '9822011223') == set()
    assert post(app, '/people/delete', {'query': '9822044556'})['closed_customers'] == 0
    assert get(app, f'/customers/{person}')['company']['name'] == 'Sunil Deshmukhkar' and left_of(path, '9822044556') == set()
    assert post(app, '/people/delete', {'query': 'Sunil Deshmukhkar'})['closed_customers'] == 1
    assert left_of(path, 'deshmukhkar') == set()


def test_deleting_a_contact_keeps_other_companies_recommendations(app, path):
    with closing(sqlite3.connect(path)) as db:
        company, email = db.execute('SELECT company_id,work_email FROM contacts ORDER BY id LIMIT 1').fetchone()
    others = 'SELECT COUNT(*) FROM opportunities WHERE company_id!=?'
    revisions = 'SELECT COUNT(*) FROM opportunity_revisions r JOIN opportunities o ON o.id=r.opportunity_id WHERE o.company_id!=?'
    before = count(path, others, company), count(path, revisions, company)
    assert before[0] > 50
    result = post(app, '/people/delete', {'query': email})
    assert result['deleted_contacts'] == 1 and company in result['company_ids']
    assert (count(path, others, company), count(path, revisions, company)) == before
    assert count(path, 'SELECT COUNT(*) FROM contacts WHERE work_email=?', email) == 0


def test_people_past_their_date_are_cleared(app, path):
    with closing(sqlite3.connect(path)) as db, db:
        db.execute("UPDATE contacts SET retain_until='2026-01-01T00:00:00+00:00' WHERE id IN (SELECT id FROM contacts ORDER BY id LIMIT 2)")
    assert sum(h['expired'] for h in get(app, '/data')['privacy']['held']) == 2
    assert post(app, '/people/expired')['deleted_contacts'] == 2
    assert sum(h['expired'] for h in get(app, '/data')['privacy']['held']) == 0


def test_a_person_is_found_by_device_or_address(app, path):
    today = f'{datetime.fromisoformat(NOW) - timedelta(hours=2):%Y-%m-%d %H:%M}+00:00'
    text = 'Session ID,Time,Action,Email,Device ID,IP address\n' + ''.join(f'{v},{today},view,{e},{d},{ip}\n' for v, e, d, ip in (
        ('p-1', '', 'desk-9041', '203.0.113.77'), ('p-2', '', 'desk-9041', '203.0.113.78'), ('p-3', '', 'other-7', '203.0.113.77')))
    assert post(app, '/files/visits/import', {'text': text})['visits'] == 3
    device, = post(app, '/people/find', {'query': 'DESK-9041'})['items']
    assert (device['kind'], device['visits']) == ('device', 2) and device['keep_until']
    assert post(app, '/people/delete', {'query': 'desk-9041'})['deleted_visits'] == 2
    address, = post(app, '/people/find', {'query': '203.0.113.77'})['items']
    assert (address['kind'], address['visits']) == ('address', 1)
    for suffix in ('', '-wal'):
        file = path.with_name(path.name + suffix)
        assert not file.exists() or b'desk-9041' not in file.read_bytes()


def test_deleting_a_contact_also_clears_their_own_device(app, path):
    with closing(sqlite3.connect(path)) as db, db:
        mine, email = db.execute('SELECT c.id,c.work_email FROM contacts c JOIN sessions s ON s.contact_id=c.id LIMIT 1').fetchone() or (None, None)
        if mine is None:
            mine, email = db.execute('SELECT id,work_email FROM contacts LIMIT 1').fetchone()
        a, b, c = (r[0] for r in db.execute('SELECT id FROM sessions WHERE contact_id IS NULL OR contact_id=? LIMIT 3', (mine,)))
        db.execute("UPDATE sessions SET device_identifier='phone-55',contact_id=? WHERE id=?", (mine, a))
        db.execute("UPDATE sessions SET device_identifier='phone-55',contact_id=NULL WHERE id=?", (b,))
        db.execute("UPDATE sessions SET device_identifier='kiosk',contact_id=NULL WHERE id=?", (c,))
    post(app, '/people/delete', {'query': email})
    assert count(path, "SELECT COUNT(*) FROM sessions WHERE device_identifier='phone-55'") == 0
    assert count(path, "SELECT COUNT(*) FROM sessions WHERE device_identifier='kiosk'") == 1


# Products and files as people really save them --------------------------------------------------------
def test_products_can_be_added_and_repriced_and_then_ordered(app, path):
    text = 'Name of Item,Item Code,Under,Rate,HSN/SAC\nForce sensor 6 axis,FTS-6,Sensors,"48,500.00/Nos",90318000\nNo price,NP-1,Sensors,ask,\nForce sensor 6 axis,fts-6,Sensors,1,\n'
    order = lambda n: {'text': f'Order No,Date,Customer,Mobile,Item,Qty\nP-{n},{datetime.fromisoformat(NOW):%d-%m-%Y},Vayuna Drone Labs Pvt Ltd,5552140933,fts-6,2\n'}
    assert "not in your catalogue" in post(app, '/orders/check', order(1))['problems'][0]['message']
    checked = post(app, '/files/products/check', {'text': text})
    assert (checked['rows'], [p['line'] for p in checked['problems']], checked['preview'][0]['note']) == (1, [3, 4], 'New product')
    assert (lambda r: (r['products'], r['updated']))(post(app, '/files/products/import', {'text': text})) == (1, 0)
    assert post(app, '/orders/import', order(1))['customers'][0]['value_paise'] == '9700000'
    assert post(app, '/files/products/check', {'text': text})['already_imported'] == 1
    assert post(app, '/files/products/import', {'text': 'SKU,Product,Price\nFTS-6,Force sensor,50000\n'})['updated'] == 1
    assert count(path, "SELECT unit_price_paise FROM products WHERE sku='FTS-6'") == 5_000_000
    assert count(path, "SELECT i.unit_price_paise FROM order_items i JOIN products p ON p.id=i.product_id WHERE p.sku='FTS-6'") == 4_850_000
    assert post(app, '/files/products/import', {'text': app.get(W + '/files/products/sample').text})['products'] == 0  # FTS-6 is known by now


def test_files_are_read_however_excel_saved_them():
    from nextrace.updates import UpdateError, decode
    for encoding in ('utf-8', 'utf-8-sig', 'utf-16', 'cp1252'):
        assert decode('Probe – 90°,1'.encode(encoding)) == 'Probe – 90°,1', encoding
    with pytest.raises(UpdateError, match='damaged or protected'):
        decode(b'PK\x03\x04...')


def test_an_order_file_with_titles_totals_blank_numbers_and_excel_damage(app):
    a, b = [p['name'] for p in get(app, '/products')['items'][:2]]
    serial = (datetime.fromisoformat(NOW).date() - datetime(1899, 12, 30).date()).days - 2
    text = ('Deccan Controls\nSales Register\n1-Apr-2026 to 27-Dec-2026\n\nDate,Vch No.,Party Name,Mobile No.,PIN,Name of Item,Billed Quantity,Rate\n'
            f'26-Dec-26,101.0,Alpha Kilns Pvt Ltd,9845012345.0,560058.0,{a},2 Nos,"1,500.00/Nos"\n,,,,,{b},1 Nos,100\n'
            f'{serial},102,Beta Kilns Pvt Ltd,9.84502E+09,560058,{a},1,100\n26-Dec-26,2.02612E+11,Gamma Kilns,,,{a},1,100\n,,Grand Total,,,,"1,004",\n')
    checked = post(app, '/orders/check', {'text': text})
    said = {(w['line'], w['message'].split(',')[0]) for w in checked['warnings']}
    assert checked['orders'] == 2 and {(7, 'Read as another item of order 101'), (10, 'No order number')} <= said
    assert any(w['line'] == 8 and 'Excel cut this phone number' in w['message'] for w in checked['warnings'])
    assert [(p['line'], p['message'].split(' down')[0]) for p in checked['problems']] == [(9, 'Excel cut this order number')]
    assert [(p['order_number'], p['value_paise']) for p in checked['preview']] == [('101', '310000'), ('102', '10000')]
    done = post(app, '/orders/import', {'text': text})
    alpha = next(c for c in done['customers'] if c['written_as'].startswith('Alpha'))
    page = get(app, f"/customers/{alpha['company_id']}")
    assert page['records'][0]['phone'] == '9845012345' and page['company']['pin_code'] == '560058' and len(page['products']) == 2


def test_a_page_takes_the_best_spelling_it_has_seen(app):
    line = lambda n, name: f'N-{n},{datetime.fromisoformat(NOW):%d-%m-%Y},{name},5552140933,"Plot 9, Hinjawadi, Pune",411057,{item},1\n'
    item, head = get(app, '/products')['items'][0]['name'], 'Order No,Date,Customer,Mobile,Address,PIN,Item,Qty\n'
    first = post(app, '/orders/import', {'text': head + line(1, 'M/S VAYUNA DRONE LABS')})['customers'][0]
    assert first['company'] == 'VAYUNA DRONE LABS'
    second = post(app, '/orders/import', {'text': head + line(2, 'Vayuna Drone Labs Pvt Ltd') + line(3, 'vayuna drone labs')})['customers']
    assert {(c['company_id'], c['company']) for c in second} == {(first['company_id'], 'Vayuna Drone Labs Pvt Ltd')}


def test_an_answer_from_the_customer_fills_an_unknown_and_can_be_corrected(app, path):
    with closing(sqlite3.connect(path)) as db, db:
        company, known = db.execute("SELECT id,(SELECT industry FROM companies WHERE industry='Robotics' LIMIT 1) FROM companies WHERE industry IS NULL LIMIT 1").fetchone()
    url = f'/customers/{company}'
    assert fact(get(app, url), 'industry')['state'] == 'unknown'
    assert post(app, url + '/answers', {'attribute': 'industry', 'value': ' robotics '})['value'] == known
    page = get(app, url)
    assert page['company']['industry'] == known and fact(page, 'industry')['values'][0]['sources'][0]['name'] == 'Told to your sales team'
    post(app, url + '/answers', {'attribute': 'industry', 'value': 'Dairy machines'})
    page = get(app, url)
    assert page['company']['industry'] == 'Dairy machines' and len(fact(page, 'industry')['values']) == 1  # corrected, not in conflict with itself
    post(app, url + '/answers', {'attribute': 'company_size', 'value': '50-200'})
    post(app, url + '/answers', {'attribute': 'company_size', 'value': 'many'}, 422)
    post(app, url + '/answers', {'attribute': 'gstin', 'value': 'x'}, 422)
    post(app, '/customers/999999999/answers', {'attribute': 'industry', 'value': 'Pumps'}, 422)


def test_an_answer_that_disagrees_is_shown_as_a_conflict(app):
    page = brief(app, 'Meru Instruments')
    before = fact(page, 'industry')
    post(app, f"/customers/{page['company']['id']}/answers", {'attribute': 'industry', 'value': 'Food processing'})
    after = fact(brief(app, 'Meru Instruments'), 'industry')
    assert after['state'] == 'disputed' and {v['value'] for v in before['values']} < {v['value'] for v in after['values']}


def test_backup_copies_everything_and_forgets_old_copies(path, tmp_path):
    import subprocess
    import sys
    people.set_person(path.with_suffix('.workspace.sqlite'), 'Asha', 'correct horse', 'manager')
    folder = tmp_path / 'copies'
    folder.mkdir()
    old, other = folder / f'{path.stem}-20200101-000000.sqlite', folder / 'holiday.sqlite'
    old.write_text('x'), other.write_text('x')
    done = subprocess.run([sys.executable, str(PROJECT_ROOT / 'start.py'), 'backup', str(folder), '--data', str(path)], capture_output=True, text=True)
    assert done.returncode == 0, done.stderr
    copies = sorted(f.name for f in folder.iterdir())
    assert len(copies) == 3 and not old.exists() and other.exists()  # only its own old copies are deleted
    copy, team = (next(f for f in folder.glob(f'{path.stem}-*{end}') if f.name.count('.') == dots) for end, dots in (('.sqlite', path.stem.count('.') + 1), ('.workspace.sqlite', path.stem.count('.') + 2)))
    assert count(copy, 'SELECT COUNT(*) FROM companies') == count(path, 'SELECT COUNT(*) FROM companies') and people.has_people(team)


def test_dates_are_the_days_people_wrote_on_the_order(tmp_path):
    """Midnight in India is 18:30 the day before in UTC, which once showed every imported order a day early."""
    from nextrace.db import connect_for_changes
    from nextrace.freshness import india_day
    from nextrace.updates import at_midnight, start_business
    data = tmp_path / 'days.sqlite'
    engine = connect_for_changes(data)
    start_business(engine, 'Orbit Parts', [{'name': 'Stepper motor', 'sku': 'M1', 'category': 'Motors', 'price_paise': 100}])
    engine.dispose()
    assert str(india_day(at_midnight('2026-12-01'))) == '2026-12-01'
    text = 'Order No,Date,Customer,Mobile,Item,Qty\nA,01-12-2026,Kaveri Robotics Pvt Ltd,9800000001,M1,1\nB,26-12-2026,Kaveri Robotics Pvt Ltd,9800000001,M1,1\n'
    # 00:30 on 27 December in India is still 26 December in UTC.
    with TestClient(create_app(Settings(data, reference_time='2026-12-26T19:00:00+00:00', allow_changes=True)), headers=APP) as client:
        assert post(client, '/orders/import', {'text': text})['orders'] == 2
        row = get(client, '/customers')['items'][0]
        page = get(client, f"/customers/{row['id']}")
        assert row['days_since_order'] == 1 and page['pitch']['why'].startswith('Last ordered yesterday')
        assert [(m['month'], m['orders']) for m in page['months'][-2:]] == [('2026-11', 0), ('2026-12', 2)]


def test_someone_who_asked_for_a_price_comes_before_passive_signs(app):
    day = f'{datetime.fromisoformat(NOW):%d-%m-%Y}'
    records = ''.join(f'{name},"4 Ring Road, Surat",{pin},{day},Tender,Pump tender {name},Portal\n' for name, pin in (('Navratna Pumps', 395002), ('Zenith Kilns', 395007)))
    post(app, '/files/records/import', {'text': 'Company,Address,PIN,Date,Type,Title,Source\n' + records})
    post(app, '/enquiries', {'customer_name': 'Walkin Fabricators', 'phone': '9811112233'})
    leads = {lead['name']: (i, lead) for i, lead in enumerate(get(app, '/leads')['items'])}
    place, asked = leads['Walkin Fabricators']
    assert asked['fit'] == 'Good' and asked['reasons'][0]['kind'] == 'Asked you'
    assert all(leads[n][0] > place and leads[n][1]['fit'] == 'Early' and leads[n][1]['interest'] is None for n in ('Navratna Pumps', 'Zenith Kilns'))
    assert not any('not stated' in a['next_step'] for a in get(app, '/today')['actions'])


def test_an_industry_is_guessed_only_from_a_name_that_says_it():
    from nextrace.industries import guess_industry
    assert guess_industry('Mahalaxmi Textiles Pvt Ltd') == ('Textiles', 'textiles')
    assert guess_industry('Laxmi Textile Machinery Works')[0] == 'Machine manufacturing'
    for vague in ('R K Enterprises', 'Kwality Controls', 'Om Sakthi Mills', 'Sri Textile Agencies', 'Annapurna Food Packaging', '', None):
        assert guess_industry(vague) is None, vague


def test_a_guess_is_labelled_and_gives_way_to_a_real_answer(app):
    line = '1,{:%d-%m-%Y},Mahalaxmi Textiles,9811223344,"4 Ring Road, Surat",395002,{},1\n'.format(datetime.fromisoformat(NOW), get(app, '/products')['items'][0]['name'])
    company = post(app, '/orders/import', {'text': 'Order No,Date,Customer,Mobile,Address,PIN,Item,Qty\n' + line})['customers'][0]['company_id']
    page = get(app, f'/customers/{company}')
    industry = fact(page, 'industry')
    assert industry['state'] == 'guess' and industry['values'][0]['confidence'] == .5 and 'textiles' in industry['note']
    assert page['company']['industry'] == 'Textiles' and page['company']['industry_guessed'] is True
    assert [r['id'] for r in get(app, '/ask', q='customers in textiles')['items']] == [company]
    post(app, f'/customers/{company}/answers', {'attribute': 'industry', 'value': 'Packaging and paper'})
    for question in ('packaging companies', 'companies in packaging', 'paper customers'):
        assert [r['id'] for r in get(app, '/ask', q=question)['items']] == [company], question
    page = get(app, f'/customers/{company}')
    assert page['company']['industry'] == 'Packaging and paper' and page['company']['industry_guessed'] is False
    assert [v['value'] for v in fact(page, 'industry')['values']] == ['Packaging and paper']  # the guess is not a source, so it is not a conflict


def test_a_customer_without_an_address_is_still_listed(app):
    item, day = get(app, '/products')['items'][0]['name'], f'{datetime.fromisoformat(NOW):%d-%m-%Y}'
    post(app, '/orders/import', {'text': f'Order No,Date,Customer,Mobile,Item,Qty\n1,{day},Sabarmati Textiles,9811223344,{item},9000\n'})
    everyone = {r['name'] for r in get(app, '/customers')['items']}
    assert {r['name'] for r in get(app, '/ask', q='customers')['items'] if r['order_count']} == everyone
    assert get(app, '/ask', q='top 3 customers')['items'][0]['name'] == get(app, '/customers')['items'][0]['name'] == 'Sabarmati Textiles'
    assert 'Sabarmati Textiles' in {r['name'] for r in get(app, '/visits')['items']}
    assert 'Sabarmati Textiles' not in {r['name'] for r in get(app, '/visits', city='Pune')['items']}


def test_an_unknown_trade_makes_nobody_similar_but_the_same_purchases_do(tmp_path):
    from sqlalchemy.orm import Session
    from nextrace.db import connect_for_changes
    from nextrace.models import Opportunity, Product
    from nextrace.updates import start_business
    data = tmp_path / 'peers.sqlite'
    engine = connect_for_changes(data)
    goods = ('Stepper', 'Servo', 'Gearbox', 'Lidar')
    start_business(engine, 'Orbit Parts', [{'name': n, 'sku': n, 'category': n, 'price_paise': 100000} for n in goods])
    buys = {'Kaveri Enterprises': 'Stepper Servo Gearbox', 'Meghna Industries': 'Stepper Servo', 'Tapti Controls': 'Lidar', 'Narmada Textiles': 'Gearbox', 'Sabarmati Textiles': 'Lidar'}
    text = 'Order No,Date,Customer,Mobile,Item,Qty\n' + ''.join(f'{i}{item},01-12-2026,{n},98111000{i:02d},{item},5\n' for i, n in enumerate(buys) for item in buys[n].split())
    with TestClient(create_app(Settings(data, reference_time='2026-12-27T06:00:00+00:00', allow_changes=True)), headers=APP) as client:
        assert post(client, '/orders/import', {'text': text})['orders'] == 8
        ids = {r['name']: r['id'] for r in get(client, '/customers')['items']}
    with Session(engine) as s:
        name = {p.id: p.name for p in s.query(Product)}
        peers = {n: {name[o.product_id]: o.components['peers'] for o in s.query(Opportunity).filter_by(company_id=ids[n]) if o.components['peers']} for n in buys}
    engine.dispose()
    # Kaveri and Meghna share two products, so Meghna may want Kaveri's third. The others share nothing, and a guess from a name is not evidence.
    assert peers['Meghna Industries'].get('Gearbox') == 1, peers
    assert not any(peers[n] for n in ('Tapti Controls', 'Narmada Textiles', 'Sabarmati Textiles')), peers


def test_leads_open_when_no_industry_is_known(app, path):
    """Customers from an order file have no industry. That once stopped the whole Leads page."""
    with closing(sqlite3.connect(path)) as db, db:
        db.execute('UPDATE companies SET industry=NULL')
    leads = get(app, '/leads')['items']
    assert leads and all(lead['components'][3]['points'] == 0 for lead in leads)


# Connected systems ---------------------------------------------------------------------------------
def connect(app, name='Web store'):
    return {'authorization': 'Bearer ' + post(app, '/connections', {'name': name})['key']}


def push(app, kind, body, key, status=200):
    r = app.post(f'/api/connect/{kind}', headers={**key, 'x-nextrace-import': ''}, **({'json': body} if not isinstance(body, str) else {'content': body.encode()}))
    assert r.status_code == status, r.text
    return r.json()


def order(app, number, **more):
    item = get(app, '/products')['items'][0]['name']
    return {'order_id': number, 'date': NOW, 'customer': 'M/s Laxmi Automation', 'phone': '+91 55512 30418',
            'pin_code': 560058, 'address': '12, 3rd Main Road, Peenya, Bangalore', 'items': [{'product': item, 'quantity': 2, 'price': 1500.5}, {'product': item, 'quantity': 1}], **more}


def test_a_connected_system_adds_products_but_cannot_change_a_price(app, path):
    key = post(app, '/connections', {'name': 'Tally'})['key']
    known = get(app, '/products')['items'][0]
    price = "SELECT unit_price_paise FROM products WHERE id=" + str(known['id'])
    before = count(path, price)
    rows = [{'name': 'Torque limiter', 'sku': 'TL-1', 'price': 900}, {'name': known['name'], 'price': 1}]
    answer = app.post('/api/connect/products', json={'rows': rows}, headers={'authorization': f'Bearer {key}'}).json()
    assert answer['added'] == 1 and answer['notes'][0]['row'] == 2 and 'different price' in answer['notes'][0]['note'], answer
    assert count(path, price) == before and count(path, "SELECT unit_price_paise FROM products WHERE sku='TL-1'") == 90000


def test_a_connected_system_sends_an_order_that_joins_its_customer(app, path):
    key = connect(app)
    before = brief(app, 'Lakshmi Automation')['company']['order_count']
    result = push(app, 'orders', {'rows': [order(app, 'WEB-1')]}, key)
    assert (result['added'], result['customers_matched'], result['refused_count']) == (1, 1, 0)
    assert brief(app, 'Lakshmi Automation')['company']['order_count'] == before + 1
    again = push(app, 'orders', {'rows': [order(app, 'WEB-1')]}, key)
    assert (again['added'], again['already_known']) == (0, 1)
    assert any(s['name'] == 'Web store' and s['records']['orders'] == 1 for s in get(app, '/data')['sources'])
    listed, = get(app, '/connections')['items']
    assert (listed['name'], listed['state'], listed['added']) == ('Web store', 'working', 1) and 'key' not in listed


def test_two_systems_keep_their_own_numbers_but_one_order_counts_once(app):
    store, tally = connect(app), connect(app, 'Tally')
    assert push(app, 'orders', {'rows': [order(app, '17')]}, store)['added'] == 1
    assert push(app, 'orders', {'rows': [order(app, '17')]}, tally) | {'notes': []} == {'added': 0, 'already_known': 1, 'refused_count': 0, 'refused': [], 'notes': [],
                                                                                     'customers_matched': 0, 'customers_new': 0, 'customers_to_review': 0}
    other = order(app, '17', customer='Vayuna Drone Labs Pvt Ltd', phone='55521 40933')
    other['items'] = other['items'][:1]
    assert push(app, 'orders', {'rows': [other]}, tally)['added'] == 1


def test_bad_rows_are_refused_and_good_ones_kept(app):
    key = connect(app)
    result = push(app, 'orders', {'rows': [order(app, 'A-1'), order(app, 'A-2', date='31-02-2026'), order(app, '')]}, key)
    assert result['added'] == 1 and {r['row'] for r in result['refused']} == {2, 3}
    for body in ({'rows': []}, {'rows': ['x']}, {'rows': [{'order_id': 'B'}]}, {'rows': [order(app, 'C', items='x')]}, 'not json'):
        assert push(app, 'orders', body, key, 422)['detail']
    assert get(app, '/connections')['items'][0]['state'] == 'refused'


def test_visits_and_public_records_can_be_sent_too(app):
    key, at = connect(app), f'{datetime.fromisoformat(NOW) - timedelta(hours=1):%Y-%m-%dT%H:%M:%SZ}'
    assert push(app, 'visits', {'rows': [{'session': 'live-1', 'time': at, 'event': 'rfq', 'email': 'buy@lakshmiautomation.example'}]}, key)['added'] == 1
    assert push(app, 'records', {'rows': [{'company': 'Trinetra Agri Drones Pvt Ltd', 'address': '5 Gokul Road, Hubballi', 'pin': '580030', 'type': 'tender',
                                           'title': 'Won a spraying tender', 'date': at[:10], 'source': 'State tender portal'}]}, key)['customers_new'] == 1


def test_a_key_opens_only_the_door_it_is_for(app, reader):
    key = connect(app)
    body = {'rows': [order(app, 'K-1')]}
    for bad in ({}, {'authorization': 'Bearer nt_wrong'}, {'authorization': key['authorization'].replace('Bearer', 'Basic')}):
        push(app, 'orders', body, bad, 401)
    assert app.post(W + '/people/find', json={'query': 'someone'}, headers={**key, 'x-nextrace-import': ''}).status_code == 403
    fresh = connect(app)  # asking again replaces the old key
    push(app, 'orders', body, key, 401)
    push(app, 'orders', 'x' * 5_000_001, fresh, 413)
    assert push(app, 'orders', body, fresh)['added'] == 1
    post(app, '/connections/remove', {'name': 'Web store'})
    push(app, 'orders', body, fresh, 401)
    assert reader.post(W + '/connections', json={'name': 'Web store'}).status_code == 403


def test_a_quoted_comma_late_in_a_file_does_not_split_the_line(app):
    item, day = get(app, '/products')['items'][0]['name'], f'{datetime.fromisoformat(NOW):%d-%m-%Y}'
    lines = ['Order No,Date,Customer,Item,Qty,Address'] + [f'Q-{n},{day},First Customer,"{item}",1,"Plot {n}, Pune"' for n in range(120)]
    lines.append(f'Q-999,{day},Second Customer,"{item}",3,"Shop 12"" lane, Pune"')
    checked = post(app, '/orders/check', {'text': '\n'.join(lines)})
    assert (checked['orders'], checked['problem_count']) == (121, 0)


# Access ------------------------------------------------------------------------------------------
def test_changes_need_permission_and_the_app(reader, app):
    assert reader.post(W + '/people/find', json={'query': 'someone'}).status_code == 403  # read-only by default
    assert app.post(W + '/people/find', json={'query': 'someone'}, headers={'x-nextrace-import': ''}).status_code == 403
    assert app.post(W + '/people/find', json={'query': 'someone'}, headers={'origin': 'https://evil.example'}).status_code == 403
    assert app.post(W + '/people/find', json={'query': 'someone'}, headers={'origin': 'http://testserver'}).status_code == 200


def test_sign_in_protects_everything(path):
    settings = Settings(path, reference_time=NOW, allow_changes=True)
    people.set_person(team_path(settings), 'Asha', 'correct horse', 'manager')
    people.set_person(team_path(settings), 'Dev', 'another pass', 'sales')
    with TestClient(create_app(settings), headers=APP, client=('192.168.1.20', 5000)) as phone:
        assert phone.get('/api/health').status_code == 200 and phone.get('/api/session').json()['sign_in_required']
        for url in (W + '/today', '/api/companies', '/openapi.json'):
            assert phone.get(url).status_code == 401
        assert phone.post('/api/session', json={'name': 'Asha', 'password': 'wrong pass'}).status_code == 401
        signed = phone.post('/api/session', json={'name': 'dev', 'password': 'another pass'})
        assert signed.json()['person'] == {'name': 'Dev', 'role': 'sales'} and not signed.json()['can_manage']
        cookie = signed.headers['set-cookie'].lower()
        assert 'httponly' in cookie and 'samesite=strict' in cookie
        assert get(phone, '/today')['metrics']['customers'] > 50
        assert phone.put(f'{W}/leads/{find(phone, "Kaveri")}', json={'stage': 'contacted'}).status_code == 200
        assert phone.post(W + '/people/find', json={'query': 'someone'}).status_code == 403
        assert phone.post(W + '/last-import/undo').status_code == 403
        assert phone.delete('/api/session').status_code == 200 and phone.get(W + '/today').status_code == 401
        for _ in range(5):
            phone.post('/api/session', json={'name': 'Asha', 'password': 'guess'})
        assert phone.post('/api/session', json={'name': 'Asha', 'password': 'correct horse'}).status_code == 429
    assert b'correct horse' not in team_path(settings).read_bytes()


def test_a_website_pointing_its_name_at_this_computer_gets_nothing(path):
    with TestClient(create_app(Settings(path, reference_time=NOW, allow_changes=True)), base_url='http://evil.example:8080', client=('127.0.0.1', 5000)) as rebound:
        own = {'origin': 'http://evil.example:8080', 'x-nextrace-import': '1'}
        assert rebound.get(W + '/customers').status_code == 403 and rebound.get('/api/companies').status_code == 403
        assert rebound.post(W + '/enquiries', json={'customer_name': 'Rebound Ltd', 'phone': '9811112200'}, headers=own).status_code == 403
    for name in ('http://127.0.0.1:8080', 'http://localhost:8080', 'http://[::1]:8080'):
        with TestClient(create_app(Settings(path, reference_time=NOW)), base_url=name, client=('127.0.0.1', 5000)) as local:
            assert local.get(W + '/customers').status_code == 200, name


def test_answers_are_not_saved_by_the_browser_and_pages_cannot_be_framed(reader):
    answer = reader.get(W + '/customers')
    assert answer.headers['cache-control'] == 'no-store' and answer.headers['x-content-type-options'] == 'nosniff'
    assert "frame-ancestors 'none'" in answer.headers['content-security-policy'] and "default-src 'self'" in answer.headers['content-security-policy']
    assert 'content-security-policy' not in reader.get('/docs').headers


def test_every_address_is_closed_to_strangers_and_managers_only_work_is_closed_to_sales(path):
    """Walks every route the app has, so one added later cannot be left open by mistake."""
    settings = Settings(path, reference_time=NOW, allow_changes=True)
    people.set_person(team_path(settings), 'Asha', 'correct horse', 'manager')
    people.set_person(team_path(settings), 'Dev', 'another pass', 'sales')
    application = create_app(settings)
    paths = application.openapi()['paths']
    calls = [(method.upper(), url.replace('{kind}', 'orders').replace('{', '').replace('}', '')) for url, methods in paths.items() for method in methods]
    calls = [(method, '/'.join('1' if part.endswith('_id') else part for part in url.split('/'))) for method, url in calls]
    open_to_all = {'/api/health', '/api/session'}
    assert len(calls) > 60
    with TestClient(application, headers=APP, client=('192.168.1.20', 5000)) as phone:
        for method, url in calls:
            if url not in open_to_all:
                assert phone.request(method, url, json={}).status_code == 401, (method, url)
        assert phone.post('/api/session', json={'name': 'Dev', 'password': 'another pass'}).status_code == 200
        for method, url in (('POST', '/files/products/import'), ('POST', '/files/visits/import'), ('POST', '/orders/import'), ('POST', '/connections'), ('POST', '/connections/remove'),
                            ('POST', '/people/delete'), ('POST', '/people/expired'), ('PUT', '/sources/1')):
            body = {'text': 'x', 'name': 'Web', 'query': 'x@y.in', 'status': 'available'}
            answers = {phone.request(method, W + url, json={k: v for k, v in body.items() if k in keep}).status_code for keep in (('text',), ('name',), ('query',), ('status',), ())}
            assert 403 in answers and not any(code < 400 for code in answers), (method, url, answers)


def test_other_devices_cannot_change_data_without_accounts(path):
    with TestClient(create_app(Settings(path, reference_time=NOW, allow_changes=True)), headers=APP, client=('192.168.1.20', 5000)) as phone:
        assert phone.post(W + '/people/find', json={'query': 'someone'}).status_code == 403


def test_today_and_accuracy(reader):
    today = get(reader, '/today')
    assert len({a['company_id'] for a in today['actions']}) == len(today['actions']) > 5 and all(a['reason'] and a['next_step'] for a in today['actions'])
    assert get(reader, '/accuracy')['current']['records'] == 834
    assert datetime.fromisoformat(today['as_of']) == datetime.fromisoformat(NOW).astimezone(timezone.utc)


# Order files as shops really export them ------------------------------------------------------------
ORDER_FILE = ('Invoice No,Invoice Date,Customer,Mobile,Billing Address,Billing PIN,Shipping Address,Shipping Pincode,HSN Code,Item,Qty\n'
              'Z-1,20-12-2026,Navratna Pumps,98250 11223,"4 Ring Road, Surat",395002,"Plot 9, MIDC Bhosari, Pune",411026,8501,{item},2\n'
              'Z-2,21-12-2026,Zenmax Tools,98400 55667,"22 Guindy Estate, Chennai 600 032",,,,,{item},1\n')


def test_billing_and_shipping_addresses_are_both_kept(app, path):
    item = list(csv.reader(io.StringIO(app.get(W + '/orders/sample').text)))[1][-2]
    done = post(app, '/orders/import', {'text': ORDER_FILE.format(item=item)})
    ids = {c['written_as']: c['company_id'] for c in done['customers']}
    # Found where it is billed and where the goods go; a PIN written inside the address counts too.
    for name, pin in (('Navratna Pumps', '395002'), ('Navratna Pumps', '411026'), ('Zenmax Tools', '600032')):
        assert ids[name] in {r['id'] for r in get(app, '/visits', pin=pin)['items']}, (name, pin)
    db = sqlite3.connect(path)
    places = db.execute("""SELECT b.pin_code, d.pin_code, d.address_type, b.is_primary FROM orders o JOIN locations b ON b.id=o.billing_location_id
                           JOIN locations d ON d.id=o.shipping_location_id WHERE o.order_number IN ('Z-1','Z-2') ORDER BY o.order_number""").fetchall()
    assert places == [('395002', '411026', 'delivery_address', 1), ('600032', '600032', 'recorded_address', 1)]
    assert db.execute('SELECT hsn_code FROM products WHERE name=?', (item,)).fetchone()[0]


def test_a_waiting_order_keeps_its_delivery_address_until_someone_decides(app, path):
    item = get(app, '/products')['items'][0]['name']
    head = 'Order no,Date,Customer,Phone,Billing Address,Billing PIN,Shipping Address,Shipping PIN,Product,Qty\n'
    post(app, '/orders/import', {'text': head + f'W-1,24-12-2026,Deepak Verma,55516 20843,"Unit 7, Bhosari MIDC, Pune",411026,"Dock 5, Taloja, Navi Mumbai",410208,{item},1'})
    waiting = next(i for i in get(app, '/review')['items'] if i['record']['name'] == 'Deepak Verma')
    kept = "SELECT COUNT(*) FROM change_log WHERE field_name='waiting_delivery'"
    assert count(path, kept) == 1 and not get(app, '/visits', pin='410208')['items']
    target = waiting['candidates'][0]['company_id']
    post(app, f"/review/{waiting['record']['id']}", {'action': 'join', 'company_id': target, 'reason': 'Works there'})
    assert target in {r['id'] for r in get(app, '/visits', pin='410208')['items']} and count(path, kept) == 0
    # Deleting a person also deletes an address that is still waiting.
    post(app, '/orders/import', {'text': head + f'W-2,24-12-2026,Farida Contractor,55512 30418,"12, 3rd Main Road, Peenya, Bengaluru",560058,"Flat 9, Hill Road",400050,{item},1'})
    assert count(path, kept) == 1
    post(app, '/people/delete', {'query': 'Farida Contractor'})
    assert count(path, kept) == 0


# What a judge might type ---------------------------------------------------------------------------
def test_an_unknown_company_is_unknown_not_a_guess(reader):
    for name in ('Tata Motors', 'Bosch', 'Infosys Automation Labs'):  # "motors" and "automation" are product words too
        found = get(reader, '/search', q=name)
        assert (found['kind'], found['companies'], found['question'], found['waiting']) == ('company', [], None, 0), name


def test_a_name_waiting_for_a_decision_is_not_called_unknown(reader):
    assert get(reader, '/search', q='Rakesh Kumar')['waiting'] == 1


@pytest.mark.parametrize('question,title', [
    ('who should I visit in 560058', 'Companies near PIN 560058'), ('who is ready to buy in Karnataka', 'Companies in Karnataka, Ready to buy'),
    ('customers in Pune', 'Customers in Pune'), ('sensors Pune', 'Companies in Pune, interested in sensors')])
def test_plain_questions(reader, question, title):
    assert get(reader, '/search', q=question)['question'] == title


# Questions in a salesperson's own words -----------------------------------------------------------------
def ask(reader, question):
    return get(reader, '/ask', q=question)


@pytest.mark.parametrize('question', ['customers in Mumbai', 'customers in Kerala', 'customers in xyzpur'])
def test_a_place_with_nobody_on_record_never_lists_everyone(reader, question):
    answer = ask(reader, question)
    assert answer['items'] == [] and answer['missing'].lower() == question.split()[-1].lower() and answer['title'].endswith(answer['missing'])


def test_two_places_say_which_one_is_empty(reader):
    answer = ask(reader, 'customers in Pune and Mumbai')
    assert answer['missing'] == 'Mumbai' and {r['city'] for r in answer['items']} == {'Pune'}
    assert {r['city'] for r in ask(reader, 'customers in Pune or Nashik')['items']} == {'Pune', 'Nashik'}


def test_spelling_and_hindi_places_are_understood_and_said(reader):
    answer = ask(reader, 'customers in Bangalor')
    assert answer['corrected'] == [{'typed': 'bangalor', 'used': 'Bengaluru'}] and {r['city'] for r in answer['items']} == {'Bengaluru'}
    assert {r['city'] for r in ask(reader, 'पुणे के ग्राहक')['items']} == {'Pune'}


@pytest.mark.parametrize('question,name', [
    ('what should I pitch to Lakshmi Automation', 'Lakshmi Automation Pvt Ltd'), ('Kaveri Robotics Mysuru', 'Kaveri Robotics Pvt Ltd'),
    ('show me everything about kaveri drones', 'Kaveri Drones Pvt Ltd'), ('gst number of Meru Instruments', 'Meru Instruments Pvt Ltd'),
    ('is Lakshmi Automation a good customer', 'Lakshmi Automation Pvt Ltd')])
def test_a_company_named_in_a_question_is_opened(reader, question, name):
    found = get(reader, '/search', q=question)
    assert found['kind'] == 'company' and [c['name'] for c in found['companies']] == [name]


def test_unknown_companies_stay_unknown(reader):
    for name in ('Tata Motors Pune', 'Reliance Industries', 'Bharat Forge', 'asdfghjkl', 'tell me a joke'):
        found = get(reader, '/search', q=name)
        assert (found['kind'], found['companies']) == ('company', []), name


def test_time_value_and_count_limit_the_list(reader):
    quiet = ask(reader, "who hasn't ordered in 90 days")['items']
    assert quiet and all(r['order_count'] and r['days_since_order'] >= 90 for r in quiet)
    recent = ask(reader, 'orders from last week')['items']
    assert recent and all(r['days_since_order'] <= 7 for r in recent)
    rich = ask(reader, 'customers worth more than 5 lakh')['items']
    assert rich and all(int(r['value_paise']) >= 5 * 10**7 for r in rich)
    top = ask(reader, 'top 5 customers')['items']
    assert len(top) == 5 and [r['id'] for r in top] == [r['id'] for r in ask(reader, 'customers')['items'][:5]]
    first = ask(reader, 'new customers in the last 6 months')['items']
    assert first and all(r['context'].startswith('First order') for r in first)


def test_public_news_and_website_visits_answer_with_their_evidence(reader):
    hiring = ask(reader, 'companies hiring')
    assert hiring['title'] == 'Companies, current hiring news' and hiring['items']
    looked = ask(reader, 'customers who looked at motors')['items']
    assert looked and all(r['order_count'] and r['context'].endswith(('ago', 'today', 'yesterday')) for r in looked)
    bought = ask(reader, 'who bought sensors last month')['items']
    assert bought and all(r['context'].startswith('Bought') for r in bought)


def test_leaving_something_out(reader):
    everyone, outside, pune = (ask(reader, q)['items'] for q in ('customers', 'customers not in Pune', 'customers in Pune'))
    assert not {'Pune'} & {r['city'] for r in outside} and len(outside) < len(everyone) and pune
    buyers = {r['id'] for r in ask(reader, 'customers who bought sensors')['items']}
    assert not buyers & {r['id'] for r in ask(reader, 'customers who did not buy sensors')['items']}


def test_who_to_call_is_todays_list(reader):
    today = [a['company_id'] for a in get(reader, '/today')['actions']]
    assert [r['id'] for r in ask(reader, 'who should I call')['items']] == today
    assert get(reader, '/search', q='who should I visit today')['kind'] == 'question'


def test_who_to_call_in_one_city_puts_reasons_first(reader):
    rows = ask(reader, 'who should I call in Pune')['items']
    plain = ask(reader, 'companies in Pune')['items']
    assert {r['id'] for r in rows} == {r['id'] for r in plain} and ('Usually orders' in rows[0]['context'] or 'quote' in rows[0]['context'] or 'enquiry' in rows[0]['context'].lower())


def test_regions_short_names_and_unsupported_exclusions(reader):
    assert {r['state'] for r in ask(reader, 'customers in TN')['items']} == {'Tamil Nadu'}
    assert {r['state'] for r in ask(reader, 'leads in South India')['items']} <= {'Karnataka', 'Tamil Nadu', 'Kerala', 'Telangana', 'Andhra Pradesh'}
    assert {r['city'] for r in ask(reader, 'ncr customers')['items']} <= {'Delhi', 'Gurugram', 'Noida', 'Faridabad'}
    assert ask(reader, 'customers without email')['ignored'] == ['without email']
    assert {r['state'] for r in ask(reader, 'customers in West Bengal')['items']} == {'West Bengal'}
    assert {r['state'] for r in ask(reader, 'customers in up')['items']} == {'Uttar Pradesh'}


@pytest.mark.parametrize('yes,no', [
    ('companies hiring', 'companies not hiring'), ('customers who asked for a quote', "customers who haven't asked for a quote"),
    ('leads ready to buy', 'leads not ready to buy'), ('active customers', 'customers who are not active'), ('companies in the news', 'companies not in the news')])
def test_not_gives_the_opposite_list(reader, yes, no):
    hits, others = ({r['id'] for r in ask(reader, q)['items']} for q in (yes, no))
    word = no.split()[0]
    everyone = {r['id'] for r in (get(reader, '/visits') if word == 'companies' else ask(reader, word))['items']}
    assert hits and others and not hits & others and hits | others == everyone
    assert ' no' in ask(reader, no)['title']


def test_vague_words_are_defined_or_reported(reader):
    recent = ask(reader, 'customers who ordered recently')
    assert recent['title'].endswith('ordered in the last 30 days') and all(r['days_since_order'] <= 30 for r in recent['items'])
    assert ask(reader, 'good customers')['ignored'] == ['good']
    for negative in ("customers who haven't ordered recently", 'customers not ordered lately', 'customers with no recent orders', 'who has not bought recently'):
        silent = ask(reader, negative)
        assert silent['title'].endswith('no order in 30 days') and silent['items'] and all(r['days_since_order'] >= 30 for r in silent['items']), negative


def test_localities_and_the_first_digits_of_a_pin(reader):
    assert [r['name'] for r in ask(reader, 'companies in Peenya')['items']] == ['Lakshmi Automation Pvt Ltd']
    assert get(reader, '/search', q='56005')['kind'] == 'pin'


@pytest.mark.parametrize('typed,name', [('लक्ष्मी ऑटोमेशन', 'Lakshmi Automation Pvt Ltd'), ('ಕಾವೇರಿ ರೊಬೋಟಿಕ್ಸ್', 'Kaveri Robotics Pvt Ltd'), ('કાવેરી', 'Kaveri Robotics Pvt Ltd')])
def test_names_typed_in_indian_scripts(reader, typed, name):
    assert get(reader, '/search', q=typed)['companies'][0]['name'] == name


def test_an_unrecorded_pin_says_where_it_is(reader):
    delhi, nowhere = get(reader, '/search', q='110001'), get(reader, '/search', q='999999')
    assert delhi['kind'] == 'pin_unknown' and delhi['area']['place'] == 'Delhi'
    assert nowhere['area'] == {'place': None, 'near': None}


def test_a_mistyped_pin_does_not_hide_a_company_from_its_real_area(reader):
    for area in ({'pin': '411026'}, {'district': 'Pune'}, {'pin': '141026'}):
        rows = {r['name']: r for r in get(reader, '/visits', **area)['items']}
        assert 'Surya Test Instruments' in rows, area
    rows = {r['name']: r for r in get(reader, '/visits', pin='411026')['items']}
    assert 'PIN on record is 141026' in rows['Surya Test Instruments']['context']
    assert 'PIN on record' not in rows['Meru Instruments Pvt Ltd']['context']


# Buying stage --------------------------------------------------------------------------------------
def test_buying_stage_carries_its_evidence_or_says_unknown(reader):
    stage = brief(reader, 'Lakshmi Automation')['stage']
    assert stage['name'] == 'Ready to buy' and 'quote' in stage['why'] and stage['source'] == 'Web store A' and 0 < stage['confidence'] < 1 and stage['how']
    rows = get(reader, '/visits')['items']
    silent = next(r for r in rows if r['stage'] is None)
    unknown = reader.get(f"{W}/customers/{silent['id']}").json()['stage']
    assert unknown['name'] is None and unknown['confidence'] is None and unknown['why'].startswith('No website visits')
    ready = get(reader, '/visits', stage='Ready to buy')['items']
    assert ready and {r['stage'] for r in ready} == {'Ready to buy'} and len(ready) < len(rows)


# Website visits and public records ------------------------------------------------------------------
def test_visits_file_updates_one_company_and_never_guesses_from_a_shared_address(app):
    text = app.get(W + '/files/visits/sample').text
    checked = post(app, '/files/visits/check', {'text': text})
    assert (checked['rows'], checked['problem_count'], checked['problems'][0]['line']) == (3, 1, 7)
    done = post(app, '/files/visits/import', {'text': text})
    known, shared, gmail = done['items']
    assert known['company_id'] and 'company email domain' in known['reason']
    assert shared['company_id'] is None and 'shared by' in shared['reason'] and gmail['company_id'] is None
    assert [(c['before'], c['after']) for c in done['changes']] == [('Unknown', 'Ready to buy')] and done['company_ids'] == [known['company_id']]
    assert post(app, '/files/visits/check', {'text': text})['already_imported'] == 3


def test_public_records_open_a_lead_and_join_its_second_source(app):
    text = app.get(W + '/files/records/sample').text
    assert 'Rumour' in post(app, '/files/records/check', {'text': text})['problems'][0]['message']
    before = {x['name'] for x in get(app, '/leads')['items']}
    done = post(app, '/files/records/import', {'text': text})
    opened = next(c for c in done['customers'] if c['outcome'] == 'opened')
    assert [c['company_id'] for c in done['customers'] if 'Trinetra' in c['written_as']] == [opened['company_id']] * 2
    assert {x['name'] for x in get(app, '/leads')['items']} - before == {'Trinetra Agri Drones Pvt Ltd'}
    page = app.get(f"{W}/customers/{opened['company_id']}").json()
    assert page['stage']['name'] == 'Planning' and {s['source'] for s in page['signals']} == {'State tender portal', 'Job board'}
    industry = fact(page, 'industry')
    assert industry['state'] == 'confirmed' and len(industry['values'][0]['sources']) == 2  # two independent sources agree
    assert post(app, '/files/records/check', {'text': text})['already_imported'] == 3


def test_a_public_record_seen_again_is_refreshed_not_repeated(app):
    line = lambda seen: f'Company,Address,PIN,Type,Title,Date,Last seen,Source\nNavratna Pumps,"4 Ring Road, Surat",395002,Tender,Pump tender,01-10-2026,{seen},Portal\n'
    first = post(app, '/files/records/import', {'text': line('05-10-2026')})
    assert post(app, '/files/records/check', {'text': line('05-10-2026')})['already_imported'] == 1
    post(app, '/files/records/import', {'text': line('20-11-2026')})
    signals = app.get(f"{W}/customers/{first['company_ids'][0]}").json()['signals']
    assert len(signals) == 1 and signals[0]['last_seen'][:10] in ('2026-11-19', '2026-11-20') and signals[0]['published_at'][:10] in ('2026-09-30', '2026-10-01')


def test_only_managers_and_real_files(app, reader):
    assert app.post(W + '/files/visits/check', json={'text': 'a,b\n1,2'}).status_code == 422
    assert app.post(W + '/files/secrets/check', json={'text': 'x'}).status_code == 422
    assert reader.post(W + '/files/visits/import', json={'text': 'x'}).status_code == 403


# A real supplier starting from nothing -------------------------------------------------------------
def test_a_new_supplier_goes_from_empty_to_a_brief(tmp_path):
    import subprocess
    import sys
    command = [sys.executable, str(PROJECT_ROOT / 'start.py')]
    run = lambda *args: subprocess.run([*command, *map(str, args)], capture_output=True, text=True, encoding='utf-8', env={**__import__('os').environ, 'PYTHONIOENCODING': 'utf-8'})
    (tmp_path / 'products.csv').write_text('SKU,Name,Category,Price\nM1,Stepper motor,Motors,"2,400"\nB1,Battery pack,Power,5200\n', encoding='utf-8')
    data = tmp_path / 'mine.sqlite'
    made = run('new', data, '--supplier', 'Orbit Parts', '--catalogue', tmp_path / 'products.csv')
    assert made.returncode == 0, made.stderr
    assert run('new', data, '--supplier', 'Orbit Parts', '--catalogue', tmp_path / 'products.csv').returncode == 1
    folder = tmp_path / 'inbox'
    folder.mkdir()
    (folder / 'a.csv').write_text('Bill No,Bill Date,Party,Mobile,Item,Qty\n1,1-9-2026,Kaveri Robotics Pvt Ltd,98000 00001,M1,20\n2,1-10-2026,M/s Kaveri Robotics,+91 9800000001,M1,20\n'
                                  '3,1-11-2026,KAVERI ROBOTICS,09800000001,Stepper motor,25\n', encoding='utf-8')
    (folder / 'b.csv').write_text('Bill No,Bill Date,Party,Item,Qty\n9,1-9-2026,Someone,Rocket,1\n', encoding='utf-8')
    done = run('inbox', folder, '--data', data)
    assert done.returncode == 1 and '3 orders added' in done.stdout and "'Rocket' is not in your catalogue" in done.stdout, done.stdout + done.stderr
    assert [len(list((folder / n).iterdir())) for n in ('done', 'problems')] == [1, 1] and not list(folder.glob('*.csv'))
    with TestClient(create_app(Settings(data, reference_time='2027-01-10T00:00:00+00:00')), headers=APP) as client:
        info, today = get(client, '/info'), get(client, '/today')
        assert info['supplier'] == 'Orbit Parts' and info['sample_data'] is False
        assert [c['order_count'] for c in get(client, '/customers')['items']] == [3]
        assert today['actions'][0]['kind'] == 'Reorder due' and today['actions'][0]['company'] == 'Kaveri Robotics Pvt Ltd'
        page = brief(client, 'Kaveri Robotics')
        assert page['pitch']['offer'].startswith('Stepper motor again') and fact(page, 'industry')['state'] == 'guess'


def test_daily_priority_matches_today_search_and_order_exclusions(reader, sample):
    data = get(reader, '/leads')
    rows = data['items']
    assert len({r['id'] for r in rows}) == len(rows) > 0
    with closing(sqlite3.connect(sample)) as db:
        excluded = {i for i, in db.execute("""SELECT l.company_id FROM orders o JOIN record_links l USING(record_id)
            WHERE o.order_date<=? AND (o.seller_company_id=? OR o.seller_company_id IS NULL)""", (NOW, data['supplier_id']))}
    assert excluded.isdisjoint(r['id'] for r in rows)
    today = get(reader, '/today')
    for name, amount in today['lead_priority'].items():
        ids = [r['id'] for r in rows if r['priority'] == name]
        assert len(ids) == amount
        assert ids == [r['id'] for r in get(reader, '/ask', q=name + ' leads')['items']]
    for r in rows:
        assert r['score'] == sum(c['points'] for c in r['components'])
        assert 0 < r['score'] <= 100 and r['method'] == 'lead_priority_v1'
        assert all('email' not in e and 'phone' not in e for c in r['components'] for e in c['records'])


def test_benchmark_changes_after_order_import(app, path):
    top = get(app, '/leads')['benchmarks'][0]
    buyer = top['purchases'][0]
    with closing(sqlite3.connect(path)) as db:
        phone, email, gstin = db.execute("""SELECT raw_phone,raw_email,gstin FROM company_records r
            JOIN record_links l ON l.record_id=r.id WHERE l.company_id=? AND l.confidence_status IN ('verified','probable')
            ORDER BY gstin IS NOT NULL DESC, raw_phone IS NOT NULL DESC LIMIT 1""", (buyer['customer_id'],)).fetchone()
    product = get(app, '/products')['items'][0]['name']
    content = io.StringIO()
    csv.writer(content).writerows([['Order no', 'Date', 'Customer', 'Phone', 'Email', 'GSTIN', 'Product', 'Qty'],
        ['LD-100', '27-12-2026', buyer['customer'], phone, email, gstin, product, 1]])
    assert post(app, '/orders/import', {'text': content.getvalue()})['orders'] == 1
    after = get(app, '/leads')['benchmarks'][0]
    assert after['customers'] == top['customers']
    assert int(after['sales_paise']) > int(top['sales_paise'])
    post(app, '/last-import/undo')
    assert get(app, '/leads')['benchmarks'][0] == top


def test_lead_exclusion_includes_unknown_seller_and_noncompleted_orders(app, path):
    before = get(app, '/leads')
    first, second = before['items'][:2]
    with closing(sqlite3.connect(path)) as db, db:
        for lead, seller, status in [(first, None, 'paid'), (second, before['supplier_id'], 'cancelled')]:
            record = db.execute('SELECT record_id FROM record_links WHERE company_id=? LIMIT 1', (lead['id'],)).fetchone()[0]
            db.execute('''UPDATE orders SET record_id=?, seller_company_id=?,status=? WHERE id=(
                SELECT MIN(id) FROM orders WHERE seller_company_id IS NOT NULL AND status='draft')''', (record, seller, status))
    assert {first['id'], second['id']}.isdisjoint(l['id'] for l in get(app, '/leads')['items'])


def test_industry_report_reconciles_and_paginates(reader):
    from app.services.lead_priority import classify
    data = get(reader, '/leads', include_purchases=False)
    assert data['as_of'] == NOW and data['industry_rules']['limit'] == 5
    for b in data['benchmarks']:
        assert 'purchases' not in b
        buyers = b['customer_summaries']
        assert b['customers'] == len({c['customer_id'] for c in buyers}) == len(buyers)
        assert int(b['sales_paise']) == sum(int(c['sales_paise']) for c in buyers)
        assert b['orders'] == sum(c['orders'] for c in buyers)
        assert b['eligible'] == (len(buyers) >= 3)
    b = data['benchmarks'][0]
    c = max(b['customer_summaries'], key=lambda r: r['orders'])
    params = dict(supplier_id=data['supplier_id'], as_of=NOW, industry=b['industry'], company_id=c['customer_id'])
    orders = []
    for offset in range(0, c['orders'], 3):
        page = get(reader, '/industry-orders', **params, offset=offset, limit=3)
        assert page['as_of'] == NOW and page['customer'] == c
        assert len(page['items']) <= 3 and page['industry_sales_paise'] == b['sales_paise']
        orders.extend(page['items'])
    assert len(orders) == c['orders'] and sum(int(r['paise']) for r in orders) == int(c['sales_paise'])
    assert orders[0]['date'] == c['latest'] and orders[-1]['date'] == c['first']
    assert any(len(r['products']) > 1 for r in orders)
    assert all('id' not in r and r['status'] in ('paid','fulfilled') and r['reference'] and r['source'] for r in orders)
    for change, status in [(dict(supplier_id=999999), 404), (dict(industry='Other'), 404),
                           (dict(as_of='2027-01-01T00:00:00Z'), 422), (dict(limit=500), 422)]:
        assert reader.get(W + '/industry-orders', params={**params, **change}).status_code == status
    for lead in data['items']:
        impact = lead['industry_impact']
        assert impact['points'] == lead['components'][3]['points']
        assert impact['without_score'] + impact['points'] == lead['score']
        assert impact['without_priority'] == classify(impact['without_score'])
        assert impact['changed'] == (lead['priority'] != impact['without_priority'])
        if lead['industry_issue'] or lead['industry'] not in {b['industry'] for b in data['benchmarks']}:
            assert impact['points'] == 0


def test_industry_records_exclude_untrusted_links_and_disputed_facts(app, path):
    b = get(app, '/leads')['benchmarks'][0]
    one, two, three = b['customer_summaries'][:3]
    with closing(sqlite3.connect(path)) as db, db:
        db.execute("UPDATE record_links SET confidence_status='uncertain' WHERE company_id=?", (one['customer_id'],))
        db.execute("UPDATE evidence SET verification_status='disputed' WHERE entity_id=? AND attribute_name='industry'", (two['customer_id'],))
        db.execute("UPDATE companies SET industry=NULL WHERE id=?", (three['customer_id'],))
    buyers = {c['customer_id'] for rank in get(app, '/leads')['benchmarks'] for c in rank['customer_summaries']}
    assert all(c['customer_id'] not in buyers for c in [one, two, three])


def test_sales_periods_use_indian_calendar_and_monday_boundaries():
    from app.services.workspace_service import Workspace
    from types import SimpleNamespace
    # A Tuesday, with Monday and New Year's Day falling in the same calendar week.
    data = SimpleNamespace(as_of='2024-01-02T12:00:00+00:00')
    sales = Workspace.sales_periods(data, [
        {'order_date': '2023-12-31T18:29:59+00:00', 'total_paise': 175},
        {'order_date': '2023-12-31T18:30:00+00:00', 'total_paise': 250},
        {'order_date': '2024-01-01T22:00:00+00:00', 'total_paise': 100},
    ])
    assert sales['Daily'][-3:] == [
        {'start': '2023-12-31', 'value_paise': '175', 'orders': 1},
        {'start': '2024-01-01', 'value_paise': '250', 'orders': 1},
        {'start': '2024-01-02', 'value_paise': '100', 'orders': 1},
    ]
    assert sales['Weekly'][-1] == {'start': '2024-01-01', 'value_paise': '350', 'orders': 2}
    assert sales['Weekly'][-2]['orders'] == 1
    assert sales['Weekly'][-3]['orders'] == 0
    assert [r['value_paise'] for r in sales['Yearly']] == ['0', '0', '0', '175', '350']


def test_file_receipt_reconciles_invoice_benchmark_replay_and_undo(app, path):
    raw = (PROJECT_ROOT / 'docs/demo-import-orders.csv').read_text(encoding='utf-8')
    header, row = raw.splitlines()
    raw = header + ',Score,Rank,Benchmark\n' + row + ',99999,1,88888\n'
    source = post(app, '/orders/check', {'text': raw})['input']
    assert source['read'] == source['accepted'] == 1
    assert source['columns'][0]['fields'] == ['order_number']
    assert all(not c['fields'] for c in source['columns'][-3:])
    assert all(v not in str(source) for v in ('Torquevale', '@', '99999', '88888', row.split(',')[3]))
    first = post(app, '/orders/import', {'text': raw})['receipt']
    assert first['input'] == source
    assert first['matches'] == {'matched': 1, 'new': 0, 'unresolved': 0}
    assert first['invoices'] == 1 and first['affected_ids'] and first['at']
    completed = first['sales']['completed']
    assert completed['delta'] == {'orders': 1, 'buyers': 0, 'sales_paise': '1800000'}
    industry, = first['sales']['industries']
    assert industry['industry'] == 'Automotive' and industry['delta'] == completed['delta']
    assert industry['after']['rank'] == industry['before']['rank'] and industry['rank_change'] == 0
    replay = post(app, '/orders/import', {'text': raw})['receipt']
    assert replay['input']['duplicates'] == 1 and replay['invoices'] == 0
    assert replay['sales']['completed']['delta']['sales_paise'] == '0'
    assert replay['sales']['industries'] == []
    post(app, '/last-import/undo')
    assert count(path, "SELECT COUNT(*) FROM orders WHERE order_number='NX-DEMO-RECEIPT-01'") == 0
    changed = post(app, '/orders/import', {'text': raw.replace(',10,99999', ',3,99999')})['receipt']
    assert changed['sales']['completed']['before'] == completed['before']
    assert changed['sales']['completed']['delta']['sales_paise'] == '540000'


def test_receipt_counts_lines_once_and_keeps_unresolved_sales_out(app):
    text = """Order no,Date,Customer,Item,Qty
R1,01-12-2026,Unknown Example,Inductive proximity sensor S100,1
R1,01-12-2026,Unknown Example,Inductive proximity sensor S100,2
R2,01-12-2026,Other,Inductive proximity sensor S100,1
R2,garbage,Other,Missing product,0"""
    receipt = post(app, '/orders/import', {'text': text})['receipt']
    assert receipt['input']['read'] == 4
    assert receipt['input']['accepted'] == receipt['input']['rejected'] == 2
    assert receipt['invoices'] == receipt['unresolved_orders'] == 1
    assert receipt['sales']['completed']['delta'] == dict(orders=0, buyers=0, sales_paise='0')
    assert receipt['sales']['industries'] == []
    assert {p['line'] for p in receipt['problems']} == {5}


@pytest.mark.parametrize('kind', ['visits', 'records', 'products'])
def test_file_receipts_are_scoped_to_the_file(app, kind):
    route = f'/files/{kind}'
    raw = app.get(W + route + '/sample').text
    checked = post(app, route + '/check', {'text': raw})
    result = post(app, route + '/import', {'text': raw})
    receipt = result['receipt']
    assert receipt['input'] == checked['input'] and receipt['input']['read'] > 0
    assert 'sales' not in receipt and 'invoices' not in receipt
    assert receipt['affected_ids'] == result['company_ids']
    assert receipt['input']['accepted'] == (sum(i['actions'] for i in result['items']) if kind == 'visits' else checked['rows'])
    again = post(app, route + '/check', {'text': raw})['input']
    assert again['accepted'] == 0 and again['duplicates'] >= receipt['input']['accepted']


def test_receipt_never_guesses_a_rank_outside_the_benchmark():
    from app.services.import_receipt import sales_change
    totals = dict(sales_paise='100', orders=1, buyers=1)
    before = dict(completed=totals, industries={'A': dict(**totals, rank=5)}, issues={})
    after = dict(completed=totals, industries={'A': dict(**totals, rank=None), 'B': dict(**totals, rank=None)}, issues={})
    left, new = sales_change(before, after, 1, [])['industries']
    assert left['before']['rank'] == 5 and left['after']['rank'] is None
    assert new['before']['rank'] is new['after']['rank'] is None
    assert left['rank_change'] is new['rank_change'] is None


def test_receipt_does_not_bypass_read_only_access(reader):
    raw = (PROJECT_ROOT / 'docs/demo-import-orders.csv').read_text(encoding='utf-8')
    assert reader.post(W + '/orders/import', json={'text': raw}, headers=APP).status_code == 403


# Customers -> What to sell explainable ranking ---------------------------------------------------
def test_brief_pitches_expose_breakdown_identity_and_comparison(reader):
    found = next(page for page in (get(reader, f"/customers/{r['id']}") for r in get(reader, '/customers')['items']) if len(page['pitches']) >= 2)
    ranking, (a, b) = found['ranking'], found['pitches'][:2]
    assert ranking['eligible_products'] == len(found['pitches']) and ranking['active_sort'] == 'score' and ranking['policy_kind'] == 'fixed_weights'
    assert sum(ranking['weights'].values()) == pytest.approx(1)
    gap = ranking['comparison']
    assert (gap['first'], gap['second']) == (a['product'], b['product']) and gap['difference'] == round(a['score'] - b['score'], 2)
    assert sum(f['difference'] for f in gap['factors']) == pytest.approx(gap['difference'], abs=.011)
    for idx, item in enumerate(found['pitches'], 1):
        assert item['rank'] == idx and 0 <= item['score'] <= 100
        assert item['purchase_type'] in ('repeat', 'new') and (item['purchase_type'] == 'repeat') == bool(item['purchases']['orders'])
        assert item['urgency']['label'] and item['urgency']['detail'] and item['next_action'] and item['because']
        assert len(item['factors']) == 5 and sum(f['max_points'] for f in item['factors']) == pytest.approx(100)
        assert sum(f['earned_points'] for f in item['factors']) * item['identity_confidence'] == pytest.approx(item['score'], abs=.011)


def test_brief_sell_sort_ranks_all_candidates_and_preserves_original_rank(reader):
    # Pick a customer with >= 2 pitches and compare score / intent / spend server-side sorting.
    target = None
    for row in get(reader, '/customers')['items']:
        page = get(reader, f"/customers/{row['id']}")
        if len(page['pitches']) >= 2:
            target = row['id']
            break
    assert target is not None
    by_score = get(reader, f'/customers/{target}', sell_sort='score')
    by_intent = get(reader, f'/customers/{target}', sell_sort='intent')
    by_spend = get(reader, f'/customers/{target}', sell_sort='spend')
    assert by_score['ranking']['active_sort'] == 'score'
    assert by_intent['ranking']['active_sort'] == 'intent'
    assert by_spend['ranking']['active_sort'] == 'spend'
    # Same candidate set across all sorts (no pre-slicing to top 3!)
    ids_score = {p['product_id'] for p in by_score['pitches']}
    assert ids_score == {p['product_id'] for p in by_intent['pitches']} == {p['product_id'] for p in by_spend['pitches']}
    # Original recommendation rank stays tied to opportunity score order
    orig_by_id = {p['product_id']: p['rank'] for p in by_score['pitches']}
    assert all(p['rank'] == orig_by_id[p['product_id']] for p in by_intent['pitches'])
    assert all(p['rank'] == orig_by_id[p['product_id']] for p in by_spend['pitches'])
    # Verify actual descending sort invariants
    assert [p['score'] for p in by_score['pitches']] == sorted((p['score'] for p in by_score['pitches']), reverse=True)
    interest = [next(f['earned_points'] for f in p['factors'] if f['key'] == 'browsing') for p in by_intent['pitches']]
    assert interest == sorted(interest, reverse=True)
    assert [int(p['past_spend_paise']) for p in by_spend['pitches']] == sorted((int(p['past_spend_paise']) for p in by_spend['pitches']), reverse=True)
    # Invalid sell_sort is rejected by API validation
    assert reader.get(W + f'/customers/{target}', params={'sell_sort': 'bogus'}).status_code == 422
    # Before-you-call offer remains anchored to original #1 rank regardless of sell_sort
    assert by_score['pitch']['offer'] == by_intent['pitch']['offer'] == by_spend['pitch']['offer']


def test_brief_pitches_never_depend_on_stored_suggestions(app, path):
    # Empty lists and exact ties are covered in test_product_ranking.py, from source records.
    cid = next(r['id'] for r in get(app, '/customers')['items'] if len(get(app, f"/customers/{r['id']}")['pitches']) >= 2)
    shown = lambda: [(p['product_id'], p['rank']) for p in get(app, f'/customers/{cid}')['pitches']]
    before = shown()
    with closing(sqlite3.connect(path)) as db, db:
        db.execute('UPDATE opportunities SET score=99 WHERE company_id=?', (cid,))
    assert shown() == before


@pytest.mark.parametrize('kind', ['orders', 'products', 'visits', 'records'])
def test_simple_sample_is_ready_to_import(app, kind):
    route = '/orders' if kind == 'orders' else f'/files/{kind}'
    raw = app.get(W + route + '/sample?simple=true').text
    checked = post(app, route + '/check', {'text': raw})
    assert checked['input']['accepted'] == checked['input']['read'] > 0
    assert checked['problem_count'] == 0
    if kind == 'orders':
        assert checked['orders'] == 1
        receipt = post(app, route + '/import', {'text': raw})['receipt']
        assert receipt['matches']['matched'] == 1
        assert receipt['sales']['completed']['delta']['sales_paise'] == '1800000'

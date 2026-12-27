"""Matching rules, PIN checks and the published benchmark."""
import json
import sys

import pytest

from app import PROJECT_ROOT

sys.path.insert(0, str(PROJECT_ROOT))
from benchmark.messy_set import make  # noqa: E402
from benchmark.run import import_rows  # noqa: E402
from benchmark.score import after_import, group, measure  # noqa: E402
from nextrace.matching import clean_phone, compare_names, decide, gstin_checksum, gstin_relation, gstin_valid  # noqa: E402
from nextrace.pincodes import check_pin, one_slip_away, place_for  # noqa: E402
from types import SimpleNamespace  # noqa: E402


def gstin(state, pan):
    return f'{state}{pan}1Z' + gstin_checksum(f'{state}{pan}1Z')


def record(name, gst=None, phone=None, email=None, address=None, pin=None):
    return SimpleNamespace(raw_name=name, gstin=gst, phone=clean_phone(phone) or None, raw_email=email,
                           domain=(email or '').rpartition('@')[2] or None, raw_address=address, pin_code=pin)


A, B = gstin('29', 'AAAXA1234A'), gstin('29', 'BBBXB1234B')


@pytest.mark.parametrize('first,second,level', [
    ('Kaveri Robotics Pvt Ltd', 'M/s KAVERI ROBOTICS PRIVATE LIMITED', 'same'),
    ('Lakshmi Automation', 'Laxmi Automations', 'same'),
    ('Meru Engineering Works', 'Meru Engg. Works', 'same'),
    ('Meru Drones', 'Meur Drones', 'close'),
    ('Bharat Drone Systems', 'B.D.S.', 'initials'),
    ('Kaveri Robotics', 'Kaveri Drones', 'related'),
    ('Kaveri Urja 36 Private Limited', 'Kaveri Urja 39 Private Limited', 'sister'),  # one group, two firms
    ('Kaveri-114-Trust', 'Kaveri-144-Trust', 'sister'),
    ('Meru-II Energy Pvt Ltd', 'Meru-III Energy Pvt Ltd', 'sister'),
    ('Meru Energy Six Limited', 'Meru Energy Seven Limited', 'sister'),
    ('Vayu East Infra Limited', 'Vayu West Infra Limited', 'sister'),
    ('Meru Renew Energy Limited', 'Meru Renew Energy Two Limited', 'related'),
    ('Ashoka Bapini Solar Project', 'Ashoka Paleena Solar Project', 'different'),  # most of the name is shared
    ('Garuda Finance Limited', 'Garuda Home Finance Limited', 'related'),
    ('Indus Builders LLP', 'Indus Builders Private Limited', 'related'),
    ('Indus Exports', 'Indus Exports Private Limited', 'same'),
    ('श्री गणेश ट्रेडर्स', 'महालक्ष्मी इंजीनियरिंग', 'different'),
    ('महालक्ष्मी इंजीनियरिंग', 'महालक्ष्मी इंजीनियरिंग प्राइवेट लिमिटेड', 'same'),
    ('பிரபல் சிஸ்டம்ஸ்', 'பிரபல் சிஸ்டம்ஸ்', 'same'),
    ('Café Kaveri – Tools', 'Cafe Kaveri Tools', 'same'),
    ('***', '---', 'unknown'),
    ('Indus Exports India', 'Indus Exports Indai', 'close'),
    ('Pragati Tools Unit 2', 'Pragati Tools', 'same'),
    ('Kaveri Robotics Works Pvt Ltd', 'Kaveri Robotics Work sPvt Ltd', 'same'),
    ('Kaveri Robotics', 'Narmada Plastics', 'different'),
    ('Kaveri Robotics', None, 'unknown')])
def test_names(first, second, level):
    assert compare_names(first, second)[0] == level
    assert compare_names(second, first)[0] == level


@pytest.mark.parametrize('first,second,status', [
    (record('Kaveri Robotics Pvt Ltd', phone='9800000001'), record('Kaveri Robotics Private Limited', phone='+91 98000 00001'), 'accepted'),
    (record('Kaveri Robotics', A), record('Kaveri Robotics', gstin('27', 'AAAXA1234A')), 'accepted'),
    (record('Kaveri Robotics', A, '9800000001', address='5 Ring Road'), record('Kaveri Drones', B, '9800000001', address='5 Ring Road'), 'needs_review'),
    (record('Kaveri Robotics', A), record('Meru Plastics', A), 'needs_review'),
    (record('Kaveri Robotics'), record('Kaveri Robotics'), 'needs_review'),
    (record('Sri Balaji Traders', phone='9800000001'), record('Shree Balaji Traders', phone='9800000001'), 'needs_review'),
    (record('Rakesh Kumar', phone='9800000001'), record('Kaveri Robotics', phone='9800000001'), 'rejected'),
    (record('Rakesh Kumar', phone='9800000001', pin='560001'), record('Kaveri Robotics', phone='9800000001', pin='560001'), 'needs_review'),
    # A dealer near the brand: its name and email, but its own phone and premises.
    (record('Kaveri Robotics', None, '9800000001', 'a@kaveri.example', 'Plot 5, Ring Road', '560001'),
     record('Kaveri Robotics', None, '9800000002', 'a@kaveri.example', 'Shop 88, Temple Street', '560001'), 'needs_review'),
    (record('Kaveri Robotics', pin='560001'), record('Meru Plastics', pin='560001'), 'rejected')])
def test_decisions(first, second, status):
    score, got, reasons = decide(first, second)
    assert got == status, reasons
    assert decide(second, first)[:2] == (score, got)
    assert 0 <= score <= .99 and (score >= .8) == (got == 'accepted')


def test_one_shared_detail_is_never_enough_alone():
    for field, value in (('phone', '9800000001'), ('address', '5 Ring Road'), ('pin', '560001'), ('email', 'ca@office.example')):
        assert decide(record('Kaveri Robotics', **{field: value}), record('Meru Plastics', **{field: value}))[1] != 'accepted'


def test_gstin():
    assert gstin_checksum('27AAPFU0939F1Z') == 'V'  # published worked example
    assert gstin_valid(A) and not gstin_valid(A[:-1] + ('A' if A[-1] != 'A' else 'B'))
    assert gstin_relation(A, B) == 'conflict'
    assert gstin_relation(A, A[:8] + str((int(A[8]) + 1) % 10) + A[9:]) == 'typo'


def test_pin_mistakes_are_questioned_not_corrected():
    assert check_pin('650058', 'Peenya, Bangalore', None, ['560058', '600058']) == {
        'reason': 'PIN 650058 is not a Bengaluru PIN, but the address says Bengaluru', 'suggestions': ['560058']}
    assert check_pin('411026', None, A)['reason'].endswith('GSTIN is registered in Karnataka')
    assert check_pin('560001', 'MG Road, Bengaluru', A) is None
    assert check_pin(None, 'Pune') is None and place_for('999999') is None and place_for('012345') is None
    assert one_slip_away('560058', '560085') and not one_slip_away('560058', '560001')


def rows_of(*records):
    blank = dict(gstin='', email='', phone='', address='', pin='')
    return [{**blank, 'key': key, **fields} for key, fields in records]


def test_a_mistyped_gstin_does_not_take_the_owners_place():
    # The stranger's record is fuller, but the owner has another record that agrees with it.
    joined = import_rows(rows_of(('stranger', dict(name='Meru Plastics Pvt Ltd', gstin=A, phone='9800000009', email='a@meru.example', address='9 Fort Road', pin='411026')),
                                 ('owner', dict(name='Kaveri Robotics Pvt Ltd', gstin=A, phone='9800000001')),
                                 ('order', dict(name='Kaveri Robotics', phone='9800000001'))))
    assert joined['owner'] == joined['order'] != 'owner' and joined['stranger'] == 'stranger'


def test_a_thin_record_does_not_bridge_a_dealer_and_the_brand():
    brand = dict(name='Kaveri Robotics Pvt Ltd', gstin=A, phone='9800000001', email='a@kaveri.example', address='Plot 5, Ring Road', pin='560001')
    dealer = dict(name='Kaveri Robotics', phone='9800000002', email='a@kaveri.example', address='Shop 88, Temple Street', pin='560001')
    joined = import_rows(rows_of(('dealer', dealer), ('thin', dict(name='Kaveri Robotics', email='a@kaveri.example', pin='560001')), ('brand', brand)))
    assert joined['dealer'] != joined['brand']


def test_every_benchmark_company_is_impossible():
    for split in ('tuning', 'first_test', 'test'):
        rows = make(split)
        assert all(r['gstin'][5] == 'X' for r in rows if r['gstin']) and rows == make(split)


def test_published_results_match_the_rules():
    published = json.loads((PROJECT_ROOT / 'benchmark' / 'results.json').read_text(encoding='utf-8'))
    rows = make('test')
    offers = {}
    assigned = import_rows(rows, offers=offers)
    current = measure(rows, assigned, group(rows)[1])
    assert current == published['current']
    assert after_import(rows, assigned, offers) == published['after_import']
    assert current['false_merge_rate'] <= .02 and current['match_rate'] >= .6 and published['after_import']['missed'] <= 15


def test_neighbours_in_one_building_get_their_own_pages():
    # An address already contains its PIN, so together they are one shared detail, not two.
    place = dict(address='Unit 4, Tower B, Ring Road', pin='560001')
    joined = import_rows(rows_of(('one', dict(name='Kaveri Robotics', phone='9800000001', **place)), ('two', dict(name='Meru Plastics', phone='9800000002', **place))))
    assert joined['one'] != 'one' and joined['two'] != 'two' and joined['one'] != joined['two']


def test_arrival_order_does_not_decide_the_result():
    rows = make('tuning')
    together, apart = import_rows(rows), import_rows(rows, 25)
    first, second = (measure(rows, x, {}) for x in (together, apart))
    assert first['wrongly_joined_pairs'] == second['wrongly_joined_pairs'] == 0
    assert abs(first['match_rate'] - second['match_rate']) < .04


def test_an_address_and_its_own_pin_are_one_detail():
    """Sister firms are often registered at one office, so an address alone joins only the very same name."""
    at = dict(address='Tower 1, 15th Floor, Lower Parel', pin='400013')
    assert decide(record('Kaveri Tools', **at), record('Kaveir Tools', **at))[1] == 'needs_review'
    assert decide(record('Kaveri Tools', phone='9811100011', **at), record('Kaveir Tools', phone='9811100011', **at))[1] == 'accepted'
    assert decide(record('Kaveri Tools', **at), record('Kaveri Tools Pvt Ltd', **at))[1] == 'accepted'
    # Numbered firms of one group stay apart even when they share a phone as well, and nobody is asked.
    assert decide(record('Kaveri Urja 36', phone='9811100011', **at), record('Kaveri Urja 39', phone='9811100011', **at))[1] == 'rejected'

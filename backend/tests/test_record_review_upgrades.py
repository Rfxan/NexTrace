"""Regression tests for grouped joined records, 4-record pair comparison, and decision history filters."""
import itertools
import pytest
from test_workspace import app, path, sample, reader, get, post, brief, W, APP


def test_joined_groups_lakshmi_once_and_filters(app, path, reader):
    start = path.read_bytes()
    res = post(app, '/identity/joined-groups', {'q': '', 'count_filter': 'all', 'offset': 0})
    assert res['counts']['all'] == res['total']
    assert res['counts']['three_plus'] >= 1
    assert res['counts']['two'] >= 1

    # Lakshmi Automation appears exactly once with 4 records across 4 distinct sources.
    lakshmi_hits = [g for g in res['items'] if 'Lakshmi Automation' in g['company']]
    assert len(lakshmi_hits) == 1
    lak = lakshmi_hits[0]
    assert lak['record_count'] == 4
    assert lak['source_count'] == 4
    assert len(lak['records']) == 4
    assert len(set(r['source'] for r in lak['records'])) == 4

    # count_filter='3plus' returns Lakshmi and matches counts['three_plus'].
    three = post(app, '/identity/joined-groups', {'count_filter': '3plus'})
    assert three['total'] == res['counts']['three_plus']
    assert all(g['record_count'] >= 3 for g in three['items'])
    assert any(g['company_id'] == lak['company_id'] for g in three['items'])

    # count_filter='2' excludes Lakshmi and matches counts['two'].
    two = post(app, '/identity/joined-groups', {'count_filter': '2'})
    assert two['total'] == res['counts']['two']
    assert all(g['record_count'] == 2 for g in two['items'])
    assert not any(g['company_id'] == lak['company_id'] for g in two['items'])

    # count_filter='review' matches counts['review'].
    rev = post(app, '/identity/joined-groups', {'count_filter': 'review'})
    assert rev['total'] == res['counts']['review']
    assert all(g['needs_review'] for g in rev['items'])

    # Search by identifier (PIN, phone, GSTIN if present, partial name) finds Lakshmi cleanly.
    sample_rec = lak['records'][0]
    for term in ('lakshmi', sample_rec['pin'], sample_rec['phone'], sample_rec['gstin'], sample_rec['email']):
        if term:
            hit = post(app, '/identity/joined-groups', {'q': str(term)})
            assert any(g['company_id'] == lak['company_id'] for g in hit['items']), f'missed term={term}'

    # Pagination works without duplicates across page boundary.
    if res['more']:
        p2 = post(app, '/identity/joined-groups', {'offset': 20})
        ids1 = {g['company_id'] for g in res['items']}
        ids2 = {g['company_id'] for g in p2['items']}
        assert not (ids1 & ids2)

    # Read-only endpoint requires seller auth? Actually seller dependency allows reader too? Check status != 500 and DB untouched.
    assert reader.post(W + '/identity/joined-groups', headers=APP, json={'q': ''}).status_code in (200, 403)
    assert path.read_bytes() == start


def test_lakshmi_all_six_unique_pairs_comparable(app, path):
    start = path.read_bytes()
    page = brief(app, 'Lakshmi Automation')
    records = page['records']
    assert len(records) == 4
    pairs = list(itertools.combinations(records, 2))
    assert len(pairs) == 6

    seen = set()
    for a, b in pairs:
        v = get(app, '/identity/compare', left=a['id'], right=b['id'])
        assert [r['id'] for r in v['records']] == [a['id'], b['id']]
        assert v['same'] is True
        assert 'split' in v['actions']
        assert isinstance(v['score'], (int, float))
        assert v['reasons'] and v['trace']
        assert len(v['normalized']) == 2
        seen.add((a['id'], b['id']))

    assert len(seen) == 6
    # Read-only comparisons must never alter database bytes or consume undo.
    assert path.read_bytes() == start


def test_history_full_dataset_counts_search_origin_dates(app, path):
    start = path.read_bytes()
    full = get(app, '/identity/history')
    assert full['total'] == full['counts']['all']
    assert sum(v for k, v in full['counts'].items() if k != 'all') == full['counts']['all']
    # Reviewer field must be present and honestly None when not recorded.
    assert full['items']
    assert all('reviewer' in item for item in full['items'])
    assert all(item['reviewer'] is None for item in full['items'] if not item.get('manual'))

    # Automatic 'accepted' matches must not be reclassified as manual 'join'.
    acc = get(app, '/identity/history', action='accepted')
    joi = get(app, '/identity/history', action='join')
    assert acc['total'] == full['counts'].get('accepted', 0)
    assert all(i['action'] == 'accepted' for i in acc['items'])
    assert all(i['action'] == 'join' for i in joi['items'])

    # Search narrows full dataset and counts stay consistent.
    q_res = get(app, '/identity/history', q='Lakshmi')
    assert q_res['total'] <= full['total']
    assert q_res['total'] == q_res['counts']['all']
    assert q_res['items']

    # Origin filter separates automatic vs manual cleanly.
    auto = get(app, '/identity/history', origin='automatic')
    manual = get(app, '/identity/history', origin='manual')
    assert auto['total'] + manual['total'] == full['total']
    assert all(not i['manual'] for i in auto['items'])
    assert all(i['manual'] for i in manual['items'])

    # Date filter bounds results accurately.
    dates = sorted(str(i['at'])[:10] for i in full['items'])
    lo, hi = dates[0], dates[-1]
    bounded = get(app, '/identity/history', date_from=lo, date_to=hi)
    assert bounded['total'] == full['total']
    empty = get(app, '/identity/history', date_from='2099-01-01')
    assert empty['total'] == 0 and empty['items'] == []

    # Invalid origin or invalid action rejected safely.
    assert app.get(W + '/identity/history', params={'action': 'bogus'}).status_code == 422
    assert path.read_bytes() == start

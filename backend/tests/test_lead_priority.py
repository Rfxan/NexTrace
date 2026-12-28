from datetime import datetime, timedelta, timezone

import pytest

from app.services.lead_priority import activity, benchmarks, classify, ranking, score

NOW = datetime(2026, 12, 28, 12, tzinfo=timezone.utc)


def event(kind, days=0, seconds=0):
    return dict(event_type=kind, product='Motor', product_id=1, source='Shop',
                event_time=(NOW - timedelta(days=days, seconds=seconds)).isoformat())


def signal(kind='Tender', status='active', source='available'):
    return dict(id=1, current=status == 'active', status=status, source_status=source,
                title='Equipment', type=kind, last_seen=NOW.isoformat(), source='Portal')


def result(events=(), signals=(), industry=None, rank=None):
    return score(dict(industry=industry), events, signals, {1: ['Motor']},
                 (None if industry else 'No industry', []), {industry: rank} if rank else {}, NOW)


@pytest.mark.parametrize('points,expected', [(0, None), (1, 'Limited Evidence'), (24.99, 'Limited Evidence'),
    (25, 'Low Priority'), (49.99, 'Low Priority'), (50, 'Medium Priority'), (74.99, 'Medium Priority'),
    (75, 'High Priority'), (100, 'High Priority')])
def test_boundaries(points, expected):
    assert classify(points) == expected


def test_extremes_and_unknown_industry():
    empty = result()
    assert empty['score'] == 0 and all(c['missing'] for c in empty['components'])
    events = [event('quote_request'), event('enquiry')] + [event('view', i) for i in range(6)]
    full = result(events, [signal(), signal('Hiring')], 'Robotics',
                  dict(industry='Robotics', rank=1, points=15, customers=3))
    assert full['score'] == 100
    assert [f['points'] for f in full['components']] == [40, 25, 20, 15]
    assert result(events, [signal()])['score'] == 85
    assert 'Not enough historical' in result(industry='Robotics')['missing'][-2]


@pytest.mark.parametrize('kind,days,points', [('enquiry', 30, 30), ('enquiry', 31, 20), ('enquiry', 91, 0),
    ('quote_request', 90, 25), ('quote_request', 30, 40), ('add_to_cart', 30, 15), ('add_to_cart', 31, 0),
    ('quote_request', -1, 0), ('view', -1, 0), ('search', 0, 0)])
def test_only_one_event(kind, days, points):
    assert result([event(kind, days)] * 3)['score'] == points


@pytest.mark.parametrize('count,points', [(1, 5), (2, 10), (3, 15), (4, 15), (5, 20)])
def test_repeated_interactions(count, points):
    events = [event('download', seconds=i * 90) for i in range(count)]
    assert result(events * 2 + [event('download', seconds=3), event('view', 91)])['score'] == points
    assert not activity([dict(event('view'), product=None, product_id=None)], NOW)[1]


def test_signals():
    for bad in ('expired', 'conflicting', 'rejected', 'stale', 'completed'):
        assert result(signals=[signal(status=bad)])['score'] == 0
    assert result(signals=[signal(source='unreachable'), signal(source='retired')])['score'] == 0
    assert result(signals=[dict(signal(), last_seen=(NOW + timedelta(seconds=1)).isoformat())])['score'] == 0
    assert result(signals=[dict(signal(), id=2)])['score'] == 15
    assert result(signals=[signal('Hiring'), signal('News')])['score'] == 10


def test_industry_sales_distinct_and_isolated():
    companies = {i: dict(name=str(i), industry=str(i // 3)) for i in range(18)}
    support = {i: (None, []) for i in companies}
    orders = {i: [dict(id=i, currency='INR', order_date=NOW.isoformat(), observed_at=NOW.isoformat(),
                       seller_company_id=30, total_paise=100 + i)] for i in companies}
    orders[17] += [orders[17][0], dict(orders[17][0], id=20, total_paise=50)]
    orders[0] += [dict(orders[0][0], id=21, currency='USD', total_paise=999999),
                  dict(orders[0][0], id=22, seller_company_id=60, total_paise=999999)]
    support[15] = ('inferred', [])
    top = benchmarks(companies, orders, support, 30, NOW)
    assert [b['industry'] for b in top] == ['4', '3', '2', '1', '0']
    orders[17].append(dict(orders[17][0], id=23, total_paise=100))
    top = benchmarks(companies, orders, support, 30, NOW)
    assert [b['points'] for b in top] == [0, 15, 12, 12, 10]
    assert top[0]['sales_paise'] == '383' and top[0]['customers'] == 2
    assert benchmarks(companies, orders, support, 60, NOW)[0]['sales_paise'] == '999999'


def test_order_and_ties():
    rows = [dict(result([event('enquiry', d)]), id=i) for i, d in [(4, 2), (2, 1), (1, 1)]]
    rows.append(dict(result([event('view')], [signal()]), id=3))
    assert {r['score'] for r in rows} == {30}
    assert [r['id'] for r in sorted(rows, key=ranking)] == [1, 2, 4, 3]
    assert ranking(dict(rows[0], signal_count=2)) < ranking(dict(rows[0], engagement_count=9)) < ranking(rows[0])


def test_industry_rules_and_repeated_names_without_inflation():
    from app.services.lead_priority import industry_rules
    rules = industry_rules()
    assert rules['minimum'] == 3 and rules['maximum'] == 15
    assert [(t['first'], t['last'], t['points']) for t in rules['tiers']] == [(1, 2, 15), (3, 4, 12), (5, 5, 10)]
    companies = {i: dict(name='Shared name', industry='Machinery') for i in range(5)}
    support = {i: (None, []) for i in companies}
    support[3] = ('unconfirmed', [])
    support[4] = ('disputed', [])
    order = dict(id=10, order_date=NOW.isoformat(), observed_at=NOW.isoformat(), currency='INR',
                 seller_company_id=9, total_paise=9007199254740993)
    history = {i: [dict(order, id=i)] for i in companies}
    later = (NOW + timedelta(seconds=1)).isoformat()
    history[0] += [order, order, dict(order, id=11, order_date=later), dict(order, id=12, observed_at=later),
                   dict(order, id=13, currency='USD'), dict(order, id=14, seller_company_id=None)]
    row, = benchmarks(companies, history, support, 9, NOW)
    assert row['orders'] == 4 and row['customers'] == 3 and row['eligible']
    assert row['sales_paise'] == str(4 * order['total_paise'])
    assert [c['orders'] for c in row['customer_summaries']] == [2, 1, 1]
    assert benchmarks(companies, {}, support, 9, NOW) == []


@pytest.mark.parametrize('total,points,without,changed', [
    (82, 12, 'Medium Priority', True), (50, 10, 'Low Priority', True),
    (25, 15, 'Limited Evidence', True), (12, 12, None, True),
    (40, 0, 'Low Priority', False), (72, 12, 'Medium Priority', False)])
def test_same_evaluation_industry_impact(total, points, without, changed):
    from app.services.lead_priority import industry_impact
    assert industry_impact(total, points) == dict(points=points, without_score=total-points,
        without_priority=without, changed=changed)

"""What one saved change did to Lead Discovery. Both sides use lead_priority at the same moment in time."""
from sqlalchemy.orm import Session

from . import lead_priority
from .workspace_service import Workspace

SHOWN = 10


def snapshot(engine, now):
    with Session(engine) as s:
        w = Workspace(s, now)
        companies = w.companies()
        rows = w.prospects(companies, w.orders(), w.intent(), w.signals())
        return {'names': {i: c['name'] for i, c in companies.items()}, 'customers': {i for i, o in w.orders().items() if o},
                'leads': {r['id']: {'rank': n, 'score': r['score'], 'priority': r['priority'],
                                    'parts': {c['key']: (c['points'], c['reason']) for c in r['components']}} for n, r in enumerate(rows, 1)}}


def compare(before, after, touched=()):
    """Leads whose score or place moved. A lead that only shifted because others moved is counted, not listed."""
    old, new, touched = before['leads'], after['leads'], set(touched)
    items, shifted = [], 0
    for i in old.keys() | new.keys():
        a, b = old.get(i), new.get(i)
        if a and b and a['score'] == b['score'] and a['parts'] == b['parts']:
            shifted += a['rank'] != b['rank']
            if i not in touched or a['rank'] == b['rank']:
                continue
        score = lambda side: side['score'] if side else None
        movement = ('new' if a is None else 'customer' if b is None and i in after['customers'] else 'removed' if b is None
                    else 'up' if b['rank'] < a['rank'] else 'down' if b['rank'] > a['rank'] else 'same')
        points = lambda side, key: side['parts'][key][0] if side else 0
        items.append({'company_id': i, 'company': (after['names'].get(i) or before['names'].get(i)), 'movement': movement,
                      'rank_before': a and a['rank'], 'rank_after': b and b['rank'], 'score_before': score(a), 'score_after': score(b),
                      'score_change': b['score'] - a['score'] if a and b else None, 'priority_before': a and a['priority'], 'priority_after': b and b['priority'],
                      'factors': [{'key': k, 'label': name, 'before': points(a, k), 'after': points(b, k), 'reason': b['parts'][k][1] if b else None}
                                  for k, (name, *_) in lead_priority.FACTORS.items() if points(a, k) != points(b, k)]})
    items.sort(key=lambda r: (r['company_id'] not in touched, -abs((r['score_after'] or 0) - (r['score_before'] or 0)), r['company_id']))
    return {'items': items[:SHOWN], 'changed': len(items), 'shifted': shifted, 'total_before': len(old), 'total_after': len(new)}

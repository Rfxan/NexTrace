"""Committed file receipts. Keep the reporting scope fixed across both reads."""
from collections import Counter, defaultdict
from datetime import datetime, timezone

from sqlalchemy.orm import Session

from . import lead_priority
from .workspace_service import Workspace


def totals(orders):
    return dict(sales_paise=str(sum(o['total_paise'] for o in orders.values())),
                orders=len(orders), buyers=len({o['company_id'] for o in orders.values()}))


def snapshot(engine, now, seller):
    if seller is None:
        return None
    with Session(engine) as session:
        workspace = Workspace(session, now)
        workspace.seller_id = seller
        companies = workspace.companies()
        history = workspace.orders()
        support = lead_priority.industries(workspace, companies)
        # Completed supplier sales can include buyers whose industry is not verified.
        completed = {o['id']: o for cid, orders in history.items() if cid in companies
                     for o in orders if o['currency'] == 'INR' and datetime.fromisoformat(o['observed_at']) <= now}
        buckets = defaultdict(dict)
        for industry, _, order in lead_priority.eligible_orders(companies, history, support, seller, now):
            buckets[industry][order['id']] = order
        ranked = lead_priority.benchmarks(companies, history, support, seller, now, include_purchases=False)
        ranks = {r['industry']: r['rank'] for r in ranked}
        return dict(completed=totals(completed), issues={cid: row[0] for cid, row in support.items() if row[0]},
                    industries={k: dict(**totals(v), rank=ranks.get(k)) for k, v in buckets.items()})


def difference(before, after):
    return dict(before=before, after=after, delta=dict(
        sales_paise=str(int(after['sales_paise']) - int(before['sales_paise'])),
        orders=after['orders'] - before['orders'], buyers=after['buyers'] - before['buyers']))


def sales_change(before, after, seller, ids):
    if before is None or after is None:
        return None
    changes = []
    empty = dict(**totals({}), rank=None)
    for name in sorted(before['industries'].keys() | after['industries'].keys()):
        old, new = before['industries'].get(name, empty), after['industries'].get(name, empty)
        if old != new:
            shift = old['rank'] - new['rank'] if old['rank'] and new['rank'] else None
            changes.append(dict(industry=name, **difference(old, new), rank_change=shift))
    return dict(supplier_id=seller, completed=difference(before['completed'], after['completed']),
                industries=changes, min_customers=lead_priority.MIN_CUSTOMERS, top=len(lead_priority.RANK_POINTS),
                exclusions=[dict(company_id=i, reason=after['issues'][i]) for i in ids if i in after['issues']])


def receipt(kind, trace, checked, result, as_of):
    # Revalidation happens under the writer lock. Never use the earlier browser preview.
    outcome = dict(kind=kind, at=datetime.now(timezone.utc).isoformat(timespec='seconds'), cutoff=as_of,
                   input=trace.summary(), problems=checked['problems'][:50], warnings=checked['warnings'][:50],
                   problem_count=len(checked['problems']), already_imported=checked['already_imported'],
                   affected_ids=result['company_ids'])
    if kind in ('orders', 'records'):
        customers = result['customers']
        counts = Counter(c['outcome'] for c in customers)
        outcome['matches'] = dict(matched=counts['joined'], new=counts['opened'],
                                  unresolved=counts['review'] + counts['unknown'])
        if kind == 'orders':
            outcome['invoices'] = result['orders']
            outcome['unresolved_orders'] = sum(c['orders'] for c in customers if c['outcome'] in ('review', 'unknown'))
            outcome['invoice_paise'] = str(sum(int(c['value_paise']) for c in customers))
    if kind == 'visits':
        outcome['visits'] = dict(count=result['visits'], actions=sum(i['actions'] for i in result['items']),
                                 unknown=sum(i['company_id'] is None for i in result['items']))
    if kind == 'products':
        outcome['catalogue'] = dict(added=result['products'], updated=result['updated'])
    return outcome

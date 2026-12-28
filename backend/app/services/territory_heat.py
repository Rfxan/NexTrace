"""Supplier heat metrics. Deduplicate accounts separately at each geographic level."""
from collections import Counter, defaultdict
from datetime import datetime, timezone

from .workspace_service import Workspace


def instant(value):
    return datetime.fromisoformat(value).astimezone(timezone.utc)


def heat(data, days):
    reference = data.reference['as_of']
    workspace = Workspace(data.s, reference)
    seller = int(data.q.supplier_id) if data.q.supplier_id else workspace.seller_id
    catalogue = {o.product_id for o in data.offerings if o.company_id == seller
                 and instant(o.last_verified) <= reference}
    groups = {}

    def in_range(value):
        return not days or workspace.days_since(value) < days

    def areas(places):
        seen = set()
        for p in places:
            if p.country_id != 'IN' or not data.geo_matches(p):
                continue
            for key, name, level in [('IN', 'India', 'country'), (p.state_id, p.state or 'Unknown', 'state'),
                                     (p.city_id, p.name, 'city')]:
                if key in seen:
                    continue
                seen.add(key)
                if key not in groups:
                    groups[key] = dict(id=key, name=name, level=level, state=p.state_id if level == 'city' else None,
                                       lat=p.latitude if level == 'city' else None, lon=p.longitude if level == 'city' else None,
                                       customers=set(), leads=set(), demand=Counter(), bought=Counter(), revenue=0)
                yield groups[key]

    history = defaultdict(list)
    for order in data.orders:
        if seller is None or order.seller_company_id != seller or order.status not in ('paid', 'fulfilled'):
            continue
        cid = data.links[order.record_id]
        history[cid].append(dict(order_date=order.order_date, total_paise=order.total_paise))
        if cid not in data.base_ids or not in_range(order.order_date):
            continue
        items = [i for i in data.items_by_order[order.id] if i.product_id in data.product_ids]
        partial = data.q.product_id or data.q.category
        if partial and not items:
            continue
        for area in areas([data.order_place(order)]):
            area['customers'].add(cid)
            if order.currency == 'INR':
                area['revenue'] += sum(i.subtotal_paise for i in items) if partial else order.total_paise
            area['bought'].update({i.product_id for i in items})

    interest = defaultdict(Counter)
    for event in data.filtered_events:
        cid = data.sessions[event.session_id].company_id
        if event.product_id in catalogue and in_range(event.event_time):
            interest[cid][event.product_id] += 1
    prospects = {o.company_id for o in data.filtered_opportunities if o.product_id in catalogue
                 and instant(o.as_of) <= reference and in_range(o.as_of)}
    for cid in data.base_ids - {seller}:
        for area in areas(data.presence[cid]):
            area['demand'].update(interest[cid])
            if cid not in history and (interest[cid] or cid in prospects):
                area['leads'].add(cid)

    due = {}
    for cid, orders in history.items():
        orders.sort(key=lambda o: o['order_date'])
        status = workspace.status(workspace.customer({}, orders))
        if status in ('Reorder due', 'Gone quiet'):
            due[cid] = status

    def accounts(ids):
        return [dict(id=str(cid), name=data.companies[cid].legal_name, status=due.get(cid))
                for cid in sorted(ids)[:8]]

    def products(counts):
        return [[data.products[pid].name, count] for pid, count in counts.most_common(3)]

    uncovered = set()
    for region in groups.values():
        if region['level'] == 'state' and region['demand'] and len(region['leads']) > len(region['customers']):
            uncovered.update(region['leads'])

    for area in groups.values():
        customers, leads = area['customers'], area['leads']
        actions = sum(area['demand'].values())
        area.update(follow=accounts(customers.intersection(due)), opportunities=accounts(leads),
                    customers=len(customers), leads=len(leads), bought=products(area['bought']),
                    interested=products(area['demand']), demand=actions,
                    gap=len(uncovered) if area['level'] == 'country' else len(leads) if actions and len(customers) < len(leads) else 0)
    return dict(seller=data.companies[seller].legal_name if seller else None,
                supplier_id=str(seller) if seller else None, areas=list(groups.values()))

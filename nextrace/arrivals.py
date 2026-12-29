"""Bring in website visits and public records, one file at a time.

A visit is given to a company only when the evidence is clear; a shared office address
is never enough. A public record can add a company that has never ordered, which is how
new leads arrive. Only the companies in the file are refreshed.
"""
import hashlib
import re
from collections import defaultdict
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from .accounts import open_account
from .analytics import refresh_opportunities
from .graph import materialize
from .ingest import ingest_batch
from .db import among
from .matching import GENERIC_DOMAINS
from .models import BusinessSignal, Company, CompanyRecord, Product, RecordLink, Source, WebSession
from .provenance import observe
from .updates import DATE_FORMATS, INDIA, at_midnight, check_contact, finish, heading, import_source, product_finder, read_date, read_table, record_key, store_contacts
from .visits import attribute_visits

VISIT_COLUMNS = {
    'visit_id': ('session id', 'session', 'visit'), 'time': ('timestamp', 'date time', 'date and time', 'date', 'started at'), 'action': ('event', 'event type', 'activity'),
    'email': ('user email', 'account email', 'login'), 'device_id': ('device', 'device identifier', 'client id'), 'ip': ('ip address', 'source ip'),
    'product': ('sku', 'item', 'product name', 'product viewed', 'page'), 'search_words': ('search', 'search query', 'query'), 'device_type': ('platform',), 'user_agent': ('browser',)}
VISIT_NEEDS = {'visit_id': 'visit ID', 'time': 'time', 'action': 'action'}
ACTIONS = {'view': 'view', 'page view': 'view', 'product view': 'view', 'search': 'search', 'download': 'download', 'datasheet': 'download', 'enquiry': 'enquiry', 'inquiry': 'enquiry',
           'contact': 'enquiry', 'add to cart': 'add_to_cart', 'cart': 'add_to_cart', 'quote': 'quote_request', 'quote request': 'quote_request', 'rfq': 'quote_request'}
RECORD_COLUMNS = {
    'customer_name': ('company', 'company name', 'name', 'buyer', 'importer', 'organisation', 'organization'), 'type': ('record type', 'signal', 'kind'),
    'title': ('headline', 'description', 'details'), 'date': ('published', 'published on', 'date published'), 'source': ('source name', 'portal', 'register'),
    'last_seen': ('seen', 'seen on', 'checked on'), 'category': ('product type', 'product category', 'goods'), 'link': ('url', 'source url', 'web address'),
    'gstin': ('gst', 'gst number', 'gst no'), 'email': ('email id',), 'phone': ('mobile', 'telephone'), 'address': ('registered address', 'office address'),
    'pin_code': ('pin', 'pincode', 'postal code'), 'industry': ('sector',), 'company_size': ('employees', 'size')}
RECORD_NEEDS = {'customer_name': 'company', 'type': 'type', 'title': 'title', 'date': 'date', 'source': 'source'}
# What each kind of record says about future buying, and how much one such record is worth alone.
KINDS = {'tender': ('tender', .85, 'planned'), 'import': ('import_export', .85, 'unknown'), 'imports': ('import_export', .85, 'unknown'), 'import export': ('import_export', .85, 'unknown'),
         'export': ('import_export', .8, 'unknown'), 'project': ('project', .7, 'planned'), 'hiring': ('hiring', .6, 'unknown'), 'job': ('hiring', .6, 'unknown'),
         'job post': ('hiring', .6, 'unknown'), 'news': ('news', .55, 'unknown'), 'patent': ('news', .55, 'unknown'), 'website': ('website_update', .55, 'unknown')}
KEEP_VISITS_DAYS = 90


def read_time(value):
    """A time in the file as UTC. Times without a zone are taken as Indian time."""
    try:
        found = datetime.fromisoformat(value.strip().replace('Z', '+00:00'))
    except ValueError:
        for pattern in (f'{d}{t}' for d in DATE_FORMATS for t in (' %H:%M:%S', ' %H:%M', ' %I:%M %p')):
            try:
                found = datetime.strptime(value.strip(), pattern)
                break
            except ValueError:
                continue
        else:
            return None
    return (found if found.tzinfo else found.replace(tzinfo=INDIA)).astimezone(timezone.utc).replace(microsecond=0)


def report(items, problems, warnings, repeated):
    return {'items': items, 'problems': sorted(problems, key=lambda p: p['line']), 'warnings': warnings, 'already_imported': repeated}


def check_visits(s, text, now, trace=None):
    """Read a visits file. Each line is one action; lines with the same visit ID belong together."""
    find, visits, problems, warnings, bad = product_finder(s), {}, [], [], set()
    known = set(s.scalars(select(WebSession.external_key).join(Source, Source.id == WebSession.source_id).where(Source.reference == 'nextrace:visit-import')))
    for line, row in read_table(text, VISIT_COLUMNS, VISIT_NEEDS, trace):
        if trace:
            trace.members[row['visit_id']] += 1
        at, action = read_time(row['time']), ACTIONS.get(heading(row['action']))
        errors = [message for wrong, message in (
            (not row['visit_id'], 'Visit ID is missing'), (at is None, f"Time '{row['time']}' is not readable. Use 28-12-2026 14:30"),
            (at is not None and at > now, 'Time is in the future'), (action is None, f"Action '{row['action']}' is not known. Use view, search, download, enquiry, add to cart or quote")) if wrong]
        if errors:
            problems += [{'line': line, 'message': e} for e in errors]
            bad.add(row['visit_id'])
            continue
        product, hint = find(row['product']) if row.get('product') else (None, '')
        if row.get('product') and product is None:
            warnings.append({'line': line, 'message': f"'{row['product']}' is not in your catalogue, so only the visit is kept{hint}"})
        domain = (row.get('email') or '').rpartition('@')[2].lower() or None
        visit = visits.setdefault(row['visit_id'], {'visit_id': row['visit_id'], 'domain': None, 'device': None, 'ip': None, 'device_type': None, 'user_agent': None, 'events': []})
        for key, value in (('domain', None if domain in GENERIC_DOMAINS else domain), ('device', row.get('device_id')), ('ip', row.get('ip')),
                           ('device_type', row.get('device_type')), ('user_agent', row.get('user_agent'))):
            visit[key] = visit[key] or value or None
        visit['events'].append({'type': action, 'at': at.isoformat(), 'product_id': product.id if product else None, 'words': row.get('search_words') or None})
    fresh = [v for key, v in visits.items() if key not in bad and key not in known]
    if trace:
        trace.groups(bad, known.intersection(trace.members), sum(len(v['events']) for v in fresh))
    return report(fresh, problems, warnings, sum(key in known for key in visits))


def import_visits(engine, visits, as_of):
    if not visits:
        return {'visits': 0, 'items': [], 'company_ids': []}
    source_id = import_source(engine, 'nextrace:visit-import', 'Website visits', .85, purpose='Understand which products a business is interested in')
    until = (datetime.fromisoformat(as_of) + timedelta(days=KEEP_VISITS_DAYS)).isoformat()
    ids = ingest_batch(engine, source_id, 'sessions', [{
        'external_key': v['visit_id'], 'domain': v['domain'], 'device_identifier': v['device'], 'source_ip': v['ip'], 'device_type': v['device_type'], 'user_agent': v['user_agent'],
        'started_at': min(e['at'] for e in v['events']), 'ended_at': max(e['at'] for e in v['events']),
        'purpose': 'Understand buying interest', 'retain_until': until} for v in visits])
    ingest_batch(engine, source_id, 'activity_events', [{
        'external_key': f'{n}', 'session_id': session_id, 'product_id': e['product_id'], 'event_type': e['type'], 'event_time': e['at'], 'search_query': e['words'], 'details': {}}
        for session_id, v in zip(ids, visits) for n, e in enumerate(v['events'])])
    with Session(engine) as s, s.begin():
        placed = attribute_visits(s, set(ids))
        materialize(s, ids)
        names = dict(s.execute(select(Company.id, Company.legal_name).where(among(Company.id, {c for c, *_ in placed.values() if c}))).all())
        if names:
            refresh_opportunities(s, as_of, company_ids=sorted(names))
        items = [{'visit': v['visit_id'], 'actions': len(v['events']), 'company_id': placed[i][0], 'company': names.get(placed[i][0]),
                  'confidence': placed[i][1], 'reason': placed[i][2]} for i, v in zip(ids, visits)]
    return {'visits': len(ids), 'items': sorted(items, key=lambda x: x['company_id'] is None), 'company_ids': sorted(names)}


def signal_key(row):
    return hashlib.sha256('|'.join(heading(row[k]) for k in ('customer_name', 'type', 'title', 'source')).encode()).hexdigest()[:16]


def check_records(s, text, today, trace=None):
    """Read a file of public records: tenders, imports, hiring, projects and news about companies."""
    items, problems, warnings, seen, repeated = [], [], [], set(), 0
    categories = {heading(c): c for c in s.scalars(select(Product.category).distinct())}
    stored = {key.rsplit('-', 1)[-1]: last for key, last in s.execute(select(BusinessSignal.external_key, BusinessSignal.last_seen).where(BusinessSignal.external_key.like('record-%')))}
    for line, row in read_table(text, RECORD_COLUMNS, RECORD_NEEDS, trace):
        kind, day = KINDS.get(heading(row['type'])), read_date(row['date'])
        last = read_date(row['last_seen']) if row.get('last_seen') else today
        errors = [message for wrong, message in (
            (not row['customer_name'], 'Company is missing'), (not row['title'], 'Title is missing'), (not row['source'], 'Source is missing. Every public record needs one'),
            (kind is None, f"Type '{row['type']}' is not known. Use tender, import, project, hiring, news or website"),
            (day is None, f"Date '{row['date']}' is not readable. Use 28-12-2026"), (day is not None and day > today, 'Date is in the future'),
            (last is None, f"Last seen date '{row.get('last_seen')}' is not readable"), (last is not None and last > today, 'Last seen date is in the future')) if wrong]
        if errors:
            problems += [{'line': line, 'message': e} for e in errors]
            continue
        key = signal_key(row)
        if key in seen or stored.get(key, '') >= at_midnight(last.isoformat()):
            repeated += 1
            continue
        seen.add(key)
        category = categories.get(heading(row.get('category')))
        if not category:
            warnings.append({'line': line, 'message': f"'{row['category']}' is not one of your product types" if row.get('category') else 'No product type given, so it will not suggest a product'})
        contact = check_contact({k: row.get(k, '') for k in ('customer_name', 'gstin', 'email', 'phone', 'address', 'pin_code')}, lambda m, n=line: warnings.append({'line': n, 'message': m}))
        link = row.get('link') or ''
        items.append({**contact, 'key': key, 'kind': kind, 'type_word': row['type'].strip().capitalize(), 'title': row['title'][:300], 'date': day.isoformat(), 'last_seen': max(last, day).isoformat(),
                      'source': re.sub(r'\s+', ' ', row['source']).strip()[:80], 'category': category or row.get('category') or 'Not stated', 'link': link if re.match(r'https?://', link) else '',
                      'industry': row.get('industry') or None, 'company_size': row.get('company_size') or None})
    if trace:
        trace.accepted = len(items)
        trace.duplicates = repeated
        trace.rejected = len({p['line'] for p in problems})
    return report(items, problems, warnings, repeated)


def import_records(engine, items, as_of):
    """Store the records under their own named sources, so agreement between sources can be seen."""
    if not items:
        return {'orders': 0, 'records': 0, 'customers': [], 'company_ids': []}
    by_source, placed, extra = defaultdict(list), {}, {}
    for item in items:
        by_source[item['source']].append(item)
    for name, group in by_source.items():
        source_id = import_source(engine, 'nextrace:public:' + heading(name).replace(' ', '-'), name, .6, 'public', 'Find projects and needs from public business records')
        here = store_contacts(engine, source_id, group, as_of)
        with Session(engine) as s, s.begin():
            for i in group:  # a name with a full address in a public register is enough to start a lead page
                record_id, outcome = here[record_key(i)]
                if outcome == 'unknown' and i['address'] and i['pin_code'] and s.get(RecordLink, record_id) is None:
                    open_account(s, s.get(CompanyRecord, record_id))
                    s.flush()
                    here[record_key(i)] = (record_id, 'opened')
            companies = {key: getattr(s.get(RecordLink, record_id), 'company_id', None) for key, (record_id, _) in here.items()}
        ingest_batch(engine, source_id, 'business_signals', [{
            'external_key': f"record-{here[record_key(i)][0]}-{i['key']}", 'company_id': companies[record_key(i)], 'signal_type': i['kind'][0], 'title': i['title'],
            'description': i['title'], 'category': i['category'], 'source_url': i['link'], 'published_at': at_midnight(i['date']), 'discovered_at': at_midnight(i['date']),
            'last_seen': at_midnight(i['last_seen']), 'confidence': i['kind'][1], 'relevance': .8, 'project_status': i['kind'][2]} for i in group])
        with Session(engine) as s, s.begin():
            for i in group:
                company_id, seen = companies[record_key(i)], at_midnight(i['last_seen'])
                for attribute in ('industry', 'company_size'):
                    if company_id and i[attribute]:
                        observe(s, company_id, source_id, attribute, i[attribute], i['title'], .8, seen, seen, seen)
                        company = s.get(Company, company_id)
                        if here[record_key(i)][1] == 'opened' and attribute == 'industry':
                            company.industry = i[attribute]
        for i in group:
            key = (name, record_key(i))
            placed[key] = here[record_key(i)]
            entry = extra.setdefault(key, {'orders': 0, 'value_paise': '0', 'added': []})
            entry['added'].append(f"{i['type_word']}: {i['title']}")
    return {**finish(engine, placed, extra, as_of, 0), 'records': len(items)}

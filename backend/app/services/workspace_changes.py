"""Changes people make in the workspace, each reported back as what actually changed."""
import csv
import io
import sqlite3
import threading
from collections import Counter
from contextlib import closing, contextmanager, nullcontext
from datetime import timedelta

from sqlalchemy.orm import Session

from nextrace import arrivals, accounts, privacy, updates
from nextrace import models as m
from nextrace.analytics import refresh_opportunities
from nextrace.file_trace import FileTrace
from nextrace.db import connect_for_changes
from nextrace.freshness import INDIA
from nextrace.matching import GENERIC_DOMAINS

from . import import_receipt, lead_changes, pipeline_store, recommendation_changes, record_review, undo
from .workspace_service import Workspace

_writing = threading.Lock()


class Busy(Exception):
    pass


class Changes:
    def __init__(self, path, reference):
        self.path, self.now = path, reference
        self.as_of = reference.isoformat()

    @contextmanager
    def writing(self, keep_undo=False):
        """One change at a time, on a connection separate from the read-only one. A change that is stored ends the chance to undo the last import."""
        if not _writing.acquire(timeout=30):
            raise Busy()
        try:
            engine = connect_for_changes(self.path)
            try:
                with nullcontext() if keep_undo else undo.held(self.path), closing(sqlite3.connect(self.path, timeout=20)) as watch:
                    state = lambda: watch.execute('PRAGMA data_version').fetchone()  # moves only when another connection saves something
                    before = state()
                    try:
                        yield engine
                    finally:
                        if state() != before:
                            recommendation_changes.stamp(watch)
            finally:
                engine.dispose()
        finally:
            _writing.release()

    def comparing(self, engine, cause):
        return recommendation_changes.comparing(engine, self.supplier(engine), self.as_of, cause)

    def start_again(self, source):
        """Put a practice copy back to how it began. The workspace it was copied from is only read."""
        if source is None or source.resolve() == self.path.resolve():
            raise ValueError('Only a practice copy can be started again')
        if not _writing.acquire(timeout=30):
            raise Busy()
        try:
            undo.drop(self.path)
            with closing(sqlite3.connect(source.as_uri() + '?mode=ro', uri=True)) as old, closing(sqlite3.connect(self.path, timeout=20)) as live:
                old.backup(live)
            store = self.path.with_suffix('.workspace.sqlite')
            pipeline_store.forget(store, list(pipeline_store.read_all(store)), [])
            return {'restarted': True}
        finally:
            _writing.release()

    def last_import(self):
        return undo.last(self.path)

    def undo_import(self):
        if not _writing.acquire(timeout=30):
            raise Busy()
        try:
            return undo.go_back(self.path)
        finally:
            _writing.release()

    def picture(self, engine, ids=None):
        with Session(engine) as s:
            w = Workspace(s, self.now)
            companies, orders = w.companies(), w.orders()
            rows = {i: w.customer(c, orders.get(i, [])) for i, c in companies.items() if ids is None or i in ids}
            return {i: {'status': w.status(r), 'orders': r['order_count'], 'value_paise': r['value_paise']} for i, r in rows.items()}

    def supplier(self, engine):
        with Session(engine) as s:
            return Workspace(s, self.now).seller_id

    def today(self):
        return self.now.astimezone(INDIA).date()

    def check_orders(self, session, text):
        trace = FileTrace()
        checked = updates.check_orders(session, text, self.today(), trace=trace)
        return {'input': trace.summary(), 'orders': len(checked['orders']), 'customers': len({updates.record_key(o) for o in checked['orders']}),
                'value_paise': str(sum(i['subtotal_paise'] for o in checked['orders'] for i in o['items'])),
                'already_imported': checked['already_imported'], 'problems': checked['problems'][:50], 'problem_count': len(checked['problems']), 'problem_kinds': updates.grouped(checked['problems']),
                'warnings': checked['warnings'][:50],
                'preview': [{'order_number': o['order_number'], 'order_date': o['order_date'], 'customer': o['customer_name'],
                             'value_paise': str(sum(i['subtotal_paise'] for i in o['items']))} for o in checked['orders'][:8]]}

    def import_orders(self, text):
        with self.writing(keep_undo=True) as engine:
            before, leads = self.picture(engine), lead_changes.snapshot(engine, self.now)
            with Session(engine) as s:
                trace = FileTrace()
                checked = updates.check_orders(s, text, self.today(), trace=trace)
                orders = checked['orders']
            seller = self.supplier(engine)
            baseline = import_receipt.snapshot(engine, self.now, seller)
            with undo.point(self.path) if orders else nullcontext({}) as added, self.comparing(engine, 'records') as seen:
                result = updates.import_orders(engine, seller, orders, self.as_of)
                added.update(kind='orders', count=len(orders), companies=sum(c['outcome'] == 'opened' for c in result['customers']))
                seen.touching(result['company_ids'])
            result['receipt'] = import_receipt.receipt('orders', trace, checked, result, self.as_of)
            final = import_receipt.snapshot(engine, self.now, seller) if orders else baseline
            result['receipt']['sales'] = import_receipt.sales_change(baseline, final, seller, result['company_ids'])
            return {**self.with_changes(engine, result, before), 'recommendations': seen.result(), 'leads': self.leads_since(engine, leads, result)}

    def receive(self, name, kind, sent):
        """Records sent by another system. The good ones are stored and the rest are reported back by row."""
        with self.writing(keep_undo=True) as engine:
            channel = updates.connected(name)
            with Session(engine) as s:
                checked = updates.check_orders(s, sent, self.today(), channel) if kind == 'orders' else self.read_file(s, kind, sent)
            if kind == 'orders':
                items = checked['orders']
                with undo.held(self.path), self.comparing(engine, 'records') as seen:
                    result = updates.import_orders(engine, self.supplier(engine), items, self.as_of, channel)
                    seen.touching(result['company_ids'])
            else:
                items = checked['items']
                if kind == 'products':  # a system's key may add products, but a price is changed by a manager
                    checked['warnings'] += [{'line': i['line'], 'message': f"{i['sku']} has a different price here. A manager can change it under Add records, Products"} for i in items if i['product_id']]
                    items = [i for i in items if not i['product_id']]
                with undo.held(self.path), self.comparing(engine, 'products' if kind == 'products' else 'records') as seen:
                    result = updates.import_products(engine, self.supplier(engine), items, self.as_of) if kind == 'products' else (arrivals.import_visits if kind == 'visits' else arrivals.import_records)(engine, items, self.as_of)
                    seen.touching(result.get('company_ids', []))
        outcomes = Counter(c['outcome'] for c in result.get('customers', []))
        return {'added': len(items), 'already_known': checked['already_imported'], 'refused_count': len(checked['problems']),
                'refused': [{'row': p['line'], 'why': p['message']} for p in checked['problems'][:50]],
                'notes': [{'row': w['line'], 'note': w['message']} for w in checked['warnings'][:50]],
                'customers_matched': outcomes['joined'], 'customers_new': outcomes['opened'], 'customers_to_review': outcomes['review'] + outcomes['unknown']}

    def check_file(self, session, kind, text):
        """Read a file of website visits or public records and list what would happen. Nothing is stored."""
        trace = FileTrace()
        checked = self.read_file(session, kind, text, trace)
        label = (lambda i: {'title': i['name'], 'note': 'New price' if i['product_id'] else 'New product'}) if kind == 'products' else (lambda i: {'title': i['visit_id'], 'note': f"{len(i['events'])} actions"}) if kind == 'visits' else (lambda i: {'title': i['customer_name'], 'note': f"{i['type_word']}: {i['title']}"})
        return {'input': trace.summary(), 'rows': len(checked['items']), 'already_imported': checked['already_imported'], 'problems': checked['problems'][:50], 'problem_count': len(checked['problems']), 'problem_kinds': updates.grouped(checked['problems']),
                'warnings': checked['warnings'][:50], 'preview': [label(i) for i in checked['items'][:8]]}

    def read_file(self, session, kind, text, trace=None):
        if kind == 'products':
            return updates.check_products(text, session.query(m.Product).order_by(m.Product.id).all(), trace=trace)
        return arrivals.check_visits(session, text, self.now, trace) if kind == 'visits' else arrivals.check_records(session, text, self.today(), trace)

    def import_file(self, kind, text):
        with self.writing(keep_undo=True) as engine:
            with Session(engine) as s:
                trace = FileTrace()
                checked = self.read_file(s, kind, text, trace)
                items = checked['items']
            before, leads = {} if kind == 'products' else self.stages(engine), lead_changes.snapshot(engine, self.now)
            with undo.point(self.path) if items else nullcontext({}) as added, self.comparing(engine, 'products' if kind == 'products' else 'records') as seen:
                result = (updates.import_products(engine, self.supplier(engine), items, self.as_of) if kind == 'products'
                          else (arrivals.import_visits if kind == 'visits' else arrivals.import_records)(engine, items, self.as_of))
                added.update(kind=kind, count=len(items), companies=sum(c['outcome'] == 'opened' for c in result.get('customers', [])))
                seen.touching(result.get('company_ids', []))
            result['recommendations'], result['leads'] = seen.result(), self.leads_since(engine, leads, result)
            result['receipt'] = import_receipt.receipt(kind, trace, checked, result, self.as_of)
            if kind == 'products':
                return {**result, 'changes': []}
            after = self.stages(engine)
            return {**result, 'changes': [{'company_id': i, 'company': after[i][0], 'before': before[i][1] if i in before else None, 'after': after[i][1]}
                                          for i in result['company_ids'] if i in after and (i not in before or before[i][1] != after[i][1])]}

    def stages(self, engine):
        with Session(engine) as s:
            w = Workspace(s, self.now)
            companies, events, signals = w.companies(), w.intent(), w.signals()
            return {i: (c['name'], w.stage(events.get(i, []), signals.get(i, []))['name'] or 'Unknown') for i, c in companies.items()}

    def add_enquiry(self, contact, product_id):
        with self.writing() as engine:
            before, leads = self.picture(engine), lead_changes.snapshot(engine, self.now)
            with Session(engine) as s:
                if product_id is not None and s.get(m.Product, product_id) is None:
                    raise updates.UpdateError('Choose a product from the list')
                notes = []
                clean = updates.check_contact(contact, notes.append)
            if not clean['customer_name']:
                raise updates.UpdateError('Enter the company name')
            with self.comparing(engine, 'records') as seen:
                result = updates.add_enquiry(engine, clean, product_id, self.as_of)
                seen.touching(result['company_ids'])
            return {**self.with_changes(engine, result, before), 'warnings': notes, 'recommendations': seen.result(), 'leads': self.leads_since(engine, leads, result)}

    def leads_since(self, engine, before, result):
        return lead_changes.compare(before, lead_changes.snapshot(engine, self.now), result.get('company_ids', []))

    def with_changes(self, engine, result, before):
        after = self.picture(engine, set(result['company_ids']))
        for customer in result['customers']:
            customer['before'], customer['after'] = before.get(customer['company_id']), after.get(customer['company_id'])
        return result

    def decide(self, record_id, action, company_id, reason, peer=None, token=None):
        """Join, keep separate, move or split one record, then refresh only the companies involved."""
        if (peer is None) != (token is None):
            raise ValueError('Compare these records again before saving')
        if len(reason.strip()) < 3:
            raise ValueError('Give a short reason for the decision')
        with self.writing() as engine:
            before = self.picture(engine)
            leads = lead_changes.snapshot(engine, self.now)
            with self.comparing(engine, 'identity') as seen, Session(engine) as s, s.begin():
                pair_id = record_review.prepare(s, self.now, record_id, company_id, action, peer, token) if peer else None
                link = s.get(m.RecordLink, record_id)
                old = link.company_id if link else None
                if action == 'join':
                    new = accounts.confirm_join(s, record_id, company_id, reason, pair_id=pair_id)
                elif action == 'separate':
                    new = accounts.keep_separate(s, record_id, company_id, reason)
                elif action == 'move':
                    old, new = accounts.move_record(s, record_id, company_id, reason, pair_id=pair_id)
                else:
                    old, new = accounts.split_record(s, record_id, reason)
                record_review.log(s, record_id, peer, action, old, new, reason, pair_id)
                touched = sorted({i for i in (old, new, company_id) if i and s.get(m.Company, i)})
                refresh_opportunities(s, self.as_of, company_ids=touched)
                names = {i: s.get(m.Company, i).legal_name for i in touched}
                seen.touching({old, new, company_id})
            after = self.picture(engine, set(touched))
            return {'recommendations': seen.result(), 'leads': self.leads_since(engine, leads, {'company_ids': touched}),
                    'record_id': record_id, 'peer': peer, 'action': action, 'affected_ids': touched,
                    'company_id': new, 'company': names.get(new), 'companies': [{'id': i, 'name': names[i], 'before': before.get(i), **v} for i, v in after.items()]}

    def keep_apart(self, choices, reason):
        """Answer many 'one business or two?' questions at once with 'two'. Joining is always one at a time."""
        with self.writing() as engine:
            with self.comparing(engine, 'identity') as seen, Session(engine) as s, s.begin():
                waiting = {i for i, _ in choices if s.get(m.RecordLink, i) is None}
                done = accounts.keep_apart(s, choices, reason)
                opened = sorted({link.company_id for link in (s.get(m.RecordLink, i) for i in waiting) if link})
                if opened:
                    refresh_opportunities(s, self.as_of, company_ids=opened)
                seen.touching(opened)
            return {'settled': done, 'already_decided': len(choices) - done, 'new_pages': len(opened)}

    def record_answer(self, company_id, attribute, value):
        with self.writing() as engine:
            with self.comparing(engine, 'answer') as seen:
                result = updates.record_answer(engine, company_id, attribute, value, self.as_of)
                seen.touching([company_id])
            return result

    def set_source(self, source_id, status):
        with self.writing() as engine:
            def effect():
                with Session(engine) as s:
                    w = Workspace(s, self.now)
                    leads = w.prospects(w.companies(), w.orders(), w.intent(), w.signals())
                    high = sum(p['priority'] == 'High Priority' for p in leads)
                    return {'leads': len(leads), 'high_priority_leads': high, 'strong_leads': high}
            before = effect()
            with self.comparing(engine, 'source') as seen, Session(engine) as s, s.begin():
                source = updates.set_source_status(s, source_id, status)
                name = source.name
                affected = {i for i, in s.query(m.RecordLink.company_id).join(m.CompanyRecord, m.CompanyRecord.id == m.RecordLink.record_id).filter(m.CompanyRecord.source_id == source_id)}
                affected |= {i for i, in s.query(m.BusinessSignal.company_id).filter(m.BusinessSignal.source_id == source_id, m.BusinessSignal.company_id.is_not(None))}
                affected |= {i for i, in s.query(m.WebSession.company_id).filter(m.WebSession.source_id == source_id, m.WebSession.company_id.is_not(None))}
                refresh_opportunities(s, self.as_of, company_ids=sorted(affected))
                seen.touching(affected)
            return {'source': name, 'status': status, 'companies_affected': len(affected), 'before': before, 'after': effect()}

    def find_person(self, session, query):
        return {'items': privacy.find_person(session, query)}

    def remove_people(self, query=None, whole=False):
        """Delete one person, or everyone past their keep-until date when no name is given."""
        with self.writing() as engine:
            with Session(engine) as s, s.begin():
                result = privacy.delete_person(s, query, whole) if query else privacy.purge_expired(s, self.as_of)
                refresh_opportunities(s, self.as_of, company_ids=[i for i in result['company_ids'] if s.get(m.Company, i)])
            with engine.connect() as c:  # deleted text must not linger in unused pages or the write log
                c.exec_driver_sql('PRAGMA wal_checkpoint(TRUNCATE)')
            closed = result.pop('closed', [])
            pipeline_store.forget(self.path.with_suffix('.workspace.sqlite'), closed, result.pop('identifiers', []))
            return {**result, 'closed_customers': len(closed)}


def sample_orders(session, reference, *, simple=False):
    """A small order file that shows each outcome: joined, new, unsure, and refused lines."""
    w = Workspace(session, reference)
    products, companies = w.products(), {c['name']: c for c in w.companies().values()}
    day = reference.astimezone(INDIA).strftime('%d-%m-%Y')
    if simple:
        # Use only the synthetic example identity, never export real customer contacts.
        sensor = 'Inductive proximity sensor S100'
        product = next((p['name'] for p in products if p['name'] == sensor), products[0]['name'] if products else '')
        out = io.StringIO()
        writer = csv.writer(out)
        writer.writerow(['Invoice No', 'Date', 'Customer', 'GSTIN', 'Product', 'Quantity'])
        if product:
            writer.writerow(['NX-1001', day, 'Torquevale Components', '27RNZXA3250Z1ZX', product, 10])
        return out.getvalue()
    item = lambda n: products[n % len(products)]['name']
    known = next((r for r in w.customers()['items'] if r['name'] not in ('Lakshmi Automation Pvt Ltd', 'Meru Instruments Pvt Ltd')), None)
    lines = [['Voucher No', 'Date', 'Party Name', 'GSTIN', 'Mobile', 'Email', 'Address', 'PIN Code', 'Item', 'Qty'],
             ['T-1001', day, 'M/s Laxmi Automation', '', '+91 55512 30418', '', '12, 3rd Main Road, Peenya, Bangalore', '560058', item(0), 10],
             ['T-1002', day, known['name'].upper() + ' PVT. LTD.' if known else 'First Customer', '',  '', f"stores@{re_name(known['name'])}.example" if known else '', '', '', item(2), 4],
             ['T-1003', day, 'Vayuna Drone Labs Pvt Ltd', '', '55521 40933', 'buy@vayunadrones.example', '18 Hinjawadi Phase 2, Pune', '411057', item(1), 6],
             ['T-1004', day, 'Suresh Patil', '', '55516 20843', 'suresh.p.sample@gmail.com', 'Unit 7, Bhosari MIDC, Pune', '411026', item(2), 5],
             ['T-1005', day, 'Kaveri Robotics', '', '55514 77120', 'office@kaverirobotics.example', '', '570001', item(4)[:-1] + 'x', 3],
             ['T-1006', '31-02-2026', 'Surya Test Instruments', '', '55519 61187', '', '', '411026', item(3), 2]]
    out = io.StringIO()
    csv.writer(out).writerows(lines if 'Lakshmi Automation Pvt Ltd' in companies else [*lines[:1], *lines[3:4]])
    return out.getvalue()


def sample_file(session, reference, kind, *, simple=False):
    """Small files that show each outcome for website visits and public records."""
    w = Workspace(session, reference)
    products = w.products()
    item = lambda n: products[n % len(products)]['name'] if products else ''
    category = products[0]['category'] if products else 'Sensors'
    at = lambda hours: (reference - timedelta(hours=hours)).astimezone(INDIA).strftime('%d-%m-%Y %H:%M')
    day = lambda days: (reference - timedelta(days=days)).astimezone(INDIA).strftime('%d-%m-%Y')
    if kind == 'products':
        rupees = lambda paise: f'{paise / 100:.2f}'
        first = session.query(m.Product).filter(m.Product.name == item(0)).first()
        lines = [['Item Name', 'Item Code', 'Group', 'Rate', 'HSN/SAC'], ['Force torque sensor, 6 axis', 'FTS-6', category, '48,500.00/Nos', '90318000'],
                 *([[first.name, first.sku, first.category, rupees(first.unit_price_paise + 25000), '']] if first else []), ['Cable gland M20', 'CG-20', 'Accessories', 'ask', '']]
    elif kind == 'visits':
        # A customer who has been silent, so the import visibly moves them to another buying stage.
        quiet = {r['id'] for r in w.visits()['items'] if r['order_count'] and not r['stage']}
        mail = next((d for i, d in session.query(m.RecordLink.company_id, m.CompanyRecord.domain).join(m.CompanyRecord, m.CompanyRecord.id == m.RecordLink.record_id)
                     .filter(m.CompanyRecord.domain.is_not(None)).order_by(m.RecordLink.company_id) if i in quiet and d not in GENERIC_DOMAINS), 'customer.example')
        lines = [['Session ID', 'Time', 'Action', 'Email', 'Device ID', 'IP address', 'Product', 'Search words'],
                 ['web-501', at(5), 'search', f'stores@{mail}', 'pc-7781', '203.0.113.90', '', 'robot arm'],
                 ['web-501', at(4.9), 'view', f'stores@{mail}', 'pc-7781', '203.0.113.90', item(0), ''],
                 ['web-501', at(4.8), 'quote', f'stores@{mail}', 'pc-7781', '203.0.113.90', item(0), ''],
                 ['web-502', at(3), 'view', '', '', '203.0.113.24', item(1), ''],
                 ['web-503', at(2), 'view', 'someone.sample@gmail.com', 'phone-9', '198.51.100.77', item(2), ''],
                 ['web-504', 'yesterday', 'view', '', '', '', item(2), '']]
    else:
        lines = [['Company', 'GSTIN', 'Address', 'PIN code', 'Industry', 'Type', 'Title', 'Product type', 'Date', 'Last seen', 'Source', 'Link'],
                 ['Lakshmi Automation Pvt Ltd', gstin_of(session, 'Lakshmi Automation'), '12, 3rd Main Road, Peenya, Bengaluru', '560058', 'Automation', 'Import', 'Imported 40 servo drives', category, day(12), day(1), 'Customs register', 'https://customs.example/lakshmi'],
                 ['Trinetra Agri Drones Pvt Ltd', '', '5 Gokul Road, Hubballi', '580030', 'Drones', 'Tender', 'Won a crop-spraying drone tender', category, day(9), day(2), 'State tender portal', 'https://tenders.example/trinetra'],
                 ['Trinetra Agri Drones', '', '5 Gokul Road, Hubballi', '580030', 'Drones', 'Hiring', 'Hiring two flight-control engineers', category, day(6), day(2), 'Job board', 'https://jobs.example/trinetra'],
                 ['Old Mill Tools', '', '', '641021', '', 'Rumour', 'May expand', '', day(3), '', 'Unknown blog', '']]
    out = io.StringIO()
    if simple:
        # The final row in each training file is an intentional validation error.
        lines = lines[:-1]
        if kind == 'products':
            lines[1][3] = '48500.00'
    csv.writer(out).writerows(lines)
    return out.getvalue()


def gstin_of(session, name):
    return session.query(m.CompanyRecord.gstin).filter(m.CompanyRecord.raw_name.like(f'%{name}%'), m.CompanyRecord.gstin.is_not(None)).order_by(m.CompanyRecord.id).limit(1).scalar() or ''


def re_name(name):
    return ''.join(c for c in name.lower() if c.isalpha())

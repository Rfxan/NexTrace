"""Accounts that disagree with each other on purpose, added through the real import path.

Each one shows a situation a sales team meets: the same customer written four ways,
two sister companies on one phone, a buyer ordering in their own name, a dealer
joined to the brand by mistake, a shared office connection and a mistyped PIN.
All people and businesses are invented.
"""
from datetime import timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from nextrace import models as m
from nextrace.accounts import add_location
from nextrace.analytics import refresh_opportunities
from nextrace.graph import materialize
from nextrace.ingest import ingest_batch
from nextrace.matching import gstin_checksum
from nextrace.provenance import observe
from nextrace.visits import attribute_visits

ERP, WEB_A, WEB_B, NEWS, TRADE, PROFILES = 1, 3, 4, 5, 6, 9


def gstin(state, pan):
    first = f'{state}{pan}1Z'
    return first + gstin_checksum(first)


LAKSHMI, KAVERI_R, KAVERI_D = 'AALXL4821K', 'AAKXR7315M', 'AAKXD2208P'
NANDI, NANDI_DEALER, MERU, SURYA = 'AANXN6140C', 'BBNXD9034F', 'AAMXM3357J', 'AASXS5572T'
# key: (source, name, GSTIN, email, phone, address, PIN, days ago)
RECORDS = {
    'lakshmi-erp': (ERP, 'Lakshmi Automation Pvt Ltd', gstin('29', LAKSHMI), 'accounts@lakshmiautomation.example', '55512 30418', 'Plot 12, 3rd Main Road, Peenya Industrial Area, Bengaluru', '560058', 520),
    'lakshmi-web': (WEB_A, 'Laxmi Automations', None, 'laxmiautomations.blr@gmail.com', '+91 55512 30418', 'No. 12, 3rd Main Rd, Peenya Indl Area, Bangalore', '560058', 210),
    'lakshmi-hosur': (WEB_B, 'LAKSHMI AUTOMATION PRIVATE LIMITED', gstin('33', LAKSHMI), None, '55512 30977', 'Shed 4, SIPCOT Phase 1, Hosur', '635109', 130),
    'lakshmi-trade': (TRADE, 'M/s Lakshmi Automation', gstin('29', LAKSHMI), None, None, None, '560058', 300),
    'kaveri-robotics': (ERP, 'Kaveri Robotics Pvt Ltd', gstin('29', KAVERI_R), 'office@kaverirobotics.example', '55514 77120', '2nd Floor, 88 Industrial Suburb, Mysuru', '570001', 430),
    'kaveri-drones': (WEB_A, 'Kaveri Drones Pvt Ltd', gstin('29', KAVERI_D), 'office@kaveridrones.example', '55514 77120', '2nd Floor, 88 Industrial Suburb, Mysuru', '570001', 150),
    'meru-erp': (ERP, 'Meru Instruments Pvt Ltd', gstin('27', MERU), 'purchase@meruinstruments.example', '55516 20843', 'Unit 7, Bhosari MIDC, Pune', '411026', 390),
    'meru-buyer': (WEB_B, 'Rakesh Kumar', None, 'rakesh.k.sample@gmail.com', '055516 20843', 'Unit 7, Bhosari MIDC, Pune', '411026', 24),
    'nandi-erp': (ERP, 'Nandi Machines Pvt Ltd', gstin('33', NANDI), 'sales@nandimachines.example', '55518 40265', '41 SIDCO Industrial Estate, Coimbatore', '641021', 480),
    'nandi-dealer-web': (WEB_B, 'Nandi Machines', None, 'sales@nandimachines.example', None, '9 Avinashi Road, Coimbatore', '641021', 95),
    'nandi-dealer-trade': (TRADE, 'Nandi Machines', gstin('33', NANDI_DEALER), None, '55518 99310', '9 Avinashi Road, Coimbatore', '641021', 12),
    'surya-web': (WEB_A, 'Surya Test Instruments', gstin('27', SURYA), 'lab@suryatest.example', '55519 61187', 'Plot 60, Bhosari MIDC, Pune', '141026', 75)}
# customer record, days ago, [(product position in the supplier's catalogue, quantity)]
ORDERS = [('lakshmi-erp', 505, [(0, 12)]), ('lakshmi-erp', 415, [(0, 14), (3, 2)]), ('lakshmi-erp', 322, [(0, 15)]), ('lakshmi-web', 208, [(0, 10), (5, 3)]),
          ('lakshmi-hosur', 126, [(0, 18)]), ('kaveri-robotics', 260, [(6, 4)]), ('kaveri-robotics', 175, [(6, 5)]), ('kaveri-robotics', 88, [(6, 5), (1, 2)]),
          ('kaveri-drones', 148, [(7, 6)]), ('kaveri-drones', 41, [(7, 8)]), ('meru-erp', 385, [(2, 6)]), ('meru-erp', 290, [(2, 6)]), ('meru-erp', 196, [(2, 8)]),
          ('meru-buyer', 24, [(2, 7)]), ('nandi-erp', 330, [(4, 9)]), ('nandi-erp', 205, [(4, 9)]), ('nandi-erp', 82, [(4, 11)]),
          ('nandi-dealer-web', 94, [(1, 3)]), ('nandi-dealer-web', 37, [(1, 4)]), ('surya-web', 74, [(3, 5)])]
# company record, attribute, value, source, days ago, supporting text
FACTS = [('lakshmi-erp', 'industry', 'Automation', ERP, 60, 'Industry recorded with the customer account'),
         ('lakshmi-erp', 'industry', 'Automation', PROFILES, 45, 'Company profile lists automation panels'),
         ('lakshmi-erp', 'industry', 'Electronics', TRADE, 300, 'Trade record filed under electronics'),
         ('lakshmi-erp', 'company_size', '51-200', ERP, 90, 'Size given when credit was approved'),
         ('lakshmi-erp', 'company_size', '11-50', PROFILES, 40, 'Company profile states 11 to 50 people'),
         ('lakshmi-erp', 'company_size', '51-200', NEWS, 120, 'Announcement mentions a team of 80'),
         ('kaveri-robotics', 'industry', 'Robotics', ERP, 100, 'Industry recorded with the customer account'),
         ('kaveri-robotics', 'company_size', '11-50', PROFILES, 70, 'Company profile states 11 to 50 people'),
         ('kaveri-drones', 'industry', 'Drones', PROFILES, 70, 'Company profile lists survey drones'),
         ('meru-erp', 'industry', 'Precision engineering', ERP, 100, 'Industry recorded with the customer account'),
         ('meru-erp', 'industry', 'Precision engineering', NEWS, 65, 'Announcement of a new calibration line'),
         ('meru-erp', 'company_size', '51-200', PROFILES, 700, 'Company profile states 51 to 200 people'),
         ('nandi-erp', 'industry', 'Machine manufacturing', ERP, 100, 'Industry recorded with the customer account'),
         ('surya-web', 'industry', 'Electronics', TRADE, 400, 'Trade record filed under electronics')]


def add_stories(engine, today):
    today = today.astimezone(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    ago = lambda days, hour=6: (today - timedelta(days=days) + timedelta(hours=hour)).isoformat()
    oldest_first = sorted(RECORDS.items(), key=lambda item: -item[1][7])
    for key, (source, name, gst, email, phone, address, pin, days) in oldest_first:  # one at a time, as they would arrive
        ingest_batch(engine, source, 'company_records', [{'external_key': 'story-' + key, 'raw_name': name, 'raw_gstin': gst, 'raw_email': email, 'raw_phone': phone,
                                                          'raw_address': address, 'pin_code': pin, 'observed_at': ago(days)}], open_accounts=True)
    with Session(engine) as s, s.begin():
        seller = s.scalar(select(m.Company.id).where(m.Company.legal_name == 'Arcvale Components'))
        catalogue = list(s.scalars(select(m.Product).join(m.CompanyOffering, m.CompanyOffering.product_id == m.Product.id)
                                   .where(m.CompanyOffering.company_id == seller).order_by(m.Product.id)))
        records = {r.external_key.removeprefix('story-'): r.id for r in s.scalars(select(m.CompanyRecord).where(m.CompanyRecord.external_key.like('story-%')))}
        company = {key: link.company_id for key, i in records.items() if (link := s.get(m.RecordLink, i))}
        for key in (k for k, _ in oldest_first if k in company):
            add_location(s, company[key], s.get(m.CompanyRecord, records[key]))
        picks = [(p.id, p.unit_price_paise) for p in catalogue]
    by_source = {}
    for n, (key, days, lines) in enumerate(ORDERS):
        items = [{'line_number': i, 'product_id': picks[p][0], 'quantity': q, 'unit_price_paise': picks[p][1], 'discount_paise': 0, 'subtotal_paise': q * picks[p][1]}
                 for i, (p, q) in enumerate(lines, 1)]
        by_source.setdefault(RECORDS[key][0], []).append({
            'external_key': f'story-order-{n}', 'record_id': records[key], 'seller_company_id': seller, 'order_number': f'SO-9{n:03d}', 'invoice_gstin': RECORDS[key][2],
            'order_date': ago(days), 'observed_at': ago(days), 'status': 'fulfilled', 'total_paise': sum(i['subtotal_paise'] for i in items), 'items': items})
    for source, orders in by_source.items():
        ingest_batch(engine, source, 'orders', orders)
    with Session(engine) as s, s.begin():
        for key, attribute, value, source, days, text in FACTS:
            observe(s, company[key], source, attribute, value, text, .9, ago(days), ago(days), ago(days))
            if attribute == 'industry' and s.get(m.Company, company[key]).industry is None:
                s.get(m.Company, company[key]).industry = value
            if attribute == 'company_size' and s.get(m.Company, company[key]).company_size is None:
                s.get(m.Company, company[key]).company_size = value
        # Two independent sources for the rest of the sample accounts, with some disagreement.
        sizes = ['1-10', '11-50', '51-200', '201-500', '501-1000', '1000+']
        for n, c in enumerate(s.scalars(select(m.Company).where(m.Company.id.not_in(set(company.values()) | {seller})).order_by(m.Company.id))):
            if c.company_size in sizes:
                observe(s, c.id, PROFILES, 'company_size', c.company_size, 'Company profile', .9, ago(30 + n % 300), ago(30 + n % 300), ago(30 + n % 300))
                if n % 3 == 0:
                    other = sizes[(sizes.index(c.company_size) + 1) % 6] if n % 12 == 0 else c.company_size
                    observe(s, c.id, TRADE, 'company_size', other, 'Trade record', .8, ago(90 + n % 200), ago(90 + n % 200), ago(90 + n % 200))
            if c.industry and n % 2 == 0:
                observe(s, c.id, PROFILES, 'industry', c.industry, 'Company profile', .9, ago(30 + n % 300), ago(30 + n % 300), ago(30 + n % 300))
    office = '203.0.113.24'  # reserved documentation address, used here as one shared office connection
    visits = [('v1', WEB_A, 'meruinstruments.example', 'device-meru', office, 9), ('v2', WEB_A, 'kaverirobotics.example', 'device-kaveri', office, 8),
              ('v3', WEB_A, None, None, office, 3), ('v4', WEB_A, None, 'device-meru', office, 2),
              ('v5', WEB_A, 'lakshmiautomation.example', 'device-lakshmi', '198.51.100.7', 5)]
    ingest_batch(engine, WEB_A, 'sessions', [{'external_key': 'story-' + k, 'domain': domain, 'device_identifier': device, 'source_ip': ip, 'device_type': 'desktop',
                                              'started_at': ago(days), 'ended_at': ago(days, 7), 'resolution_status': 'unresolved', 'confidence': 0,
                                              'purpose': 'Understand which products customers need', 'retain_until': ago(-365)} for k, _, domain, device, ip, days in visits])
    with Session(engine) as s, s.begin():
        web = {x.external_key.removeprefix('story-'): x.id for x in s.scalars(select(m.WebSession).where(m.WebSession.external_key.like('story-v%')))}
    seen = [('v1', 2, 'view'), ('v2', 6, 'view'), ('v3', 1, 'view'), ('v4', 2, 'enquiry'), ('v5', 0, 'quote_request')]
    ingest_batch(engine, WEB_A, 'activity_events', [{'external_key': 'e', 'session_id': web[k], 'product_id': picks[p][0], 'event_type': kind, 'details': {},
                                                     'event_time': ago(next(v[5] for v in visits if v[0] == k), 6.5)} for k, p, kind in seen])
    with Session(engine) as s, s.begin():
        attribute_visits(s, {web['v1'], web['v2'], web['v5']})
        attribute_visits(s, {web['v3'], web['v4']})
        materialize(s, list(web.values()))
        refresh_opportunities(s, ago(0), company_ids=sorted(set(company.values())))
    print(f'Added {len(RECORDS)} deliberately conflicting records as {len(set(company.values()))} companies')

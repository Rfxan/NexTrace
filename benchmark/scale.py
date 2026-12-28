"""Time a large made-up workspace: python -m benchmark.scale [customers] [orders]

Builds it through the same import people use, then times one more order and each sales page.
"""
import random
import sys
import tempfile
import time
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT), str(ROOT / 'backend')]
from sqlalchemy.orm import Session  # noqa: E402

from app.database import create_readonly_engine  # noqa: E402
from app.services.workspace_changes import Changes  # noqa: E402
from app.services.workspace_service import Workspace  # noqa: E402
from nextrace.db import connect_for_changes  # noqa: E402
from nextrace.models import CompanyRecord, RecordLink  # noqa: E402
from nextrace.updates import start_business  # noqa: E402

FIRST = 'Adya Bhuvi Chetan Dhruva Eshan Falgun Girish Harsha Indra Jagat Kiran Lohit Mitra Navin Ojas Pavan Rohan Sagar Tejas Uday Varun Yash Zenith Arjun Balaji Charu Deepa Esha Gagan Hemant'.split()
SECOND = 'Robotics Automation Drives Sensors Motors Controls Drones Electronics Printing Tools Systems Machines Components Instruments Power'.split()
PLACES = [('560058', 'Peenya, Bengaluru'), ('411026', 'Bhosari, Pune'), ('641021', 'Avinashi Road, Coimbatore'), ('380015', 'Satellite, Ahmedabad'), ('600032', 'Guindy, Chennai'), ('500032', 'Gachibowli, Hyderabad')]


def main(customers, orders, keep=None):
    rnd, now = random.Random(7), datetime.now(timezone.utc).replace(microsecond=0)
    products = [{'name': f'{kind} {n}', 'sku': f'{kind[:3].upper()}-{n}', 'category': kind, 'price_paise': 100_00 * (n + 5)} for kind in SECOND[:6] for n in range(4)]
    people = []
    for n in range(customers):
        pin, place = PLACES[n % len(PLACES)]
        name = f'{FIRST[n % len(FIRST)]}{FIRST[(n // len(FIRST)) % len(FIRST)].lower()} {SECOND[(n // 7) % len(SECOND)]} {n // 900 or ""}'.strip()
        people.append((name, f'98{n:08d}', f'buy@firm{n}.example', f'{n % 400 + 1} {place}', pin))
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
        path = Path(keep or Path(folder) / 'scale.sqlite')
        engine = connect_for_changes(path)
        start_business(engine, 'Scale Test Supplier', products)
        engine.dispose()
        change, heading = Changes(path, now), 'Order No,Date,Customer,Mobile,Email,Address,PIN,Item,Qty\n'

        def line(number, who, days):
            name, phone, email, address, pin = people[who]
            name = rnd.choice((f'{name} Pvt Ltd', f'M/s {name}', name.upper()))
            return f'O-{number},{(now - timedelta(days=days)):%d-%m-%Y},{name},{phone},{email},"{address}",{pin},{rnd.choice(products)["name"]},{rnd.randint(1, 40)}\n'
        rows = [line(n, n if n < customers else rnd.randrange(customers), rnd.randint(1, 400)) for n in range(orders)]
        started = time.perf_counter()
        for start in range(0, orders, 4000):
            change.import_orders(heading + ''.join(rows[start:start + 4000]))
        print(f'{orders:,} orders from {customers:,} customers imported in {time.perf_counter() - started:.0f} s')
        times = []
        for extra in range(3):
            started = time.perf_counter()
            done = change.import_orders(heading + line(orders + 1 + extra, 5 + extra, 0))
            times.append(time.perf_counter() - started)
        print(f'one more order: {" / ".join(f"{x:.1f}" for x in times)} s, {len(done["company_ids"])} company updated each time')
        reader = create_readonly_engine(path)
        with Session(reader) as s:
            work = Workspace(s, now)
            total = len(work.customers()['items'])
            waiting = s.query(CompanyRecord.id).outerjoin(RecordLink, RecordLink.record_id == CompanyRecord.id).filter(RecordLink.record_id.is_(None)).count()
            phones = defaultdict(set)
            for company, phone in s.query(RecordLink.company_id, CompanyRecord.phone).join(CompanyRecord, CompanyRecord.id == RecordLink.record_id).filter(CompanyRecord.phone.is_not(None)):
                phones[company].add(phone)
            print(f'{total:,} customers with a page, {waiting:,} records waiting for a person, {sum(len(p) > 1 for p in phones.values())} pages mixing two customers')
            one = work.customers()['items'][0]['id']
            for name, job in (('Today', work.today), ('Search by name', lambda: work.search(people[17][0])), ('Search by phone', lambda: work.search(people[17][1])),
                              ('Customer brief', lambda: work.brief(one)), ('Visits in one PIN', lambda: work.visits(pin='560058')), ('Plain question', lambda: work.ask('customers in Pune')),
                              ('Customers', work.customers), ('Leads', lambda: work.leads({})), ('All visits', work.visits), ('Review', work.review), ('Data', work.data)):
                times = []
                for _ in range(3):
                    started = time.perf_counter()
                    job()
                    times.append(time.perf_counter() - started)
                print(f'  {name}: {sorted(times)[1] * 1000:.0f} ms')
        reader.dispose()


if __name__ == '__main__':
    main(*(int(x) for x in (sys.argv[1:3] + ['2000', '8000'][len(sys.argv) - 1:])))

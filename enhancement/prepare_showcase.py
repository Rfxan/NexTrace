"""Build the presentation workspace from the synthetic dataset.

Renames companies, gives records realistic but impossible identifiers, moves every
date so the data ends today, and decides all matches again with the current rules.
Then adds the deliberately conflicting accounts in showcase_stories.py through the
same import path a real customer file uses. Every record keeps its 'synthetic'
status, so the app always shows the sample-data label.
"""
from contextlib import closing
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from pathlib import Path
import re
import sqlite3
import sys

DATA = Path(__file__).resolve().parents[1] / 'data'
sys.path.insert(0, str(DATA.parent))
from sqlalchemy import delete, select  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402
from nextrace import models as m  # noqa: E402
from nextrace.db import connect_for_changes  # noqa: E402
from nextrace.graph import materialize  # noqa: E402
from nextrace.identity import normalize_name, normalize_phone, resolve  # noqa: E402
from nextrace.matching import gstin_checksum  # noqa: E402
from nextrace.pincodes import GST_STATES  # noqa: E402

RENAMED = {'NexTrace Component Supply': 'Arcvale Components', 'RoboTech Industries': 'Robovanta Industries'}
STARTS = ['Aro', 'Bel', 'Cal', 'Dev', 'Eka', 'Fen', 'Hal', 'Ixo', 'Jal', 'Kav', 'Lum', 'Mir', 'Nov', 'Orb']
ENDS = ['vanta', 'trix', 'metra', 'lith', 'dyne', 'nexa']
TRADES = {'Machine manufacturing': ['Machine Works', 'Machines'], 'Industrial services': ['Industrial Services', 'Plant Services'],
          'Industrial distribution': ['Industrial Supply', 'Trading'], 'Precision engineering': ['Precision', 'Precision Works']}
# Head post office PIN for each sample city; locations are city markers, not real premises.
PINS = {'Ahmedabad': '380001', 'Bengaluru': '560001', 'Chennai': '600001', 'Coimbatore': '641001', 'Faridabad': '121001',
        'Gurugram': '122001', 'Hosur': '635109', 'Hyderabad': '500001', 'Indore': '452001', 'Jaipur': '302001',
        'Kolkata': '700001', 'Ludhiana': '141001', 'Mysuru': '570001', 'Nashik': '422001', 'Noida': '201301',
        'Pune': '411001', 'Rajkot': '360001', 'Surat': '395003', 'Vadodara': '390001'}
SIGNALS = {'project': 'New project', 'tender': 'Tender published', 'hiring': 'Hiring engineers', 'import_export': 'Import shipment',
           'news': 'In the news', 'website_update': 'Website update'}
UNTOUCHED = {'verification_status', 'kind', 'address_type', 'attribute_name', 'method', 'fingerprint'}


def company_names(rows):
    names, used = {}, 0
    for _, legal in rows:
        core = legal.removeprefix('Fictional Demo ')
        numbered = re.fullmatch(r'\w+ (.+) (\d\d)', core)
        if numbered:
            trade = TRADES.get(numbered[1], [numbered[1]])
            names[core] = f"{STARTS[used % 14]}{ENDS[(used // 14 + used % 14) % 6]} {trade[used % len(trade)]}"
            used += 1
        else:
            names[core] = RENAMED.get(core, core)
    if len(set(names.values())) != len(names):
        raise ValueError('Sample company names must be unique')
    return names


def cleaner(names, domains, titles, stories):
    known = re.compile(r'(?:Fictional )?(?:Demo )?(' + '|'.join(map(re.escape, sorted(names, key=len, reverse=True))) + ')')
    signal = re.compile('|'.join(map(re.escape, sorted({**titles, **stories}, key=len, reverse=True))))
    wording = [(r' - demo variant (\d)', r' S\g<1>00'), (r'SYNTH-DEMO-', 'ARC-'), (r'SYNTH-GST-', 'SAMPLE-GST-'),
               (r'SYNTH-CONFLICT-', 'SAMPLE-GST-X'), (r'Entirely fictional demonstration account; no legal registration claimed\. Simulated [\w ]+? scenario\. ', 'Sample company. '),
               (r'Synthetic Procurement Desk \d+', 'Procurement desk'), (r'Fictional role mailbox', 'Shared mailbox'),
               (r'Synthetic demo erp-(\w)', lambda x: f'ERP {x[1].upper()}'), (r'Synthetic demo web-(\w)', lambda x: f'Web store {x[1].upper()}'),
               (r'Synthetic demo announcements', 'Company announcements'), (r'Synthetic demo trade', 'Trade records'),
               (r'Synthetic demo uncertain-bulletin', 'Industry bulletin'), (r'Synthetic demo archived-bulletin', 'Archived bulletin'),
               (r'Synthetic demo profiles', 'Company profiles'), (r'Synthetic demo catalogue', 'Product catalogue'),
               (r'SYNTH-O-', 'SO-'), (r'Incomplete synthetic fragment', 'Unmatched record'),
               (r'Simulated capability, not a certification\.', 'Sample capability, not a certification.'),
               (r'Synthetic catalogue item; illustrative specifications, no real vendor offer\.', 'Sample catalogue item with example specifications.'),
               (r'Synthetic component supply', 'Component supply'), (r'Fictional Demo Components', 'Arcvale'), (r'Fictional Demo ', '')]
    wording = [(re.compile(a), b) for a, b in wording]
    swap = {**titles, **stories}
    worth = re.compile('|'.join(['Fictional', 'Demo', 'demo', 'SYNTH', 'ynthetic', 'imulated', r'account-\d', *map(re.escape, names)]))

    @lru_cache(maxsize=50_000)
    def clean(value):
        if not worth.search(value):
            return value
        value = signal.sub(lambda x: swap[x[0]], value)
        value = known.sub(lambda x: names[x[1]], value)
        value = re.sub(r'account-(\d+)\.example', lambda x: domains.get(int(x[1]), x[0]), value)
        for pattern, new in wording:
            value = pattern.sub(new, value)
        return value
    return clean


SAMPLE_DATE = datetime(2026, 11, 28, tzinfo=timezone.utc)  # the day the synthetic dataset describes
STAMP = re.compile(r'\b(20\d\d-\d\d-\d\d)(?=T|\b)')
PLAIN = {'Explicit fictional account key; no claim of verified registration': 'Customer account number',
         'Both synthetic exports supply the same explicit fictional account key; no real identity verification claimed': 'Same customer account number in both systems',
         'Synthetic account-key association; no real tracking data.': 'Signed in with their customer account',
         'Simulated engagement, never observed private browsing': 'Understand which products customers need',
         'Synthetic demonstration, no individual data': 'Answer enquiries and follow up on orders',
         'Synthetic unresolved traffic, no company attribution': 'Count visits that cannot be linked to a company',
         'Synthetic ERP company classification': 'Industry recorded with the customer account'}


def sample_gstin(key, state):
    """Right format and check digit, but entity letter X is never issued, so it cannot be a real business."""
    n = sum((i + 1) * ord(c) for i, c in enumerate(key)) * 7919 + int(re.sub(r'\D', '', key) or 0) * 104729
    letter = lambda k: chr(65 + n // 26 ** k % 26)
    first = f"{state}{letter(0)}{letter(1)}{letter(2)}X{letter(3)}{n % 9973:04d}{letter(4)}1Z"
    return first + gstin_checksum(first)


def realistic(db, days):
    """Replace placeholder identifiers and move dates, consistently in every table."""
    codes = {name: code for code, name in GST_STATES.items()}
    states = dict(db.execute('SELECT company_id,state FROM locations WHERE is_primary=1').fetchall())
    keys = {x for table, column in (('company_records', 'raw_gstin'), ('company_identifiers', 'original_value'), ('orders', 'invoice_gstin'))
            for x, in db.execute(f"SELECT DISTINCT {column} FROM {table} WHERE {column} LIKE 'SAMPLE-GST-%'")}
    gstins = {}
    for key in sorted(keys):
        owner = re.fullmatch(r'SAMPLE-GST-(\d+)', key)
        gstins[key] = sample_gstin(key, codes.get(states.get(int(owner[1])) if owner else None, '27'))
    if len(set(gstins.values())) != len(gstins):
        raise ValueError('Sample GSTINs must be unique')
    gst = re.compile(r'SAMPLE-GST-X?\d+\b')
    phone = re.compile(r'SYNTH-PHONE-(\d+)\b')

    @lru_cache(maxsize=100_000)
    def moved(day):
        return (datetime.fromisoformat(day) + timedelta(days=days)).date().isoformat()

    def fix(value):
        value = PLAIN.get(value, value)
        if 'SAMPLE-GST' in value:
            value = gst.sub(lambda x: gstins.get(x[0], x[0]), value)
        if 'SYNTH-PHONE' in value:
            value = phone.sub(lambda x: f'55500{int(x[1]):05d}', value)  # not a dialable mobile number
        return STAMP.sub(lambda x: moved(x[1]), value) if days and '20' in value else value
    for (table,) in db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").fetchall():
        columns = [c for _, c, kind, *_ in db.execute(f'PRAGMA table_info("{table}")').fetchall()
                   if re.search('CHAR|TEXT|JSON', kind.upper()) and c != 'fingerprint']
        if not columns or table == 'schema_migrations':
            continue
        updates = []
        for rowid, *old in db.execute(f'SELECT rowid,{",".join(columns)} FROM "{table}"'):
            new = [fix(v) if isinstance(v, str) else v for v in old]
            if new != old:
                updates.append((*new, rowid))
        db.executemany(f'UPDATE "{table}" SET {",".join(c + "=?" for c in columns)} WHERE rowid=?', updates)
    db.executemany('UPDATE company_records SET phone=? WHERE id=?',
                   [(normalize_phone(p) or None, i) for i, p in db.execute('SELECT id,raw_phone FROM company_records WHERE raw_phone IS NOT NULL').fetchall()])
    db.execute("""UPDATE company_records SET pin_code=(SELECT l.pin_code FROM record_links k JOIN locations l ON l.company_id=k.company_id AND l.is_primary=1
                  WHERE k.record_id=company_records.id) WHERE source_id=1""")


def decide_again(path):
    """Drop matches made by the old rules and let the current ones decide."""
    engine = connect_for_changes(path)
    with Session(engine) as s, s.begin():
        s.execute(delete(m.IdentityMatchEvidence))
        s.execute(delete(m.GraphEdge).where(m.GraphEdge.relationship_type == 'IDENTITY_CANDIDATE'))
        s.execute(delete(m.IdentityMatch))
        s.execute(delete(m.Evidence).where(m.Evidence.attribute_name == 'identity_decision'))
        old = {x.record_id: x.company_id for x in s.scalars(select(m.RecordLink).where(m.RecordLink.method == 'weighted_rules_v2'))}
        s.execute(delete(m.RecordLink).where(m.RecordLink.method == 'weighted_rules_v2'))
        s.expire_all()
        resolve(s)
        again = dict(s.execute(select(m.RecordLink.record_id, m.RecordLink.company_id).where(m.RecordLink.method == 'matching_rules_v3')).all())
        materialize(s, list(old))
    print(f'Matches decided again: {len(old)} joins before, {len(again)} now, {sum(old.get(k) == v for k, v in again.items())} to the same company')
    return engine


def prepare(target=DATA / 'nextrace_showcase.sqlite', replace=False, today=None):
    if target.exists() and not replace:
        raise FileExistsError(target)
    today = today or datetime.now(timezone.utc)
    days = (today.date() - SAMPLE_DATE.date()).days
    partial = target.with_suffix('.partial')
    partial.unlink(missing_ok=True)
    with closing(sqlite3.connect((DATA / 'nextrace_demo.sqlite').as_uri() + '?mode=ro', uri=True)) as source, \
            closing(sqlite3.connect(partial)) as db:
        source.backup(db)
        if db.execute("SELECT COUNT(*) FROM companies WHERE verification_status!='synthetic'").fetchone()[0]:
            raise ValueError('Expected a fully synthetic dataset')
        rows = db.execute('SELECT id,legal_name FROM companies ORDER BY id').fetchall()
        names = company_names(rows)
        domains = {i: re.sub(r'[^a-z]', '', names[n.removeprefix('Fictional Demo ')].lower()) + '.example' for i, n in rows}
        titles, stories = {}, {}
        for kind, title, story, category in db.execute('SELECT signal_type,title,description,category FROM business_signals'):
            work = re.search(r'; plausible (.+?)\. No real', story)
            scope = work[1] if work else category.lower()
            titles[title] = f'{SIGNALS[kind]}: {category.lower()}'
            stories[story] = f'Sample record: {SIGNALS[kind].lower()} covering {scope}.' + (
                ' Scope later added power supply monitoring.' if 'Revised simulated scope' in story else '')
        clean = cleaner(names, domains, titles, stories)
        with db:
            for (table,) in db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").fetchall():
                for _, column, kind, *_ in db.execute(f'PRAGMA table_info("{table}")').fetchall():
                    if column in UNTOUCHED or not re.search('CHAR|TEXT|JSON', kind.upper()):
                        continue
                    changed = [(new, rowid) for rowid, old in db.execute(f'SELECT rowid,"{column}" FROM "{table}" WHERE "{column}" IS NOT NULL')
                               if isinstance(old, str) and (new := clean(old)) != old]
                    db.executemany(f'UPDATE "{table}" SET "{column}"=? WHERE rowid=?', changed)
            for table, name in [('companies', 'legal_name'), ('company_records', 'raw_name')]:
                db.executemany(f'UPDATE {table} SET normalized_name=? WHERE id=?',
                               [(normalize_name(n), i) for i, n in db.execute(f'SELECT id,{name} FROM {table}').fetchall()])
            db.executemany("UPDATE locations SET pin_code=? WHERE city=? AND address_type='demo_city_marker'",
                           [(pin, city) for city, pin in PINS.items()])
            realistic(db, days)
        db.execute('VACUUM')
    engine = decide_again(partial)
    from enhancement.showcase_stories import add_stories
    add_stories(engine, today)
    engine.dispose()
    with closing(sqlite3.connect(partial)) as db:
        db.execute('PRAGMA wal_checkpoint(TRUNCATE)')
        db.execute('PRAGMA journal_mode=DELETE')
        if db.execute('PRAGMA foreign_key_check').fetchall() or db.execute('PRAGMA integrity_check').fetchone()[0] != 'ok':
            raise ValueError('Integrity check failed')
    if replace:
        for name in (target, target.with_name(target.name + '-wal'), target.with_name(target.name + '-shm')):
            name.unlink(missing_ok=True)
    partial.rename(target)
    print(f'Created {target}')


if __name__ == '__main__':
    prepare(replace='--reset' in sys.argv)

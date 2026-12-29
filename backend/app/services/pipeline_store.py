"""Sales pipeline edits, kept outside the read-only intelligence database."""
import sqlite3
from contextlib import closing
from datetime import datetime, timezone

from nextrace.privacy import mentions

FIELDS = ('stage', 'owner', 'note', 'follow_up', 'updated_at')


def open_store(path):
    db = sqlite3.connect(path, timeout=20)
    db.execute('''CREATE TABLE IF NOT EXISTS leads (company_id INTEGER PRIMARY KEY, stage TEXT NOT NULL,
        owner TEXT NOT NULL, note TEXT NOT NULL, follow_up TEXT, updated_at TEXT NOT NULL)''')
    db.execute('''CREATE TABLE IF NOT EXISTS customer_calls (
        company_id INTEGER PRIMARY KEY, follow_up TEXT NOT NULL)''')
    return db


def customer_calls(path):
    if not path.is_file():
        return {}
    with closing(open_store(path)) as db:
        return dict(db.execute('SELECT company_id,follow_up FROM customer_calls'))


def set_customer_call(path, company_id, follow_up):
    with closing(open_store(path)) as db, db:
        if follow_up:
            db.execute('INSERT OR REPLACE INTO customer_calls VALUES (?,?)', (company_id, follow_up.isoformat()))
        else:
            db.execute('DELETE FROM customer_calls WHERE company_id=?', (company_id,))


def read_all(path):
    if not path.is_file():
        return {}
    with closing(open_store(path)) as db:
        return {r[0]: dict(zip(FIELDS, r[1:])) for r in db.execute(f"SELECT company_id,{','.join(FIELDS)} FROM leads")}


def forget(path, company_ids, identifiers):
    """Drop the leads of deleted customers, and clear any note that mentions a deleted person."""
    if not path.is_file():
        return
    with closing(open_store(path)) as db, db:
        db.execute('PRAGMA secure_delete=ON')
        company_ids = list(company_ids)
        db.executemany('DELETE FROM customer_calls WHERE company_id=?', [(i,) for i in company_ids])
        db.executemany('DELETE FROM leads WHERE company_id=?', [(i,) for i in company_ids])
        named = [(i,) for i, note in db.execute('SELECT company_id,note FROM leads') if any(mentions(note, v) for v in identifiers)]
        db.executemany("UPDATE leads SET note='' WHERE company_id=?", named)


def save(path, company_id, values):
    row = {**values, 'updated_at': datetime.now(timezone.utc).isoformat(timespec='seconds')}
    with closing(open_store(path)) as db, db:
        db.execute(f"INSERT OR REPLACE INTO leads (company_id,{','.join(FIELDS)}) VALUES (?,?,?,?,?,?)",
                   (company_id, *(row[f] for f in FIELDS)))
    return row

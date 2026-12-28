"""Keys for systems that send records by themselves, such as a web store or an accounting package.

Only a scrambled copy of each key is kept, beside the team accounts and never in the
customer data. A key can add records and nothing else: it cannot read, change or delete.
"""
import hashlib
import json
import re
import secrets
import sqlite3
from contextlib import closing
from datetime import datetime, timezone

QUIET_AFTER_DAYS = 3


def open_store(path):
    db = sqlite3.connect(path, timeout=10)
    db.execute('''CREATE TABLE IF NOT EXISTS connections (name TEXT PRIMARY KEY COLLATE NOCASE, key TEXT NOT NULL UNIQUE, created TEXT NOT NULL,
                  last_seen TEXT, last_kind TEXT, last_added INTEGER, last_refused INTEGER, added INTEGER NOT NULL DEFAULT 0)''')
    return db


def scramble(key):
    return hashlib.sha256(key.encode()).hexdigest()


def moment():
    return datetime.now(timezone.utc).replace(microsecond=0)


def add(path, name):
    """Make a key for one system and return it. It is shown once; asking again replaces it."""
    name = re.sub(r'\s+', ' ', name).strip()
    if not 2 <= len(name) <= 60 or not re.search(r'\w', name):
        raise ValueError('Give the system a name, such as Web store or Tally')
    key = 'nt_' + secrets.token_urlsafe(32)
    with closing(open_store(path)) as db, db:
        db.execute('INSERT INTO connections(name,key,created) VALUES (?,?,?) ON CONFLICT(name) DO UPDATE SET key=excluded.key', (name, scramble(key), moment().isoformat()))
    return key


def remove(path, name):
    if not path.exists():
        return False
    with closing(open_store(path)) as db, db:
        return db.execute('DELETE FROM connections WHERE name=?', (name,)).rowcount > 0


def owner(path, key):
    """The system this key belongs to, or None."""
    if not key or not path.exists():
        return None
    with closing(open_store(path)) as db:
        row = db.execute('SELECT name FROM connections WHERE key=?', (scramble(key),)).fetchone()
    return row[0] if row else None


def heard(path, name, kind, added, refused):
    with closing(open_store(path)) as db, db:
        db.execute('UPDATE connections SET last_seen=?,last_kind=?,last_added=?,last_refused=?,added=added+? WHERE name=?', (moment().isoformat(), kind, added, refused, added, name))


def everyone(path):
    if not path.exists():
        return []
    with closing(open_store(path)) as db:
        db.row_factory = sqlite3.Row
        rows = [dict(r) for r in db.execute('SELECT name,created,last_seen,last_kind,last_added,last_refused,added FROM connections ORDER BY name')]
    for r in rows:
        silent = (moment() - datetime.fromisoformat(r['last_seen'])).days if r['last_seen'] else None
        r['state'] = 'waiting' if silent is None else 'refused' if r['last_refused'] and not r['last_added'] else 'quiet' if silent >= QUIET_AFTER_DAYS else 'working'
        r['silent_days'] = silent
    return rows


def rows_in(body):
    """Numbered rows from JSON. An order may list its products under "items", as most systems do."""
    try:
        sent = json.loads(body)
    except (ValueError, RecursionError):
        raise ValueError('The message is not valid JSON') from None
    sent = sent.get('rows', [sent]) if isinstance(sent, dict) else sent
    if not isinstance(sent, list) or not sent or not all(isinstance(r, dict) for r in sent):
        raise ValueError('Send {"rows": [ ... ]} with at least one row')
    rows = []
    for number, row in enumerate(sent, 1):
        items = row.get('items')
        if items is None:
            rows.append((number, row))
        elif isinstance(items, list) and items and all(isinstance(i, dict) for i in items):
            rows += [(number, {**{k: v for k, v in row.items() if k != 'items'}, **item}) for item in items]
        else:
            raise ValueError(f'Row {number}: "items" must be a list of products')
    if any(isinstance(v, (dict, list)) for _, row in rows for v in row.values()):
        raise ValueError('Every value must be plain text or a number')
    return rows

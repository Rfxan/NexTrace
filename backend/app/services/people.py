"""Sign-in for the sales team. Accounts live beside the pipeline, never in the customer data.

With no accounts set up, the app only answers this computer. Once one exists,
every request needs a signed-in person, so phones and colleagues can connect.
"""
import hashlib
import secrets
import sqlite3
import threading
import time
from contextlib import closing

ROLES = ('manager', 'sales')
KEEP_SIGNED_IN = 7 * 24 * 3600
MAX_TRIES, WAIT = 5, 60
_tries, _lock = {}, threading.Lock()


def open_store(path):
    db = sqlite3.connect(path, timeout=10)
    db.execute('CREATE TABLE IF NOT EXISTS team (name TEXT PRIMARY KEY COLLATE NOCASE, role TEXT NOT NULL, salt BLOB NOT NULL, hash BLOB NOT NULL)')
    db.execute('CREATE TABLE IF NOT EXISTS signed_in (token TEXT PRIMARY KEY, name TEXT NOT NULL, expires REAL NOT NULL)')
    return db


def scramble(password, salt):
    return hashlib.scrypt(password.encode(), salt=salt, n=2 ** 14, r=8, p=1)


def set_person(path, name, password, role):
    name = name.strip()
    if role not in ROLES or not name or len(name) > 80:
        raise ValueError('Give a name and a role: manager or sales')
    if len(password) < 8:
        raise ValueError('Use a password with at least 8 characters')
    salt = secrets.token_bytes(16)
    with closing(open_store(path)) as db, db:
        db.execute('INSERT INTO team VALUES (?,?,?,?) ON CONFLICT(name) DO UPDATE SET role=excluded.role,salt=excluded.salt,hash=excluded.hash',
                   (name, role, salt, scramble(password, salt)))
        db.execute('DELETE FROM signed_in WHERE name=? COLLATE NOCASE', (name,))


def remove_person(path, name):
    with closing(open_store(path)) as db, db:
        db.execute('DELETE FROM signed_in WHERE name=? COLLATE NOCASE', (name,))
        return db.execute('DELETE FROM team WHERE name=?', (name,)).rowcount > 0


def has_people(path):
    if not path.exists():
        return False
    with closing(open_store(path)) as db:
        return db.execute('SELECT 1 FROM team LIMIT 1').fetchone() is not None


class TooManyTries(Exception):
    pass


def sign_in(path, name, password, address):
    """Return a new session token, or None when the name or password is wrong."""
    key, moment = (name.strip().casefold(), address), time.monotonic()
    with _lock:
        count, since = _tries.get(key, (0, moment))
        if count >= MAX_TRIES and moment - since < WAIT:
            raise TooManyTries()
        if moment - since >= WAIT:
            count = 0
        if len(_tries) > 10_000:
            _tries.clear()
        _tries[key] = (count + 1, moment)
    with closing(open_store(path)) as db, db:
        row = db.execute('SELECT name,salt,hash FROM team WHERE name=?', (name.strip(),)).fetchone()
        # Same work for an unknown name, so timing does not reveal who has an account.
        correct = secrets.compare_digest(scramble(password, row[1] if row else b'0' * 16), row[2] if row else b'0' * 64)
        if not (row and correct):
            return None
        token = secrets.token_urlsafe(32)
        db.execute('DELETE FROM signed_in WHERE expires<?', (time.time(),))
        db.execute('INSERT INTO signed_in VALUES (?,?,?)', (hashlib.sha256(token.encode()).hexdigest(), row[0], time.time() + KEEP_SIGNED_IN))
    with _lock:
        _tries.pop(key, None)
    return token


def who(path, token):
    if not token or not path.exists():
        return None
    with closing(open_store(path)) as db:
        row = db.execute('SELECT t.name,t.role FROM signed_in s JOIN team t ON t.name=s.name WHERE s.token=? AND s.expires>?',
                         (hashlib.sha256(token.encode()).hexdigest(), time.time())).fetchone()
    return {'name': row[0], 'role': row[1]} if row else None


def sign_out(path, token):
    if token and path.exists():
        with closing(open_store(path)) as db, db:
            db.execute('DELETE FROM signed_in WHERE token=?', (hashlib.sha256(token.encode()).hexdigest(),))

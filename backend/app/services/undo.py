"""One step back: the workspace as it was just before the last file was imported.

The copy is dropped once the next change of any kind is stored, so undoing can never take out work done since,
and a person deleted from the workspace does not live on in it.
"""
import json
import shutil
import sqlite3
from contextlib import closing, contextmanager
from datetime import datetime, timezone

from . import pipeline_store


def files(path):
    return path.with_suffix('.before-import.sqlite'), path.with_suffix('.before-import.json')


def held_note(path):
    return path.with_suffix('.before-import.held.json')


def drop(path):
    copy, note = files(path)
    for file in (note, held_note(path), copy, copy.with_name(copy.name + '-journal')):  # the note first: without it the copy is never used
        file.unlink(missing_ok=True)


@contextmanager
def held(path):
    """Set the copy aside while something else is saved. It comes back only if nothing was stored, so a
    change that was refused does not cost anyone their undo. If the program stops halfway, the copy stays unusable."""
    note, aside = files(path)[1], held_note(path)
    with closing(sqlite3.connect(path, timeout=20)) as watch:
        state = lambda: watch.execute('PRAGMA data_version').fetchone()  # moves only when another connection saves something
        before = state()
        if note.is_file():
            note.replace(aside)
        try:
            yield
        finally:
            if state() == before and aside.is_file():
                aside.replace(note)
            else:
                drop(path)


@contextmanager
def point(path):
    """Copy the workspace, let the import run, then say what it added. If the import stores nothing, the earlier copy stays."""
    copy, note = files(path)
    fresh = path.with_suffix('.before-import.new.sqlite')
    kept = shutil.disk_usage(path.parent).free > 3 * path.stat().st_size  # an import matters more than its undo
    try:
        added = {}
        with held(path):
            fresh.unlink(missing_ok=True)
            if kept:
                with closing(sqlite3.connect(path, timeout=20)) as live, closing(sqlite3.connect(fresh)) as new:
                    live.backup(new)
            yield added
        if kept:
            fresh.replace(copy)
            note.write_text(json.dumps({**added, 'at': datetime.now(timezone.utc).isoformat(timespec='seconds')}), encoding='utf-8')
    finally:
        for file in (fresh, fresh.with_name(fresh.name + '-journal')):
            file.unlink(missing_ok=True)


def last(path):
    """What the last import added, if it can still be undone."""
    copy, note = files(path)
    try:
        return json.loads(note.read_text(encoding='utf-8')) if copy.is_file() else None
    except (OSError, ValueError):
        return None


def go_back(path):
    """Put the workspace back. Call this only while no other change can run."""
    added = last(path)
    if added is None:
        raise ValueError('There is no import to undo. Something else has changed since the last one, so it can no longer be taken out safely')
    with closing(sqlite3.connect(files(path)[0])) as old, closing(sqlite3.connect(path, timeout=20)) as live:
        ids = lambda db: {i for i, in db.execute('SELECT id FROM companies')}
        opened = ids(live) - ids(old)
        old.backup(live)  # one transaction: people reading see the workspace before or after, never half of it
        live.execute('PRAGMA wal_checkpoint(TRUNCATE)')
    pipeline_store.forget(path.with_suffix('.workspace.sqlite'), opened, [])  # a later company may get the same number
    drop(path)
    return added

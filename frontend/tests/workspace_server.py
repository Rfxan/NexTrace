"""Serve the built website and API on a throwaway workspace, for browser tests: a fresh sample, as `start.py --reset` builds it."""
import os
import shutil
import sqlite3
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT), str(ROOT / 'backend')]
import uvicorn  # noqa: E402
from app.access import team_path  # noqa: E402
from app.config import Settings  # noqa: E402
from app.main import create_app  # noqa: E402
from app.services import people  # noqa: E402
from enhancement.prepare_showcase import prepare  # noqa: E402
from start import WEBSITE, build_website  # noqa: E402

port, signed = int(sys.argv[1]), 'sign-in' in sys.argv
TOOLS = next((x for x in sys.argv if x.endswith('.sqlite')), None)  # the Advanced tools tests use older demo data
if TOOLS and 'pin_demo' in TOOLS:
    os.environ['NEXTRACE_LOCAL_MAP'] = '1'  # these tests check the outline map, which is only stored locally
if not signed:
    build_website()
with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
    copy = Path(folder) / 'workspace.sqlite'
    if TOOLS:
        source, target = sqlite3.connect(f"file:{(ROOT / 'data' / TOOLS).as_posix()}?mode=ro", uri=True), sqlite3.connect(copy)
        source.backup(target)
        source.close(), target.close()
    else:
        prepare(copy)
    saved = Path(folder) / 'saved.sqlite' if 'practice' in sys.argv else None
    if saved:  # what Start again goes back to
        shutil.copyfile(copy, saved)
    settings = Settings(copy, cors_origins=(f'http://127.0.0.1:{port}',), web_dir=WEBSITE, allow_changes=not TOOLS, require_sign_in=signed, practice_of=saved)
    if signed:
        people.set_person(team_path(settings), 'meera', 'browser-test-1', 'manager')
        people.set_person(team_path(settings), 'arun', 'browser-test-2', 'sales')
    uvicorn.run(create_app(settings), host='127.0.0.1', port=port, log_level='warning')

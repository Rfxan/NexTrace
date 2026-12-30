"""Host the sample workspace on a public address (Render), with sign-in required.

Each start begins from a fresh practice copy, so changes last until the service restarts.
Never use this for real customer data: use the private-server Dockerfile and a saved disk instead.
"""
import os
import sqlite3
import sys
from contextlib import closing
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path[:0] = [str(ROOT), str(ROOT / 'backend')]


def main():
    import uvicorn
    from app.access import team_path
    from app.config import Settings
    from app.main import create_app
    from app.services import people

    password = os.getenv('NEXTRACE_DEMO_PASSWORD', '').strip()
    if len(password) < 8:
        sys.exit('Set NEXTRACE_DEMO_PASSWORD to at least 8 characters.')
    folder = Path(os.getenv('NEXTRACE_DEMO_DIR', ROOT / 'workspace')).resolve()
    sample, practice = folder / 'sample.sqlite', folder / 'practice.sqlite'
    with closing(sqlite3.connect(f'{sample.as_uri()}?mode=ro', uri=True)) as old, closing(sqlite3.connect(practice)) as new:
        old.backup(new)
    settings = Settings(practice, web_dir=ROOT / 'frontend' / 'dist-app', allow_changes=True, require_sign_in=True, practice_of=sample)
    people.set_person(team_path(settings), os.getenv('NEXTRACE_DEMO_USER', '').strip() or 'demo', password, 'manager')
    # Only the host's own proxy can reach this port, so its word on HTTPS and the visitor's address is trusted.
    uvicorn.run(create_app(settings), host='0.0.0.0', port=int(os.getenv('PORT', '8080')), proxy_headers=True, forwarded_allow_ips='*')


if __name__ == '__main__':
    main()

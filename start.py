"""Run NexTrace with one command.

    python start.py                      open the sample workspace on this computer
    python start.py --phone              also let phones on the same Wi-Fi sign in
    python start.py --reset              rebuild the sample workspace, ending today
    python start.py --practice           try changes on a throwaway copy of the sample, deleted when you stop
    python start.py new data/mine.sqlite --supplier "My Company" --catalogue products.csv     (every list may be .csv or .xlsx)
    python start.py --data data/mine.sqlite
    python start.py person "Asha" --role manager --data data/mine.sqlite
    python start.py import orders.csv --data data/mine.sqlite
    python start.py products products.csv --data data/mine.sqlite   add products or update prices
    python start.py undo --data data/mine.sqlite             take out the last file imported, if nothing changed since
    python start.py tidy --data data/mine.sqlite             delete personal data past its keep-until date (run daily)
    python start.py backup folder --data data/mine.sqlite    save a copy and delete copies older than 14 days (run daily)
    python start.py inbox folder --data data/mine.sqlite     import every new CSV or Excel file in a folder (run on a schedule)
"""
import argparse
import getpass
import os
import re
import secrets
import shutil
import socket
import subprocess
import sys
import threading
import webbrowser
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SAMPLE = ROOT / 'data' / 'nextrace_showcase.sqlite'
WEBSITE = ROOT / 'frontend' / 'dist-app'
sys.path[:0] = [str(ROOT), str(ROOT / 'backend')]


def use_project_python():
    """Continue with the project's own Python, setting it up the first time, so nothing has to be activated."""
    folder = ROOT / '.venv'
    own, inside = folder / ('Scripts/python.exe' if os.name == 'nt' else 'bin/python'), Path(sys.prefix).resolve() == folder.resolve()
    if own.exists() and not inside:
        sys.exit(subprocess.call([str(own), str(Path(__file__).resolve()), *sys.argv[1:]]))
    if sys.version_info < (3, 12):
        sys.exit(f'NexTrace needs Python 3.12 or newer, and this is {sys.version.split()[0]}. Get it from python.org, then run this again.')
    try:
        import dotenv, fastapi, networkx, sqlalchemy, uvicorn  # noqa: E401,F401
    except ImportError:
        print('Installing Python packages into this folder (first time only)…', flush=True)
        if not inside:
            subprocess.run([sys.executable, '-m', 'venv', str(folder)], check=True)
        if subprocess.call([str(own), '-m', 'pip', 'install', '--quiet', '--disable-pip-version-check', '-r', str(ROOT / 'backend' / 'requirements.txt')]):
            sys.exit('The packages could not be installed. Check the internet connection, then run this again.')
        sys.exit(subprocess.call([str(own), str(Path(__file__).resolve()), *sys.argv[1:]]))


def build_website(force=False):
    source = ROOT / 'frontend'
    built = WEBSITE / 'index.html'
    files = [p for folder in ('src', 'public') for p in (source / folder).rglob('*') if p.is_file()] + [source / 'index.html', source / 'package.json']
    if built.exists() and not force and built.stat().st_mtime >= max(p.stat().st_mtime for p in files):
        return
    npm, npx = shutil.which('npm'), shutil.which('npx')
    if not npm or not npx:
        if built.exists():
            return print('Node.js was not found, so the last built website is used.')
        sys.exit('Install Node.js 24 once to build the website, then run this again.')
    if not (source / 'node_modules' / 'vite').exists():
        print('Installing website packages (first time only)…', flush=True)
        if subprocess.call([npm, 'ci', '--no-audit', '--no-fund'], cwd=source):
            sys.exit('The website packages could not be installed. Check the internet connection and that Node.js 24 is installed, then run this again.')
    print('Building the website…', flush=True)
    if subprocess.call([npx, 'vite', 'build', '--outDir', 'dist-app', '--emptyOutDir', '--logLevel', 'error'], cwd=source,
                       env={**os.environ, 'VITE_API_BASE_URL': '/api', 'VITE_WORKSPACE_DATA_MODE': 'demo'}):
        sys.exit('The website could not be built. NexTrace is tested with Node.js 24; check with: node --version')


def free_port(wanted):
    """A port nothing else uses at any of this computer's addresses, so two copies never answer in turns."""
    for port in range(wanted, wanted + 20):
        with socket.socket() as probe:
            try:
                if hasattr(socket, 'SO_EXCLUSIVEADDRUSE'):  # else Windows lets two copies share a port, and either may answer
                    probe.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
                probe.bind(('0.0.0.0', port))
                return port
            except OSError:
                continue
    sys.exit(f'No free port from {wanted} to {wanted + 19}. Choose one with --port')


def network_address():
    """This computer's address on the local network. Nothing is sent."""
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
        try:
            probe.connect(('192.0.2.1', 9))
            return probe.getsockname()[0]
        except OSError:
            return socket.gethostbyname(socket.gethostname())


def database(args):
    path = Path(args.data).resolve() if args.data else SAMPLE
    if not args.data and (args.reset or not path.exists()):
        from app.services import undo
        from enhancement.prepare_showcase import prepare
        print('Preparing the sample workspace…')
        try:
            prepare(path, replace=True)
            undo.drop(path)
        except PermissionError:
            sys.exit('The sample workspace is open in another NexTrace window. Close it, then try again.')
    if not path.is_file():
        sys.exit(f'{path} does not exist. Create it with: python start.py new "{path}" --supplier "Your company" --catalogue products.csv')
    return path


WORDS = ('mango river tiger lamp cloud pearl train lotus piano honey rocket garden silver monsoon pepper violet window coral '
         'maple basket candle dolphin forest guitar island jasmine kettle lemon marble noodle orange parrot quilt ribbon saffron temple').split()


def sample_sign_in(store, phone):
    """The sample workspace never locks its owner out: no password on this computer, and a new easy one each time phones are let in."""
    from app.services import people
    if not phone:
        if people.has_people(store):
            people.remove_person(store, 'demo')
        return None
    password = '-'.join([*(secrets.choice(WORDS) for _ in range(3)), str(secrets.randbelow(90) + 10)])
    people.set_person(store, 'demo', password, 'manager')
    return password


def serve(args):
    if args.local_map:
        if args.phone:
            sys.exit('--local-map is for local noncommercial display only.')
        os.environ['NEXTRACE_LOCAL_MAP'] = '1'
    if not args.practice:
        return run(args, database(args))
    if args.data or args.reset:
        sys.exit('--practice always uses a copy of the sample workspace, so leave out --data and --reset')
    import sqlite3
    import tempfile
    sample = database(args)
    with tempfile.TemporaryDirectory(prefix='nextrace-practice-', ignore_cleanup_errors=True) as folder:
        path = Path(folder) / 'practice.sqlite'
        old, new = sqlite3.connect(f'{sample.as_uri()}?mode=ro', uri=True), sqlite3.connect(path)
        old.backup(new)
        old.close(), new.close()
        print('Practice copy: changes stay in a temporary file and are deleted when you stop.')
        run(args, path, sample)


def run(args, path, practice_of=None):
    build_website(args.rebuild)
    from app.access import team_path
    from app.config import Settings
    from app.main import create_app
    from app.services import people
    host = '0.0.0.0' if args.phone else '127.0.0.1'
    local_map = ROOT / 'data' / 'geography' / 'restricted-soi' / 'local-display' / 'india-outline-display.geojson'
    if not args.phone and local_map.is_file():
        os.environ.setdefault('NEXTRACE_LOCAL_MAP', '1')
    port = free_port(args.port)
    settings = Settings(path, cors_origins=(f'http://127.0.0.1:{port}', f'http://localhost:{port}'), web_dir=WEBSITE, allow_changes=True, require_sign_in=args.phone, practice_of=practice_of)
    password = None if args.data else sample_sign_in(team_path(settings), args.phone)
    print(f'\nNexTrace is ready:  http://127.0.0.1:{port}')
    if args.phone:
        if password:
            print(f'Sign in with:       demo / {password}   (a new one each time you start with --phone)')
        elif not people.has_people(team_path(settings)):
            password = '-'.join(secrets.token_hex(2) for _ in range(3))
            people.set_person(team_path(settings), 'demo', password, 'manager')
            print(f'Sign in with:       demo / {password}   (shown once; change it with: python start.py person demo --role manager)')
        else:
            data = f' --data "{args.data}"' if args.data else ''
            print(f'Sign in with:       a name and password you already have. For a new password: python start.py person demo --role manager{data}')
        print(f'On a phone:         http://{network_address()}:{port}   (same Wi-Fi; allow Python through the firewall if asked)')
        print('This connection is not encrypted. Put HTTPS in front of it before using real customer data.')
    print('Press Ctrl+C to stop.\n')
    if sys.stdout.isatty() and not args.no_browser:
        threading.Timer(1.5, webbrowser.open, [f'http://127.0.0.1:{port}']).start()
    import uvicorn
    uvicorn.run(create_app(settings), host=host, port=port, log_level='warning')


def read_file(path):
    """Text of a CSV or Excel file, saying which sheets of a workbook were left out."""
    from nextrace.excel import read_workbook
    from nextrace.updates import decode
    raw = Path(path).read_bytes()
    if raw[:2] != b'PK':
        return decode(raw)
    text, sheet, others = read_workbook(raw)
    if others:
        print(f'{Path(path).name}: only the first sheet, "{sheet}", is read. Not read: {", ".join(others)}')
    return text


def read_catalogue(path):
    """Products from a file, or a list of what to correct."""
    from nextrace.updates import check_products
    try:
        found = check_products(read_file(path))
    except (OSError, ValueError) as problem:
        sys.exit(f'{path}: {problem}')
    listed = lambda rows: [f"  line {r['line']}: {r['message']}" for r in rows[:10]] + ([f'  and {len(rows) - 10} more like these'] if len(rows) > 10 else [])
    if len(found['problems']) > len(found['items']):  # most likely the wrong file or the wrong columns
        sys.exit('\n'.join([f'{path} was not used, because most lines cannot be read. Please correct:', *listed(found['problems'])]))
    if found['problems']:
        print(f"{len(found['problems'])} lines were skipped. Correct them, then run: python start.py products <file>", *listed(found['problems']), sep='\n')
    print(*listed(found['warnings']), sep='\n', end='\n' if found['warnings'] else '')
    return found['items'] or sys.exit(f'{path} has no products')


def products(args):
    """Add products to an existing workspace, or update their prices."""
    from app.services.workspace_changes import Changes
    from app.database import create_readonly_engine
    from sqlalchemy.orm import Session
    path = database(args)
    change = Changes(path, datetime.now(timezone.utc).replace(microsecond=0))
    try:
        text = read_file(args.file)
        engine = create_readonly_engine(path)
        with Session(engine) as session:
            checked = change.check_file(session, 'products', text)
        engine.dispose()
        done = change.import_file('products', text)
    except (OSError, ValueError) as problem:
        sys.exit(f'{args.file}: {problem}')
    print(f"{done['products']} products added, {done['updated']} updated, {checked['already_imported']} unchanged, {checked['problem_count']} lines refused.")
    for problem in checked['problems']:
        print(f"  line {problem['line']}: {problem['message']}")
    sys.exit(1 if checked['problem_count'] else 0)


def new(args):
    path = Path(args.path).resolve()
    if path.exists():
        sys.exit(f'{path} already exists, so nothing was changed.')
    products = read_catalogue(args.catalogue)
    from nextrace.db import connect_for_changes
    from nextrace.updates import start_business
    engine = connect_for_changes(path)
    start_business(engine, args.supplier, products)
    engine.dispose()
    print(f'Created {path} for {args.supplier} with {len(products)} products.\nNext: python start.py --data "{args.path}"')


def person(args):
    from app.access import team_path
    from app.config import Settings
    from app.services import people
    store = team_path(Settings(database(args)))
    if args.remove:
        return print(f'{args.name} can no longer sign in.' if people.remove_person(store, args.name) else f'No one called {args.name} has an account.')
    password = getpass.getpass('New password (8 characters or more): ')
    if password != getpass.getpass('Same password again: '):
        sys.exit('The passwords were different, so nothing was changed.')
    try:
        people.set_person(store, args.name, password, args.role)
    except ValueError as problem:
        sys.exit(str(problem))
    print(f'{args.name} can now sign in as {args.role}.')


def bring_in(path, file):
    from app.services.workspace_changes import Changes
    from app.database import create_readonly_engine
    from sqlalchemy.orm import Session
    change = Changes(path, datetime.now(timezone.utc).replace(microsecond=0))
    text = read_file(file)
    engine = create_readonly_engine(path)
    with Session(engine) as session:
        checked = change.check_orders(session, text)
    engine.dispose()
    result = change.import_orders(text) if checked['orders'] else {'customers': []}
    outcomes = [c['outcome'] for c in result['customers']]
    print(f"{file.name}: {checked['orders']} orders added, {checked['already_imported']} already known, {checked['problem_count']} lines refused. "
          f"Customers: {outcomes.count('joined')} matched, {outcomes.count('opened')} new, {outcomes.count('review') + outcomes.count('unknown')} to check.")
    if checked['problem_count'] > 20:
        print(*(f"  {k['count']:,} lines, the first on line {k['line']}: {k['message']}" for k in checked['problem_kinds']), sep='\n')
    else:
        print(*(f"  line {p['line']}: {p['message']}" for p in checked['problems']), sep='\n', end='\n' if checked['problems'] else '')
    print(*(f"  note, line {w['line']}: {w['message']}" for w in checked['warnings'][:5]), sep='\n', end='\n' if checked['warnings'] else '')
    return checked['problem_count']


def load(args):
    path = database(args)
    try:
        sys.exit(1 if bring_in(path, Path(args.file)) else 0)
    except (OSError, ValueError) as problem:
        sys.exit(f'{args.file}: {problem}')


def inbox(args):
    """Import each CSV or Excel file once, then file it under done or problems."""
    path, folder, failed = database(args), Path(args.folder), 0
    for file in sorted(f for f in folder.iterdir() if f.suffix.lower() in ('.csv', '.xlsx') and not f.name.startswith('~$')):
        try:
            bad = bring_in(path, file)
        except (OSError, ValueError) as problem:
            bad = 1
            print(f'{file.name}: {problem}')
        target = folder / ('problems' if bad else 'done')
        target.mkdir(exist_ok=True)
        file.replace(target / f'{datetime.now():%Y%m%d-%H%M%S}-{file.name}')
        failed += bool(bad)
    sys.exit(1 if failed else 0)


def backup(args):
    """Copy the workspace and its team accounts while it is open. Older copies are deleted, so removed people do not live on in them."""
    import sqlite3
    path, folder = database(args), Path(args.folder)
    folder.mkdir(parents=True, exist_ok=True)
    stamp = f'{datetime.now():%Y%m%d-%H%M%S}'
    for source, ending in ((path, '.sqlite'), (path.with_suffix('.workspace.sqlite'), '.workspace.sqlite')):
        if source.exists():
            target = folder / f'{path.stem}-{stamp}{ending}'
            old, new = sqlite3.connect(source), sqlite3.connect(target)
            old.backup(new)
            good = new.execute('PRAGMA quick_check').fetchone()[0] == 'ok'
            old.close(), new.close()
            if not good:
                sys.exit(f'{target} is damaged. Try again, and check the disk.')
            print(f'Saved {target}')
    made = re.compile(re.escape(path.stem) + r'-(\d{8}-\d{6})(\.workspace)?\.sqlite')
    for file in folder.iterdir():
        found = made.fullmatch(file.name)
        if found and (datetime.now() - datetime.strptime(found[1], '%Y%m%d-%H%M%S')).days >= args.keep:
            file.unlink()
            print(f'Deleted {file.name}, older than {args.keep} days')
    print(f'To open a copy: python start.py --data "{folder / f"{path.stem}-{stamp}.sqlite"}"')


def undo_last(args):
    """Take out the last file that was imported, if nothing has changed since."""
    from app.services.workspace_changes import Changes
    try:
        added = Changes(database(args), datetime.now(timezone.utc).replace(microsecond=0)).undo_import()
    except ValueError as problem:
        sys.exit(str(problem))
    print(f"Undone: {added['count']:,} {added['kind']} and {added['companies']:,} new companies taken out. The workspace is as it was before that file.")


def tidy(args):
    from app.services.workspace_changes import Changes
    done = Changes(database(args), datetime.now(timezone.utc).replace(microsecond=0)).remove_people()
    print(f"Deleted {done['deleted_contacts']} contacts and {done['deleted_visits']} website visits past their date.")


def main():
    sys.stdout.reconfigure(line_buffering=True)  # so the address shows at once, even when the output goes to a file
    use_project_python()
    shared = argparse.ArgumentParser(add_help=False)
    shared.add_argument('--data', help='workspace database (default: the sample workspace)')
    shared.add_argument('--reset', action='store_true', help='rebuild the sample workspace')
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter, parents=[shared])
    parser.add_argument('--local-map', action='store_true', help='enable the local noncommercial India outline on this computer')
    parser.add_argument('--phone', action='store_true', help='allow sign-in from phones on this network')
    parser.add_argument('--practice', action='store_true', help='use a throwaway copy of the sample workspace')
    parser.add_argument('--port', type=int, default=8080)
    parser.add_argument('--rebuild', action='store_true', help='build the website again')
    parser.add_argument('--no-browser', action='store_true', help='do not open the browser')
    parser.set_defaults(run=serve)
    commands = parser.add_subparsers(metavar='')
    quiet = argparse.ArgumentParser(add_help=False)
    quiet.add_argument('--data')
    quiet.set_defaults(reset=False)
    p = commands.add_parser('new', help='create an empty workspace for a supplier')
    p.add_argument('path'); p.add_argument('--supplier', required=True); p.add_argument('--catalogue', required=True); p.set_defaults(run=new)
    p = commands.add_parser('person', help='add, change or remove a person', parents=[quiet])
    p.add_argument('name'); p.add_argument('--role', choices=('manager', 'sales'), default='sales'); p.add_argument('--remove', action='store_true'); p.set_defaults(run=person)
    p = commands.add_parser('import', help='import one order file', parents=[quiet])
    p.add_argument('file'); p.set_defaults(run=load)
    p = commands.add_parser('products', help='add products or update prices', parents=[quiet])
    p.add_argument('file'); p.set_defaults(run=products)
    p = commands.add_parser('inbox', help='import every CSV or Excel file in a folder', parents=[quiet])
    p.add_argument('folder'); p.set_defaults(run=inbox)
    p = commands.add_parser('backup', help='save a copy of the workspace', parents=[quiet])
    p.add_argument('folder'); p.add_argument('--keep', type=int, default=14, help='days to keep older copies (default 14)'); p.set_defaults(run=backup)
    p = commands.add_parser('undo', help='take out the last file imported', parents=[quiet])
    p.set_defaults(run=undo_last)
    p = commands.add_parser('tidy', help='delete personal data past its date', parents=[quiet])
    p.set_defaults(run=tidy)
    args = parser.parse_args()
    args.run(args)


if __name__ == '__main__':
    main()

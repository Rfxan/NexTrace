"""Who may read and change the workspace."""
from fastapi import HTTPException, Request
from starlette.datastructures import MutableHeaders
from starlette.responses import JSONResponse

from .services import people

COOKIE = 'nextrace_session'
OPEN = {'/api/health', '/api/session'}
LOCAL = ('127.0.0.1', '::1', 'testclient')
LOCAL_NAMES = ('127.0.0.1', '::1', 'localhost', 'testserver')


def team_path(settings):
    return settings.database_path.with_suffix('.workspace.sqlite')


class SignInGate:
    """Once the team has accounts, no API answer is given without signing in."""
    def __init__(self, app, settings):
        self.app, self.path, self.required = app, team_path(settings), settings.require_sign_in

    async def __call__(self, scope, receive, send):
        path = scope.get('path') or ''
        closed = path.startswith('/api/') or path in ('/docs', '/redoc', '/openapi.json')
        closed = closed and not path.startswith('/api/connect/')  # these carry their own key
        if scope['type'] == 'http' and closed and path not in OPEN and scope['method'] != 'OPTIONS':
            request = Request(scope)
            person = people.who(self.path, request.cookies.get(COOKIE))
            if person is None and (self.required or people.has_people(self.path)):
                await JSONResponse({'detail': 'Sign in to continue'}, status_code=401)(scope, receive, send)
                return
            # Without accounts, only this computer's own address is trusted. A hostile website can point its name here.
            if person is None and request.url.hostname not in LOCAL_NAMES:
                await JSONResponse({'detail': 'Open NexTrace at http://127.0.0.1, or add people first so they can sign in'}, status_code=403)(scope, receive, send)
                return
            scope.setdefault('state', {})['person'] = person
        await self.app(scope, receive, send)


def check_origin(request: Request):
    """Refuse changes started by another website."""
    origin = request.headers.get('origin')
    own = f'{request.url.scheme}://{request.headers.get("host", "")}'
    if origin and origin != own and origin not in request.app.state.settings.cors_origins:
        raise HTTPException(403, 'This website may not change the workspace')
    if request.method != 'GET' and request.headers.get('x-nextrace-import') != '1':
        raise HTTPException(403, 'Changes must come from the NexTrace app')


def seller(request: Request):
    """Anyone signed in, or the person at this computer when no accounts exist."""
    check_origin(request)
    person = getattr(request.state, 'person', None)
    if person is None and (not request.client or request.client.host not in LOCAL):
        raise HTTPException(403, 'Set up sign-in before using NexTrace from another device')
    return person


def editor(request: Request):
    person = seller(request)
    if not request.app.state.settings.allow_changes:
        raise HTTPException(403, 'This workspace is read-only')
    return person


def manager(request: Request):
    person = editor(request)
    if person and person['role'] != 'manager':
        raise HTTPException(403, 'Only a manager can do this')
    return person


# The browser itself refuses to load from, send to, or be framed by any other address.
ONLY_HERE = ("default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; "
             "base-uri 'none'; form-action 'self'; frame-ancestors 'none'")


class BrowserRules:
    """Add the rules that keep customer data on this address and out of the browser's saved files."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope['type'] != 'http':
            return await self.app(scope, receive, send)
        path = scope['path']

        async def send_with_rules(message):
            if message['type'] == 'http.response.start':
                headers = MutableHeaders(scope=message)
                headers.setdefault('X-Content-Type-Options', 'nosniff')
                headers.setdefault('Referrer-Policy', 'same-origin')
                if path not in ('/docs', '/redoc', '/docs/oauth2-redirect'):  # the developers' API page loads its viewer from a public site
                    headers.setdefault('Content-Security-Policy', ONLY_HERE)
                if path.startswith('/api/'):
                    headers.setdefault('Cache-Control', 'no-store')
            await send(message)
        await self.app(scope, receive, send_with_rules)

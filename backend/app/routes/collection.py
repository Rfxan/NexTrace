"""Local operator-only collection with server-held, expiring review drafts."""
import os
import secrets
import threading
import time
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from nextrace import models as m
from nextrace.db import connect
from nextrace.live_import import import_company
from urllib.parse import urlsplit
from nextrace.web_collect import CollectionError, DEFAULT_CLAUDE_MODEL, collect
from .. import PROJECT_ROOT
from ..database import get_session

router = APIRouter(prefix='/collection', tags=['Public company collection'])
_slots = threading.BoundedSemaphore(1)
_lock = threading.Lock()
_drafts = {}


def local_operator(request: Request):
    if not request.client or request.client.host not in ('127.0.0.1', '::1', 'testclient'):
        raise HTTPException(403, 'Reading a website only works on the computer that runs NexTrace.')
    origin = request.headers.get('origin')
    if origin and origin not in request.app.state.settings.cors_origins:
        raise HTTPException(403, 'Origin is not allowed to collect or import data.')
    if request.method == 'POST' and request.headers.get('x-nextrace-import') != '1':
        raise HTTPException(403, 'Collection requests require the NexTrace operator header.')


def live_path():
    value = Path(os.getenv('NEXTRACE_LIVE_DATABASE_PATH', 'data/nextrace-live.sqlite'))
    return (value if value.is_absolute() else PROJECT_ROOT / value).resolve()


@router.get('/status', dependencies=[Depends(local_operator)])
def status(request: Request, session: Session = Depends(get_session)):
    synthetic = session.scalar(select(func.count()).select_from(m.Source).where(m.Source.kind == 'synthetic'))
    key_present = bool(os.getenv('ANTHROPIC_API_KEY', '').strip())
    model = os.getenv('ANTHROPIC_MODEL', '').strip() or DEFAULT_CLAUDE_MODEL
    return {
        'claude_configured': key_present,
        'claude_model': model if key_present else None,
        'live_workspace': request.app.state.settings.database_path == live_path() and not synthetic,
        'public_company_count': session.scalar(select(func.count()).select_from(m.Company).where(m.Company.verification_status != 'synthetic')),
        'providers': ['metadata', 'claude'],
    }


class PreviewInput(BaseModel):
    model_config = ConfigDict(extra='forbid')
    url: str = Field(min_length=10, max_length=1500)
    provider: Literal['metadata', 'claude'] = 'metadata'


def _find_existing_match(session: Session, draft: dict) -> dict | None:
    name_fact = next((f['value'] for f in draft.get('facts', []) if f.get('field') == 'name'), None)
    host = (urlsplit(draft.get('url', '')).hostname or '').lower().removeprefix('www.')
    if name_fact:
        norm_name = name_fact.strip().casefold()
        hit = session.scalar(select(m.Company).where(func.lower(m.Company.legal_name) == norm_name).limit(1))
        if hit:
            return {'company_id': str(hit.id), 'name': hit.legal_name, 'match_reason': 'Same company name'}
    if host:
        rec = session.scalar(
            select(m.RecordLink.company_id)
            .join(m.CompanyRecord, m.CompanyRecord.id == m.RecordLink.record_id)
            .where(func.lower(m.CompanyRecord.domain) == host)
            .limit(1)
        )
        if rec:
            comp = session.get(m.Company, rec)
            if comp:
                return {'company_id': str(comp.id), 'name': comp.legal_name, 'match_reason': f'Same website domain ({host})'}
    return None


@router.post('/preview', dependencies=[Depends(local_operator)])
def preview(body: PreviewInput, session: Session = Depends(get_session)):
    if not _slots.acquire(blocking=False):
        raise HTTPException(429, 'A collection is already running. Try again when it finishes.')
    try:
        draft = collect(body.url, body.provider)
        existing_match = _find_existing_match(session, draft)
        token = secrets.token_urlsafe(32)
        with _lock:
            expired = [key for key, value in _drafts.items() if value[0] < time.monotonic()]
            for key in expired:
                del _drafts[key]
            if len(_drafts) >= 20:
                del _drafts[next(iter(_drafts))]
            _drafts[token] = (time.monotonic() + 900, draft)
        return {'token': token, 'existing_match': existing_match, **draft}
    except CollectionError as exc:
        raise HTTPException(422, str(exc)) from None
    finally:
        _slots.release()


class CommitInput(BaseModel):
    model_config = ConfigDict(extra='forbid')
    token: str = Field(min_length=30, max_length=100)


@router.post('/import', dependencies=[Depends(local_operator)])
def commit(body: CommitInput, request: Request):
    if request.app.state.settings.database_path != live_path():
        raise HTTPException(409, 'Select the separate live database before importing. See docs/LIVE_DATA.md.')
    with _lock:
        entry = _drafts.get(body.token)
        if not entry or entry[0] < time.monotonic():
            raise HTTPException(404, 'Review draft expired. Collect the website again.')
        engine = connect(live_path())
        try:
            result = import_company(engine, entry[1])
            del _drafts[body.token]
            return result
        except ValueError as exc:
            raise HTTPException(409, str(exc)) from None
        finally:
            engine.dispose()

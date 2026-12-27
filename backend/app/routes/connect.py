"""The door other systems use to send orders, new products, website visits and public records as they happen."""
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field
from starlette.concurrency import run_in_threadpool

from ..access import check_origin, manager, team_path
from ..services import connections
from ..services.workspace_changes import Busy, Changes
from .workspace import reference_time

router = APIRouter(tags=['Connected systems'])
MOST_BYTES = 5_000_000


def store(request: Request):
    return team_path(request.app.state.settings)


@router.post('/connect/{kind}')
async def receive(kind: Literal['orders', 'visits', 'records', 'products'], request: Request):
    """Add records with a system's own key. Sending the same record again changes nothing."""
    word, _, key = request.headers.get('authorization', '').partition(' ')
    name = await run_in_threadpool(connections.owner, store(request), key.strip()) if word.lower() == 'bearer' else None
    if name is None:
        raise HTTPException(401, 'This key is not known. Make one under Data, Add records, Connect a system', headers={'WWW-Authenticate': 'Bearer'})
    if not request.app.state.settings.allow_changes:
        raise HTTPException(403, 'This workspace is read-only')
    body = bytearray()
    async for part in request.stream():  # counted as it arrives, so an endless message is cut off
        body += part
        if len(body) > MOST_BYTES:
            raise HTTPException(413, 'Send at most 5 MB at a time')
    try:
        text = body.decode('utf-8-sig')
        sent = text if 'csv' in request.headers.get('content-type', '') else connections.rows_in(text)
        result = await run_in_threadpool(Changes(request.app.state.settings.database_path, reference_time(request)).receive, name, kind, sent)
    except Busy:
        raise HTTPException(503, 'Another change is still running. Send this again shortly', headers={'Retry-After': '10'}) from None
    except UnicodeDecodeError:
        raise HTTPException(422, 'The message must be UTF-8 text') from None
    except ValueError as problem:
        await run_in_threadpool(connections.heard, store(request), name, kind, 0, 1)
        raise HTTPException(422, str(problem)) from None
    await run_in_threadpool(connections.heard, store(request), name, kind, result['added'], result['refused_count'])
    return result


class SystemName(BaseModel):
    model_config = ConfigDict(extra='forbid')
    name: str = Field(min_length=2, max_length=60)


@router.get('/workspace/connections')
def listed(request: Request):
    check_origin(request)
    return {'items': connections.everyone(store(request))}


@router.post('/workspace/connections', dependencies=[Depends(manager)])
def add(body: SystemName, request: Request):
    try:
        return {'name': body.name.strip(), 'key': connections.add(store(request), body.name)}
    except ValueError as problem:
        raise HTTPException(422, str(problem)) from None


@router.post('/workspace/connections/remove', dependencies=[Depends(manager)])
def remove(body: SystemName, request: Request):
    if not connections.remove(store(request), body.name.strip()):
        raise HTTPException(404, 'No system has that name')
    return {'removed': body.name.strip()}

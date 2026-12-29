"""Sales workspace: short answers for the people who sell."""
import json
from datetime import date, datetime, timezone
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from nextrace import models as m
from nextrace.excel import ExcelError, read_workbook
from nextrace.freshness import india_day
from .. import PROJECT_ROOT
from ..database import get_session
from ..schemas.product_ranking import CustomerBrief
from ..schemas.recommendation_change import ProductStanding, RecentChanges, Version
from ..services import pipeline_store, recommendation_changes, record_review
from ..services.workspace_service import Workspace
from ..access import editor, manager, seller
from ..services.workspace_changes import Busy, Changes, sample_file, sample_orders

router = APIRouter(prefix='/workspace', tags=['Sales workspace'])
CompanyID = Annotated[int, Path(ge=1, le=9_223_372_036_854_775_807)]
Text = Annotated[str, Query(max_length=200)]


def reference_time(request: Request):
    configured = request.app.state.settings.reference_time
    reference = datetime.fromisoformat(configured) if configured else datetime.now(timezone.utc)
    return reference.astimezone(timezone.utc).replace(microsecond=0)


def workspace(request: Request, session: Annotated[Session, Depends(get_session)]):
    return Workspace(session, reference_time(request))


def changes(request: Request):
    return Changes(request.app.state.settings.database_path, reference_time(request))


def attempt(action, *args):
    """Run a change and turn an expected problem into a message the person can act on."""
    try:
        return action(*args)
    except Busy:
        raise HTTPException(409, 'Another change is still running. Try again in a moment') from None
    except ValueError as problem:
        raise HTTPException(422, str(problem)) from None


def store_path(request: Request):
    return request.app.state.settings.database_path.with_suffix('.workspace.sqlite')


Data = Annotated[Workspace, Depends(workspace)]
Change = Annotated[Changes, Depends(changes)]
ReadSession = Annotated[Session, Depends(get_session)]
RecordID = CompanyID


class LeadUpdate(BaseModel):
    model_config = ConfigDict(extra='forbid')
    stage: Literal['new', 'contacted', 'qualified', 'quoted', 'won', 'lost']
    owner: str = Field(default='', max_length=80)
    note: str = Field(default='', max_length=1000)
    follow_up: date | None = None


@router.get('/info')
def info(data: Data, request: Request):
    return {**data.info(), 'practice': request.app.state.settings.practice_of is not None, 'supplier_id': str(data.seller_id) if data.seller_id is not None else None}


@router.get('/version', response_model=Version)
def version(session: ReadSession):
    """Asked every few seconds by open pages, so it reads one row and nothing else."""
    return recommendation_changes.version(session)


@router.get('/changes', response_model=RecentChanges)
def recent_changes(data: Data, company_id: Annotated[int | None, Query(ge=1)] = None, limit: Annotated[int, Query(ge=1, le=50)] = 10):
    return recommendation_changes.recent(data, company_id, limit)


@router.post('/practice/restart', dependencies=[Depends(manager)])
def restart_practice(change: Change, request: Request):
    return attempt(change.start_again, request.app.state.settings.practice_of)


@router.get('/today')
def today(data: Data, request: Request):
    path = store_path(request)
    return data.today(pipeline_store.read_all(path), pipeline_store.customer_calls(path))


@router.get('/search')
def search(data: Data, q: Annotated[str, Query(min_length=1, max_length=200)]):
    return data.search(q)


@router.get('/customers')
def customers(data: Data, request: Request, q: Text = '', status: Text = ''):
    result = data.customers(q.strip(), status)
    calls = pipeline_store.customer_calls(store_path(request))
    for row in result['items']:
        row['follow_up'] = calls.get(row['id'])
    return result


class CustomerCall(BaseModel):
    follow_up: date | None


@router.put('/customers/{company_id}/follow-up', dependencies=[Depends(editor)])
def schedule_call(company_id: CompanyID, body: CustomerCall, request: Request, data: Data):
    if company_id not in data.companies() or not data.orders(company_id).get(company_id):
        raise HTTPException(404, 'Customer not found in this workspace.')
    if body.follow_up and body.follow_up < india_day(data.as_of):
        raise HTTPException(422, 'Choose today or a later date.')
    pipeline_store.set_customer_call(store_path(request), company_id, body.follow_up)
    return body


@router.get('/evaluation/what-to-sell')
def what_to_sell_evaluation():
    report_path = PROJECT_ROOT / 'data' / 'evaluation' / 'what_to_sell_eval.json'
    if report_path.is_file():
        try:
            return json.loads(report_path.read_text(encoding='utf-8'))
        except (OSError, ValueError):
            pass
    return {
        'status': 'insufficient_data',
        'reason': 'No generated evaluation report found yet. Run backend/scripts/evaluate_what_to_sell.py to create one read-only.',
        'policy_version': 'what_to_sell_eval_v2',
        'run_timestamp': None,
        'dataset_type': 'unknown',
        'is_synthetic': False,
        'strategies': [],
        'worked_examples': {'hits': [], 'misses': []},
        'reconstruction_gaps': [],
        'caveats': ['Evaluation results are only shown once generated from a real chronological cutoff.'],
    }


@router.get('/customers/{company_id}', response_model=CustomerBrief)
def brief(data: Data, company_id: CompanyID, sell_sort: Literal['score', 'intent', 'spend'] = 'score'):
    result = data.brief(company_id, sell_sort=sell_sort)
    if result is None:
        raise HTTPException(404, 'Company not found')
    return result


class Answer(BaseModel):
    model_config = ConfigDict(extra='forbid')
    attribute: Literal['industry', 'company_size']
    value: str = Field(min_length=1, max_length=80)


@router.get('/customers/{company_id}/products/{product_id}', response_model=ProductStanding)
def product_standing(data: Data, company_id: CompanyID, product_id: CompanyID):
    found = recommendation_changes.standing(data, company_id, product_id)
    if found is None:
        raise HTTPException(404, 'Customer or product not found')
    return found


@router.post('/customers/{company_id}/answers', dependencies=[Depends(editor)])
def answer(company_id: CompanyID, body: Answer, change: Change):
    return attempt(change.record_answer, company_id, body.attribute, body.value)


@router.get('/visits')
def visits(data: Data, pin: Annotated[str, Query(pattern=r'^([1-9]\d{1,5})?$')] = '', city: Text = '',
           district: Text = '', industry: Text = '', category: Text = '', stage: Text = ''):
    return data.segments(pin=pin, city=city, district=district, industry=industry, category=category, stage=stage)


@router.get('/leads')
def leads(data: Data, request: Request, include_purchases: bool = True):
    return data.leads(pipeline_store.read_all(store_path(request)), include_purchases)


@router.get('/industry-orders')
def industry_orders(data: Data, company_id: Annotated[int, Query(ge=1)], supplier_id: Annotated[int, Query(ge=1)],
                    industry: Annotated[str, Query(min_length=1, max_length=256)], as_of: datetime,
                    offset: Annotated[int, Query(ge=0)] = 0, limit: Annotated[int, Query(ge=1, le=50)] = 10):
    if as_of.tzinfo is None or as_of > data.now:
        raise HTTPException(422, 'Use the evaluation time from Lead Discovery.')
    # A different cutoff may change the sample supplier. Never grant access to a different seller.
    report = Workspace(data.s, as_of.astimezone(timezone.utc))
    if supplier_id != data.seller_id or supplier_id != report.seller_id:
        raise HTTPException(404, 'Supplier unavailable in this workspace.')
    page = report.industry_orders(industry, company_id, offset, limit)
    if page is None:
        raise HTTPException(404, 'No matching customer in this industry. Refresh Lead Discovery.')
    return page


@router.put('/leads/{company_id}', dependencies=[Depends(seller)])
def update_lead(company_id: CompanyID, body: LeadUpdate, request: Request, session: Annotated[Session, Depends(get_session)]):
    if session.get(m.Company, company_id) is None:
        raise HTTPException(404, 'Company not found')
    return pipeline_store.save(store_path(request), company_id, body.model_dump(mode='json'))


@router.get('/data')
def data_sources(data: Data):
    return data.data()


@router.get('/ask')
def ask(data: Data, q: Annotated[str, Query(min_length=1, max_length=200)]):
    return data.ask(q)


@router.get('/review')
def review(data: Data):
    return {**data.review(), 'confirmed': data.rows("SELECT count(*) n FROM identity_matches WHERE status='accepted'")[0]['n']}


class Lookup(BaseModel):
    q: str = Field(default='', max_length=200)
    joined: bool = False
    offset: int = Field(default=0, ge=0, le=10000000)


class Example(BaseModel):
    model_config = ConfigDict(extra='forbid', str_max_length=160)
    name: str = ''
    phone: str = ''
    email: str = ''
    domain: str = ''
    gstin: str = ''
    address: str = ''
    pin: str = ''


class JoinedLookup(BaseModel):
    model_config = ConfigDict(extra='forbid')
    q: str = Field(default='', max_length=200)
    count_filter: Literal['all', '2', '3plus', 'review'] = 'all'
    offset: int = Field(default=0, ge=0, le=10000000)


@router.post('/identity/search', dependencies=[Depends(seller)])
def lookup_records(data: Data, body: Lookup):
    return record_review.search(data, body.q, body.joined, body.offset)


@router.post('/identity/joined-groups', dependencies=[Depends(seller)])
def lookup_joined_groups(data: Data, body: JoinedLookup):
    return record_review.joined_groups(data, body.q, body.count_filter, body.offset)


@router.post('/identity/try', dependencies=[Depends(seller)])
def try_matching(body: tuple[Example, Example]):
    return record_review.demo(body)


@router.get('/identity/compare')
def compare_records(data: Data, left: int, right: int):
    return attempt(record_review.compare, data, left, right)


@router.get('/identity/history')
def decision_history(
    data: Data, offset: int = Query(default=0, ge=0, le=10000000),
    action: Literal['accepted', 'rejected', 'split', 'join', 'move', 'separate', 'canonical_company'] | None = None,
    q: str = Query(default='', max_length=200),
    origin: Literal['manual', 'automatic'] | None = None,
    date_from: date | None = None, date_to: date | None = None,
):
    if date_from and date_to and date_from > date_to:
        raise HTTPException(422, 'Choose an end date on or after the start date.')
    return record_review.history(data, offset, action, q=q, origin=origin,
                                 date_from=date_from and date_from.isoformat(), date_to=date_to and date_to.isoformat())


class Decision(BaseModel):
    peer: int | None = Field(default=None, ge=1)
    token: str | None = Field(default=None, max_length=64)
    model_config = ConfigDict(extra='forbid')
    action: Literal['join', 'separate', 'move', 'split']
    company_id: int | None = Field(default=None, ge=1)
    reason: str = Field(min_length=3, max_length=300)


class Apart(BaseModel):
    model_config = ConfigDict(extra='forbid')
    record_id: int = Field(ge=1)
    company_id: int = Field(ge=1)


class ManyApart(BaseModel):
    model_config = ConfigDict(extra='forbid')
    items: list[Apart] = Field(min_length=1, max_length=100)


@router.post('/review/separate', dependencies=[Depends(editor)])
def keep_many_separate(body: ManyApart, change: Change):
    return attempt(change.keep_apart, list(dict.fromkeys((i.record_id, i.company_id) for i in body.items)), 'Confirmed as different companies')


@router.post('/review/{record_id}', dependencies=[Depends(editor)])
def decide(record_id: RecordID, body: Decision, change: Change):
    if body.action != 'split' and body.company_id is None:
        raise HTTPException(422, 'Choose a company')
    return attempt(change.decide, record_id, body.action, body.company_id, body.reason, body.peer, body.token)


class OrderFile(BaseModel):
    model_config = ConfigDict(extra='forbid')
    text: str = Field(min_length=1, max_length=100_000_000)  # about 700,000 order lines


@router.get('/orders/sample', response_class=PlainTextResponse)
def orders_sample(session: ReadSession, request: Request, simple: bool = False):
    return PlainTextResponse(sample_orders(session, reference_time(request), simple=simple), media_type='text/csv',
                             headers={'Content-Disposition': 'attachment; filename="sample-orders.csv"'})


@router.post('/orders/check', dependencies=[Depends(editor)])
def orders_check(body: OrderFile, change: Change, session: ReadSession):
    return attempt(change.check_orders, session, body.text)


@router.post('/orders/import', dependencies=[Depends(manager)])
def orders_import(body: OrderFile, change: Change):
    return attempt(change.import_orders, body.text)


@router.post('/files/excel', dependencies=[Depends(editor)])
async def read_excel(request: Request):
    """The first sheet of an Excel workbook as CSV text, for the page to check like any other file. Nothing is stored."""
    raw = bytearray()
    async for part in request.stream():
        raw += part
        if len(raw) > 100_000_000:
            raise HTTPException(413, 'This workbook is too large. Save the sheet as CSV and choose that file')
    try:
        text, sheet, others = await run_in_threadpool(read_workbook, bytes(raw))
    except ExcelError as problem:
        raise HTTPException(422, str(problem)) from problem
    return {'text': text, 'sheet': sheet, 'other_sheets': others}


@router.get('/last-import')
def last_import(change: Change):
    """The last file added, while it can still be undone."""
    return {'import': change.last_import()}


@router.post('/last-import/undo', dependencies=[Depends(manager)])
def undo_import(change: Change):
    return attempt(change.undo_import)


FileKind = Literal['visits', 'records', 'products']


@router.get('/files/{kind}/sample', response_class=PlainTextResponse)
def file_sample(kind: FileKind, session: ReadSession, request: Request, simple: bool = False):
    return PlainTextResponse(sample_file(session, reference_time(request), kind, simple=simple), media_type='text/csv',
                             headers={'Content-Disposition': f'attachment; filename="sample-{kind}.csv"'})


@router.post('/files/{kind}/check', dependencies=[Depends(editor)])
def file_check(kind: FileKind, body: OrderFile, change: Change, session: ReadSession):
    return attempt(change.check_file, session, kind, body.text)


@router.post('/files/{kind}/import', dependencies=[Depends(manager)])
def file_import(kind: FileKind, body: OrderFile, change: Change):
    return attempt(change.import_file, kind, body.text)


@router.get('/products')
def products(data: Data):
    return {'items': data.products()}


class Enquiry(BaseModel):
    model_config = ConfigDict(extra='forbid')
    customer_name: str = Field(min_length=2, max_length=200)
    gstin: str = Field(default='', max_length=20)
    email: str = Field(default='', max_length=200)
    phone: str = Field(default='', max_length=30)
    address: str = Field(default='', max_length=300)
    pin_code: str = Field(default='', max_length=10)
    product_id: int | None = Field(default=None, ge=1)


@router.post('/enquiries', dependencies=[Depends(editor)])
def enquiry(body: Enquiry, change: Change):
    return attempt(change.add_enquiry, body.model_dump(exclude={'product_id'}), body.product_id)


class SourceStatus(BaseModel):
    model_config = ConfigDict(extra='forbid')
    status: Literal['available', 'unreachable', 'retired']


@router.put('/sources/{source_id}', dependencies=[Depends(manager)])
def source_status(source_id: CompanyID, body: SourceStatus, change: Change):
    return attempt(change.set_source, source_id, body.status)


class PersonQuery(BaseModel):
    """Sent in the body, so a person's details never appear in a web address or server log."""
    model_config = ConfigDict(extra='forbid')
    query: str = Field(min_length=3, max_length=200)


class PersonDeletion(PersonQuery):
    whole_customer: bool = False


@router.post('/people/find', dependencies=[Depends(manager)])
def find_person(body: PersonQuery, change: Change, session: ReadSession):
    return attempt(change.find_person, session, body.query)


@router.post('/people/delete', dependencies=[Depends(manager)])
def delete_person(body: PersonDeletion, change: Change):
    return attempt(change.remove_people, body.query, body.whole_customer)


@router.post('/people/expired', dependencies=[Depends(manager)])
def delete_expired(change: Change):
    return attempt(change.remove_people)


@router.get('/accuracy')
def accuracy():
    """Measured matching results, exactly as last recorded: made-up records, and real company names."""
    file = PROJECT_ROOT / 'benchmark' / 'results.json'
    real = file.with_name('real_names.json')
    if not file.exists():
        raise HTTPException(404, 'No accuracy results recorded')
    return {**json.loads(file.read_text(encoding='utf-8')), 'real_names': json.loads(real.read_text(encoding='utf-8')) if real.exists() else None}

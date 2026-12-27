"""Sign in and out."""
from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field

from ..access import COOKIE, check_origin, team_path
from ..services import people

router = APIRouter(prefix='/session', tags=['Sign in'])


class Credentials(BaseModel):
    model_config = ConfigDict(extra='forbid')
    name: str = Field(min_length=1, max_length=80)
    password: str = Field(min_length=1, max_length=200)


def state(request, person):
    settings = request.app.state.settings
    needed = settings.require_sign_in or people.has_people(team_path(settings))
    return {'sign_in_required': needed, 'person': person, 'can_change': settings.allow_changes and (bool(person) or not needed),
            'can_manage': settings.allow_changes and (person['role'] == 'manager' if person else not needed)}


@router.get('')
def current(request: Request):
    return state(request, people.who(team_path(request.app.state.settings), request.cookies.get(COOKIE)))


@router.post('')
def sign_in(body: Credentials, request: Request, response: Response):
    check_origin(request)
    path = team_path(request.app.state.settings)
    try:
        token = people.sign_in(path, body.name, body.password, request.client.host if request.client else '')
    except people.TooManyTries:
        raise HTTPException(429, 'Too many tries. Wait a minute and try again') from None
    if token is None:
        raise HTTPException(401, 'Wrong name or password')
    response.set_cookie(COOKIE, token, max_age=people.KEEP_SIGNED_IN, httponly=True, samesite='strict', secure=request.url.scheme == 'https', path='/')
    return state(request, people.who(path, token))


@router.delete('')
def sign_out(request: Request, response: Response):
    check_origin(request)
    people.sign_out(team_path(request.app.state.settings), request.cookies.get(COOKIE))
    response.delete_cookie(COOKIE, path='/')
    return state(request, None)

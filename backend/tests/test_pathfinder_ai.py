"""Tests for optional, grounded Claude assistant routes on Pathfinder (offline via mocked httpx.post)."""
import json
from types import SimpleNamespace

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import select

from app.config import Settings
from app.main import create_app
from app.services import pathfinder_ai
from nextrace import models as m
from test_workspace import path, sample  # reuse disposable sample copy fixture


def _fake_claude_response(payload: dict):
    return SimpleNamespace(
        status_code=200,
        json=lambda: {'content': [{'type': 'text', 'text': json.dumps(payload)}]},
    )


@pytest.fixture
def pf_client(path, monkeypatch):
    monkeypatch.delenv('ANTHROPIC_API_KEY', raising=False)
    app = create_app(Settings(database_path=path, cors_origins=()))
    with TestClient(app) as client:
        yield client


def test_ai_status_and_503_when_unconfigured(pf_client):
    status = pf_client.get('/api/pathfinder/ai/status')
    assert status.status_code == 200
    assert status.json() == {'configured': False, 'model': None, 'provider': 'disabled'}

    res = pf_client.post('/api/pathfinder/ai/parse-intent', json={'query': 'robotics buyers in Bengaluru'})
    assert res.status_code == 503


def test_parse_intent_validates_strictly_against_metadata(pf_client, monkeypatch):
    monkeypatch.setenv('ANTHROPIC_API_KEY', 'sk-ant-test-only')
    meta = pf_client.get('/api/pathfinder/metadata').json()
    supplier = next(b for b in meta['businesses'] if b['id'] and b['products'])
    prod = supplier['products'][0]
    cap = meta['capabilities'][0]
    ind = meta['industries'][0]
    reg = meta['regions'][0]
    city = next(c for c in meta['cities'] if c.get('state_id'))

    def fake_post(url, headers, json, timeout, trust_env):
        assert headers['x-api-key'] == 'sk-ant-test-only'
        return _fake_claude_response({
            'supplier_id': supplier['id'],
            'objective': 'Find robotics buyers needing integration',
            'categories': [prod['category'], 'Fake Imaginary Category'],
            'product_ids': [prod['id'], '999999'],
            'required_capabilities': [cap, 'Telepathy'],
            'strict_required': True,
            'target_industries': [ind, 'Unicorn Mining'],
            'target_regions': [reg, 'Atlantis'],
            'result_state_id': city['state_id'],
            'result_city_id': city['id'],
            'min_score': 25,
            'limit': 10,
            'unmatched': ['quantum Flux'],
            'explanation': 'Matched supplier, product, capability, and city.',
        })

    monkeypatch.setattr(pathfinder_ai.httpx, 'post', fake_post)

    res = pf_client.post('/api/pathfinder/ai/parse-intent', json={
        'query': 'Find robotics buyers needing integration',
        'supplier_id': supplier['id'],
    })
    assert res.status_code == 200
    body = res.json()
    applied = body['applied']
    assert applied['supplier_id'] == supplier['id']
    assert applied['categories'] == [prod['category']]
    assert applied['product_ids'] == [prod['id']]
    assert applied['required_capabilities'] == [cap]
    assert applied['target_industries'] == [ind]
    assert applied['target_regions'] == [reg]
    assert applied['result_state_id'] == city['state_id']
    assert applied['result_city_id'] == city['id']
    assert applied['limit'] == 10
    assert applied['min_score'] == 25.0
    assert 'Fake Imaginary Category' in body['unmatched']
    assert 'Telepathy' in body['unmatched']
    assert 'Unicorn Mining' in body['unmatched']
    assert 'Atlantis' in body['unmatched']
    assert 'quantum Flux' in body['unmatched']


def test_parse_intent_rejects_unreadable_output(pf_client, monkeypatch):
    monkeypatch.setenv('ANTHROPIC_API_KEY', 'sk-ant-test-only')
    monkeypatch.setattr(
        pathfinder_ai.httpx,
        'post',
        lambda *a, **kw: SimpleNamespace(status_code=200, json=lambda: {'content': [{'type': 'text', 'text': 'not json at all'}]}),
    )
    res = pf_client.post('/api/pathfinder/ai/parse-intent', json={'query': 'automation leads in Pune'})
    assert res.status_code == 502


def test_summarize_and_draft_outreach_use_authoritative_stored_data_without_pii(pf_client, monkeypatch):
    monkeypatch.setenv('ANTHROPIC_API_KEY', 'sk-ant-test-only')
    history = pf_client.get('/api/pathfinder/evaluations').json()
    assert history['items']
    eid = history['items'][0]['id']
    ev = pf_client.get(f'/api/pathfinder/evaluations/{eid}').json()
    assert ev['candidates']
    cid = int(ev['candidates'][0]['company_id'])

    captured_systems = []

    def fake_post(url, headers, json, timeout, trust_env):
        system_txt = json['system']
        captured_systems.append(system_txt)
        lowered = system_txt.lower()
        for forbidden in ('"gstin"', '"phone"', '"email"', '"raw_phone"', '"raw_email"'):
            assert forbidden not in lowered
        if 'summarize' in json['messages'][0]['content'].lower():
            return _fake_claude_response({
                'headline': 'Strong automation matches found.',
                'takeaways': ['Top match shows strong product fit.'],
                'top_comparison': '#1 outranks #2 on product fit.',
                'exclusions_summary': 'Several accounts lacked demand evidence.',
                'confidence_caveats': ['Verify current project status before quoting.'],
            })
        return _fake_claude_response({
            'reason_to_call': 'Recent relevant demand signal.',
            'discovery_questions': ['Are you sourcing this quarter?'],
            'email_subject': 'Quick question on your automation requirements',
            'email_body': 'Hello, reaching out regarding relevant components.',
            'whatsapp_draft': 'Hi, quick question on your upcoming requirement.',
        })

    monkeypatch.setattr(pathfinder_ai.httpx, 'post', fake_post)

    s_res = pf_client.post('/api/pathfinder/ai/summarize', json={'origin': 'stored', 'id': eid})
    assert s_res.status_code == 200
    s_body = s_res.json()
    assert s_body['headline'] == 'Strong automation matches found.'
    assert 'deterministic' in s_body['grounding_note']

    d_res = pf_client.post('/api/pathfinder/ai/draft-outreach', json={'origin': 'stored', 'id': eid, 'company_id': cid})
    assert d_res.status_code == 200
    d_body = d_res.json()
    assert d_body['reason_to_call'] == 'Recent relevant demand signal.'
    assert 'nothing sent' in d_body['grounding_note']
    assert len(captured_systems) == 2

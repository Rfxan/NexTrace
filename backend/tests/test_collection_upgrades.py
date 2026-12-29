"""Regression tests for Read a website reliability fixes (gzip, www redirects, multi-page, Claude fallback)."""
import gzip
import json
import zlib
from types import SimpleNamespace

from fastapi.testclient import TestClient
import pytest

from app.config import Settings
from app.main import create_app
from nextrace import web_collect as web
from test_workspace import path, sample


def test_decompress_gzip_deflate_and_rejects_oversized():
    payload = b'Hello industrial robotics world! ' * 20
    assert web._decompress_bounded(gzip.compress(payload), 'gzip') == payload
    assert web._decompress_bounded(zlib.compress(payload), 'deflate') == payload
    assert web._decompress_bounded(payload, 'identity') == payload

    huge = gzip.compress(b'A' * (web.MAX_BYTES + 1024))
    with pytest.raises(web.CollectionError, match='size limit'):
        web._decompress_bounded(huge, 'gzip')

    with pytest.raises(web.CollectionError, match='unsupported'):
        web._decompress_bounded(payload, 'br')


def test_same_site_and_link_discovery():
    assert web._same_site('acme.com', 'www.acme.com')
    assert web._same_site('WWW.ACME.COM', 'acme.com')
    assert not web._same_site('acme.com', 'evil-acme.com')
    assert not web._same_site('acme.com', 'other.org')

    links = [
        '/contact',
        '/about-us',
        '/products',
        '/services',
        '/brochure.pdf',
        '/products?ref=1',
        'https://external.example/about',
        'mailto:sales@acme.com',
        '/',
    ]
    found = web._extract_links(links, 'https://www.acme.com/')
    assert len(found) == web.MAX_EXTRA_PAGES
    assert found[0] == 'https://www.acme.com/about-us'
    assert found[1] == 'https://www.acme.com/products'


def test_status_reports_claude_configured_with_key_only(path, monkeypatch):
    monkeypatch.setenv('ANTHROPIC_API_KEY', 'sk-ant-test-only')
    monkeypatch.delenv('ANTHROPIC_MODEL', raising=False)
    with TestClient(create_app(Settings(database_path=path, cors_origins=()))) as client:
        res = client.get('/api/collection/status')
        assert res.status_code == 200
        body = res.json()
        assert body['claude_configured'] is True
        assert body['claude_model'] == web.DEFAULT_CLAUDE_MODEL


def test_claude_extract_uses_2023_version_and_retries_on_400(monkeypatch):
    monkeypatch.setenv('ANTHROPIC_API_KEY', 'sk-ant-test-only')
    monkeypatch.delenv('ANTHROPIC_MODEL', raising=False)
    calls = []

    def fake_post(url, headers, json, timeout, trust_env):
        calls.append((headers, json))
        assert headers['anthropic-version'] == '2023-06-01'
        if 'output_config' in json:
            return SimpleNamespace(status_code=400, json=lambda: {'error': 'unsupported'})
        return SimpleNamespace(
            status_code=200,
            json=lambda: {
                'stop_reason': 'end_turn',
                'content': [{
                    'type': 'text',
                    'text': '```json\n{"facts":[{"field":"name","value":"Acme Robotics","quote":"Acme Robotics builds industrial arms."}]}\n```',
                }],
            },
        )

    monkeypatch.setattr(web.httpx, 'post', fake_post)
    facts = web.claude_extract('Acme Robotics builds industrial arms.')
    assert len(calls) == 2
    assert 'output_config' in calls[0][1]
    assert 'output_config' not in calls[1][1]
    assert len(facts) == 1 and facts[0].value == 'Acme Robotics'

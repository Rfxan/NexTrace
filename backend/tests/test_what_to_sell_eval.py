"""Regression tests for read-only, leakage-safe What to sell evaluation."""
from __future__ import annotations

import hashlib
import shutil
import sqlite3
from pathlib import Path

import pytest

from sqlalchemy.orm import Session

from nextrace.analytics import POLICY_VERSION as SCORING_POLICY
from nextrace.analytics import WEIGHTS, rank_products, score_opportunity
from nextrace.db import connect
from nextrace.evaluation import evaluate_what_to_sell

ROOT = Path(__file__).resolve().parents[2]
SHOWCASE = ROOT / 'data' / 'nextrace_showcase.sqlite'


def _sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _seed_hand_fixture(db_path: Path):
    """Create a tiny deterministic synthetic DB with exact hand-verifiable metrics."""
    engine = connect(db_path)
    engine.dispose()
    db = sqlite3.connect(db_path)
    db.execute('PRAGMA foreign_keys = OFF')

    def entity(eid: int, kind: str):
        db.execute(
            "INSERT INTO entities (id, kind, created_at) VALUES (?,?,?)",
            (eid, kind, '2026-01-01T00:00:00+00:00'),
        )

    db.execute(
        "INSERT INTO sources (id, name, kind, reference, reliability, status, independence_group, collected_at, purpose) VALUES (1, 'Test ERP', 'synthetic', 'test:erp', 1.0, 'available', 'erp', '2026-01-01T00:00:00+00:00', 'test')"
    )
    db.execute(
        "INSERT INTO sources (id, name, kind, reference, reliability, status, independence_group, collected_at, purpose) VALUES (2, 'Test Web', 'synthetic', 'test:web', 1.0, 'available', 'web', '2026-01-01T00:00:00+00:00', 'test')"
    )

    # Supplier 10, Customer 20 (repeat + browsing), Customer 30 (no history, browsing only)
    for eid, name in [(10, 'Seller Co'), (20, 'Buyer Repeat Co'), (30, 'Prospect Web Co')]:
        entity(eid, 'companies')
        db.execute(
            "INSERT INTO companies (id, legal_name, normalized_name, industry, status, identity_confidence, verification_status, updated_at) VALUES (?,?,?,?,'active',1.0,'synthetic','2026-01-01T00:00:00+00:00')",
            (eid, name, name.lower(), 'Robotics'),
        )

    # Products 101 (A), 102 (B), 103 (C), 104 (D)
    for pid, sku, pname, cat in [(101, 'A', 'Prod A', 'Motors'), (102, 'B', 'Prod B', 'Sensors'), (103, 'C', 'Prod C', 'Drives'), (104, 'D', 'Prod D', 'Other')]:
        entity(pid, 'products')
        db.execute(
            "INSERT INTO products (id, sku, name, category, specifications, unit_price_paise, stock_status) VALUES (?,?,?,?, '{}', 100000, 'in_stock')",
            (pid, sku, pname, cat),
        )
        db.execute(
            "INSERT INTO company_offerings (company_id, product_id, evidence_id, last_verified) VALUES (10, ?, 1, '2026-01-01T00:00:00+00:00')",
            (pid,),
        )

    # Company records & trusted links decided BEFORE cutoff (2026-07-01)
    for rid, cid in [(200, 20), (300, 30)]:
        entity(rid, 'company_records')
        db.execute(
            "INSERT INTO company_records (id, source_id, external_key, raw_name, normalized_name, observed_at, imported_at) VALUES (?, 1, ?, ?, ?, '2026-01-01T00:00:00+00:00', '2026-01-01T00:00:00+00:00')",
            (rid, f'r-{rid}', f'C-{cid}', f'c-{cid}'),
        )
        db.execute(
            "INSERT INTO record_links (record_id, company_id, confidence, method, explanation, decided_at, confidence_status) VALUES (?, ?, 1.0, 'exact', 'exact', '2026-01-01T00:00:00+00:00', 'verified')",
            (rid, cid),
        )

    # Pre-cutoff orders for Customer 20: bought Prod A twice
    for oid, odate in [(501, '2026-06-20T00:00:00+00:00'), (502, '2026-06-25T00:00:00+00:00')]:
        entity(oid, 'orders')
        db.execute(
            "INSERT INTO orders (id, record_id, seller_company_id, source_id, external_key, order_number, order_date, observed_at, status, total_paise, currency) VALUES (?, 200, 10, 1, ?, ?, ?, ?, 'fulfilled', 100000, 'INR')",
            (oid, f'ext-{oid}', f'ORD-{oid}', odate, odate),
        )
        db.execute("INSERT INTO order_items (order_id, product_id, line_number, quantity, unit_price_paise, discount_paise, subtotal_paise) VALUES (?, 101, 1, 2, 50000, 0, 100000)", (oid,))

    # Pre-cutoff quote_request by Customer 30 for Prod B (no prior order!)
    entity(700, 'sessions')
    db.execute(
        "INSERT INTO sessions (id, company_id, source_id, external_key, started_at, ended_at, resolution_status, resolution_reason, confidence, purpose, retain_until) VALUES (700, 30, 2, 's-700', '2026-06-29T00:00:00+00:00', '2026-06-29T00:05:00+00:00', 'resolved', 'exact', 1.0, 'analytics', '2027-06-29T00:00:00+00:00')"
    )
    entity(701, 'activity_events')
    db.execute(
        "INSERT INTO activity_events (id, session_id, product_id, external_key, event_type, event_time, details) VALUES (701, 700, 102, 'e-701', 'quote_request', '2026-06-29T00:00:00+00:00', '{}')"
    )

    # Outcome window: (2026-07-01, 2026-09-29]
    # Customer 20 buys Prod A (repeat HIT) — duplicated line items should count ONCE
    entity(601, 'orders')
    db.execute(
        "INSERT INTO orders (id, record_id, seller_company_id, source_id, external_key, order_number, order_date, observed_at, status, total_paise, currency) VALUES (601, 200, 10, 1, 'ext-601', 'ORD-601', '2026-07-15T00:00:00+00:00', '2026-07-15T00:00:00+00:00', 'fulfilled', 200000, 'INR')"
    )
    db.execute("INSERT INTO order_items (order_id, product_id, line_number, quantity, unit_price_paise, discount_paise, subtotal_paise) VALUES (601, 101, 1, 1, 100000, 0, 100000)")
    db.execute("INSERT INTO order_items (order_id, product_id, line_number, quantity, unit_price_paise, discount_paise, subtotal_paise) VALUES (601, 101, 2, 1, 100000, 0, 100000)")
    # Customer 30 buys Prod B (first-time HIT for NexTrace, MISS for Bestsellers [A only] & Recent [empty])
    entity(602, 'orders')
    db.execute(
        "INSERT INTO orders (id, record_id, seller_company_id, source_id, external_key, order_number, order_date, observed_at, status, total_paise, currency) VALUES (602, 300, 10, 1, 'ext-602', 'ORD-602', '2026-08-01T00:00:00+00:00', '2026-08-01T00:00:00+00:00', 'fulfilled', 100000, 'INR')"
    )
    db.execute("INSERT INTO order_items (order_id, product_id, line_number, quantity, unit_price_paise, discount_paise, subtotal_paise) VALUES (602, 102, 1, 1, 100000, 0, 100000)")

    db.commit()
    db.close()


def test_hand_calculated_fixture_metrics_and_duplicates(tmp_path):
    db_path = tmp_path / 'fixture.sqlite'
    _seed_hand_fixture(db_path)
    before = _sha256(db_path)

    res = evaluate_what_to_sell(db_path, cutoff='2026-07-01T00:00:00+00:00', window_days=90, supplier_id=10, top_k=3)
    assert res['status'] == 'ok'
    assert res['is_synthetic'] is True
    assert res['counts']['eligible_customers'] == 2
    assert res['counts']['customers_with_outcomes'] == 2
    by_id = {s['id']: s for s in res['strategies']}

    # NexTrace predicts [A] for C20 (HIT repeat) and [B] for C30 (HIT first-time)
    nx = by_id['nextrace']
    assert nx['overall']['hit_rate_at_k']['numerator'] == 2
    assert nx['overall']['hit_rate_at_k']['denominator'] == 2
    assert nx['overall']['recall_at_k']['numerator'] == 2
    assert nx['overall']['recall_at_k']['denominator'] == 2  # NOT 3 despite duplicate order line!
    assert nx['overall']['coverage']['value'] == 1.0
    assert nx['repeat']['hit_rate_at_k']['numerator'] == 1
    assert nx['repeat']['hit_rate_at_k']['denominator'] == 1
    assert nx['first_time']['hit_rate_at_k']['numerator'] == 1
    assert nx['first_time']['hit_rate_at_k']['denominator'] == 1

    # Bestsellers predicts [A] for both: hits C20 (repeat), misses C30 (first-time)
    bs = by_id['bestsellers']
    assert bs['overall']['hit_rate_at_k']['numerator'] == 1
    assert bs['overall']['hit_rate_at_k']['denominator'] == 2
    assert bs['first_time']['hit_rate_at_k']['numerator'] == 0

    # Recent purchases predicts [A] for C20, EMPTY [] for C30 (no prior history)
    rc = by_id['recent']
    assert rc['overall']['customers_with_empty_predictions'] == 1
    assert rc['overall']['coverage']['numerator'] == 1
    assert rc['overall']['coverage']['denominator'] == 2
    assert rc['overall']['hit_rate_at_k']['numerator'] == 1
    assert rc['overall']['hit_rate_at_k']['denominator'] == 2

    # Source DB untouched
    assert _sha256(db_path) == before


def test_leakage_injection_does_not_change_cutoff_predictions(tmp_path):
    db_clean = tmp_path / 'clean.sqlite'
    _seed_hand_fixture(db_clean)
    db_injected = tmp_path / 'injected.sqlite'
    shutil.copy2(db_clean, db_injected)

    db = sqlite3.connect(db_injected)
    db.execute('PRAGMA foreign_keys = OFF')
    db.execute("INSERT INTO entities (id, kind, created_at) VALUES (888, 'activity_events', '2026-07-05T00:00:00+00:00')")
    db.execute(
        "INSERT INTO activity_events (id, session_id, product_id, external_key, event_type, event_time, details) VALUES (888, 700, 103, 'e-future', 'quote_request', '2026-07-05T00:00:00+00:00', '{}')"
    )
    db.execute("INSERT INTO entities (id, kind, created_at) VALUES (889, 'orders', '2026-07-10T00:00:00+00:00')")
    # Order dated BEFORE cutoff but observed AFTER cutoff must be excluded from history!
    db.execute(
        "INSERT INTO orders (id, record_id, seller_company_id, source_id, external_key, order_number, order_date, observed_at, status, total_paise, currency) VALUES (889, 300, 10, 1, 'ext-late', 'ORD-LATE', '2026-06-28T00:00:00+00:00', '2026-07-10T00:00:00+00:00', 'fulfilled', 500000, 'INR')"
    )
    db.execute("INSERT INTO order_items (order_id, product_id, line_number, quantity, unit_price_paise, discount_paise, subtotal_paise) VALUES (889, 103, 1, 5, 100000, 0, 500000)")
    # Post-cutoff record link merge must be excluded from pre-cutoff history
    db.execute(
        "INSERT INTO record_links (record_id, company_id, confidence, method, explanation, decided_at, confidence_status) VALUES (999, 30, 1.0, 'manual', 'post-cutoff', '2026-07-15T00:00:00+00:00', 'verified')"
    )
    db.commit()
    db.close()

    r_clean = evaluate_what_to_sell(db_clean, cutoff='2026-07-01T00:00:00+00:00', window_days=90, supplier_id=10, top_k=3)
    r_inj = evaluate_what_to_sell(db_injected, cutoff='2026-07-01T00:00:00+00:00', window_days=90, supplier_id=10, top_k=3)

    assert r_clean['strategies'] == r_inj['strategies']
    assert r_inj['exclusions']['post_cutoff_record_links'] == 1
    assert r_inj['exclusions']['late_observed_pre_cutoff_orders'] == 1


def test_shared_score_helper_matches_production_weights():
    comps = {'history': 1.0, 'browsing': 0.5, 'external': 0.0, 'peers': 0.0, 'project': 0.0}
    expected = round(100 * 0.8 * (WEIGHTS['history'] * 1.0 + WEIGHTS['browsing'] * 0.5), 2)
    score, eligible, category = score_opportunity(comps, 0.8, True)
    assert score == expected
    assert eligible is True
    assert category == 'low'


@pytest.mark.skipif(not SHOWCASE.is_file(), reason='Showcase DB not present locally')
def test_showcase_repeatability_and_source_db_unchanged():
    before = _sha256(SHOWCASE)
    r1 = evaluate_what_to_sell(SHOWCASE, window_days=90)
    r2 = evaluate_what_to_sell(SHOWCASE, window_days=90)
    after = _sha256(SHOWCASE)

    assert before == after
    assert r1['status'] == 'ok'
    assert r1['is_synthetic'] is True
    assert r1['strategies'] == r2['strategies']
    assert r1['worked_examples'] == r2['worked_examples']
    assert r1['exclusions']['stored_opportunities_table_read'] is False


def _add_other_supplier(db_path: Path):
    """A second supplier who sold Prod C in volume to the same customers before the cutoff."""
    db = sqlite3.connect(db_path)
    db.execute('PRAGMA foreign_keys = OFF')
    db.execute("INSERT INTO entities (id, kind, created_at) VALUES (11, 'companies', '2026-01-01T00:00:00+00:00')")
    db.execute("INSERT INTO companies (id, legal_name, normalized_name, industry, status, identity_confidence, verification_status, updated_at) VALUES (11,'Other Seller','other seller','Robotics','active',1.0,'synthetic','2026-01-01T00:00:00+00:00')")
    db.execute("INSERT INTO company_offerings (company_id, product_id, evidence_id, last_verified) VALUES (11, 103, 1, '2026-01-01T00:00:00+00:00')")
    for oid, record in ((951, 200), (952, 300)):
        db.execute("INSERT INTO entities (id, kind, created_at) VALUES (?, 'orders', '2026-06-01T00:00:00+00:00')", (oid,))
        db.execute("INSERT INTO orders (id, record_id, seller_company_id, source_id, external_key, order_number, order_date, observed_at, status, total_paise, currency) VALUES (?,?,11,1,?,?,'2026-06-28T00:00:00+00:00','2026-06-28T00:00:00+00:00','fulfilled',900000,'INR')", (oid, record, f'o-{oid}', f'O-{oid}'))
        db.execute("INSERT INTO order_items (order_id, product_id, line_number, quantity, unit_price_paise, discount_paise, subtotal_paise) VALUES (?,103,1,9,100000,0,900000)", (oid,))
    db.commit()
    db.close()


def test_another_suppliers_sales_never_enter_the_evaluation(tmp_path):
    alone, shared = tmp_path / 'alone.sqlite', tmp_path / 'shared.sqlite'
    _seed_hand_fixture(alone)
    shutil.copy2(alone, shared)
    _add_other_supplier(shared)
    a, b = (evaluate_what_to_sell(p, cutoff='2026-07-01T00:00:00+00:00', window_days=90, supplier_id=10, top_k=3) for p in (alone, shared))
    assert a['strategies'] == b['strategies'] and a['worked_examples'] == b['worked_examples']


def test_the_evaluation_predicts_what_the_live_ranking_shows(tmp_path):
    db_path = tmp_path / 'fixture.sqlite'
    _seed_hand_fixture(db_path)
    _add_other_supplier(db_path)
    cutoff = '2026-07-01T00:00:00+00:00'
    result = evaluate_what_to_sell(db_path, cutoff=cutoff, window_days=90, supplier_id=10, top_k=3)
    engine = connect(db_path)
    with Session(engine) as session:
        live = {i: [(x['product'].id, x['score']) for x in rank_products(session, i, cutoff, 10)['chosen'][:3]] for i in (20, 30)}
    engine.dispose()
    tested = {e['company_id']: [(p['id'], p['score']) for p in e['predicted']] for group in result['worked_examples'].values() for e in group}
    assert tested and all(rows == live[customer] for customer, rows in tested.items())
    assert result['scoring_policy'] == SCORING_POLICY


def test_other_list_lengths_come_from_full_runs(tmp_path):
    from nextrace.evaluation import with_hit_rates
    db_path = tmp_path / 'fixture.sqlite'
    _seed_hand_fixture(db_path)
    options = dict(db_path=db_path, cutoff='2026-07-01T00:00:00+00:00', window_days=90, supplier_id=10, top_k=3)
    result = with_hit_rates(evaluate_what_to_sell(**options), **options)
    for k, strategies in result['hit_rates'].items():
        run = evaluate_what_to_sell(**{**options, 'top_k': int(k)})
        assert strategies == {s['id']: {scope: s[scope]['hit_rate_at_k'] for scope in ('overall', 'repeat', 'first_time')} for s in run['strategies']}

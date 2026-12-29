"""Read-only, leakage-safe historical evaluation for NexTrace What to sell.

Runs the calculation behind What to sell itself (``score_products``), for the same
supplier, on an in-memory copy with everything after the cutoff taken out. Never reads
stored ``opportunities`` or ``opportunity_revisions`` rows and never writes to the
source SQLite database.
"""
from __future__ import annotations

import hashlib
import sqlite3
from collections import Counter, defaultdict
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path

from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from .analytics import POLICY_VERSION as SCORING_POLICY
from .analytics import WEIGHTS, ScoringInputs, best_first, score_products
from .freshness import DEFAULT_POLICY, FreshnessPolicy
from .models import Company


POLICY_VERSION = 'what_to_sell_eval_v2'  # v2: scored by the live calculation, so past sales are this supplier's own
COMPLETED_STATUSES = ('paid', 'fulfilled')
TRUSTED_LINK_STATUSES = ('verified', 'probable')


def _parse_iso(value: str) -> datetime:
    parsed = datetime.fromisoformat(value)
    if parsed.tzinfo is None:
        return parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def _fmt_utc(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).replace(microsecond=0).isoformat()


def _sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open('rb') as handle:
        for chunk in iter(lambda: handle.read(65536), b''):
            digest.update(chunk)
    return digest.hexdigest()


def _open_readonly(db_path: Path) -> sqlite3.Connection:
    conn = sqlite3.connect(f'file:{db_path.resolve().as_posix()}?mode=ro', uri=True)
    conn.row_factory = sqlite3.Row
    return conn


@contextmanager
def _as_it_was(conn: sqlite3.Connection, cutoff_iso: str):
    """The workspace in memory with everything learned after the cutoff taken out. The source is only read."""
    past = sqlite3.connect(':memory:', check_same_thread=False)
    conn.backup(past)
    past.execute('PRAGMA foreign_keys = OFF')
    for (name,) in past.execute("SELECT name FROM sqlite_master WHERE type='trigger'").fetchall():
        past.execute(f'DROP TRIGGER "{name}"')
    late = 'julianday(order_date)>julianday(:at) OR julianday(observed_at)>julianday(:at)'
    for statement in (f'DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE {late})', f'DELETE FROM orders WHERE {late}',
                      'DELETE FROM record_links WHERE julianday(decided_at)>julianday(:at)',
                      'DELETE FROM activity_events WHERE julianday(event_time)>julianday(:at)',
                      'DELETE FROM business_signals WHERE julianday(published_at)>julianday(:at) OR julianday(discovered_at)>julianday(:at)'):
        past.execute(statement, {'at': cutoff_iso})
    past.commit()
    engine = create_engine('sqlite://', creator=lambda: past, poolclass=StaticPool)
    try:
        with Session(engine) as session:
            yield session
    finally:
        engine.dispose()
        past.close()


def _ratio(num: int, den: int) -> float | None:
    return round(num / den, 4) if den > 0 else None


def _compute_metrics(per_customer: list[dict], k: int) -> dict:
    """Compute exact Hit Rate@k, Precision@k, Recall@k, and Coverage with numerators/denominators."""
    total_eligible = len(per_customer)
    with_outcomes = [c for c in per_customer if c['outcomes']]
    with_predictions = [c for c in per_customer if c['predicted']]
    no_purchase_count = total_eligible - len(with_outcomes)
    empty_pred_count = total_eligible - len(with_predictions)

    hit_customers = 0
    total_hits = 0
    total_pred_slots = 0
    total_outcome_products = 0
    hits_on_outcome_customers = 0

    for row in per_customer:
        pred_set = set(row['predicted'][:k])
        out_set = set(row['outcomes'])
        total_pred_slots += len(pred_set)
        if out_set:
            hits = len(pred_set & out_set)
            total_hits += hits
            total_outcome_products += len(out_set)
            if hits > 0:
                hit_customers += 1
            else:
                hits_on_outcome_customers += 0
    miss_customers = len(with_outcomes) - hit_customers

    # For Precision@k across outcome-bearing customers (explicitly documented denominator)
    pred_slots_with_outcomes = sum(len(set(c['predicted'][:k])) for c in with_outcomes)

    return {
        'k': k,
        'eligible_customers': total_eligible,
        'customers_with_outcomes': len(with_outcomes),
        'customers_without_outcomes': no_purchase_count,
        'customers_with_predictions': len(with_predictions),
        'customers_with_empty_predictions': empty_pred_count,
        'hit_customers': hit_customers,
        'miss_customers': miss_customers,
        'total_hits': total_hits,
        'total_prediction_slots_all': total_pred_slots,
        'total_prediction_slots_with_outcomes': pred_slots_with_outcomes,
        'total_outcome_products': total_outcome_products,
        'hit_rate_at_k': {
            'value': _ratio(hit_customers, len(with_outcomes)),
            'numerator': hit_customers,
            'denominator': len(with_outcomes),
            'definition': f'Eligible customers with >= 1 predicted product in their top {k} purchased during the outcome window / eligible customers with >= 1 completed purchase in the outcome window.',
        },
        'precision_at_k': {
            'value': _ratio(total_hits, pred_slots_with_outcomes),
            'numerator': total_hits,
            'denominator': pred_slots_with_outcomes,
            'definition': f'Total matching products in top {k} across outcome-bearing customers / total predicted slots emitted for those customers.',
        },
        'recall_at_k': {
            'value': _ratio(total_hits, total_outcome_products),
            'numerator': total_hits,
            'denominator': total_outcome_products,
            'definition': f'Total matching products in top {k} across outcome-bearing customers / total distinct (customer, product) outcomes in the window.',
        },
        'coverage': {
            'value': _ratio(len(with_predictions), total_eligible),
            'numerator': len(with_predictions),
            'denominator': total_eligible,
            'definition': 'Eligible customers receiving at least 1 recommendation / all eligible customers evaluated.',
        },
    }


def _inspect_coverage(conn: sqlite3.Connection) -> dict:
    total_companies, synthetic_companies = conn.execute(
        "SELECT COUNT(*), COALESCE(SUM(CASE WHEN verification_status='synthetic' THEN 1 ELSE 0 END), 0) FROM companies"
    ).fetchone()
    orders_row = conn.execute(
        "SELECT COUNT(*), MIN(order_date), MAX(order_date), MIN(observed_at), MAX(observed_at) "
        "FROM orders WHERE status IN ('paid','fulfilled')"
    ).fetchone()
    events_row = conn.execute("SELECT COUNT(*), MIN(event_time), MAX(event_time) FROM activity_events").fetchone()
    signals_row = conn.execute(
        "SELECT COUNT(*), MIN(published_at), MAX(published_at), MIN(discovered_at), MAX(discovered_at) FROM business_signals"
    ).fetchone()
    offerings_row = conn.execute(
        "SELECT COUNT(*), MIN(last_verified), MAX(last_verified) FROM company_offerings"
    ).fetchone()
    return {
        'total_companies': total_companies,
        'synthetic_companies': synthetic_companies,
        'is_synthetic': total_companies > 0 and synthetic_companies == total_companies,
        'dataset_type': 'synthetic_demonstration' if (total_companies > 0 and synthetic_companies == total_companies) else 'mixed_or_real',
        'orders': {'count': orders_row[0], 'min_date': orders_row[1], 'max_date': orders_row[2], 'min_observed': orders_row[3], 'max_observed': orders_row[4]},
        'events': {'count': events_row[0], 'min_time': events_row[1], 'max_time': events_row[2]},
        'signals': {'count': signals_row[0], 'min_published': signals_row[1], 'max_published': signals_row[2], 'min_discovered': signals_row[3], 'max_discovered': signals_row[4]},
        'offerings': {'count': offerings_row[0], 'min_verified': offerings_row[1], 'max_verified': offerings_row[2]},
    }


def _select_supplier(conn: sqlite3.Connection, cutoff_iso: str, supplier_id: int | None) -> dict | None:
    if supplier_id is not None:
        row = conn.execute("SELECT id, legal_name FROM companies WHERE id=?", (supplier_id,)).fetchone()
        return {'id': row['id'], 'name': row['legal_name']} if row else None
    setup = conn.execute(
        """SELECT c.id, c.legal_name FROM companies c
           JOIN company_roles r ON r.company_id=c.id
           JOIN evidence e ON e.id=r.evidence_id
           JOIN sources s ON s.id=e.source_id
           WHERE s.reference='nextrace:setup' LIMIT 1"""
    ).fetchone()
    if setup:
        return {'id': setup['id'], 'name': setup['legal_name']}
    row = conn.execute(
        """SELECT o.seller_company_id id, c.legal_name FROM orders o
           JOIN companies c ON c.id=o.seller_company_id
           WHERE o.status IN ('paid','fulfilled') AND o.order_date<=? AND o.observed_at<=?
           GROUP BY o.seller_company_id ORDER BY COUNT(*) DESC, o.seller_company_id LIMIT 1""",
        (cutoff_iso, cutoff_iso),
    ).fetchone()
    return {'id': row['id'], 'name': row['legal_name']} if row else None


def evaluate_what_to_sell(
    db_path: str | Path,
    cutoff: str | None = None,
    window_days: int = 90,
    supplier_id: int | None = None,
    top_k: int = 3,
    policy: FreshnessPolicy | None = None,
) -> dict:
    """Run a reproducible, read-only, leakage-safe historical evaluation of What to sell."""
    path = Path(db_path)
    if not path.is_file():
        raise FileNotFoundError(f'Database not found: {path}')
    if window_days <= 0:
        raise ValueError('window_days must be positive')
    if top_k <= 0:
        raise ValueError('top_k must be positive')

    policy = policy or DEFAULT_POLICY
    run_timestamp = _fmt_utc(datetime.now(timezone.utc))
    source_sha = _sha256_file(path)

    conn = _open_readonly(path)
    try:
        coverage_info = _inspect_coverage(conn)
        max_order_raw = coverage_info['orders']['max_date']
        if not max_order_raw or coverage_info['orders']['count'] == 0:
            return {
                'status': 'insufficient_data',
                'reason': 'No completed orders exist in this database.',
                'policy_version': POLICY_VERSION,
                'run_timestamp': run_timestamp,
                'source_db': path.name,
                'source_sha256': source_sha,
                'dataset_type': coverage_info['dataset_type'],
                'is_synthetic': coverage_info['is_synthetic'],
                'date_coverage': coverage_info,
                'caveats': ['No completed orders available for chronological evaluation.'],
            }

        max_dt = _parse_iso(max_order_raw)
        if cutoff is None:
            # Default: hold out the final `window_days` ending at max observed order day (+1 day buffer)
            end_dt = max_dt.replace(hour=0, minute=0, second=0, microsecond=0) + timedelta(days=1)
            cutoff_dt = end_dt - timedelta(days=window_days)
        else:
            cutoff_dt = _parse_iso(cutoff)
            end_dt = cutoff_dt + timedelta(days=window_days)
        cutoff_iso = _fmt_utc(cutoff_dt)
        end_iso = _fmt_utc(end_dt)

        supplier = _select_supplier(conn, cutoff_iso, supplier_id)
        if supplier is None:
            return {
                'status': 'insufficient_data',
                'reason': 'No eligible supplier with completed pre-cutoff orders was found.',
                'policy_version': POLICY_VERSION,
                'run_timestamp': run_timestamp,
                'source_db': path.name,
                'source_sha256': source_sha,
                'dataset_type': coverage_info['dataset_type'],
                'is_synthetic': coverage_info['is_synthetic'],
                'cutoff': cutoff_iso,
                'window_end': end_iso,
                'window_days': window_days,
                'date_coverage': coverage_info,
                'caveats': ['Supplier could not be resolved at the requested cutoff.'],
            }
        sid = supplier['id']

        # Companies (excluding removed and the supplier itself)
        companies = {}
        for crow in conn.execute("SELECT id, legal_name, industry, identity_confidence, status FROM companies WHERE status!='removed'"):
            if crow['id'] != sid:
                companies[crow['id']] = {
                    'id': crow['id'],
                    'name': crow['legal_name'],
                    'industry': crow['industry'],
                    'identity_confidence': float(crow['identity_confidence'] if crow['identity_confidence'] is not None else 1.0),
                }

        # Catalogue eligible AT THE CUTOFF (last_verified <= cutoff)
        eligible_product_ids = set()
        products = {}
        for prow in conn.execute(
            """SELECT p.id, p.name, p.category, p.unit_price_paise, f.last_verified
               FROM company_offerings f JOIN products p ON p.id=f.product_id
               WHERE f.company_id=? AND julianday(f.last_verified)<=julianday(?)
               ORDER BY p.id""",
            (sid, cutoff_iso),
        ):
            eligible_product_ids.add(prow['id'])
            products[prow['id']] = {
                'id': prow['id'],
                'name': prow['name'],
                'category': prow['category'],
                'unit_price_paise': int(prow['unit_price_paise']),
            }

        # Count post-cutoff links explicitly so leakage exclusion is auditable
        excluded_post_cutoff_links = conn.execute(
            "SELECT COUNT(*) FROM record_links WHERE decided_at > ?", (cutoff_iso,)
        ).fetchone()[0]
        excluded_untrusted_links = conn.execute(
            "SELECT COUNT(*) FROM record_links WHERE confidence_status NOT IN ('verified','probable')"
        ).fetchone()[0]
        excluded_late_orders = conn.execute(
            "SELECT COUNT(*) FROM orders WHERE status IN ('paid','fulfilled') AND order_date<=? AND observed_at>?",
            (cutoff_iso, cutoff_iso),
        ).fetchone()[0]

        # Pre-cutoff trusted orders ONLY (order_date <= cutoff AND observed_at <= cutoff AND decided_at <= cutoff)
        pre_purchases = []
        pre_order_values = defaultdict(int)
        pre_order_counts = defaultdict(int)
        for orow in conn.execute(
            """SELECT DISTINCT l.company_id, o.id order_id, o.order_date, o.total_paise,
                      o.seller_company_id, i.product_id, i.quantity, p.category
               FROM order_items i
               JOIN orders o ON o.id=i.order_id
               JOIN record_links l ON l.record_id=o.record_id
               JOIN products p ON p.id=i.product_id
               WHERE o.status IN ('paid','fulfilled')
                 AND l.confidence_status IN ('verified','probable')
                 AND julianday(l.decided_at)<=julianday(?)
                 AND julianday(o.order_date)<=julianday(?)
                 AND julianday(o.observed_at)<=julianday(?)""",
            (cutoff_iso, cutoff_iso, cutoff_iso),
        ):
            pre_purchases.append(dict(orow))

        seen_order_ids = {x['order_id'] for x in pre_purchases}

        # Supplier-scoped pre-cutoff orders (for baselines & repeat-vs-new classification)
        baskets = defaultdict(set)
        bestseller_orders = defaultdict(set)
        bestseller_qty = Counter()
        recent_by_cust = defaultdict(dict)  # cid -> product_id -> (max_ts, order_count)

        for x in pre_purchases:
            cid, pid = x['company_id'], x['product_id']
            baskets[cid].add(pid)
            if x['seller_company_id'] == sid and pid in eligible_product_ids:
                bestseller_orders[pid].add(x['order_id'])
                bestseller_qty[pid] += int(x['quantity'] or 0)
                ts = _parse_iso(x['order_date']).timestamp()
                prev_ts, prev_cnt = recent_by_cust[cid].get(pid, (-1.0, 0))
                recent_by_cust[cid][pid] = (max(ts, prev_ts), prev_cnt + 1)

        # Who had shown any interest by the cutoff. Used only to decide which customers are tested.
        browsed = {r['company_id'] for r in conn.execute(
            """SELECT DISTINCT w.company_id FROM activity_events e JOIN sessions w ON w.id=e.session_id
               WHERE w.company_id IS NOT NULL AND e.product_id IS NOT NULL AND julianday(e.event_time)<=julianday(?)""", (cutoff_iso,))}
        signalled = {r['company_id'] for r in conn.execute(
            """SELECT DISTINCT company_id FROM business_signals WHERE company_id IS NOT NULL
               AND julianday(published_at)<=julianday(?) AND julianday(discovered_at)<=julianday(?)""", (cutoff_iso, cutoff_iso))}

        # Supplier-wide bestsellers ranking (computed strictly from pre-cutoff eligible orders)
        bestsellers_ranked = sorted(
            [pid for pid in eligible_product_ids if len(bestseller_orders[pid]) > 0],
            key=lambda pid: (-len(bestseller_orders[pid]), -bestseller_qty[pid], pid),
        )[:top_k]

        # Outcome ground truth: completed, trusted supplier purchases in (cutoff, end_iso]
        outcomes_by_cust = defaultdict(set)
        outcome_orders = 0
        outcome_seen_orders = set()
        for orow in conn.execute(
            """SELECT DISTINCT l.company_id, o.id order_id, i.product_id
               FROM order_items i
               JOIN orders o ON o.id=i.order_id
               JOIN record_links l ON l.record_id=o.record_id
               WHERE o.seller_company_id=?
                 AND o.status IN ('paid','fulfilled')
                 AND l.confidence_status IN ('verified','probable')
                 AND julianday(o.order_date)>julianday(?)
                 AND julianday(o.order_date)<=julianday(?)""",
            (sid, cutoff_iso, end_iso),
        ):
            cid, pid, oid = orow['company_id'], orow['product_id'], orow['order_id']
            if cid in companies and pid in eligible_product_ids:
                outcomes_by_cust[cid].add(pid)
                if oid not in outcome_seen_orders:
                    outcome_seen_orders.add(oid)
                    outcome_orders += 1

        # Eligible customers: non-removed, non-supplier accounts with any pre-cutoff activity OR order OR signal
        # (Identical population across ALL 3 strategies!)
        eligible_customer_ids = sorted(
            cid for cid in companies
            if cid in baskets or cid in browsed or cid in signalled
        )

        # Evaluate all 3 strategies using identical eligible customers & candidate products
        strat_rows = {'nextrace': [], 'bestsellers': [], 'recent': []}
        strat_repeat_rows = {'nextrace': [], 'bestsellers': [], 'recent': []}
        strat_new_rows = {'nextrace': [], 'bestsellers': [], 'recent': []}
        worked_hits = []
        worked_misses = []

        predicted = {}
        with _as_it_was(conn, cutoff_iso) as past:
            inputs = ScoringInputs(past, cutoff_iso, policy, sid)
            for cid in eligible_customer_ids:
                ranked = sorted(score_products(inputs, past.get(Company, cid))['chosen'], key=best_first)
                predicted[cid] = [(item['score'], item['product'].id) for item in ranked[:top_k]]

        for cid in eligible_customer_ids:
            comp, chosen = companies[cid], predicted[cid]
            nx_pred = [pid for _, pid in chosen]
            recent_pred = [
                pid for pid, _ in sorted(
                    recent_by_cust.get(cid, {}).items(),
                    key=lambda kv: (-kv[1][0], -kv[1][1], kv[0]),
                )[:top_k]
            ]
            bs_pred = list(bestsellers_ranked)

            cust_outcomes = sorted(outcomes_by_cust.get(cid, set()))
            # Prior supplier-scoped product purchases define repeat vs first-time outcome classification
            prior_supplier_pids = set(recent_by_cust.get(cid, {}).keys())
            repeat_outcomes = [pid for pid in cust_outcomes if pid in prior_supplier_pids]
            new_outcomes = [pid for pid in cust_outcomes if pid not in prior_supplier_pids]

            preds = {'nextrace': nx_pred, 'bestsellers': bs_pred, 'recent': recent_pred}
            for key, p_list in preds.items():
                strat_rows[key].append({'company_id': cid, 'predicted': p_list, 'outcomes': cust_outcomes})
                strat_repeat_rows[key].append({'company_id': cid, 'predicted': p_list, 'outcomes': repeat_outcomes})
                strat_new_rows[key].append({'company_id': cid, 'predicted': p_list, 'outcomes': new_outcomes})

            if cust_outcomes and nx_pred:
                hits = set(nx_pred) & set(cust_outcomes)
                sample_entry = {
                    'company_id': cid,
                    'company': comp['name'],
                    'predicted': [{'id': pid, 'name': products[pid]['name'], 'score': next(s for s, x in chosen if x == pid)} for pid in nx_pred],
                    'purchased': [{'id': pid, 'name': products[pid]['name'], 'type': 'repeat' if pid in prior_supplier_pids else 'first_time'} for pid in cust_outcomes],
                    'hits': [products[pid]['name'] for pid in sorted(hits)],
                    'misses': [products[pid]['name'] for pid in nx_pred if pid not in cust_outcomes],
                }
                if hits and len(worked_hits) < 2:
                    worked_hits.append(sample_entry)
                elif not hits and len(worked_misses) < 2:
                    worked_misses.append(sample_entry)

        # Verify enough history & outcomes
        status = 'ok' if (eligible_customer_ids and outcome_orders > 0 and pre_purchases) else 'insufficient_data'
        strategies = [
            {
                'id': 'nextrace',
                'label': 'NexTrace What to sell',
                'description': 'The live What to sell calculation, using only this supplier’s sales and what was known at the cutoff.',
                'overall': _compute_metrics(strat_rows['nextrace'], top_k),
                'repeat': _compute_metrics(strat_repeat_rows['nextrace'], top_k),
                'first_time': _compute_metrics(strat_new_rows['nextrace'], top_k),
            },
            {
                'id': 'bestsellers',
                'label': 'Baseline: Supplier bestsellers',
                'description': f'Top {top_k} most-ordered eligible supplier products before cutoff (tie-break: total quantity, product ID).',
                'overall': _compute_metrics(strat_rows['bestsellers'], top_k),
                'repeat': _compute_metrics(strat_repeat_rows['bestsellers'], top_k),
                'first_time': _compute_metrics(strat_new_rows['bestsellers'], top_k),
            },
            {
                'id': 'recent',
                'label': 'Baseline: Recent purchases',
                'description': f'Top {top_k} products most recently bought by each customer before cutoff (empty for accounts with no prior orders).',
                'overall': _compute_metrics(strat_rows['recent'], top_k),
                'repeat': _compute_metrics(strat_repeat_rows['recent'], top_k),
                'first_time': _compute_metrics(strat_new_rows['recent'], top_k),
            },
        ]

        reconstruction_gaps = [
            'companies.identity_confidence and companies.industry are stored as current snapshots without full point-in-time history.',
            'sessions.company_id resolution has no separate resolved_at timestamp, so browsing attribution uses the currently stored session link.',
            'sources.status and sources.reliability reflect current stored values rather than historical snapshots.',
            'Outcome ground truth matches completed supplier orders in the test window against currently trusted record_links (excluding rejected/uncertain links).',
        ]
        caveats = [
            'All metrics are from a controlled synthetic demonstration — NOT real-world sales accuracy or a trained ML model.' if coverage_info['is_synthetic']
            else 'Historical evaluation measures retrospective ranking agreement, not causal sales lift or purchase probabilities.',
            'No production weights were tuned or modified during this evaluation.',
            'Because the schema lacks point-in-time snapshots for identity_confidence, industry, and session resolution, strict zero-leakage perfection cannot be claimed for those fields.',
        ]

        return {
            'status': status,
            'policy_version': POLICY_VERSION,
            'scoring_policy': SCORING_POLICY,
            'sales_scope': 'this_supplier',
            'run_timestamp': run_timestamp,
            'source_db': path.name,
            'source_sha256': source_sha,
            'dataset_type': coverage_info['dataset_type'],
            'is_synthetic': coverage_info['is_synthetic'],
            'supplier': supplier,
            'top_k': top_k,
            'cutoff': cutoff_iso,
            'window_end': end_iso,
            'window_days': window_days,
            'weights': dict(WEIGHTS),
            'date_coverage': coverage_info,
            'tie_break': 'Descending score, then ascending product_id (deterministic). Baselines break ties by quantity/order_count, then ascending product_id.',
            'counts': {
                'eligible_customers': len(eligible_customer_ids),
                'eligible_products': len(eligible_product_ids),
                'pre_cutoff_orders': len(seen_order_ids),
                'outcome_orders': outcome_orders,
                'customers_with_outcomes': len([c for c in eligible_customer_ids if outcomes_by_cust.get(c)]),
                'customers_with_repeat_outcomes': len([c for c in eligible_customer_ids if any(p in recent_by_cust.get(c, {}) for p in outcomes_by_cust.get(c, set()))]),
                'customers_with_first_time_outcomes': len([c for c in eligible_customer_ids if any(p not in recent_by_cust.get(c, {}) for p in outcomes_by_cust.get(c, set()))]),
            },
            'exclusions': {
                'post_cutoff_record_links': excluded_post_cutoff_links,
                'untrusted_record_links': excluded_untrusted_links,
                'late_observed_pre_cutoff_orders': excluded_late_orders,
                'stored_opportunities_table_read': False,
                'stored_revisions_table_read': False,
            },
            'strategies': strategies,
            'worked_examples': {
                'hits': worked_hits,
                'misses': worked_misses,
            },
            'reconstruction_gaps': reconstruction_gaps,
            'caveats': caveats,
        }
    finally:
        conn.close()


def with_hit_rates(result: dict, ks=(1, 3, 5), **options) -> dict:
    """Add the hit rate for other list lengths, each from a full run with the same cutoff and rules."""
    if result.get('status') == 'ok':
        runs = {k: evaluate_what_to_sell(**{**options, 'top_k': k}) for k in ks}
        result['hit_rates'] = {str(k): {s['id']: {scope: s[scope]['hit_rate_at_k'] for scope in ('overall', 'repeat', 'first_time')} for s in run['strategies']}
                               for k, run in runs.items()}
    return result


def format_markdown_report(result: dict) -> str:
    """Render a readable Markdown summary of the evaluation JSON."""
    lines = [
        '# NexTrace What to sell — Historical Evaluation Report',
        '',
        f"- **Status**: `{result['status']}`",
        f"- **Dataset type**: `{result['dataset_type']}` ({'controlled synthetic demonstration' if result.get('is_synthetic') else 'mixed/real data'})",
        f"- **Source DB**: `{result.get('source_db')}` (SHA-256: `{str(result.get('source_sha256', ''))[:16]}…`)",
        f"- **Policy version**: `{result.get('policy_version')}`",
        f"- **Run timestamp (UTC)**: `{result.get('run_timestamp')}`",
    ]
    if result['status'] != 'ok':
        lines += ['', f"> {result.get('reason', 'Insufficient data to evaluate.')}", '']
        return '\n'.join(lines)

    c = result['counts']
    ex = result['exclusions']
    lines += [
        f"- **Supplier**: {result['supplier']['name']} (ID `{result['supplier']['id']}`)",
        f"- **Cutoff (UTC)**: `{result['cutoff']}`",
        f"- **Outcome window**: `{result['window_days']}` days (`{result['cutoff']}` → `{result['window_end']}`)",
        f"- **Evaluated**: {c['eligible_customers']} eligible customers, {c['eligible_products']} eligible products, {c['pre_cutoff_orders']} pre-cutoff orders, {c['outcome_orders']} outcome orders ({c['customers_with_outcomes']} buying customers)",
        f"- **Exclusions**: {ex['post_cutoff_record_links']} post-cutoff record links, {ex['untrusted_record_links']} untrusted links, {ex['late_observed_pre_cutoff_orders']} late-observed orders (`opportunities` table never read)",
        '',
        '## Comparison Table (Top 3)',
        '',
    ]
    for scope_key, scope_title in (('overall', 'All Purchases'), ('repeat', 'Repeat Purchases'), ('first_time', 'First-Time Product Purchases')):
        lines += [
            f'### {scope_title}',
            '',
            '| Strategy | Hit Rate@3 | Precision@3 | Recall@3 | Coverage | Hits / Misses |',
            '| --- | --- | --- | --- | --- | --- |',
        ]
        for s in result['strategies']:
            m = s[scope_key]
            def fmt_m(obj):
                if obj['value'] is None:
                    return f"N/A ({obj['numerator']}/{obj['denominator']})"
                return f"{obj['value']*100:.1f}% ({obj['numerator']}/{obj['denominator']})"
            lines.append(
                f"| {s['label']} | {fmt_m(m['hit_rate_at_k'])} | {fmt_m(m['precision_at_k'])} | {fmt_m(m['recall_at_k'])} | {fmt_m(m['coverage'])} | {m['hit_customers']} / {m['miss_customers']} |"
            )
        lines.append('')

    lines += ['## Reconstruction Gaps & Caveats', '']
    for g in result['reconstruction_gaps']:
        lines.append(f'- **Gap**: {g}')
    for cav in result['caveats']:
        lines.append(f'- **Caveat**: {cav}')
    lines.append('')
    return '\n'.join(lines)

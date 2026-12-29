"""Read-only, leakage-safe historical evaluation for NexTrace What to sell.

Reuses the production scoring helper from ``nextrace.analytics`` and the
event-time signal policy from ``nextrace.freshness``. Never reads stored
``opportunities`` or ``opportunity_revisions`` rows and never writes to the
source SQLite database.
"""
from __future__ import annotations

import hashlib
import sqlite3
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace

from .analytics import (
    INTENT_WEIGHTS,
    MOST_SUGGESTIONS,
    UNGROUPED,
    WEIGHTS,
    decay,
    score_opportunity,
    source_weight,
)
from .freshness import DEFAULT_POLICY, FreshnessPolicy, signal_state, utc

POLICY_VERSION = 'what_to_sell_eval_v1'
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

        # Sources (current snapshot — disclosed in reconstruction_gaps)
        sources = {}
        for srow in conn.execute("SELECT id, name, reliability, status, independence_group FROM sources"):
            sources[srow['id']] = SimpleNamespace(
                id=srow['id'],
                name=srow['name'],
                reliability=float(srow['reliability']),
                status=srow['status'],
                independence_group=srow['independence_group'],
            )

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

        # Order-level pre-cutoff totals per company for peer selection (distinct orders, no duplicate item inflation)
        seen_order_ids = set()
        for x in pre_purchases:
            oid = x['order_id']
            if oid not in seen_order_ids:
                seen_order_ids.add(oid)
                cid = x['company_id']
                pre_order_values[cid] += int(x['total_paise'] or 0)
                pre_order_counts[cid] += 1

        # Supplier-scoped pre-cutoff orders (for baselines & repeat-vs-new classification)
        bought = defaultdict(list)
        related_to = defaultdict(list)
        buyers = defaultdict(list)
        baskets = defaultdict(set)
        buyer_ids = defaultdict(set)
        bestseller_orders = defaultdict(set)
        bestseller_qty = Counter()
        recent_by_cust = defaultdict(dict)  # cid -> product_id -> (max_ts, order_count)

        for x in pre_purchases:
            cid, pid = x['company_id'], x['product_id']
            baskets[cid].add(pid)
            bought[(cid, pid)].append(x)
            related_to[(cid, x['category'])].append(x)
            buyers[pid].append(x)
            buyer_ids[pid].add(cid)
            if x['seller_company_id'] == sid and pid in eligible_product_ids:
                bestseller_orders[pid].add(x['order_id'])
                bestseller_qty[pid] += int(x['quantity'] or 0)
                ts = _parse_iso(x['order_date']).timestamp()
                prev_ts, prev_cnt = recent_by_cust[cid].get(pid, (-1.0, 0))
                recent_by_cust[cid][pid] = (max(ts, prev_ts), prev_cnt + 1)

        # Pre-cutoff browsing events strictly <= cutoff
        seen_events = defaultdict(list)
        browsed = defaultdict(set)
        for erow in conn.execute(
            """SELECT w.company_id, e.product_id, e.id, e.event_time, e.event_type, w.source_id
               FROM activity_events e JOIN sessions w ON w.id=e.session_id
               WHERE w.company_id IS NOT NULL AND e.product_id IS NOT NULL
                 AND julianday(e.event_time)<=julianday(?)""",
            (cutoff_iso,),
        ):
            rec = dict(erow)
            seen_events[(rec['company_id'], rec['product_id'])].append(rec)
            browsed[rec['company_id']].add(rec['product_id'])

        # Pre-cutoff signals strictly published_at <= cutoff AND discovered_at <= cutoff
        signals_by_comp_cat = defaultdict(list)
        signals_by_id = {}
        for srow in conn.execute(
            """SELECT id, company_id, source_id, signal_type, title, category,
                      published_at, discovered_at, last_seen, confidence, relevance,
                      status, expires_at, project_status
               FROM business_signals
               WHERE company_id IS NOT NULL
                 AND julianday(published_at)<=julianday(?)
                 AND julianday(discovered_at)<=julianday(?)""",
            (cutoff_iso, cutoff_iso),
        ):
            sig = SimpleNamespace(**dict(srow))
            signals_by_id[sig.id] = sig
            signals_by_comp_cat[(sig.company_id, sig.category)].append(sig)

        # Point-in-time project requirements valid at cutoff (valid_from <= cutoff AND (valid_to IS NULL OR valid_to >= cutoff))
        proj_reqs_by_cat = defaultdict(list)
        for rrow in conn.execute(
            """SELECT signal_id, category, relevance, valid_from, valid_to
               FROM project_requirements
               WHERE julianday(valid_from)<=julianday(?)
                 AND (valid_to IS NULL OR julianday(valid_to)>=julianday(?))""",
            (cutoff_iso, cutoff_iso),
        ):
            if rrow['signal_id'] in signals_by_id:
                proj_reqs_by_cat[rrow['category']].append(dict(rrow))

        in_group = defaultdict(set)
        for pid, p in products.items():
            in_group[p['category']].add(pid)

        high_values = sorted(v for c, v in pre_order_values.items() if pre_order_counts[c] > 0)
        value_cutoff = high_values[len(high_values) // 2] if high_values else 0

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
            if cid in baskets or cid in browsed or any(c == cid for c, _ in signals_by_comp_cat)
        )

        # Evaluate all 3 strategies using identical eligible customers & candidate products
        strat_rows = {'nextrace': [], 'bestsellers': [], 'recent': []}
        strat_repeat_rows = {'nextrace': [], 'bestsellers': [], 'recent': []}
        strat_new_rows = {'nextrace': [], 'bestsellers': [], 'recent': []}
        worked_hits = []
        worked_misses = []

        for cid in eligible_customer_ids:
            comp = companies[cid]
            trade, basket = comp['industry'], baskets.get(cid, set())
            shared = Counter() if trade else Counter(b for i in basket for b in buyer_ids[i])
            peers = [
                oid for oid in pre_order_counts
                if oid != cid and oid in companies
                and (companies[oid]['industry'] == trade if trade else shared[oid] >= max(2, len(basket) / 2))
                and pre_order_values[oid] >= value_cutoff
                and pre_order_counts[oid] > 0
            ]
            peer_ids = set(peers)
            peer_buys = set().union(*(baskets.get(i, ()) for i in peer_ids)) if peer_ids else set()

            # Project matches strictly at cutoff
            project_by_pid = defaultdict(list)
            for cat, reqs in proj_reqs_by_cat.items():
                for req in reqs:
                    sig = signals_by_id[req['signal_id']]
                    if sig.company_id != cid:
                        continue
                    state = signal_state(sig, sources[sig.source_id], cutoff_iso, policy)
                    if not state['eligible']:
                        continue
                    eff_w = float(state['effective_weight']) * float(req['relevance'])
                    for pid in in_group.get(cat, ()):
                        project_by_pid[pid].append(eff_w)

            signalled_groups = {cat for (c_id, cat) in signals_by_comp_cat if c_id == cid}
            possible = (
                basket
                | peer_buys
                | set(project_by_pid)
                | browsed.get(cid, set())
                | {i for g in signalled_groups for i in in_group.get(g, ())}
            ) & eligible_product_ids

            chosen = []
            groups_cache = {}
            for pid in sorted(possible):
                prod = products[pid]
                cat = prod['category']
                if cat not in groups_cache:
                    sigs_here = signals_by_comp_cat.get((cid, cat), [])
                    states = [(sg, signal_state(sg, sources[sg.source_id], cutoff_iso, policy)) for sg in sigs_here]
                    together = [] if cat == UNGROUPED else related_to.get((cid, cat), [])
                    rel_hist = max((decay(cutoff_iso, x['order_date'], 180) for x in together), default=0.0)
                    relevant = [sg for sg, st in states if st['eligible']]
                    conflicts = [sg for sg, st in states if st['effective_status'] == 'conflicting']
                    groups_cache[cat] = (rel_hist, relevant, conflicts)
                rel_hist, relevant, conflicts = groups_cache[cat]

                own = bought.get((cid, pid), [])
                ev_list = seen_events.get((cid, pid), [])
                proj_ws = project_by_pid.get(pid, [])
                if not (own or ev_list or relevant or pid in peer_buys or proj_ws):
                    continue

                peer_orders = [x for x in buyers.get(pid, []) if x['company_id'] in peer_ids]
                history = max((decay(cutoff_iso, x['order_date'], 180) for x in own), default=0.0)
                if not own:
                    history = 0.3 * rel_hist
                interest = max(
                    (INTENT_WEIGHTS[x['event_type']] * decay(cutoff_iso, x['event_time']) * source_weight(sources[x['source_id']])
                     for x in ev_list),
                    default=0.0,
                )
                groups = {}
                for sg in relevant:
                    grp = sources[sg.source_id].independence_group
                    w = signal_state(sg, sources[sg.source_id], cutoff_iso, policy)['effective_weight']
                    groups[grp] = max(groups.get(grp, 0.0), w)
                external = 0.0
                for w in groups.values():
                    external = 1.0 - (1.0 - external) * (1.0 - w)
                project_weight = max(proj_ws, default=0.0)
                if conflicts:
                    external *= 0.5
                    project_weight *= 0.5
                peer_fraction = len({x['company_id'] for x in peer_orders}) / max(1, len(peer_ids))
                components = dict(history=history, browsing=interest, external=external, peers=peer_fraction, project=project_weight)
                sc, eligible, _ = score_opportunity(components, comp['identity_confidence'], bool(own))
                if eligible:
                    chosen.append((sc, pid))

            chosen.sort(key=lambda item: (-item[0], item[1]))
            nx_pred = [pid for _, pid in chosen[:min(top_k, MOST_SUGGESTIONS)]]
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
                'description': 'Exact production heuristic weighted formula (Project 30, Browsing 25, Past orders 15, Public signals 15, Peers 15), adjusted by identity confidence.',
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

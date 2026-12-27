"""Score identity matching on the held-out test set and save the results.

    python -m benchmark.run                 score the test set through the real import path
    python -m benchmark.run first_test 10   score another set, arriving in 10 batches

Records go through the same database import the product uses, not a shortcut. The rules
in nextrace/matching.py and identity.py were adjusted on 'tuning' and 'first_test' only. If they change
after reading a 'test' result, give 'test' a new seed before scoring it again.
"""
import json
import sys
import tempfile
import time
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from nextrace import models as m
from nextrace.db import add_entity, connect
from nextrace.identity import normalize_name, resolve
from .messy_set import make, write_csv
from .score import after_import, group, measure, previous_rules, record

HERE = Path(__file__).resolve().parent


def import_rows(rows, batches=1, offers=None):
    """Load records into a new database in arrival order. Returns {key: company}.

    Pass a dict as offers to also get the customers Review would name for each record, best first.
    """
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
        engine = connect(Path(folder) / 'benchmark.sqlite')
        with Session(engine) as s, s.begin():
            s.add(m.Source(name='Benchmark', kind='synthetic', independence_group='benchmark', reliability=.9))
        size = -(-len(rows) // batches)
        for start in range(0, len(rows), size):
            with Session(engine) as s, s.begin():
                for row in rows[start:start + size]:
                    r = record(row)
                    add_entity(s, m.CompanyRecord, source_id=1, external_key=r.key, raw_name=r.raw_name, normalized_name=normalize_name(r.raw_name),
                               raw_gstin=r.gstin, gstin=r.gstin, raw_email=r.raw_email, domain=r.domain, raw_phone=row['phone'], phone=r.phone,
                               raw_address=r.raw_address, pin_code=r.pin_code, observed_at='2026-01-01T00:00:00+00:00')
                resolve(s, open_accounts=True)
        with Session(engine) as s:
            linked = dict(s.execute(select(m.CompanyRecord.external_key, m.RecordLink.company_id)
                                    .join(m.RecordLink, m.RecordLink.record_id == m.CompanyRecord.id)).all())
            if offers is not None:
                keys = dict(s.execute(select(m.CompanyRecord.id, m.CompanyRecord.external_key)).all())
                for x in s.scalars(select(m.IdentityMatch).where(m.IdentityMatch.status == 'needs_review').order_by(m.IdentityMatch.score.desc(), m.IdentityMatch.id)):
                    for one, other in ((keys[x.record_a], keys[x.record_b]), (keys[x.record_b], keys[x.record_a])):
                        company = linked.get(other)
                        if company and company != linked.get(one) and company not in offers.setdefault(one, []):
                            offers[one].append(company)
        engine.dispose()
    return {row['key']: linked.get(row['key'], row['key']) for row in rows}


def show(name, r):
    print(f"{name:14} match rate {r['match_rate']:.1%}  false-merge rate {r['false_merge_rate']:.1%}  ({r['wrongly_joined_pairs']} of {r['joined_pairs']} joined pairs)")


def main():
    split = sys.argv[1] if len(sys.argv) > 1 else 'test'
    batches = int(sys.argv[2]) if len(sys.argv) > 2 else 1
    rows = make(split)
    started = time.perf_counter()
    offers = {}
    assigned = import_rows(rows, batches, offers)
    seconds = time.perf_counter() - started
    decisions = group(rows)[1]
    results = {'split': split, 'batches': batches, 'seconds': round(seconds, 1), 'current': measure(rows, assigned, decisions), 'after_import': after_import(rows, assigned, offers),
               'previous': measure(rows, *group(rows, previous_rules))}
    by_key = {r['key']: r for r in rows}
    results['wrong_examples'] = [
        {'a': by_key[a]['name'], 'b': by_key[b]['name'], 'case': next(by_key[k]['case'] for k in (b, a) if by_key[k]['case'] != 'Main record' or k == a),
         'confidence': d[0], 'rule': d[2]['rule']} for (a, b), d in sorted(decisions.items())
        if d[1] == 'accepted' and assigned[a] == assigned[b] and by_key[a]['company'] != by_key[b]['company']][:8]
    now = results['current']
    print(f"{split}: {now['records']} records, {now['companies']} companies, {batches} batch(es), {seconds:.1f}s")
    show('previous rules', results['previous'])
    show('current', now)
    print('records written differently from the main one:', results['after_import'])
    if split != 'test':
        return
    write_csv(rows, HERE / 'messy_test_set.csv')
    # The same rules on the final sets of earlier rounds, and on all five sets arriving bit by bit.
    short = lambda x: {k: x[k] for k in ('records', 'match_rate', 'false_merge_rate', 'joined_pairs', 'wrongly_joined_pairs')}
    others = {name: make(name) for name in ('second_test', 'third_test', 'fourth_test', 'fifth_test')}
    results['other_sets'] = [{'set': name, **short(measure(records, import_rows(records), {}))} for name, records in others.items()]
    parts = [measure(records, import_rows(records, 12), {}) for records in (rows, *others.values())]
    total = lambda key: sum(x[key] for x in parts)
    found = total('joined_pairs') - total('wrongly_joined_pairs')
    results['in_batches'] = {'records': total('records'), 'match_rate': round(found / total('same_company_pairs'), 4), 'joined_pairs': total('joined_pairs'),
                             'wrongly_joined_pairs': total('wrongly_joined_pairs'), 'false_merge_rate': round(total('wrongly_joined_pairs') / total('joined_pairs'), 4)}
    for name, other in ((x['set'], x) for x in results['other_sets']):
        show(name, other)
    show('all, in parts', results['in_batches'])
    (HERE / 'results.json').write_text(json.dumps(results, indent=1), encoding='utf-8')
    for c in now['cases']:
        print(f"  {c['kind']:10}{c['case']:40}{c['right']:>3}/{c['total']:<4}sent to a person {c['flagged']}")
    print(now['confidence'])
    for w in results['wrong_examples']:
        print('  wrong:', w)


if __name__ == '__main__':
    main()

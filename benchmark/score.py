"""Score identity matching on labelled records: match rate beside false-merge rate."""
from collections import Counter, defaultdict
from difflib import SequenceMatcher
from itertools import combinations
import re
from types import SimpleNamespace

from nextrace.matching import GENERIC_DOMAINS, blocks, clean_phone, decide, gstin_relation


def record(row):
    email = row['email'].lower()
    return SimpleNamespace(key=row['key'], raw_name=row['name'], gstin=row['gstin'] or None, raw_email=email or None, domain=email.rpartition('@')[2] or None,
                           phone=clean_phone(row['phone']) or None, raw_address=row['address'] or None, pin_code=row['pin'] or None)


def previous_rules(a, b):
    """The matching rules NexTrace used before, kept here only for comparison."""
    norm = lambda v: re.sub(r'[^a-z0-9]', '', re.sub(r'\b(private|pvt|limited|ltd)\b', '', (v or '').lower()))
    x, y = norm(a.raw_name), norm(b.raw_name)
    similarity = SequenceMatcher(None, x, y).ratio() if x and y else 0
    gst = bool(a.gstin and a.gstin == b.gstin)
    conflict = bool(a.gstin and b.gstin and a.gstin != b.gstin)
    phone = bool(a.phone and a.phone == b.phone)
    domain = bool(a.domain and a.domain == b.domain and a.domain not in GENERIC_DOMAINS)
    address = bool(a.raw_address and b.raw_address and norm(a.raw_address) == norm(b.raw_address))
    score = min(1, .25 * similarity + .6 * gst + .2 * phone + .1 * domain + .1 * address + .03 * bool(a.pin_code and a.pin_code == b.pin_code))
    strong = gst or (phone and address and similarity >= .9)
    if conflict:
        return score, 'needs_review' if similarity >= .8 or phone or domain else 'rejected', {}
    if strong and (score >= .85 or (not gst and score >= .6)):
        return score, 'accepted', {}
    return score, 'needs_review' if score >= .35 else 'rejected', {}


def group(rows, rule=decide):
    """Join accepted pairs, strongest first, never putting conflicting GSTINs together."""
    records = {r['key']: record(r) for r in rows}
    index = defaultdict(list)
    for key, item in records.items():
        for block in blocks(item):
            index[block].append(key)
    pairs = {tuple(sorted(p)) for keys in index.values() for p in combinations(keys, 2)}
    decisions = {p: rule(records[p[0]], records[p[1]]) for p in pairs}
    parent = {key: key for key in records}
    members = {key: [key] for key in records}

    def root(key):
        while parent[key] != key:
            key = parent[key]
        return key
    for (a, b), (score, status, _) in sorted(decisions.items(), key=lambda x: (-x[1][0], x[0])):
        a, b = root(a), root(b)
        if status != 'accepted' or a == b:
            continue
        if any(gstin_relation(records[x].gstin, records[y].gstin) == 'conflict' for x in members[a] for y in members[b]):
            continue
        parent[b] = a
        members[a] += members.pop(b)
    return {key: root(key) for key in records}, decisions


def measure(rows, assigned, decisions):
    by_key = {r['key']: r for r in rows}
    sizes = lambda label: Counter(label(r) for r in rows)
    pairs = lambda counts: sum(n * (n - 1) // 2 for n in counts.values())
    together = Counter((r['company'], assigned[r['key']]) for r in rows)
    truly_same, joined, right = pairs(sizes(lambda r: r['company'])), pairs(sizes(lambda r: assigned[r['key']])), pairs(together)
    main = {r['company']: assigned[r['key']] for r in rows if r['case'] == 'Main record'}
    companies = defaultdict(set)
    for r in rows:
        companies[assigned[r['key']]].add(r['company'])
    cases = defaultdict(lambda: Counter())
    flagged = {k for p, d in decisions.items() if d[1] == 'needs_review' for k in p}
    for r in rows:
        if r['case'] == 'Main record':
            continue
        same_company = r['company'] in main
        ok = assigned[r['key']] == main[r['company']] if same_company else len(companies[assigned[r['key']]]) == 1
        cases[r['case']].update(total=1, right=ok, flagged=(not ok and r['key'] in flagged), same=same_company)
    bands = defaultdict(Counter)
    for (a, b), (score, status, _) in decisions.items():
        if status == 'accepted':
            band = '95% and above' if score >= .95 else '90% to 94%' if score >= .9 else '80% to 89%'
            bands[band].update(joins=1, right=by_key[a]['company'] == by_key[b]['company'])
    return {'records': len(rows), 'companies': len(sizes(lambda r: r['company'])), 'same_company_pairs': truly_same, 'joined_pairs': joined,
            'match_rate': round(right / truly_same, 4), 'false_merge_rate': round((joined - right) / joined, 4) if joined else 0,
            'wrongly_joined_pairs': joined - right, 'missed_pairs': truly_same - right,
            'cases': [{'case': k, 'kind': 'same' if v['same'] else 'different', 'total': v['total'], 'right': v['right'], 'flagged': v['flagged']}
                      for k, v in sorted(cases.items(), key=lambda x: (not x[1]['same'], x[1]['right'] / x[1]['total'], x[0]))],
            'confidence': [{'band': b, 'joins': bands[b]['joins'], 'right': bands[b]['right']} for b in ('95% and above', '90% to 94%', '80% to 89%') if b in bands]}


def after_import(rows, assigned, offers):
    """What a person sees for every record written differently from its company's main record.

    joined: already on the right page. first: Review names the right customer first.
    listed: Review names it further down, or the company itself is waiting in Review. missed: neither.
    second_pages: on another page than the company's own, until a person joins the two.
    look_alikes_questioned: separate companies that wait for a person before getting their own page.
    """
    main = {r['company']: r['key'] for r in rows if r['case'] == 'Main record'}
    seen = Counter(joined=0, first=0, listed=0, missed=0)
    for r in rows:
        if r['case'] == 'Main record' or r['company'] not in main:
            continue
        key = main[r['company']]
        truth, offered, placed = assigned[key], offers.get(r['key'], []), assigned[key] != key
        seen['joined' if placed and assigned[r['key']] == truth else 'first' if placed and offered[:1] == [truth]
             else 'listed' if (truth in offered if placed else key in offers) else 'missed'] += 1
    # Records of a different company that only looks alike, held back although they are nobody else's.
    alike = [r['key'] for r in rows if r['company'] not in main]
    split = sum(r['company'] in main and assigned[r['key']] not in (r['key'], assigned[main[r['company']]]) for r in rows)
    return {**seen, 'second_pages': split, 'look_alikes': len(alike), 'look_alikes_questioned': sum(assigned[k] == k for k in alike)}

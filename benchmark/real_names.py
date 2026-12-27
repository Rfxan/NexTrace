"""Test identity matching on the real names and addresses of Indian companies.

The companies come from the public register of legal entity identifiers (GLEIF, CC0). Each entry is a
separate legal company, so sister firms at one registered address are real look-alikes, not invented ones.
The register has no phone numbers and no order-desk mistakes, so those are added here: every address
gets one made-up phone, shared by all firms there, and half the firms appear a second time as an order
desk might write them.

    python -m benchmark.real_names fetch companies.json 400021,110020   # PIN codes
    python -m benchmark.real_names score companies.json           # loads them the way the app does
    python -m benchmark.real_names score companies.json publish   # and saves the figures the app shows
"""
import json
import random
import re
import sys
import time
import urllib.parse
import urllib.request
from collections import Counter
from pathlib import Path

from nextrace.matching import address_words

from .messy_set import SHORT, Maker
from .run import import_rows
from .score import after_import, measure

REGISTER = 'https://api.gleif.org/api/v1/lei-records?'
LEGAL_END = re.compile(r'[\s,]*\b(private|pvt|public)?\.?\s*(limited|ltd|llp)\.?\s*$', re.I)


def fetch(path, pins):
    found = {}
    for pin in pins:
        for page in (1, 2, 3):
            query = urllib.parse.urlencode({'filter[fulltext]': pin, 'filter[entity.legalAddress.country]': 'IN', 'page[size]': 200, 'page[number]': page})
            with urllib.request.urlopen(urllib.request.Request(REGISTER + query, headers={'Accept': 'application/vnd.api+json'}), timeout=60) as answer:
                data = json.load(answer)
            for item in data['data']:
                e = item['attributes']['entity']
                a = e['legalAddress']
                found[item['id']] = {'lei': item['id'], 'name': e['legalName']['name'], 'reg': e.get('registeredAs'), 'category': e.get('category'),
                                     'address': ', '.join(a['addressLines'] or []), 'city': a['city'], 'pin': a['postalCode']}
            time.sleep(1.1)  # the register allows 60 requests a minute
            if page >= data['meta']['pagination']['lastPage']:
                break
        print(pin, len(found), flush=True)
    Path(path).write_text(json.dumps(list(found.values()), ensure_ascii=False), encoding='utf-8')


def companies(path):
    """One entry per registered company. Investment funds are not customers, so they are left out."""
    seen, kept = set(), []
    for r in json.loads(Path(path).read_text(encoding='utf-8')):
        number = (r['reg'] or r['lei']).strip().upper()
        if r['category'] != 'FUND' and number not in seen and r['pin'] and r['address']:
            seen.add(number)
            kept.append({**r, 'id': number, 'pin': re.sub(r'\D', '', r['pin'])})
    return kept


def rows(firms, seed=28):
    maker = Maker('tuning', 0, seed)
    chance, phones, out = maker.r, {}, []

    def add(firm, case, **changes):
        out.append({'key': f'R{len(out) + 1:06d}', 'company': firm['id'], 'case': case, 'name': firm['name'], 'gstin': '', 'email': '',
                    'phone': phones[firm['id']], 'address': firm['address'], 'pin': firm['pin'], **changes})
    offices = {}
    for firm in firms:
        office = (firm['pin'], address_words(firm['address']))
        phones[firm['id']] = offices.setdefault(office, maker.phone())
        add(firm, 'Main record')
    bare = lambda name: LEGAL_END.sub('', name).strip() or name
    slips = [('Legal form left out', lambda f: {'name': bare(f['name']), 'address': ''}),
             ('Legal form written short', lambda f: {'name': 'M/s ' + bare(f['name']).title() + (' LLP' if f['name'].upper().endswith('LLP') else ' Pvt. Ltd.'), 'address': ''}),
             ('Words shortened', lambda f: {'name': ' '.join(SHORT.get(w, w) for w in bare(f['name']).title().split()), 'address': ''}),
             ('Indian spelling variant', lambda f: {'name': maker.misspell(bare(f['name'])), 'address': ''}),
             ('Typing mistake in name', lambda f: {'name': maker.typo(bare(f['name'])) if len(bare(f['name'])) > 5 else f['name'], 'address': ''}),
             ('New phone, same address', lambda f: {'name': bare(f['name']), 'phone': maker.phone()})]
    for n, firm in enumerate(chance.sample(firms, len(firms) // 2)):
        case, slip = slips[n % len(slips)]
        add(firm, case, **slip(firm))
    chance.shuffle(out)
    return out


def through_the_app(path):
    """What a customer would see: the records loaded into a new workspace by the app's own import."""
    firms = companies(path)
    data, offers, started = rows(firms), {}, time.perf_counter()
    assigned = import_rows(data, offers=offers)
    result = measure(data, assigned, {})
    offices = Counter((f['pin'], address_words(f['address'])) for f in firms)
    return {'companies': len(firms), 'pin_codes': len({f['pin'] for f in firms}), 'sharing_an_office': sum(n for n in offices.values() if n > 1), 'records': len(data),
            'seconds': round(time.perf_counter() - started), **{k: result[k] for k in ('match_rate', 'false_merge_rate', 'joined_pairs', 'wrongly_joined_pairs', 'same_company_pairs')},
            'after_import': after_import(data, assigned, offers), 'records_with_a_question': len(offers), 'cases': [{k: c[k] for k in ('case', 'total', 'right')} for c in result['cases']]}


def main():
    if len(sys.argv) == 4 and sys.argv[1] == 'fetch':
        return fetch(sys.argv[2], sys.argv[3].split(','))
    if len(sys.argv) not in (3, 4) or sys.argv[1] != 'score' or sys.argv[3:] not in ([], ['publish']):
        raise SystemExit(__doc__)
    r = through_the_app(sys.argv[2])
    print(f"{r['companies']:,} real companies, {r['sharing_an_office']:,} of them sharing an office with another. {r['records']:,} records.")
    print(f"match rate {r['match_rate']:.1%}  false-merge rate {r['false_merge_rate']:.1%}  ({r['wrongly_joined_pairs']:,} of {r['joined_pairs']:,} joined pairs)")
    print(f"{r['records_with_a_question']:,} records have a question for a person. Written differently from the main record: {r['after_import']}")
    for c in r['cases']:
        print(f"  {c['case']:28} {c['right']:5,} of {c['total']:5,}")
    if sys.argv[3:]:
        file = Path(__file__).with_name('real_names.json')
        kept = json.loads(file.read_text(encoding='utf-8')) if file.exists() else {}
        file.write_text(json.dumps({**kept, 'now': r}, indent=1), encoding='utf-8')


if __name__ == '__main__':
    main()

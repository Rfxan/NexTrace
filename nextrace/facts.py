"""What we believe about a company, how sure we are, and which sources say so.

Two sources only strengthen each other when they are independent. Disagreement
lowers confidence for every version of the fact and is always returned.
"""
from collections import defaultdict
from datetime import datetime

from sqlalchemy import select

from .industries import guess_industry
from .matching import gstin_relation, gstin_valid, name_key
from .models import Company, CompanyRecord, Evidence, RecordLink, Source

STATUS_WEIGHT = {'available': 1, 'unreachable': .5, 'retired': .2}
HALF_LIFE_DAYS = {'name': 1460, 'gstin': 1460, 'industry': 1095, 'company_size': 540, 'website': 1095, 'city': 1095}
STALE_DAYS = {'company_size': 540}
GUESS = .5  # in the made-up sample the name agreed with a stated industry 39 times in 48
LABELS = {'name': 'Company name', 'gstin': 'GSTIN', 'industry': 'Industry', 'company_size': 'Number of people', 'website': 'Website', 'city': 'City'}
FROM_EVIDENCE = {'industry': 'industry', 'company_size': 'company_size', 'city': 'city'}


def weigh(source, link_confidence, observed_at, as_of, attribute):
    age = max(0, (datetime.fromisoformat(as_of) - datetime.fromisoformat(observed_at)).days)
    return source.reliability * STATUS_WEIGHT[source.status] * link_confidence * .5 ** (age / HALF_LIFE_DAYS[attribute]), age


def same_value(attribute, a, b):
    if attribute == 'name':
        return name_key(a) == name_key(b)
    if attribute == 'gstin':
        return a == b
    return a.strip().casefold() == b.strip().casefold()


def company_facts(s, company_id, as_of):
    sources = {x.id: x for x in s.scalars(select(Source))}
    seen = defaultdict(list)  # attribute -> [(value, source, link confidence, observed_at)]
    for record, link in s.execute(select(CompanyRecord, RecordLink).join(RecordLink, RecordLink.record_id == CompanyRecord.id)
                                  .where(RecordLink.company_id == company_id, CompanyRecord.observed_at <= as_of)):
        for attribute, value in (('name', record.raw_name), ('gstin', record.gstin)):
            if value:
                seen[attribute].append((value, sources[record.source_id], link.confidence, record.observed_at))
    for row in s.scalars(select(Evidence).where(Evidence.entity_id == company_id, Evidence.attribute_name.in_(FROM_EVIDENCE),
                                                Evidence.observed_at <= as_of)):
        if row.observed_value and row.observed_value != 'unknown':
            seen[FROM_EVIDENCE[row.attribute_name]].append((row.observed_value, sources[row.source_id], row.confidence, row.last_seen))
    facts = []
    for attribute, label in LABELS.items():
        if seen[attribute]:
            facts.append(judge(attribute, label, seen[attribute], as_of))
        elif attribute == 'industry' and (guess := guess_industry(s.get(Company, company_id).legal_name)):
            named = max((o[3] for o in seen['name']), default=as_of)
            facts.append({'attribute': attribute, 'label': label, 'state': 'guess', 'note': f'A guess, because their name says “{guess[1]}”. No source has confirmed it',
                          'values': [{'value': guess[0], 'confidence': GUESS, 'disputed': False, 'last_seen': named,
                                      'sources': [{'name': 'Their own name', 'status': 'available', 'last_seen': named, 'weight': GUESS}]}]})
        elif attribute in ('industry', 'gstin', 'company_size'):
            facts.append({'attribute': attribute, 'label': label, 'state': 'unknown', 'values': [], 'note': 'No source has told us this yet'})
    return facts


def judge(attribute, label, observations, as_of):
    groups = []
    for value, source, confidence, observed in sorted(observations, key=lambda o: o[3], reverse=True):
        group = next((g for g in groups if same_value(attribute, g['value'], value)), None)
        if group is None:
            group = {'value': value, 'seen': []}
            groups.append(group)
        weight, age = weigh(source, confidence, observed, as_of, attribute)
        group['seen'].append((source, weight, observed, age))
    for group in groups:
        best = {}  # one voice per independent origin, however often it repeats itself
        for source, weight, observed, age in group['seen']:
            if weight > best.get(source.independence_group, (0,))[0]:
                best[source.independence_group] = (weight, source, observed, age)
        doubt = 1.0
        for weight, *_ in best.values():
            doubt *= 1 - weight
        group['support'], group['origins'] = min(.99, 1 - doubt), list(best.values())
    result = []
    for group in groups:
        # Registrations in several states share a PAN, so they agree with each other.
        rivals = [g['support'] for g in groups if g is not group and (attribute != 'gstin' or gstin_relation(g['value'], group['value']) == 'conflict')]
        confidence = group['support'] * group['support'] / (group['support'] + max(rivals)) if rivals and group['support'] else group['support']
        result.append({'value': group['value'], 'confidence': round(confidence, 2), 'disputed': bool(rivals),
                       'last_seen': max(o[2] for o in group['seen']),
                       'sources': [{'name': source.name, 'status': source.status, 'last_seen': observed, 'weight': round(weight, 2)}
                                   for weight, source, observed, _ in sorted(group['origins'], key=lambda o: -o[0])]})
    result.sort(key=lambda v: -v['confidence'])
    top = result[0]
    origins = len(top['sources'])
    old = min(o[3] for g in groups for o in g['seen']) > STALE_DAYS.get(attribute, 10 ** 6)
    if any(v['disputed'] for v in result):
        state, note = 'disputed', 'Sources disagree. Ask the customer'
    elif top['confidence'] < .4:
        state, note = 'weak', 'Too weak to rely on'
    elif old:
        state, note = 'old', 'Not confirmed recently'
    elif origins >= 2:
        state, note = 'confirmed', f'{origins} independent sources agree'
    else:
        state, note = 'single', 'One source only'
    if attribute == 'gstin' and state != 'disputed' and not gstin_valid(top['value']) and top['value'][:2].isdigit():
        note += '. Check digit does not match, so it may be mistyped'
    return {'attribute': attribute, 'label': label, 'state': state, 'values': result, 'note': note}

"""Work out which company an anonymous website visit came from, if that can be known.

An office IP address is often shared, so its weight is divided by the number of
companies seen on it, and it can never identify a visitor by itself.
"""
from collections import defaultdict

from sqlalchemy import select

from .matching import GENERIC_DOMAINS
from .models import Company, CompanyRecord, RecordLink, WebSession

WEIGHTS = {'domain': .70, 'device': .65, 'ip': .35}
ATTRIBUTE_AT = .60


def attribute_visits(s, session_ids=None):
    """Attribute unresolved visits. Returns {session_id: (company_id or None, confidence, reason)}."""
    visits = list(s.scalars(select(WebSession)))
    known = {kind: defaultdict(set) for kind in WEIGHTS}
    for visit in visits:
        if visit.company_id and visit.confidence >= ATTRIBUTE_AT:
            for kind, value in (('device', visit.device_identifier), ('ip', visit.source_ip)):
                if value:
                    known[kind][value].add(visit.company_id)
    for domain, company_id in s.execute(select(CompanyRecord.domain, RecordLink.company_id).join(RecordLink, RecordLink.record_id == CompanyRecord.id)
                                        .where(CompanyRecord.domain.is_not(None))):
        if domain not in GENERIC_DOMAINS:
            known['domain'][domain].add(company_id)
    result = {}
    for visit in visits:
        if visit.company_id or (session_ids is not None and visit.id not in session_ids):
            continue
        doubt, why = defaultdict(lambda: 1.0), defaultdict(list)
        shared = ''
        for kind, value, words in (('domain', visit.domain, 'signed in with the company email domain'),
                                   ('device', visit.device_identifier, 'same device as an earlier visit'),
                                   ('ip', visit.source_ip, 'same office internet address')):
            companies = known[kind].get(value, set()) if value else set()
            for company_id in companies:
                doubt[company_id] *= 1 - WEIGHTS[kind] / len(companies)
                why[company_id].append(words)
            if kind == 'ip' and len(companies) > 1:
                shared = f'The internet address is shared by {len(companies)} companies'
        ranked = sorted(((1 - d, c) for c, d in doubt.items()), reverse=True)
        clear = ranked and ranked[0][0] >= ATTRIBUTE_AT and (len(ranked) == 1 or ranked[0][0] - ranked[1][0] >= .2)
        if clear:
            confidence, company_id = round(ranked[0][0], 2), ranked[0][1]
            reason = ' and '.join(why[company_id]).capitalize()
            visit.company_id, visit.confidence, visit.resolution_status, visit.resolution_reason = company_id, confidence, 'resolved', reason
            result[visit.id] = (company_id, confidence, reason)
        else:
            reason = shared or ('Not enough to identify the company' if ranked else 'Nothing links this visit to a known company')
            visit.resolution_reason = reason
            result[visit.id] = (None, round(ranked[0][0], 2) if ranked else 0, reason)
    s.flush()
    return result

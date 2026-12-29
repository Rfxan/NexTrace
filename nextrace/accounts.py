"""Start a new company from a source record, or take a wrongly joined record out again."""
import re
from collections import Counter, defaultdict

from sqlalchemy import delete, select, update

from .db import add_entity, among
from .matching import GENERIC_DOMAINS, gstin_relation, gstin_valid
from .models import (BusinessSignal, ChangeLog, Company, CompanyCapability, CompanyOffering, CompanyRecord, CompanyRole, Contact, Entity, GraphEdge,
                     IdentityMatch, Identifier, Location, Opportunity, Order, RecordLink, Source, WebSession, now)
from .pincodes import place_for


def open_account(s, record, reason='New customer: nothing on record looks like this company'):
    """Create a company from one record. Confidence reflects how well that record identifies it."""
    source = s.get(Source, record.source_id)
    own_domain = record.domain if record.domain and record.domain not in GENERIC_DOMAINS else None
    confidence = .9 if gstin_valid(record.gstin) else .75 if record.gstin or own_domain else .6
    from .identity import normalize_name
    company = add_entity(s, Company, legal_name=record.raw_name, normalized_name=normalize_name(record.raw_name),
                         website=f'https://{own_domain}/' if own_domain else None, identity_confidence=confidence,
                         verification_status='synthetic' if source.kind == 'synthetic' else 'unverified', updated_at=record.observed_at)
    link = RecordLink(record_id=record.id, company_id=company.id, confidence=confidence, method='new_account',
                      explanation=reason, confidence_status='probable')
    s.add(link)
    for kind, value in (('gstin', record.gstin), ('domain', own_domain)):
        if value:
            s.add(Identifier(company_id=company.id, source_id=record.source_id, kind=kind, original_value=value, normalized_value=value,
                             verified=False, first_seen=record.observed_at, last_seen=record.observed_at))
    add_location(s, company.id, record)
    s.flush()
    return link


def without_ms(name):
    return re.sub(r'(?i)^\s*(m/s|messrs)\b[.,\s]*', '', name).strip() or name


def best_name(names):
    """The spelling to show: written in normal case, then with its legal form, then the most used. Never an invented one."""
    count = Counter(map(without_ms, names))
    return max(count, key=lambda n: (n not in (n.upper(), n.lower()), bool(re.search(r'(?i)\b(ltd|limited|llp)\b\.?$', n)), count[n], len(n)))


def settle_names(s, company_ids):
    """A page opened from an order takes the best spelling among its records, whichever arrived first."""
    opened = set(s.scalars(select(RecordLink.company_id).where(among(RecordLink.company_id, company_ids), RecordLink.method == 'new_account')))
    names = defaultdict(list)
    for company_id, name in s.execute(select(RecordLink.company_id, CompanyRecord.raw_name).join(CompanyRecord, CompanyRecord.id == RecordLink.record_id)
                                      .where(among(RecordLink.company_id, opened)).order_by(CompanyRecord.id)):
        if name and name != '[redacted]':
            names[company_id].append(name)
    for company_id, found in names.items():
        company, name = s.get(Company, company_id), best_name(found)
        if company.legal_name != name and company.legal_name in {*found, *map(without_ms, found)}:  # never one a person chose
            s.add(ChangeLog(entity_id=company_id, field_name='legal_name', old_value=company.legal_name, new_value=name))
            company.legal_name = name


def add_location(s, company_id, record, kind='recorded_address', address=None, pin=None):
    """Keep each distinct PIN as a location. The first one becomes the main address."""
    if pin is None:
        address, pin = record.raw_address, record.pin_code
    if not pin:
        return None
    known = s.scalar(select(Location).where(Location.company_id == company_id, Location.pin_code == pin).order_by(Location.id).limit(1))
    if known:
        return known
    place = place_for(pin) or {}
    first = s.scalar(select(Location.id).where(Location.company_id == company_id, Location.is_primary.is_(True))) is None
    return add_entity(s, Location, company_id=company_id, source_id=record.source_id, address_type=kind,
                      address_line=address, city=place.get('city'), district=place.get('district'), state=place.get('state'),
                      country='India', pin_code=pin, is_primary=first, confidence=.8, observed_at=record.observed_at)


def provisional(s, company_id):
    """True when the company was opened automatically and nobody has confirmed or enriched it."""
    links = list(s.execute(select(RecordLink.method, RecordLink.confidence_status).where(RecordLink.company_id == company_id)))
    if not any(method == 'new_account' for method, _ in links) or any(status == 'verified' for _, status in links):
        return False
    return not any(s.scalar(select(model.company_id).where(model.company_id == company_id).limit(1)) for model in (CompanyRole, CompanyCapability, CompanyOffering))


def absorb(s, keep, gone, reason):
    """Fold an automatically opened company into another after a record showed they are one."""
    old = s.get(Company, gone)
    name = old.legal_name
    had_primary = s.scalar(select(Location.id).where(Location.company_id == keep, Location.is_primary.is_(True)))
    known_pins = dict(s.execute(select(Location.pin_code, Location.id).where(Location.company_id == keep).order_by(Location.id.desc())).all())
    moved = []
    for place in list(s.scalars(select(Location).where(Location.company_id == gone))):
        if place.pin_code in known_pins:
            for field in (Order.billing_location_id, Order.shipping_location_id):
                s.execute(update(Order).where(field == place.id).values({field: known_pins[place.pin_code]}))
            s.delete(place)
            s.flush()
            s.delete(s.get(Entity, place.id))
            continue
        place.is_primary = place.is_primary and not had_primary
        place.company_id = keep
        moved.append(place.id)
    known = set(s.execute(select(Identifier.kind, Identifier.normalized_value).where(Identifier.company_id == keep)).all())
    for identifier in list(s.scalars(select(Identifier).where(Identifier.company_id == gone))):
        if (identifier.kind, identifier.normalized_value) in known:
            s.delete(identifier)
        else:
            identifier.company_id = keep
    for model in (Contact, WebSession, BusinessSignal):
        for row in s.scalars(select(model).where(model.company_id == gone)):
            row.company_id = keep
            moved.append(row.id)
    records = list(s.scalars(select(RecordLink).where(RecordLink.company_id == gone)))
    for link in records:
        link.company_id = keep
        if link.method == 'new_account':
            link.method, link.explanation = 'matching_rules_v3', reason
        moved.append(link.record_id)
    s.execute(delete(Opportunity).where(Opportunity.company_id == gone))
    s.add(ChangeLog(entity_id=keep, field_name='absorbed_company', old_value={'company_id': gone, 'name': name}, new_value={'reason': reason}))
    s.flush()
    s.delete(old)
    s.flush()
    s.delete(s.get(Entity, gone))
    s.flush()
    from .graph import materialize
    materialize(s, moved)


def detach(s, record_id, explanation):
    """Take a record out of its company and remember why. Returns (old company, order ids)."""
    if not explanation.strip():
        raise ValueError('Say why this record does not belong here')
    link = s.get(RecordLink, record_id)
    if link is None:
        raise ValueError('This record is not joined to a company')
    old = link.company_id
    peers = set(s.scalars(select(RecordLink.record_id).where(RecordLink.company_id == old, RecordLink.record_id != record_id)))
    if not peers:
        raise ValueError('This is the only record for the company, so there is nothing to separate')
    s.delete(link)
    s.flush()
    # Remember the decision, so the same rules cannot join them again.
    for match in s.scalars(select(IdentityMatch).where((IdentityMatch.record_a == record_id) | (IdentityMatch.record_b == record_id))):
        other = match.record_b if match.record_a == record_id else match.record_a
        if other in peers:
            peers.discard(other)
            match.status, match.reviewed_at = 'rejected', now()
            match.reasons = {**match.reasons, 'review_explanation': explanation}
    for peer in peers:
        first, second = sorted((record_id, peer))
        s.add(IdentityMatch(record_a=first, record_b=second, score=0, status='rejected', reviewed_at=now(),
                            reasons={'components': {}, 'gstin_conflict': False, 'name_similarity': 0, 'strong_anchor': False,
                                     'rule': 'Separated by a person', 'review_explanation': explanation}))
    orders = list(s.scalars(select(Order.id).where(Order.record_id == record_id)))
    s.execute(update(GraphEdge).where(GraphEdge.source_entity_id == old, GraphEdge.target_entity_id.in_([record_id, *orders]))
              .values(status='superseded', valid_to=now()))
    s.flush()
    return old, orders


def attach(s, record_id, old, company_id, orders, explanation):
    from .graph import materialize
    from .updates import follow_record
    s.add(ChangeLog(entity_id=record_id, field_name='canonical_company', old_value=old, new_value={'company_id': company_id, 'explanation': explanation}))
    s.flush()
    follow_record(s, record_id)
    materialize(s, [record_id, company_id, *orders])


def split_record(s, record_id, explanation):
    """Undo a wrong join. The record and its orders move to a company of their own."""
    old, orders = detach(s, record_id, explanation)
    link = open_account(s, s.get(CompanyRecord, record_id), 'Separated by a person: ' + explanation)
    link.confidence_status = 'verified'
    attach(s, record_id, old, link.company_id, orders, explanation)
    return old, link.company_id


def move_record(s, record_id, company_id, explanation, *, pair_id=None):
    """Undo a wrong join when we know which company the record really belongs to."""
    pairs = review_pairs(s, record_id, company_id)
    if pair_id is not None:
        pairs = [pair for pair in pairs if pair.id == pair_id]
    if not pairs:
        raise ValueError('Nothing links this record to that company')
    record = s.get(CompanyRecord, record_id)
    peers = s.scalars(select(CompanyRecord).join(RecordLink, RecordLink.record_id == CompanyRecord.id).where(RecordLink.company_id == company_id))
    if any(gstin_relation(record.gstin, p.gstin) == 'conflict' for p in peers):
        raise ValueError('The two GSTINs belong to different businesses, so these cannot be joined')
    old, orders = detach(s, record_id, explanation)
    pairs[0].status, pairs[0].reviewed_at = 'accepted', now()
    pairs[0].reasons = {**pairs[0].reasons, 'rule': 'Moved by a person', 'review_explanation': explanation}
    s.add(RecordLink(record_id=record_id, company_id=company_id, confidence=max(.9, pairs[0].score), method='person', explanation='Moved by a person: ' + explanation,
                     confidence_status='verified'))
    attach(s, record_id, old, company_id, orders, explanation)
    return old, company_id


def review_pairs(s, record_id, company_id):
    """Undecided matches between one record and the records of a company."""
    peers = set(s.scalars(select(RecordLink.record_id).where(RecordLink.company_id == company_id)))
    rows = s.scalars(select(IdentityMatch).where((IdentityMatch.record_a == record_id) | (IdentityMatch.record_b == record_id),
                                                 IdentityMatch.status.in_(('needs_review', 'suggested'))).order_by(IdentityMatch.score.desc(), IdentityMatch.id))
    return [m for m in rows if (m.record_b if m.record_a == record_id else m.record_a) in peers]


def confirm_join(s, record_id, company_id, explanation, *, pair_id=None):
    """A person says this record belongs to this company."""
    from .identity import review_match
    from .updates import follow_record
    pairs = review_pairs(s, record_id, company_id)
    if pair_id is not None:
        pairs = [pair for pair in pairs if pair.id == pair_id]
    if not pairs:
        raise ValueError('This match has already been decided')
    before = s.get(RecordLink, record_id)
    if before is not None and before.company_id != company_id:
        if not provisional(s, before.company_id):
            raise ValueError('Both are established customers. Separate the wrong record from one of them first')
        first, second = s.get(CompanyRecord, pairs[0].record_a), s.get(CompanyRecord, pairs[0].record_b)
        if gstin_relation(first.gstin, second.gstin) == 'conflict':
            raise ValueError('The two GSTINs belong to different businesses, so these cannot be joined')
        pairs[0].status, pairs[0].reviewed_at = 'accepted', now()
        pairs[0].reasons = {**pairs[0].reasons, 'review_explanation': explanation}
        absorb(s, company_id, before.company_id, 'Joined by a person: ' + explanation)
    else:
        review_match(s, pairs[0].id, 'accepted', explanation)
    link = s.get(RecordLink, record_id)
    if link is None or link.company_id != company_id:
        raise ValueError('A different GSTIN on this company prevents the join. Check the GSTIN first')
    link.confidence_status = 'verified'
    follow_record(s, record_id)
    return company_id


def keep_separate(s, record_id, company_id, explanation):
    """A person says these are different businesses. The record gets its own account if it can."""
    if not keep_apart(s, [(record_id, company_id)], explanation):
        raise ValueError('This match has already been decided')
    link = s.get(RecordLink, record_id)
    return link.company_id if link else None


def keep_apart(s, choices, explanation):
    """Settle several (record, company) pairs as different businesses. Returns how many were still open."""
    from .graph import materialize
    from .identity import attach_match_evidence, audit_decision, resolve
    from .updates import follow_record
    settled = []
    for record_id, company_id in choices:
        pairs = review_pairs(s, record_id, company_id)
        for match in pairs:
            audit_decision(s, match)
            match.status, match.reviewed_at = 'rejected', now()
            match.reasons = {**match.reasons, 'review_explanation': explanation}
            attach_match_evidence(s, match, s.get(CompanyRecord, match.record_a), s.get(CompanyRecord, match.record_b))
        if pairs:
            settled.append(record_id)
    if settled:
        resolve(s, open_accounts=True)
        links = [link for link in (s.get(RecordLink, i) for i in dict.fromkeys(settled)) if link]
        for link in links:
            follow_record(s, link.record_id)
        if links:
            materialize(s, [i for link in links for i in (link.record_id, link.company_id)])
    return len(settled)

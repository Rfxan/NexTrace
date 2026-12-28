"""Find, export and delete what is held about one person, and clear data past its keep-until date.

Deletion touches only that person and the companies they are linked to. Business
facts such as orders stay, because an order belongs to the company, not the person.
A customer who trades in their own name is the person, so that customer loses its
name, address and GSTIN too, and only order totals without a name remain.
"""
import re

from sqlalchemy import delete, func, or_, select, update

from .accounts import best_name, open_account
from .identity import normalize_name
from .matching import GENERIC_DOMAINS, clean_phone
from .models import (ActivityEvent, BusinessSignal, ChangeLog, Company, CompanyRecord, Contact, Entity, Evidence, IdentityMatch, IdentityMatchEvidence, Identifier,
                     Location, Opportunity, OpportunityEvidence, Order, PrivacyRequest, ProjectRequirement, ProspectRecommendation, RecordLink, RequirementProductMatch,
                     Source, WebSession, now)

REMOVED = '[removed on request]'
REGISTERED = re.compile(r'(?i)\b(ltd|limited|llp|pvt|private|inc|corp|corporation|govt|government|university|college|institute)\b')


def own_name(record):
    """Whether this customer may be a person trading in their own name. Inside a GSTIN, the PAN's fourth letter marks a person or a family."""
    return bool(record.raw_name) and record.raw_name != '[redacted]' and not REGISTERED.search(record.raw_name) and (not record.gstin or record.gstin[5:6] in 'PH')


def locate(s, query):
    return [dict(contact_id=x.id, name=x.full_name, email=x.work_email, phone=x.phone)
            for x in s.scalars(select(Contact).where(or_(Contact.work_email == query, Contact.phone == query, Contact.full_name == query)))]


def visits_from(s, query):
    """Website visits made from this device ID or IP address. Both can identify a person."""
    return list(s.scalars(select(WebSession).where(or_(func.lower(WebSession.device_identifier) == query.strip().lower(), WebSession.source_ip == query.strip()))))


def find_person(s, query):
    """Everything stored about a person, by exact name, email, phone number, device ID or IP address."""
    query = query.strip()
    if len(query) < 3:
        return []
    low, digits = query.casefold(), clean_phone(query) if re.fullmatch(r'[+\d][\d\s\-()]{7,}', query) else None
    company_names = dict(s.execute(select(Company.id, Company.legal_name)).all())
    sources = dict(s.execute(select(Source.id, Source.name)).all())

    def same(name, email, phone):
        return (name or '').casefold() == low or (email or '').casefold() == low or bool(digits and phone and clean_phone(phone) == digits)
    found, linked = [], dict(s.execute(select(RecordLink.record_id, RecordLink.company_id)).all())
    for c in s.scalars(select(Contact)):
        if same(c.full_name, c.work_email, c.phone):
            visits = len(list(s.scalars(select(WebSession.id).where(WebSession.contact_id == c.id))))
            found.append({'kind': 'contact', 'customer': None, 'company_id': c.company_id, 'id': c.id, 'name': c.full_name, 'email': c.work_email, 'phone': c.phone, 'role': c.designation,
                          'company': company_names.get(c.company_id), 'source': sources[c.source_id], 'purpose': c.purpose, 'keep_until': c.retain_until, 'visits': visits})
    named = {(f['company_id'], f['name'].casefold()) for f in found if f['name']}
    for r in s.scalars(select(CompanyRecord)):
        # A contact with the same name as their own shop is that customer, whichever detail was typed.
        theirs = own_name(r) and (r.raw_name.casefold() == low or (linked.get(r.id), r.raw_name.casefold()) in named)
        if theirs or same(None, r.raw_email, r.raw_phone):
            found.append({'kind': 'record', 'customer': 'theirs' if theirs else 'maybe' if own_name(r) else None, 'company_id': linked.get(r.id), 'id': r.id, 'name': r.raw_name, 'email': r.raw_email, 'phone': r.raw_phone, 'role': None,
                          'company': company_names.get(linked.get(r.id)), 'source': sources[r.source_id], 'purpose': 'Match orders to the right customer',
                          'keep_until': None, 'visits': 0})
    if visits := visits_from(s, query):
        by_ip = visits[0].source_ip == query
        found.append({'kind': 'address' if by_ip else 'device', 'customer': None, 'company_id': None, 'id': 0, 'name': query, 'email': None, 'phone': None, 'role': None,
                      'company': ', '.join(sorted({company_names[v.company_id] for v in visits if v.company_id})) or None,
                      'source': ', '.join(sorted({sources[v.source_id] for v in visits})), 'purpose': visits[0].purpose,
                      'keep_until': max(v.retain_until for v in visits), 'visits': len(visits)})
    return found


def mentions(text, value):
    return re.search(r'(?<![\w@.])' + re.escape(value) + r'(?![\w@])', text or '', re.IGNORECASE) is not None


def drop_visits(s, sessions):
    """Delete visits with their events. Returns recommendations that relied on them."""
    entities = []
    for web in sessions:
        entities += list(s.scalars(select(ActivityEvent.id).where(ActivityEvent.session_id == web.id))) + [web.id]
    used = set(s.scalars(select(OpportunityEvidence.opportunity_id).join(Evidence, Evidence.id == OpportunityEvidence.evidence_id)
                         .where(Evidence.entity_id.in_(entities)))) if entities else set()
    for web in sessions:
        s.execute(delete(ActivityEvent).where(ActivityEvent.session_id == web.id))
        s.delete(web)
    s.flush()
    s.execute(delete(Entity).where(Entity.id.in_(entities)))
    return used


def erase(s, contacts, records, identifiers, visits=(), near=()):
    """Remove people and every copy of their details, also around the entities in near. Returns (visits removed, companies affected)."""
    companies = {c.company_id for c in contacts if c.company_id}
    ids = {c.id for c in contacts}
    sessions = list(s.scalars(select(WebSession).where(WebSession.contact_id.in_(ids)))) if ids else []
    # Visits without a sign-in, from a device only this person signed in on, are theirs too.
    devices = {w.device_identifier for w in sessions if w.device_identifier}
    if devices:
        shared = set(s.scalars(select(WebSession.device_identifier).where(WebSession.device_identifier.in_(devices), WebSession.contact_id.not_in(ids))))
        sessions += list(s.scalars(select(WebSession).where(WebSession.device_identifier.in_(devices - shared), WebSession.contact_id.is_(None))))
    sessions += [w for w in visits if w not in sessions]
    companies |= {w.company_id for w in sessions if w.company_id}
    used = drop_visits(s, sessions)
    precise = [v for v in identifiers if '@' in v or re.fullmatch(r'(?i)\d\d[a-z]{5}\d{4}[a-z][0-9a-z]{3}', v) or len(clean_phone(v)) >= 8 and not re.search('[a-z]{3}', v.lower())]
    names = [v for v in identifiers if v not in precise]
    touched = {r.id for r in records}
    for r in s.scalars(select(CompanyRecord)):
        own = r.id in touched
        if any((r.raw_email or '').casefold() == v.casefold() for v in precise):
            # A shared company domain is a business fact; only the person's own address goes.
            r.raw_email, own = None, True
            if r.domain in GENERIC_DOMAINS:
                r.domain = None
        if r.raw_phone and any(clean_phone(r.raw_phone) == clean_phone(v) for v in precise if '@' not in v):
            r.raw_phone, r.phone, own = None, None, True
        if any((r.raw_name or '').casefold() == v.casefold() for v in names) or own and any(mentions(r.raw_name, v) for v in names):
            r.raw_name, r.normalized_name, own = '[redacted]', 'redacted', True
        if any(mentions(r.raw_address, v) for v in identifiers):
            r.raw_address, own = None, True
        if own:
            touched.add(r.id)
    companies |= set(s.scalars(select(RecordLink.company_id).where(RecordLink.record_id.in_(touched)))) if touched else set()
    related = touched | companies | ids | set(near)
    if touched:  # delivery addresses kept for this person's orders while they wait for a decision
        s.execute(delete(ChangeLog).where(ChangeLog.field_name == 'waiting_delivery', ChangeLog.entity_id.in_(select(Order.id).where(Order.record_id.in_(touched)))),
                  execution_options={'synchronize_session': False})
    for model, fields in ((Evidence, ('observed_value', 'supporting_text')), (ChangeLog, ('old_value', 'new_value')),
                          (Identifier, ('original_value', 'normalized_value'))):
        for row in list(s.scalars(select(model))):
            text = ' '.join(str(getattr(row, f) or '') for f in fields)
            owner = row.company_id if model is Identifier else row.entity_id
            # Names are only removed near this person: another customer may share a common name.
            if any(mentions(text, v) for v in precise) or owner in related and any(mentions(text, v) for v in names):
                if model is Evidence:
                    used |= set(s.scalars(select(OpportunityEvidence.opportunity_id).where(OpportunityEvidence.evidence_id == row.id)))
                    if s.scalar(select(ProjectRequirement.id).where(ProjectRequirement.evidence_id == row.id).limit(1)) or \
                            s.scalar(select(RequirementProductMatch.id).where(RequirementProductMatch.evidence_id == row.id).limit(1)):
                        row.supporting_text = REMOVED
                        row.observed_value = REMOVED
                        continue
                    s.execute(delete(IdentityMatchEvidence).where(IdentityMatchEvidence.evidence_id == row.id))
                s.delete(row)
    s.flush()
    for contact in contacts:
        s.delete(contact)
    s.flush()
    s.execute(delete(Entity).where(Entity.id.in_(ids)))
    # Recommendations that used the deleted data go, along with their history. Others stay.
    companies |= set(s.scalars(select(Opportunity.company_id).where(Opportunity.id.in_(used)))) if used else set()
    s.execute(delete(Opportunity).where(Opportunity.id.in_(used)))
    s.add(PrivacyRequest(deleted_contacts=len(contacts), redacted_sessions=len(sessions)))
    s.flush()
    return len(sessions), sorted(companies)


def delete_individual(s, contact_id):
    contact = s.get(Contact, contact_id)
    if contact is None:
        raise ValueError('Unknown contact')
    identifiers = [v for v in (contact.work_email, contact.phone, contact.full_name) if v]
    visits, companies = erase(s, [contact], [], identifiers)
    return {'deleted_contacts': 1, 'deleted_sessions': visits, 'company_ids': companies}


def own_customers(s, records):
    """For customers who are this person: the companies, every way they were written down, and the companies nobody else is part of."""
    for r in records:
        if s.get(RecordLink, r.id) is None:  # still waiting in Review, and its orders must keep counting
            open_account(s, r)
    companies = set(s.scalars(select(RecordLink.company_id).where(RecordLink.record_id.in_([r.id for r in records]))))
    if s.scalar(select(Order.id).where(Order.seller_company_id.in_(companies)).limit(1)):
        raise ValueError('This is your own business, so its orders depend on it')
    everyone = s.execute(select(CompanyRecord, RecordLink.company_id).join(RecordLink, RecordLink.record_id == CompanyRecord.id).where(RecordLink.company_id.in_(companies))).all()
    theirs = [r for r, _ in everyone if own_name(r) or r in records]
    return companies, theirs, companies - {company for r, company in everyone if r not in theirs}


def close_customers(s, companies, records, closed):
    """Blank the records of a person who was the customer. Their orders keep counting under no name."""
    ids = [r.id for r in records]
    for r in records:
        r.raw_name, r.normalized_name, r.external_key = '[redacted]', 'redacted', f'removed-{r.id}'  # a later order starts afresh
        r.raw_gstin = r.gstin = r.raw_email = r.domain = r.raw_phone = r.phone = r.raw_address = None
    quiet = {'synchronize_session': False}
    s.execute(update(Order).where(Order.record_id.in_(ids)).values(invoice_gstin=None), execution_options=quiet)
    s.execute(update(RecordLink).where(RecordLink.record_id.in_(ids)).values(explanation=REMOVED), execution_options=quiet)
    matches = select(IdentityMatch.id).where(or_(IdentityMatch.record_a.in_(ids), IdentityMatch.record_b.in_(ids)))
    s.execute(delete(IdentityMatchEvidence).where(IdentityMatchEvidence.match_id.in_(matches)), execution_options=quiet)
    s.execute(delete(IdentityMatch).where(IdentityMatch.id.in_(matches)), execution_options=quiet)
    for company in s.scalars(select(Company).where(Company.id.in_(companies))):
        if company.id not in closed:  # a registered company shares this page, so its own name stays
            company.legal_name = best_name(list(s.scalars(select(CompanyRecord.raw_name).join(RecordLink, RecordLink.record_id == CompanyRecord.id)
                                                          .where(RecordLink.company_id == company.id, CompanyRecord.id.not_in(ids), CompanyRecord.raw_name.is_not(None)))) or ['Unnamed customer'])
            company.normalized_name = normalize_name(company.legal_name)
            continue
        company.legal_name, company.normalized_name, company.status = 'Removed customer', 'removed', 'removed'
        company.website = company.description = None
    s.execute(update(Location).where(Location.company_id.in_(closed)).values(address_line=None), execution_options=quiet)
    s.execute(delete(Identifier).where(Identifier.company_id.in_(closed)), execution_options=quiet)
    s.execute(delete(Opportunity).where(Opportunity.company_id.in_(closed)), execution_options=quiet)
    s.execute(update(BusinessSignal).where(BusinessSignal.company_id.in_(closed)).values(title=REMOVED, description=REMOVED, source_url=''), execution_options=quiet)
    s.execute(update(ProspectRecommendation).where(ProspectRecommendation.company_id.in_(closed)).values(explanation=REMOVED, strengths=[], limitations=[]), execution_options=quiet)


def delete_person(s, query, whole=False):
    """Delete everything find_person shows for this query. With whole, a customer found by phone or email who trades in their own name goes too."""
    found = find_person(s, query)
    if not found:
        raise ValueError('Nothing is stored about this person')
    contacts = [s.get(Contact, f['id']) for f in found if f['kind'] == 'contact']
    records = [s.get(CompanyRecord, f['id']) for f in found if f['kind'] == 'record']
    identifiers = {query.strip()} | {v for c in contacts for v in (c.work_email, c.phone, c.full_name) if v}
    theirs = [s.get(CompanyRecord, f['id']) for f in found if f['kind'] == 'record' and (f['customer'] == 'theirs' or whole and f['customer'] == 'maybe')]
    owned, near, visits = set(), set(), visits_from(s, query)
    if theirs:
        owned, theirs, closed = own_customers(s, theirs)
        records = list({r.id: r for r in [*records, *theirs]}.values())
        places = s.execute(select(Location.id, Location.address_line).where(Location.company_id.in_(closed))).all()
        near = {i for i, _ in places} | set(s.scalars(select(Order.id).where(Order.record_id.in_([r.id for r in theirs]))))
        contacts += [c for c in s.scalars(select(Contact).where(Contact.company_id.in_(closed))) if c not in contacts]
        visits += [w for w in s.scalars(select(WebSession).where(WebSession.company_id.in_(closed))) if w not in visits]
        identifiers |= {v for c in contacts for v in (c.work_email, c.phone, c.full_name) if v} | {line for _, line in places if line}
        identifiers |= {v for r in theirs for v in (r.raw_name, r.raw_gstin, r.gstin, r.raw_email, r.raw_phone, r.raw_address) if v}
    visits, companies = erase(s, contacts, records, sorted(identifiers), visits, near)
    if theirs:
        close_customers(s, owned, theirs, closed)
        s.flush()
    return {'deleted_contacts': len(contacts), 'cleaned_records': len(records), 'deleted_visits': visits, 'company_ids': companies,
            'closed': sorted(closed) if theirs else [], 'identifiers': sorted(identifiers)}


def purge_expired(s, as_of):
    """Delete people and visits kept past their date."""
    contacts = list(s.scalars(select(Contact).where(Contact.retain_until < as_of)))
    identifiers = sorted({v for c in contacts for v in (c.work_email, c.phone, c.full_name) if v})
    visits, companies = erase(s, contacts, [], identifiers) if contacts else (0, [])
    old = list(s.scalars(select(WebSession).where(WebSession.retain_until < as_of)))
    used = drop_visits(s, old) if old else set()
    affected = set(companies) | (set(s.scalars(select(Opportunity.company_id).where(Opportunity.id.in_(used)))) if used else set())
    s.execute(delete(Opportunity).where(Opportunity.id.in_(used)))
    s.flush()
    return {'deleted_contacts': len(contacts), 'deleted_visits': visits + len(old), 'company_ids': sorted(affected)}

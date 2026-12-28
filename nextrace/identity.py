"""Resolve source records into companies, with an explanation kept for every decision.

The pairwise rules live in matching.py. This module applies them to stored records.
"""
import json
import re
from collections import defaultdict
from sqlalchemy import select
from .db import among
from .matching import GENERIC_DOMAINS, JOIN_AT, blocks, clean_phone, decide, gstin_relation, gstin_valid
from .models import (CompanyRecord, RecordLink, IdentityMatch, Company, ChangeLog,
                     IdentityMatchEvidence, Evidence, GraphEdge, Source, now)
from .provenance import observe

THRESHOLDS = {'accept': JOIN_AT}

def normalize_name(value):
    value = re.sub(r'\b(private|pvt|limited|ltd)\b', '', (value or '').lower())
    return re.sub(r'[^a-z0-9]', '', value) or ''.join(value.split())  # a name in Hindi or Tamil is kept as written

def normalize_phone(value):
    normalized=re.sub(r'[^a-z0-9]', '', (value or '').lower())
    return clean_phone(normalized) if normalized.isdigit() else normalized

compare = decide

def conflicting(record, others):
    return any(gstin_relation(record.gstin, other.gstin) == 'conflict' for other in others)

def resolve(session, open_accounts=False, arrived=None):
    """Link unresolved records to companies, strongest evidence first.

    Only records sharing a detail are compared. Records are grouped as a whole batch,
    so the order they arrive in does not decide the result. With open_accounts, a group
    that belongs to no known company starts a new one. Decisions made by a person, and
    established companies, are never overridden. With arrived, records already waiting are
    compared with those new records only, since the rest was settled before. Returns {record_id: outcome} where the
    outcome is 'joined', 'opened', 'review' or 'unknown'.
    """
    records = {r.id: r for r in session.scalars(select(CompanyRecord).order_by(CompanyRecord.id))}
    linked = dict(session.execute(select(RecordLink.record_id, RecordLink.company_id)).all())
    waiting = [i for i in records if i not in linked]
    if not waiting:
        return {}
    index = defaultdict(set)
    for record in records.values():
        for key in blocks(record):
            index[key].add(record.id)
    decided = {(x.record_a, x.record_b): x for x in session.scalars(select(IdentityMatch).where(
        among(IdentityMatch.record_a, waiting) | among(IdentityMatch.record_b, waiting)))}
    fresh, pairs, recorded = set(waiting), {}, []
    compared = defaultdict(set)
    for first, second in decided:
        compared[first].add(second)
        compared[second].add(first)
    for record_id in waiting:
        others = set().union(*(index[key] for key in blocks(records[record_id]))) - {record_id}
        if arrived is not None and record_id not in arrived:
            others &= arrived | compared[record_id]
        for other in others:
            pair = min(record_id, other), max(record_id, other)
            if pair in pairs or (other in fresh and not open_accounts):
                continue
            match = decided.get(pair)
            if match is None:
                score, status, reasons = compare(records[pair[0]], records[pair[1]])
                if status == 'rejected' and not set(reasons['shared']) - {'pin', 'address'} and reasons['name_match'] not in ('same', 'close'):
                    continue  # neighbours with nothing else in common are not worth recording
                match = IdentityMatch(record_a=pair[0], record_b=pair[1], score=score, status=status, reasons=reasons)
                recorded.append((match, records[pair[0]], records[pair[1]]))
            pairs[pair] = match
    record_new_matches(session, recorded)

    # Each group is either a known company with all its records, or records still waiting.
    group = {i: ('company', linked[i]) if i in linked else ('record', i) for i in records}
    members = defaultdict(set)
    for record_id, name in group.items():
        members[name].add(record_id)
    kept_apart = {pair for pair, match in pairs.items() if match.status == 'rejected' and match.reviewed_at}
    kept_apart |= {tuple(x) for x in session.execute(select(IdentityMatch.record_a, IdentityMatch.record_b)
                   .where(IdentityMatch.status == 'rejected', IdentityMatch.reviewed_at.is_not(None)))}
    accepted = sorted((x for x in pairs.items() if x[1].status == 'accepted'), key=lambda x: (-x[1].score, x[0]))
    from .accounts import absorb, open_account, provisional
    for (first, second), match in accepted:
        a, b = group[first], group[second]
        if a == b:
            continue
        problem = None
        if any(conflicting(records[x], [records[y] for y in members[b]]) for x in members[a]):
            problem = 'A joined record has a different GSTIN'
        elif any((min(x, y), max(x, y)) in kept_apart for x in members[a] for y in members[b]):
            problem = 'A person decided these are different companies'
        elif not {'gstin', 'phone'} & {*match.reasons.get('shared', []), *(['gstin'] if match.reasons.get('gstin_match') in ('same', 'same_pan') else [])} and any(
                (m := pairs.get((min(x, y), max(x, y)))) and m.status != 'accepted' and m.reasons.get('apart') and {'mailbox', 'domain'} & set(m.reasons['shared'])
                for x in members[a] for y in members[b]):
            problem = 'Same name and email, but another record here has a different phone and address'
        elif a[0] == b[0] == 'company':
            # A company opened automatically can give way. Two established ones need a person.
            if provisional(session, a[1]) and not provisional(session, b[1]):
                a, b = b, a
            if provisional(session, b[1]):
                absorb(session, a[1], b[1], match.reasons.get('rule', ''))
            else:
                problem = 'Matches more than one company'
        if problem:
            if not match.reviewed_at:
                match.status, match.reasons = 'needs_review', {**match.reasons, 'rule': problem}
                attach_match_evidence(session, match, records[first], records[second])
            continue
        if b[0] == 'company' and a[0] == 'record':
            a, b = b, a
        for record_id in members[b]:
            group[record_id] = a
        members[a] |= members.pop(b)

    def only_by_name(match):
        # Two names alike but two phone numbers: worth asking, not worth holding back a customer's orders.
        first, second = records[match.record_a], records[match.record_b]
        return not set(match.reasons['shared']) - {'pin'} and first.phone and second.phone and match.reasons.get('gstin_match') in ('unknown', 'conflict')

    unsure = defaultdict(set)
    for (first, second), match in pairs.items():
        if match.status == 'needs_review' and not only_by_name(match):
            unsure[first].add(second)
            unsure[second].add(first)

    def link(record_id, company_id):
        best = max((m for p, m in pairs.items() if m.status == 'accepted' and record_id in p and group[p[0]] == group[p[1]]),
                   key=lambda m: (m.score, -m.id))
        session.add(RecordLink(record_id=record_id, company_id=company_id, confidence=best.score, method='matching_rules_v3',
                               explanation=best.reasons.get('rule', ''), confidence_status='verified' if best.reviewed_at else 'probable'))

    outcome, settled = {}, set()
    for record_id in waiting:
        if group[record_id][0] == 'company':
            link(record_id, group[record_id][1])
            outcome[record_id] = 'joined'
    settled = {name for name in members if name[0] == 'company'}
    fullness = lambda i: (gstin_valid(records[i].gstin), sum(bool(v) for v in (records[i].gstin, records[i].phone, records[i].raw_email, records[i].raw_address, records[i].pin_code)), -i)
    # When two groups claim one GSTIN, the one with more agreeing records is its owner; the other waits for a person.
    first_come = lambda n: (any(gstin_valid(records[i].gstin) for i in members[n]), len(members[n]), max(map(fullness, members[n])))
    for name in sorted((n for n in members if n[0] == 'record'), key=first_come, reverse=True):
        ids = sorted(members[name], key=fullness, reverse=True)
        main = records[ids[0]]
        doubts = [(i, other) for i in ids for other in unsure[i] if group[other] in settled]
        registered_elsewhere = any(records[i].gstin and gstin_relation(records[i].gstin, records[o].gstin) in ('same', 'same_pan', 'typo') for i, o in doubts)
        usable = main.gstin or main.phone or main.raw_email or main.domain and main.domain not in GENERIC_DOMAINS
        # A business with its own valid GSTIN is a company even if it resembles another one.
        if open_accounts and main.raw_name and usable and (not doubts or gstin_valid(main.gstin) and not registered_elsewhere):
            company_id = open_account(session, main).company_id
            outcome[main.id] = 'opened'
            for record_id in ids[1:]:
                link(record_id, company_id)
                outcome[record_id] = 'joined'
            settled.add(name)
        else:
            outcome.update({i: 'review' if unsure[i] else 'unknown' for i in ids})
    session.flush()
    if 'opened' in outcome.values() and len(outcome) > len([x for x in outcome.values() if x in ('joined', 'opened')]):
        outcome.update(resolve(session, open_accounts, arrived))  # a company opened just now may settle the rest
    return outcome

def review_match(session, match_id, decision, explanation):
    """Manual pair decision. Conflicting GSTINs need upstream correction before a link."""
    if decision not in ('accepted','rejected') or not explanation.strip():
        raise ValueError('A decision and explanation are required')
    match=session.get(IdentityMatch,match_id)
    if match is None:
        raise ValueError('Unknown match')
    a=session.get(CompanyRecord,match.record_a)
    b=session.get(CompanyRecord,match.record_b)
    if decision=='accepted' and gstin_relation(a.gstin,b.gstin)=='conflict':
        raise ValueError('Reconcile conflicting GSTINs in the source before accepting')
    if decision=='accepted':
        la=session.get(RecordLink,a.id)
        lb=session.get(RecordLink,b.id)
        if la and lb and la.company_id!=lb.company_id:
            raise ValueError('Established canonical companies require explicit reassignment before accepting')
        company_id=la.company_id if la else lb.company_id if lb else None
        if company_id:
            cluster=list(session.scalars(select(CompanyRecord).join(RecordLink,RecordLink.record_id==CompanyRecord.id)
                .where(RecordLink.company_id==company_id)))
            if any(conflicting(r,cluster+[a,b]) for r in cluster+[a,b]):
                raise ValueError('Reconcile all conflicting cluster identifiers before accepting')
            for link in (la,lb):
                if link and link.confidence_status=='uncertain':
                    session.add(ChangeLog(entity_id=link.record_id,field_name='canonical_link_confidence_status',
                        old_value=link.confidence_status,new_value='verified'))
                    link.confidence_status='verified'
    if decision=='rejected':
        la=session.get(RecordLink,a.id)
        lb=session.get(RecordLink,b.id)
        if la and lb and la.company_id==lb.company_id:
            raise ValueError('Already-linked records require an explicit unlink operation before rejection')
    audit_decision(session,match)
    match.status=decision
    match.reviewed_at=now()
    match.reasons={**match.reasons,'review_explanation':explanation}
    session.flush()
    attach_match_evidence(session,match,a,b)
    resolve(session)
    from .graph import materialize
    materialize(session,[a.id,b.id])


def audit_decision(s, match):
    s.add(ChangeLog(entity_id=match.record_a,field_name=f'identity_match:{match.id}',
        old_value={'status':match.status,'score':match.score,'reasons':match.reasons,'reviewed_at':match.reviewed_at},
        new_value={'operation':'re-evaluate or review','record_b':match.record_b}))


def signed(match):
    return json.dumps({'match_id':match.id,'status':match.status,'score':match.score,'reasons':match.reasons},sort_keys=True)


def edge_status(match):
    return 'rejected' if match.status=='rejected' else 'uncertain' if match.status!='accepted' else 'probable'


def record_new_matches(s, found):
    """Evidence and graph links for pairs compared for the first time, written together."""
    s.add_all(match for match,_,_ in found)
    s.flush()
    kinds={x.id:x.kind for x in s.scalars(select(Source))}
    rows=[]
    for match,a,b in found:
        signature=signed(match)
        for record in (a,b):
            rows.append((match,a,b,Evidence(entity_id=record.id,source_id=record.source_id,attribute_name='identity_decision',observed_value=signature,
                supporting_text=f'Compared source records {a.id} and {b.id}. '+signature,confidence=match.score,
                verification_status='synthetic' if kinds[record.source_id]=='synthetic' else 'inferred',
                observed_at=record.observed_at,first_seen=record.imported_at,last_seen=record.imported_at)))
    s.add_all(evidence for *_,evidence in rows)
    s.flush()
    for match,a,b,evidence in rows:
        s.add(IdentityMatchEvidence(match_id=match.id,evidence_id=evidence.id))
        s.add(GraphEdge(source_entity_id=a.id,target_entity_id=b.id,relationship_type='IDENTITY_CANDIDATE',evidence_id=evidence.id,
            confidence=match.score,confidence_status=edge_status(match),first_seen=min(a.observed_at,b.observed_at),last_seen=max(a.observed_at,b.observed_at)))
    s.flush()


def attach_match_evidence(s, match, a, b):
    s.flush()
    signature=signed(match)
    current_edges=[]
    for record in (a,b):
        evidence=observe(s,record.id,record.source_id,'identity_decision',signature,
            f'Compared source records {a.id} and {b.id}. '+signature,match.score,
            record.observed_at,record.imported_at,record.imported_at,inferred=True)
        if s.get(IdentityMatchEvidence,(match.id,evidence.id)) is None:
            s.add(IdentityMatchEvidence(match_id=match.id,evidence_id=evidence.id))
        confidence_status=edge_status(match)
        edge=s.scalar(select(GraphEdge).where(GraphEdge.source_entity_id==a.id,GraphEdge.target_entity_id==b.id,
            GraphEdge.relationship_type=='IDENTITY_CANDIDATE',GraphEdge.evidence_id==evidence.id))
        if edge is None:
            s.add(GraphEdge(source_entity_id=a.id,target_entity_id=b.id,relationship_type='IDENTITY_CANDIDATE',
                evidence_id=evidence.id,confidence=match.score,confidence_status=confidence_status,
                first_seen=min(a.observed_at,b.observed_at),last_seen=max(a.observed_at,b.observed_at)))
        else:
            edge.confidence_status=confidence_status
            edge.confidence=match.score
        s.flush()
        current_edges.extend(s.scalars(select(GraphEdge.id).where(GraphEdge.source_entity_id==a.id,
            GraphEdge.target_entity_id==b.id,GraphEdge.relationship_type=='IDENTITY_CANDIDATE',
            GraphEdge.evidence_id==evidence.id)))
    for previous in s.scalars(select(GraphEdge).where(GraphEdge.source_entity_id==a.id,GraphEdge.target_entity_id==b.id,
        GraphEdge.relationship_type=='IDENTITY_CANDIDATE',GraphEdge.id.not_in(current_edges),GraphEdge.status=='active')):
        previous.status='superseded'
        previous.valid_to=now()
    s.flush()


def enrich_identity_provenance(s):
    for match in s.scalars(select(IdentityMatch)):
        attach_match_evidence(s,match,s.get(CompanyRecord,match.record_a),s.get(CompanyRecord,match.record_b))
    for link in s.scalars(select(RecordLink)):
        record=s.get(CompanyRecord,link.record_id)
        observe(s,record.id,record.source_id,'canonical_identity',str(link.company_id),
            link.explanation,link.confidence,record.observed_at,record.imported_at,record.imported_at,inferred=True)


def revalidate_changed_records(s, record_ids):
    """Keep original mappings, expose conflicts and remove uncertain links from current analytics."""
    for record_id in record_ids:
        record=s.get(CompanyRecord,record_id)
        for match in s.scalars(select(IdentityMatch).where((IdentityMatch.record_a==record_id)|(IdentityMatch.record_b==record_id))):
            a=s.get(CompanyRecord,match.record_a)
            b=s.get(CompanyRecord,match.record_b)
            audit_decision(s,match)
            score,status,reasons=compare(a,b)
            # A source change invalidates a prior human acceptance until reviewed again.
            if match.reviewed_at and match.status=='accepted':
                status='needs_review'
                reasons['previous_manual_review']='Source changed after the recorded review'
            elif match.reviewed_at and match.status=='rejected':
                status='rejected'
            match.score,match.status,match.reasons=score,status,reasons
            attach_match_evidence(s,match,a,b)
        link=s.get(RecordLink,record_id)
        if link:
            peers=list(s.scalars(select(CompanyRecord).join(RecordLink,RecordLink.record_id==CompanyRecord.id)
                .where(RecordLink.company_id==link.company_id,CompanyRecord.id!=record_id)))
            conflicts=[p.id for p in peers if gstin_relation(record.gstin,p.gstin)=='conflict']
            matches=[compare(record,p)[1] for p in peers]
            questionable=bool(conflicts) or (peers and 'accepted' not in matches)
            if questionable:
                s.add(ChangeLog(entity_id=record_id,field_name='canonical_link_confidence_status',
                    old_value=link.confidence_status,new_value='uncertain'))
                link.confidence_status='uncertain'
    s.flush()

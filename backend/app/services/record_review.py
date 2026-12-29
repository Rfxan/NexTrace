"""Read-only comparisons and guarded preparation of a human identity decision."""
import hashlib
import json
from types import SimpleNamespace

from sqlalchemy import select

from nextrace import accounts, identity, matching, models as m
from .workspace_service import Workspace, COMPLETED, TRUSTED

# The workspace's record directory is shared. Never include another supplier's sales.
DIRECTORY = """SELECT r.id,r.raw_name name,r.gstin,r.raw_phone phone,r.raw_email email,r.domain,
 r.raw_address address,r.pin_code pin,s.name source,l.company_id,c.legal_name company,
 c.industry,(SELECT city FROM locations WHERE company_id=c.id ORDER BY is_primary DESC,id LIMIT 1) city,
 l.explanation,l.method,l.confidence_status
 FROM company_records r JOIN sources s ON r.source_id=s.id
 LEFT JOIN record_links l ON l.record_id=r.id LEFT JOIN companies c ON c.id=l.company_id
 WHERE julianday(r.observed_at)<=julianday(:now)
 AND (c.id IS NULL OR (c.status!='removed' AND c.id!=COALESCE(:seller,-1)))"""


def directory(w, clause='', **params):
    return w.rows(DIRECTORY + clause, seller=w.seller_id, now=w.as_of, **params)


def search(w, query, joined=False, offset=0):
    term = query.strip().lower()
    clause = """ AND (instr(lower(coalesce(r.raw_name,'')),:q) OR instr(lower(c.legal_name),:q)
      OR instr(lower(r.gstin),:q) OR instr(lower(r.raw_email),:q) OR instr(lower(r.domain),:q)
      OR instr(r.pin_code,:q) OR instr(r.raw_phone,:q) OR (:phone!='' AND instr(r.phone,:phone)))"""
    if joined:
        clause += ' AND EXISTS (SELECT 1 FROM record_links p WHERE p.company_id=c.id AND p.record_id!=r.id)'
    rows = directory(w, clause + ' ORDER BY c.legal_name,r.raw_name,r.id LIMIT 21 OFFSET :start',
                     q=term, phone=matching.clean_phone(term), start=offset)
    return dict(items=rows[:20], more=len(rows)>20)


def joined_groups(w, query='', count_filter='all', offset=0):
    """Group joined records (>= 2 linked records) by consolidated customer profile."""
    term = (query or '').strip().lower()
    phone = matching.clean_phone(term)
    rows = directory(w, """ AND c.id IS NOT NULL
        AND EXISTS (SELECT 1 FROM record_links p WHERE p.company_id=c.id AND p.record_id!=r.id)
        ORDER BY c.legal_name, r.id""")
    grouped = {}
    for row in rows:
        cid = row['company_id']
        if cid not in grouped:
            grouped[cid] = {
                'company_id': cid,
                'company': row['company'] or row['name'] or f'Customer #{cid}',
                'city': row['city'],
                'industry': row['industry'],
                'records': [],
                'sources': set(),
                'needs_review': False,
                'statuses': set(),
            }
        g = grouped[cid]
        g['records'].append(row)
        g['sources'].add(row['source'])
        if row['confidence_status']:
            g['statuses'].add(row['confidence_status'])
        if row['confidence_status'] in ('uncertain', 'needs_review'):
            g['needs_review'] = True

    all_groups = []
    for g in grouped.values():
        if term:
            haystack = ' '.join([
                g['company'] or '',
                g['city'] or '',
                *[
                    f"{r['name'] or ''} {r['gstin'] or ''} {r['phone'] or ''} {r['email'] or ''} {r['domain'] or ''} {r['pin'] or ''} {r['source'] or ''}"
                    for r in g['records']
                ],
            ]).lower()
            phone_match = bool(phone) and any(phone in matching.clean_phone(r['phone'] or '') for r in g['records'])
            if term not in haystack and not phone_match:
                continue
        all_groups.append({
            'company_id': g['company_id'],
            'company': g['company'],
            'city': g['city'],
            'industry': g['industry'],
            'record_count': len(g['records']),
            'source_count': len(g['sources']),
            'sources': sorted(g['sources']),
            'needs_review': g['needs_review'],
            'verification_status': 'Needs review' if g['needs_review'] else ('Verified' if 'verified' in g['statuses'] else 'Probable'),
            'records': g['records'],
        })

    all_groups.sort(key=lambda x: (-x['record_count'], (x['company'] or '').lower(), x['company_id']))
    counts = {
        'all': len(all_groups),
        'two': sum(1 for g in all_groups if g['record_count'] == 2),
        'three_plus': sum(1 for g in all_groups if g['record_count'] >= 3),
        'review': sum(1 for g in all_groups if g['needs_review']),
    }
    if count_filter == '2':
        filtered = [g for g in all_groups if g['record_count'] == 2]
    elif count_filter == '3plus':
        filtered = [g for g in all_groups if g['record_count'] >= 3]
    elif count_filter == 'review':
        filtered = [g for g in all_groups if g['needs_review']]
    else:
        filtered = all_groups
    page = filtered[offset:offset + 20]
    return {'items': page, 'more': offset + 20 < len(filtered), 'total': len(filtered), 'counts': counts}


def history(w, offset=0, action=None, q='', origin=None, date_from=None, date_to=None):
    # Current pair outcomes plus append-only decisions from this review workflow.
    base_sql = """SELECT * FROM (
        SELECT i.id,coalesce(i.reviewed_at,i.created_at) at_time,i.record_a a,i.record_b b,
         i.status action,i.reasons details,i.reviewed_at reviewed,'pair' kind
        FROM identity_matches i WHERE i.status IN ('accepted','rejected')
        AND NOT EXISTS (SELECT 1 FROM change_log x WHERE x.field_name='record_review'
         AND json_extract(x.new_value,'$.pair_id')=i.id)
        UNION ALL
        SELECT id,changed_at,entity_id,json_extract(new_value,'$.peer'),
          coalesce(json_extract(new_value,'$.action'),field_name),new_value,changed_at,'log'
        FROM change_log WHERE field_name IN ('record_review','canonical_company')
        AND (field_name!='canonical_company' OR NOT EXISTS (SELECT 1 FROM change_log x
          WHERE x.field_name='record_review' AND x.entity_id=change_log.entity_id
          AND json_extract(x.new_value,'$.link_change')=change_log.id))
        )"""
    all_rows = w.rows(base_sql + " ORDER BY at_time DESC,kind,id DESC")
    term = (q or '').strip().lower()
    # Preload directory rows once for fast grouping, counts and full-dataset filtering.
    record_ids = {int(r['a']) for r in all_rows if r['a'] is not None} | {int(r['b']) for r in all_rows if r['b'] is not None}
    dir_map = {}
    if record_ids:
        for dr in directory(w, ' AND r.id IN (SELECT value FROM json_each(:ids))', ids=json.dumps(sorted(record_ids))):
            dir_map[dr['id']] = dr

    def matches_filters(r, recs):
        is_manual = bool(r['reviewed'])
        if origin == 'manual' and not is_manual:
            return False
        if origin == 'automatic' and is_manual:
            return False
        day_str = str(r['at_time'] or '')[:10]
        if date_from and day_str < date_from:
            return False
        if date_to and day_str > date_to:
            return False
        if term:
            d = json.loads(r['details']) if isinstance(r['details'], str) else (r['details'] or {})
            reason_txt = (d.get('reason') or d.get('review_explanation') or d.get('explanation') or '') if isinstance(d, dict) else ''
            haystack = ' '.join([
                reason_txt,
                *[f"{rec['name'] or ''} {rec['company'] or ''} {rec['source'] or ''} {rec['gstin'] or ''}" for rec in recs],
            ]).lower()
            if term not in haystack:
                return False
        return True

    scoped = []
    counts = {'all': 0}
    for r in all_rows:
        recs = [dir_map[i] for i in (r['a'], r['b']) if i in dir_map]
        if not recs:
            continue
        if not matches_filters(r, recs):
            continue
        counts['all'] += 1
        act = r['action']
        counts[act] = counts.get(act, 0) + 1
        if action is None or act == action:
            scoped.append((r, recs))

    page_rows = scoped[offset:offset + 30]
    items = []
    for r, recs in page_rows:
        d = json.loads(r['details']) if isinstance(r['details'], str) else r['details']
        d = d if isinstance(d, dict) else {}
        items.append(dict(
            at=r['at_time'],
            action=r['action'],
            manual=bool(r['reviewed']),
            records=recs,
            reason=d.get('reason') or d.get('review_explanation') or d.get('explanation'),
            rule=d.get('rule'),
            result=d.get('company_id'),
            reviewer=d.get('reviewer'),
            original=r['a'],
        ))
    return dict(items=items, more=offset + 30 < len(scoped), total=len(scoped), counts=counts)


def normal(record):
    values = matching.details(record)
    values['name'] = ' '.join(matching.name_words(values['name'] or ''))
    values['address'] = ' '.join(sorted(matching.address_words(values['address'])))
    return values


def explain(a, b):
    trace = {}
    score, status, reasons = matching.decide(a, b, trace=trace)
    return dict(score=score, status=status, reasons=reasons, trace=trace, normalized=[normal(a),normal(b)])


def demo(values):
    def make(v):
        email = v.email.lower().strip()
        return SimpleNamespace(raw_name=v.name.strip(), raw_email=email,
            domain=v.domain.strip().lower() or (email.split('@')[-1] if '@' in email else None),
            raw_address=v.address, gstin=v.gstin.strip().upper() or None,
            phone=matching.clean_phone(v.phone), pin_code=v.pin.strip())
    return explain(*(make(v) for v in values))


def cluster(s, record):
    link = s.get(m.RecordLink,record.id)
    if not link:
        return [record]
    return list(s.scalars(select(m.CompanyRecord).join(m.RecordLink,m.RecordLink.record_id==m.CompanyRecord.id)
                  .where(m.RecordLink.company_id==link.company_id).order_by(m.CompanyRecord.id)))


def summary(w, records, verified=None):
    ids = [r.id for r in records]
    orders = w.rows(f"""SELECT id,total_paise FROM orders WHERE record_id IN (SELECT value FROM json_each(:ids))
      AND (:verified IS NULL OR record_id=:verified OR EXISTS
          (SELECT 1 FROM record_links l WHERE l.record_id=orders.record_id AND l.confidence_status IN {TRUSTED}))
      AND status IN {COMPLETED} AND currency='INR' AND (:seller IS NULL OR seller_company_id=:seller)
      AND julianday(order_date)<=julianday(:now) AND julianday(observed_at)<=julianday(:now)""",
      ids=json.dumps(ids), verified=verified, seller=w.seller_id, now=w.as_of)
    return dict(records=len(ids), orders=len(orders), paise=str(sum(o['total_paise'] for o in orders)))


def compare(w, left, right):
    if not (0 < left < 2**63 and 0 < right < 2**63):
        raise ValueError('Choose valid record IDs')
    if left==right:
        raise ValueError('Choose two different records')
    s = w.s
    rows = directory(w,' AND r.id IN (:a,:b) ORDER BY r.id=:a DESC',a=left,b=right)
    if len(rows)!=2:
        raise ValueError('Record unavailable in this workspace')
    a,b = (s.get(m.CompanyRecord,i) for i in (left,right))
    old,target = (r['company_id'] for r in rows)
    group, dest = cluster(s,a), cluster(s,b)
    result = explain(a,b)
    pair = s.query(m.IdentityMatch).filter_by(record_a=min(left,right),record_b=max(left,right)).first()
    same = bool(old and old==target)
    provisional = old and accounts.provisional(s,old)
    moving = bool(old and not same and len(group)>1)
    incoming = [a] if moving else group
    combined = dest if same else dest+incoming
    actions,block = [],None
    apart = w.rows("""SELECT 1 FROM identity_matches WHERE reviewed_at IS NOT NULL AND status='rejected'
        AND ((record_a IN (SELECT value FROM json_each(:a)) AND record_b IN (SELECT value FROM json_each(:b)))
        OR (record_b IN (SELECT value FROM json_each(:a)) AND record_a IN (SELECT value FROM json_each(:b)))) LIMIT 1""",
        a=json.dumps([x.id for x in group]), b=json.dumps([x.id for x in dest]))
    conflict = any(matching.gstin_relation(x.gstin,y.gstin)=='conflict' for x in incoming for y in dest)
    pending = pair and pair.status in ('needs_review','suggested')
    if same:
        actions=['split'] if a.raw_name else []
        block='Already together.' if actions else 'A needs a company name before it can have a profile.'
    elif not target:
        block='Record B needs a customer profile. Swap the records if A already has one.'
    elif apart:
        block='Previously kept separate by a person. Review the recorded decision first.'
    elif pair and not pending:
        block='This pair already has a decision. Inspect its history before correcting a link.'
    elif not pending and result['status']=='rejected':
        block='Insufficient evidence for a new match. Check the source identifiers.'
    else:
        actions=['separate']
        if conflict:
            block='Conflicting GSTINs. Correct the source before joining.'
        elif old and not provisional and not moving:
            block='Both profiles are established. Only an individual misplaced record can move.'
        else:
            actions.insert(0,'move' if moving else 'join')
    if conflict and not same:
        block='Conflicting GSTINs. Correct the source before joining.'
    result.update(records=rows,actions=actions,block=block,paired=pair.status if pair else None,
                  subject=summary(w,[a]), target=summary(w,dest,-1), combined=summary(w,combined,left),
                  moving=moving, same=same, incoming=[r.id for r in incoming],
                  retained=directory(w,' AND r.id IN (SELECT value FROM json_each(:ids)) ORDER BY r.id',
                                     ids=json.dumps([r.id for r in combined])))
    version=w.rows("SELECT max(id) revision FROM change_log")[0]
    result['token']=hashlib.sha256(json.dumps([version,w.seller_id,result],sort_keys=True).encode()).hexdigest()
    return result


def prepare(s, now, record_id, company_id, action, peer, token):
    view = compare(Workspace(s,now),record_id,peer)
    if token!=view['token'] or action not in view['actions'] or company_id!=view['records'][1]['company_id']:
        raise ValueError('Decision unavailable or records changed. Compare again before saving.')
    if action=='split':
        return None
    x,y=sorted((record_id,peer))
    pair=s.query(m.IdentityMatch).filter_by(record_a=x,record_b=y).first()
    if not pair:
        pair=m.IdentityMatch(record_a=x,record_b=y,score=view['score'],status='suggested',reasons=view['reasons'])
        identity.record_new_matches(s,[(pair,s.get(m.CompanyRecord,x),s.get(m.CompanyRecord,y))])
    return pair.id


def log(s, record_id, peer, action, old, new, reason, pair_id):
    s.flush()
    link_change = None
    if action in ('move','split'):
        link_change=s.scalar(select(m.ChangeLog.id).where(m.ChangeLog.entity_id==record_id,
            m.ChangeLog.field_name=='canonical_company').order_by(m.ChangeLog.id.desc()).limit(1))
    pair=s.get(m.IdentityMatch,pair_id) if pair_id else None
    s.add(m.ChangeLog(entity_id=record_id,field_name='record_review',old_value=old,
          new_value=dict(peer=peer,action=action,company_id=new,reason=reason,pair_id=pair_id,
                         rule=pair.reasons.get('rule') if pair else None,link_change=link_change)))

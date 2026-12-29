"""All four workflows query the same canonical links and evidence records."""
from collections import Counter, defaultdict
from datetime import datetime
from sqlalchemy import select, text, delete
from .db import among
from .models import *
from .identity import normalize_name, normalize_phone

WEIGHTS={'history':.15,'browsing':.25,'external':.15,'peers':.15,'project':.30}
POLICY_VERSION='next_need_v1'  # change it with the weights or any rule below; rows stored earlier carry no version
MINIMUM_SCORE=5
HISTORY_HALF_LIFE,INTENT_HALF_LIFE=180,60
from .freshness import signal_state
from .projects import sync_project_requirements, project_matches
from .provenance import Kept, snapshot_opportunity

def rows(s, sql, **params):
    return [dict(r) for r in s.execute(text(sql),params).mappings()]

def purchase_summary(s, as_of, requesting_business_id=None):
    return rows(s,'''SELECT c.id company_id,c.legal_name,c.industry,
        COUNT(o.id) order_count, COALESCE(SUM(o.total_paise),0) value_paise,
        MAX(o.order_date) last_purchase, MIN(o.order_date) first_purchase,
        COALESCE(AVG(o.total_paise),0) average_order_paise
        FROM companies c LEFT JOIN record_links l ON l.company_id=c.id AND l.confidence_status IN ('verified','probable')
        LEFT JOIN orders o ON o.record_id=l.record_id AND o.status IN ('paid','fulfilled') AND o.order_date<=:as_of AND julianday(o.observed_at)<=julianday(:as_of) AND (:seller IS NULL OR o.seller_company_id=:seller)
        GROUP BY c.id ORDER BY value_paise DESC,c.id''',as_of=as_of,seller=requesting_business_id)

def territory(s, as_of, **filters):
    requesting_business_id=filters.pop('requesting_business_id',None)
    allowed={'city','district','state','pin_code','industry','product_category','min_value_paise','purchased_since'}
    if set(filters)-allowed:
        raise ValueError('Unsupported territory filter')
    results=[]
    for account in purchase_summary(s,as_of,requesting_business_id):
        locations=rows(s,'SELECT city,district,state,pin_code FROM locations WHERE company_id=:id',id=account['company_id'])
        if any(k in filters for k in ('city','district','state','pin_code')):
            if not any(all(str(loc[k]).lower()==str(v).lower() for k,v in filters.items() if k in loc) for loc in locations):
                continue
        if filters.get('industry') and account['industry']!=filters['industry']:
            continue
        if account['value_paise']<filters.get('min_value_paise',0):
            continue
        if filters.get('purchased_since') and (not account['last_purchase'] or account['last_purchase']<filters['purchased_since']):
            continue
        categories=rows(s,'''SELECT DISTINCT p.category FROM products p JOIN order_items i ON i.product_id=p.id
            JOIN orders o ON o.id=i.order_id JOIN record_links l ON l.record_id=o.record_id
            WHERE l.company_id=:id AND l.confidence_status IN ('verified','probable') AND o.order_date<=:as_of AND o.status IN ('paid','fulfilled') AND (:seller IS NULL OR o.seller_company_id=:seller)''',id=account['company_id'],as_of=as_of,seller=requesting_business_id)
        if filters.get('product_category') and filters['product_category'] not in {x['category'] for x in categories}:
            continue
        account.update(locations=locations,product_categories=[x['category'] for x in categories])
        results.append(account)
    return sorted(results,key=lambda x:(-x['value_paise'], -(datetime.fromisoformat(x['last_purchase']).timestamp() if x['last_purchase'] else 0),x['company_id']))

def search(s, query):
    query=query.strip()
    name=normalize_name(query)
    return rows(s,'''SELECT DISTINCT c.id,c.legal_name,c.industry,c.identity_confidence
        FROM companies c LEFT JOIN record_links l ON l.company_id=c.id AND l.confidence_status IN ('verified','probable')
        LEFT JOIN company_records r ON r.id=l.record_id
        LEFT JOIN company_identifiers i ON i.company_id=c.id
        WHERE instr(c.normalized_name,:name)>0 OR instr(r.normalized_name,:name)>0
        OR r.gstin=:gst OR r.domain=:domain OR r.phone=:phone OR i.normalized_value IN (:gst,:domain,:phone)
        ORDER BY c.id''',name=name or '__empty__',gst=query.upper(),domain=query.lower(),phone=normalize_phone(query)) if query else []

def evidence_details(s, entity_ids):
    if not entity_ids:
        return []
    evidence=list(s.scalars(select(Evidence).where(Evidence.entity_id.in_(entity_ids))))
    return [dict(id=e.id,entity_id=e.entity_id,attribute=e.attribute_name,value=e.observed_value,
            supporting_text=e.supporting_text,confidence=e.confidence,observed_at=e.observed_at,
            first_seen=e.first_seen,last_seen=e.last_seen,verification=e.verification_status,
            source=dict(id=e.source_id,name=s.get(Source,e.source_id).name,
                        kind=s.get(Source,e.source_id).kind,status=s.get(Source,e.source_id).status,
                        reference=s.get(Source,e.source_id).reference)) for e in evidence]

def brief(s, company_id, as_of, policy=None, requesting_business_id=None):
    company=s.get(Company,company_id)
    if company is None:
        raise ValueError('Unknown company')
    history=rows(s,'''SELECT o.* FROM orders o JOIN record_links l ON l.record_id=o.record_id
        WHERE l.company_id=:id AND l.confidence_status IN ('verified','probable') AND o.order_date<=:as_of AND (:seller IS NULL OR o.seller_company_id=:seller) ORDER BY o.order_date DESC,o.id DESC''',id=company_id,as_of=as_of,seller=requesting_business_id)
    activities=rows(s,'''SELECT e.*,w.confidence resolution_confidence FROM activity_events e JOIN sessions w ON w.id=e.session_id
        WHERE w.company_id=:id AND e.event_time<=:as_of ORDER BY e.event_time DESC,e.id DESC LIMIT 30''',id=company_id,as_of=as_of)
    signals=rows(s,'''SELECT b.*,s.name source_name,s.status source_status FROM business_signals b JOIN sources s ON s.id=b.source_id
        WHERE b.company_id=:id AND b.published_at<=:as_of AND b.discovered_at<=:as_of ORDER BY b.published_at DESC''',id=company_id,as_of=as_of)
    for signal in signals:
        record=s.get(BusinessSignal,signal['id'])
        signal.update(signal_state(record,s.get(Source,record.source_id),as_of,policy))
        signal['freshness']=signal['effective_status']
    raw=rows(s,'''SELECT r.*,l.confidence,l.method,l.explanation,l.confidence_status FROM company_records r JOIN record_links l ON l.record_id=r.id
        WHERE l.company_id=:id''',id=company_id)
    opportunities=rows(s,'''SELECT o.*,p.name product,a.action FROM opportunities o JOIN products p ON p.id=o.product_id
        LEFT JOIN sales_actions a ON a.opportunity_id=o.id WHERE o.company_id=:id AND o.as_of=:as_of AND o.status='inferred'
        ORDER BY score DESC,o.product_id LIMIT 5''',id=company_id,as_of=as_of)
    for opportunity in opportunities:
        opportunity['supporting_evidence']=rows(s,'''SELECT e.*,oe.contribution,oe.explanation,s.name source_name,s.reference source_reference
            FROM opportunity_evidence oe JOIN evidence e ON e.id=oe.evidence_id JOIN sources s ON s.id=e.source_id
            WHERE oe.opportunity_id=:id AND oe.is_current=1''',id=opportunity['id'])
        opportunity['interpretation']='Inferred opportunity rank, not a purchase probability'
    scoped_gaps=None
    if requesting_business_id is not None:
        from .pathfinder import next_need_for_business
        opportunities=next_need_for_business(s,company_id,requesting_business_id,as_of,policy)
        scoped_gaps=[x for x in opportunities if x['is_product_gap']]
    ids=[company_id]+[x['id'] for x in signals]+[x['id'] for x in raw]+[x['id'] for x in history]+[x['id'] for x in activities]
    return dict(company_id=company.id,name=company.legal_name,industry=company.industry,
        identity_confidence=company.identity_confidence,raw_records=raw,
        locations=rows(s,'SELECT * FROM locations WHERE company_id=:id',id=company_id),
        contacts=rows(s,'SELECT * FROM contacts WHERE company_id=:id',id=company_id),
        past=history,present=dict(activity=activities,signals=signals),future=opportunities,
        evidence=evidence_details(s,ids),as_of=as_of,
        project_product_matches=project_matches(s,company_id,as_of,policy),
        product_gaps=scoped_gaps if scoped_gaps is not None else product_gaps(s,company_id,as_of),
        company_roles=rows(s,'SELECT * FROM company_roles WHERE company_id=:id',id=company_id),
        company_capabilities=rows(s,'SELECT * FROM company_capabilities WHERE company_id=:id',id=company_id),
        requesting_business_id=requesting_business_id,
        label='Evidence-backed account brief. Future items are inferred recommendations. Source kind identifies synthetic data.')

UNGROUPED='Other'
MOST_SUGGESTIONS=30  # for one customer; nobody reads further, and a large catalogue would store thousands
MOST_PEER_ORDERS=25  # listed as proof for one suggestion, newest first; its score still counts every one
INTENT_WEIGHTS={'view':.3,'search':.35,'download':.4,'add_to_cart':.7,'enquiry':.8,'quote_request':1}

def score_opportunity(components, identity_confidence, has_own_purchase):
    """Shared production opportunity score calculation (0-100) and eligibility check."""
    score=round(100*identity_confidence*sum(WEIGHTS[k]*components[k] for k in WEIGHTS),2)
    positive_demand=bool(components['browsing'] or components['external'] or components['project'] or components['peers'])
    eligible=not (score<MINIMUM_SCORE or (not has_own_purchase and not positive_demand))
    category='high' if score>=60 else 'medium' if score>=30 else 'low'
    return score, eligible, category

def decay(as_of, observed, half_life=60):
    days=max(0,(datetime.fromisoformat(as_of)-datetime.fromisoformat(observed)).total_seconds()/86400)
    return .5**(days/half_life)

def source_weight(source):
    return source.reliability * {'available':1,'unreachable':.5,'retired':.2}[source.status]

def best_first(item):
    """The one order for suggested products: score to two decimals, then the lower product ID."""
    return -item['score'],item['product'].id

class ScoringInputs:
    """Source records at one cutoff, grouped once. Reads only.

    With a seller, sales are that supplier's own and products are those in its catalogue. Without one,
    every supplier's sales count, which is how stored suggestions have always been made.
    """
    def __init__(self,s,as_of,policy=None,seller_id=None):
        self.s,self.as_of,self.policy,self.seller_id=s,as_of,policy,seller_id
        self.summaries=purchase_summary(s,as_of,seller_id)
        self.sources={x.id:x for x in s.scalars(select(Source))}
        products=list(s.scalars(select(Product)))
        self.purchases=rows(s,'''SELECT l.company_id,i.product_id,o.id order_id,o.order_date,o.source_id,p.category
            FROM order_items i JOIN orders o ON o.id=i.order_id JOIN record_links l ON l.record_id=o.record_id
            JOIN products p ON p.id=i.product_id WHERE o.status IN ('paid','fulfilled') AND o.order_date<=:as_of
            AND julianday(o.observed_at)<=julianday(:as_of) AND (:seller IS NULL OR o.seller_company_id=:seller)
            AND l.confidence_status IN ('verified','probable')''',as_of=as_of,seller=seller_id)
        self.events=rows(s,'''SELECT w.company_id,e.product_id,e.id,e.event_time,e.event_type,w.source_id
            FROM activity_events e JOIN sessions w ON w.id=e.session_id
            WHERE w.company_id IS NOT NULL AND e.event_time<=:as_of''',as_of=as_of)
        # Grouped once, so each company and product looks up only its own rows.
        self.bought,self.related_to,self.buyers,self.seen,self.signalled=(defaultdict(list) for _ in range(5))
        self.baskets,self.buyer_ids,self.browsed,self.in_group=(defaultdict(set) for _ in range(4))
        for x in self.purchases:
            self.baskets[x['company_id']].add(x['product_id'])
            self.bought[x['company_id'],x['product_id']].append(x)
            self.related_to[x['company_id'],x['category']].append(x)
            self.buyers[x['product_id']].append(x)
        for buyer,bought_ids in self.baskets.items():
            for i in bought_ids:
                self.buyer_ids[i].add(buyer)
        for x in self.events:
            self.seen[x['company_id'],x['product_id']].append(x)
            self.browsed[x['company_id']].add(x['product_id'])
        self.by_id,self.position={p.id:p for p in products},{p.id:n for n,p in enumerate(products)}
        for p in products:
            self.in_group[p.category].add(p.id)
        for x in s.scalars(select(BusinessSignal)):
            self.signalled[x.company_id,x.category].append(x)
        high_values=sorted(x['value_paise'] for x in self.summaries if x['order_count'])
        self.cutoff=high_values[len(high_values)//2] if high_values else 0
        self.catalogue=None if seller_id is None else {r['product_id'] for r in rows(s,'''SELECT product_id FROM company_offerings
            WHERE company_id=:seller AND julianday(last_verified)<=julianday(:as_of)''',seller=seller_id,as_of=as_of)}

def score_products(data,company):
    """Score each product that something speaks for, for one company. The only next-need calculation; stores nothing.

    Returns the products that qualify, those with too little evidence, and how many with evidence are outside the catalogue.
    """
    s,as_of,policy,sources=data.s,data.as_of,data.policy,data.sources
    # Same trade. When no source states the trade, customers who buy at least two, and half, of the same products.
    trade,basket=company.industry,data.baskets.get(company.id,set())
    shared=Counter() if trade else Counter(buyer for i in basket for buyer in data.buyer_ids[i])
    peer_ids={x['company_id'] for x in data.summaries if x['company_id']!=company.id
           and (x['industry']==trade if trade else shared[x['company_id']]>=max(2,len(basket)/2))
           and x['value_paise']>=data.cutoff and x['order_count']}
    projects=project_matches(s,company.id,as_of,policy)
    peer_buys=set().union(*(data.baskets.get(i,()) for i in peer_ids))
    project_products={x['product_id'] for x in projects}
    chosen,weak=[],[]
    groups_of_products={}  # what is true of a whole product group is worked out once, not again for each product in it
    # Only products something speaks for are scored; for a large catalogue that is a small part of it.
    signalled_groups={category for (company_id,category) in data.signalled if company_id==company.id}
    possible=basket|peer_buys|project_products|data.browsed.get(company.id,set())|{i for g in signalled_groups for i in data.in_group.get(g,())}
    possible&=data.by_id.keys()
    outside=set() if data.catalogue is None else possible-data.catalogue
    for product in sorted((data.by_id[i] for i in possible-outside),key=lambda p:data.position[p.id]):
        if product.category not in groups_of_products:
            signals_here=data.signalled.get((company.id,product.category),[])
            states=[(x,signal_state(x,sources[x.source_id],as_of,policy)) for x in signals_here]
            # Products nobody put in a group have nothing in common, so buying one says nothing about another.
            together=[] if product.category==UNGROUPED else data.related_to.get((company.id,product.category),[])
            groups_of_products[product.category]=(together,max((decay(as_of,x['order_date'],HISTORY_HALF_LIFE) for x in together),default=0),
                [x for x,state in states if state['eligible']],[x for x,state in states if state['effective_status']=='conflicting'])
        related,related_history,relevant,conflicts=groups_of_products[product.category]
        own=data.bought.get((company.id,product.id),[])
        browsing=data.seen.get((company.id,product.id),[])
        if not (own or browsing or relevant or product.id in peer_buys or product.id in project_products):
            continue  # nothing speaks for it, which is the case for most of a large catalogue
        peer_orders=[x for x in data.buyers.get(product.id,[]) if x['company_id'] in peer_ids]
        project_support=[x for x in projects if x['product_id']==product.id]
        history=max((decay(as_of,x['order_date'],HISTORY_HALF_LIFE) for x in own),default=0)
        if not own:
            history=.3*related_history
        interest=max((INTENT_WEIGHTS[x['event_type']]*decay(as_of,x['event_time'],INTENT_HALF_LIFE)*source_weight(sources[x['source_id']])
                      for x in browsing),default=0)
        groups={}
        for signal in relevant:
            group=sources[signal.source_id].independence_group
            weight=signal_state(signal,sources[signal.source_id],as_of,policy)['effective_weight']
            groups[group]=max(groups.get(group,0),weight)
        external=0
        for weight in groups.values():
            external=1-(1-external)*(1-weight)
        project_weight=max((x['effective_weight'] for x in project_support),default=0)
        if conflicts:
            external*=.5
            project_weight*=.5
        peer_fraction=len({x['company_id'] for x in peer_orders})/max(1,len(peer_ids))
        components=dict(history=history,browsing=interest,external=external,peers=peer_fraction,project=project_weight)
        # An absent purchase never contributes a positive scoring component.
        score,eligible,_=score_opportunity(components,company.identity_confidence,bool(own))
        item=dict(product=product,score=score,components=components,own=own,related=related,browsing=browsing,signals=relevant,
                  conflicts=conflicts,peer_orders=peer_orders,projects=project_support,peers_considered=len(peer_ids),trade=trade)
        (chosen if eligible else weak).append(item)
    return dict(chosen=chosen,weak=weak,outside=outside)

def rank_products(s,company_id,as_of,seller_id=None,policy=None):
    """Suggested products for one customer from one supplier, best first, worked out now from source records."""
    company=s.get(Company,company_id)
    if company is None or company.status=='removed':
        raise ValueError('Unknown company')
    data=ScoringInputs(s,as_of,policy,seller_id)
    result=score_products(data,company)
    return dict(company=company,sources=data.sources,**{**result,'chosen':sorted(result['chosen'],key=best_first)})

def refresh_opportunities(s,as_of,policy=None,company_ids=None):
    """Refresh current recommendations while retaining every previous version and link."""
    sync_project_requirements(s)
    data=ScoringInputs(s,as_of,policy)
    evidence_by_entity=defaultdict(list)
    for evidence in s.scalars(select(Evidence).order_by(Evidence.id)):
        evidence_by_entity[evidence.entity_id].append(evidence)
    companies=select(Company).where(Company.status!='removed')  # nothing is suggested to someone who asked to be deleted
    if company_ids is not None:
        companies=companies.where(among(Company.id, company_ids))
    for company in s.scalars(companies):
        refreshed=set()
        kept=Kept(s,Opportunity.company_id==company.id)
        current={x.product_id:x for x in s.scalars(select(Opportunity).where(Opportunity.company_id==company.id))}
        chosen=[]
        for item in score_products(data,company)['chosen']:
            own,components=item['own'],item['components']
            reasons=[]
            supporting=[]
            for key,objects,label in [('history',own or item['related'],'Historical purchase context'),
                ('browsing',item['browsing'],'Product browsing or enquiry'),('external',item['signals'],'Fresh business signal'),
                ('peers',item['peer_orders'],'Same-industry high-value customer purchase' if item['trade'] else 'Bought by customers with the same purchases')]:
                if not objects or not components[key]:
                    continue
                reasons.append(label)
                if key=='peers' and len(objects)>MOST_PEER_ORDERS:
                    objects=sorted(objects,key=lambda x:(x['order_date'],x['order_id']),reverse=True)[:MOST_PEER_ORDERS]
                for obj in objects:
                    entity_id=obj.id if isinstance(obj,BusinessSignal) else obj.get('order_id',obj.get('id'))
                    evidence=evidence_by_entity[entity_id]
                    if evidence:
                        supporting.append((evidence[-1],key))
            if item['projects']:
                reasons.append('Project requirements match this catalogue product')
                supporting.extend((s.get(Evidence,x['evidence_id']),'project') for x in item['projects'])
            if item['conflicts']:
                reasons.append('Conflicting sources halve the project and external contributions')
            if not own:
                reasons.append('Potential product gap; no completed purchase found. Confirm the requirement with the customer.')
            chosen.append((item['score'],item['product'],own,components,reasons,supporting))
        if len(chosen)>MOST_SUGGESTIONS:
            best={x[1].id for x in sorted(chosen,key=lambda x:(-x[0],x[1].id))[:MOST_SUGGESTIONS]}
            chosen=[x for x in chosen if x[1].id in best]
        for score,product,own,components,reasons,_ in chosen:
            opportunity=current.get(product.id)
            if opportunity is None:
                opportunity=Opportunity(company_id=company.id,product_id=product.id)
                s.add(opportunity)
                current[product.id]=opportunity
            else:
                snapshot_opportunity(s,opportunity,kept)
            values=dict(score=score,category='high' if score>=60 else 'medium' if score>=30 else 'low',
                confidence=round(company.identity_confidence*max(components.values()),4),reasons=reasons,
                components=components,as_of=as_of,status='inferred',is_product_gap=not bool(own))
            if any(getattr(opportunity,key)!=value for key,value in values.items()):
                opportunity.generated_at=now()
            for key,value in values.items():
                setattr(opportunity,key,value)
        s.flush()  # once for the customer, so new suggestions get their numbers together
        for score,product,own,components,reasons,supporting in chosen:
            opportunity=current[product.id]
            refreshed.add(opportunity.id)
            existing=kept.links[opportunity.id]
            for evidence in existing.values():
                evidence.is_current=False
            # One source observation may support both a direct signal and an extracted project match.
            contributions=defaultdict(float)
            explanations=defaultdict(list)
            for key in WEIGHTS:
                ids={e.id for e,k in supporting if k==key}
                for evidence_id in ids:
                    contributions[evidence_id]+=100*company.identity_confidence*WEIGHTS[key]*components[key]/len(ids)
                    explanations[evidence_id].append(key)
            for evidence_id,contribution in contributions.items():
                link=existing.get(evidence_id)
                if link is None:
                    link=OpportunityEvidence(opportunity_id=opportunity.id,evidence_id=evidence_id)
                    s.add(link)
                    existing[evidence_id]=link
                link.is_current=True
                link.contribution=round(contribution,4)
                link.component=','.join(explanations[evidence_id])
                link.explanation='Allocated score contributions for '+link.component
            action=kept.actions.get(opportunity.id)
            if action is None:
                action=kept.actions[opportunity.id]=SalesAction(opportunity_id=opportunity.id)
                s.add(action)
            action.action=f'Ask {company.legal_name} whether {product.name} fits its current requirements. '+'; '.join(reasons)
        s.flush()  # new rows get their default values when they are stored
        for _,product,*_ in chosen:
            snapshot_opportunity(s,current[product.id],kept)
        for previous in sorted(current.values(),key=lambda x:x.product_id):
            if previous.id not in refreshed and previous.status!='inactive':
                snapshot_opportunity(s,previous,kept)
                previous.status='inactive'
                previous.generated_at=now()
                previous.as_of=as_of
                snapshot_opportunity(s,previous,kept)
    s.flush()


def product_gaps(s,company_id,as_of):
    gaps=rows(s,'''SELECT o.*,p.name product,p.category product_category FROM opportunities o
        JOIN products p ON p.id=o.product_id WHERE o.company_id=:id AND o.as_of=:as_of
        AND o.status='inferred' AND o.is_product_gap=1
        AND NOT EXISTS (SELECT 1 FROM order_items i JOIN orders x ON x.id=i.order_id
            JOIN record_links l ON l.record_id=x.record_id WHERE l.company_id=o.company_id
            AND l.confidence_status IN ('verified','probable') AND i.product_id=o.product_id
            AND x.status IN ('paid','fulfilled') AND x.order_date<=:as_of)
        ORDER BY o.score DESC,o.product_id''',id=company_id,as_of=as_of)
    for gap in gaps:
        gap['supporting_evidence']=rows(s,'''SELECT e.*,s.name source_name,s.kind source_kind,s.reference source_reference,
            oe.contribution,oe.component FROM opportunity_evidence oe JOIN evidence e ON e.id=oe.evidence_id
            JOIN sources s ON s.id=e.source_id WHERE oe.opportunity_id=:id AND oe.is_current=1''',id=gap['id'])
        gap['interpretation']='Potential need supported by positive signals; absence of a purchase does not establish demand.'
    return gaps


def customer_timeline(s,company_id,as_of,policy=None):
    if s.get(Company,company_id) is None:
        raise ValueError('Unknown company')
    past=rows(s,'''SELECT o.id,'purchase' kind,o.order_date occurred_at,o.status,o.total_paise
        FROM orders o JOIN record_links l ON l.record_id=o.record_id
        WHERE l.company_id=:id AND l.confidence_status IN ('verified','probable') AND o.order_date<=:as_of ORDER BY o.order_date''',id=company_id,as_of=as_of)
    activity=rows(s,'''SELECT e.id,e.event_type kind,e.event_time occurred_at,e.product_id
        FROM activity_events e JOIN sessions w ON w.id=e.session_id
        WHERE w.company_id=:id AND e.event_time<=:as_of''',id=company_id,as_of=as_of)
    relationships=rows(s,'''SELECT g.id,g.relationship_type kind,g.first_seen occurred_at,
        g.last_seen,g.valid_to,g.confidence,g.confidence_status,g.status FROM graph_edges g
        WHERE g.source_entity_id=:id AND g.first_seen<=:as_of''',id=company_id,as_of=as_of)
    signals=[]
    for signal in s.scalars(select(BusinessSignal).where(BusinessSignal.company_id==company_id)):
        state=signal_state(signal,s.get(Source,signal.source_id),as_of,policy)
        if state['effective_status']!='not_yet_observed':
            signals.append(dict(id=signal.id,title=signal.title,kind=signal.signal_type,occurred_at=signal.published_at,**state))
    revisions=rows(s,'''SELECT r.* FROM opportunity_revisions r JOIN opportunities o ON o.id=r.opportunity_id
        WHERE o.company_id=:id AND r.as_of<=:as_of ORDER BY r.as_of,r.id''',id=company_id,as_of=as_of)
    changes=rows(s,'''SELECT h.* FROM change_log h WHERE h.field_name NOT IN ('recommendation_change','workspace_version') AND (h.entity_id=:id OR h.entity_id IN
        (SELECT record_id FROM record_links WHERE company_id=:id)) ORDER BY h.changed_at,h.id''',id=company_id)
    return dict(as_of=as_of,past=sorted(past+activity+signals+relationships,key=lambda x:(x['occurred_at'],x['kind'],x['id'])),
        present=dict(company=rows(s,'SELECT * FROM companies WHERE id=:id',id=company_id)[0],
                     active_signals=[x for x in signals if x['eligible']],
                     project_product_matches=project_matches(s,company_id,as_of,policy)),
        future=rows(s,'''SELECT * FROM opportunities WHERE company_id=:id AND as_of=:as_of
            AND status='inferred' ORDER BY score DESC,product_id''',id=company_id,as_of=as_of),
        recommendation_history=revisions,profile_and_relationship_changes=changes,
        interpretation='Future entries are recommendations. Historical source observations and recommendation versions are retained.')


def leads(s, as_of, policy=None, requesting_business_id=None):
    summaries=purchase_summary(s,as_of,requesting_business_id)
    customers=[x for x in summaries if x['order_count']>0]
    cutoff=sorted(x['value_paise'] for x in customers)[len(customers)//2] if customers else 0
    result=[]
    for candidate in summaries:
        has_order=s.scalar(select(Order.id).join(RecordLink,RecordLink.record_id==Order.record_id).where(
            RecordLink.company_id==candidate['company_id'],Order.order_date<=as_of).limit(1))
        if requesting_business_id is not None:
            has_order=s.scalar(select(Order.id).join(RecordLink,RecordLink.record_id==Order.record_id).where(
                RecordLink.company_id==candidate['company_id'],Order.seller_company_id==requesting_business_id,Order.order_date<=as_of).limit(1))
        if candidate['company_id']==requesting_business_id or has_order is not None:
            continue
        if requesting_business_id is not None and s.scalar(select(Order.id).join(RecordLink,RecordLink.record_id==Order.record_id).where(
            RecordLink.company_id==candidate['company_id'],Order.seller_company_id.is_(None),Order.order_date<=as_of).limit(1)) is not None:
            continue
        peers=[x for x in customers if candidate['industry'] and x['industry']==candidate['industry'] and x['value_paise']>=cutoff]
        signals=rows(s,'''SELECT id,title,source_url FROM business_signals WHERE company_id=:id
            AND published_at<=:as_of AND discovered_at<=:as_of AND status='active' ''',id=candidate['company_id'],as_of=as_of)
        signals=[x for x in signals if signal_state(s.get(BusinessSignal,x['id']),
            s.get(Source,s.get(BusinessSignal,x['id']).source_id),as_of,policy)['eligible']]
        if not peers or not signals:
            continue
        best=s.scalar(select(Opportunity).where(Opportunity.company_id==candidate['company_id'],Opportunity.as_of==as_of,Opportunity.status=='inferred').order_by(Opportunity.score.desc(),Opportunity.product_id))
        result.append(dict(**candidate,score=best.score if best else 0,
            reasons=['No completed purchases','Same industry as high-value customers','Business activity supported by synthetic external records'],
            similar_customers=peers,signals=signals,evidence=evidence_details(s,[x['id'] for x in signals])))
    return sorted(result,key=lambda x:(-x['score'],x['company_id']))

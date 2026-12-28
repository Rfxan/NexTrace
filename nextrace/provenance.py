"""Source-attributed observations shared by matching, projects and the graph."""
import hashlib
import json
from collections import defaultdict
from sqlalchemy import func,select
from .models import ChangeLog,Evidence,Opportunity,OpportunityEvidence,OpportunityRevision,SalesAction,Source


def observe(s, entity_id, source_id, attribute, value, supporting_text, confidence,
            observed_at, first_seen, last_seen, inferred=False):
    source=s.get(Source,source_id)
    if source is None:
        raise ValueError('Observation requires a registered source')
    verification='synthetic' if source.kind=='synthetic' else 'inferred' if inferred else 'unverified'
    row=s.scalar(select(Evidence).where(Evidence.entity_id==entity_id,Evidence.source_id==source_id,
        Evidence.attribute_name==attribute,Evidence.observed_value==value,Evidence.observed_at==observed_at))
    if row is None:
        row=Evidence(entity_id=entity_id,source_id=source_id,attribute_name=attribute,
            observed_value=value,supporting_text=supporting_text,confidence=confidence,
            verification_status=verification,observed_at=observed_at,first_seen=first_seen,last_seen=last_seen)
        s.add(row)
        s.flush()
    elif last_seen>row.last_seen:
        s.add(ChangeLog(entity_id=entity_id,field_name=f'evidence:{row.id}:last_seen',
                        old_value=row.last_seen,new_value=last_seen))
        row.last_seen=last_seen
    return row


class Kept:
    """What is already stored about some recommendations, read once instead of once for each."""
    def __init__(self, s, chosen):
        ids=select(Opportunity.id).where(chosen)
        self.links,self.actions,self.versions=defaultdict(dict),{},defaultdict(dict)
        for link in s.scalars(select(OpportunityEvidence).where(OpportunityEvidence.opportunity_id.in_(ids))):
            self.links[link.opportunity_id][link.evidence_id]=link
        for action in s.scalars(select(SalesAction).where(SalesAction.opportunity_id.in_(ids)).order_by(SalesAction.id.desc())):
            self.actions[action.opportunity_id]=action
        for opportunity_id,fingerprint,made in s.execute(select(OpportunityRevision.opportunity_id,OpportunityRevision.fingerprint,
                func.json_extract(OpportunityRevision.payload,'$.generated_at')).where(OpportunityRevision.opportunity_id.in_(ids))):
            self.versions[opportunity_id][fingerprint]=made


def snapshot_opportunity(s, opportunity, kept=None):
    """Retain source-linked recommendation versions before refreshing current fields."""
    kept=kept or Kept(s,Opportunity.id==opportunity.id)
    versions=kept.versions[opportunity.id]
    payload={c.name:getattr(opportunity,c.name) for c in opportunity.__table__.columns}
    payload['evidence']=[{c.name:getattr(e,c.name) for c in e.__table__.columns}
        for _,e in sorted(kept.links[opportunity.id].items())]
    action=kept.actions.get(opportunity.id)
    payload['action']={c.name:getattr(action,c.name) for c in action.__table__.columns} if action else None
    stable={k:v for k,v in payload.items() if k!='generated_at'}
    fingerprint=hashlib.sha256(json.dumps(stable,sort_keys=True).encode()).hexdigest()
    if fingerprint in versions and versions[fingerprint]!=payload.get('generated_at'):
        fingerprint=hashlib.sha256(json.dumps(payload,sort_keys=True).encode()).hexdigest()
    if fingerprint not in versions:
        s.add(OpportunityRevision(opportunity_id=opportunity.id,as_of=opportunity.as_of,
                                  fingerprint=fingerprint,payload=payload))
        versions[fingerprint]=payload.get('generated_at')

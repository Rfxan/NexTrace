"""Read-only sales prompts from reviewed public observations, scoped to one account."""
import re
from datetime import timedelta

from sqlalchemy import select

from nextrace import models as m
from .account_context import public_url

SIGNALS = {"project", "hiring", "expansion", "tender"}
# Illustrative supplier offerings only. Never insert these into the live database.
EXAMPLES = {
    "GNSS positioning module": ("drone mapping", "survey and mapping", "geospatial", "terrestrial mapping", "surveying"),
    "Flight controller": ("drone manufacturing", "drone assembly", "uav manufacturing"),
    "Industrial camera": ("machine vision", "visual inspection", "aerial imaging", "videography"),
    "PCB inspection microscope": ("pcb design", "pcb assembly", "pcb fabrication"),
    "3D printer filament": ("fdm", "filament printing"),
    "PLC controller": ("industrial automation", "warehouse automation", "plc programming"),
    "Proximity sensor": ("conveyor", "object detection", "proximity sensor"),
}


def words(text):
    return " ".join(re.findall(r"[a-z0-9]+", text.casefold()))


def catalogue(session, account_id):
    rows = session.execute(select(m.Company.legal_name, m.Product.name, m.Product.category)
        .select_from(m.CompanyOffering)
        .join(m.Company, m.Company.id == m.CompanyOffering.company_id)
        .join(m.Product, m.Product.id == m.CompanyOffering.product_id)
        .where(m.Company.id != account_id, m.Company.verification_status != "synthetic")
        .order_by(m.Company.id, m.Product.id)).all()
    if not rows:
        return True, [(None, name, terms) for name, terms in EXAMPLES.items()]
    products = []
    for supplier, name, category in rows:
        terms = [words(name)]
        if words(category) not in {"", "other", "general", "products", "services", "components"}:
            terms.append(words(category))
        for product, related in EXAMPLES.items():
            if f" {words(product)} " in f" {words(name)} ":
                terms.extend(related)
        products.append((supplier, name, terms))
    return False, products


def website_intelligence(context):
    s = context.s
    rows = s.execute(select(m.Evidence, m.Source)
        .join(m.Source, m.Source.id == m.Evidence.source_id)
        .where(m.Evidence.entity_id == context.id, m.Evidence.observed_at <= context.cutoff,
               m.Source.kind == "public", m.Evidence.verification_status == "unverified",
               m.Source.purpose == "Source-attributed B2B company research")
        .order_by(m.Evidence.observed_at.desc(), m.Evidence.id.desc())).all()
    if not rows:
        return None
    latest, claims, capabilities, sources = {}, [], set(), set()
    evidence_count = 0
    for e, source in rows:
        if e.attribute_name == "collection":
            continue
        evidence_count += 1
        sources.add(source.independence_group)
        field = e.attribute_name
        if field not in SIGNALS | {"capability"}:
            continue
        # Metadata-only refreshes cannot revoke previously observed capabilities.
        if latest.setdefault((source.id, field), e.observed_at) != e.observed_at:
            continue
        if field == "capability":
            capabilities.add(words(e.observed_value))
        recent = e.observed_at >= (context.time - timedelta(days=90)).isoformat(timespec="seconds")
        claims.append(dict(kind=field, value=e.observed_value, quote=e.supporting_text,
                           url=public_url(source.reference), seen=e.observed_at, id=str(e.id),
                           eligible=recent and source.status == "available"))
    sample, products = catalogue(s, context.id)
    matches = []
    for supplier, product, terms in products:
        for claim in claims:
            if not claim["eligible"]:
                continue
            text = " " + words(claim["value"]) + " "
            term = next((t for t in terms if t and f" {t} " in text), None)
            if term:
                matches.append(dict(supplier=supplier, product=product, term=term, claim=claim))
                break
    return dict(sources=len(sources), evidence=evidence_count, capabilities=len(capabilities),
                signals=[c for c in claims if c["kind"] in SIGNALS],
                matches=matches, sample=sample)

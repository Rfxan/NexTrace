"""The answer behind Customers -> What to sell. Added to the brief; nothing older was renamed or removed."""
from typing import Literal

from pydantic import BaseModel, ConfigDict

Factor = Literal['project', 'browsing', 'history', 'external', 'peers']


class EvidenceRef(BaseModel):
    """One of this customer's own records. Other customers' records are only ever counted."""
    kind: Literal['order', 'website_action', 'public_signal', 'project']
    record_id: int
    evidence_id: int | None
    detail: str
    date: str
    source: str
    source_status: str


class RankingFactor(BaseModel):
    key: Factor
    label: str
    scope: Literal['this_supplier', 'every_supplier', 'whole_account']
    weight: float
    value: float  # 0 to 1, full precision, after decay, source reliability and any conflict rule
    max_points: float
    earned_points: float  # value x max_points, before the identity adjustment
    basis: str | None
    halved_by_conflict: bool
    latest_date: str | None
    sources: list[str]
    evidence: list[EvidenceRef]  # newest five
    evidence_total: int


class MissingEvidence(BaseModel):
    factor: Factor
    reason: str


class Availability(BaseModel):
    status: str
    available: bool | None  # None when the catalogue uses a word NexTrace does not know
    label: str


class SupplierPurchases(BaseModel):
    orders: int
    last_order: str | None
    days_since: int | None


class AccountContext(BaseModel):
    """Bought elsewhere. Shown as context and never scored as this supplier's sale."""
    other_supplier_orders: int
    unknown_supplier_orders: int


class StoredSnapshot(BaseModel):
    """The saved suggestion for the same product. Counts every supplier's sales, so it is not the score above."""
    origin: Literal['cached'] = 'cached'
    scope: Literal['every_supplier'] = 'every_supplier'
    score: float
    status: str
    as_of: str
    generated_at: str
    policy_version: None = None  # never recorded with stored rows


class Urgency(BaseModel):
    """When to call about it. Never part of the score."""
    label: Literal['Immediate', 'Due now', 'Recent activity', 'Recent signal', 'Low urgency']
    detail: str


class RankedProduct(BaseModel):
    # Fields older clients read
    product: str
    category: str
    price_paise: str
    because: list[str]
    parts: dict[str, float]
    sources: list[str]
    strength: Literal['Strong', 'Fair', 'Weak']
    # Added
    product_id: int
    rank: int
    score: float
    points_before_confidence: float
    identity_confidence: float
    factors: list[RankingFactor]
    missing: list[MissingEvidence]
    availability: Availability
    purchases: SupplierPurchases
    account_context: AccountContext
    stored: StoredSnapshot | None
    purchase_type: Literal['new', 'repeat']
    past_spend_paise: str
    intent_date: str | None
    urgency: Urgency
    next_action: str
    ahead_of: 'Comparison | None'  # the product one place below


class SortOption(BaseModel):
    id: Literal['score', 'intent', 'spend']
    label: str
    tie_break: str


class FactorDifference(BaseModel):
    key: Factor
    label: str
    difference: float


class Comparison(BaseModel):
    first: str
    second: str
    difference: float
    tied: bool
    factors: list[FactorDifference]


class Excluded(BaseModel):
    not_in_catalogue: int
    too_little_evidence: int


class Ranking(BaseModel):
    origin: Literal['fresh'] = 'fresh'
    calculated_at: str
    input_cutoff: str
    policy_version: str
    policy_kind: Literal['fixed_weights'] = 'fixed_weights'  # chosen by people; not trained and not a probability
    weights: dict[Factor, float]
    minimum_score: float
    supplier_id: int | None
    supplier: str | None
    sales_scope: Literal['this_supplier', 'every_supplier']
    sort: str
    tie_break: str
    eligible_products: int
    excluded: Excluded
    empty_reason: str | None
    uses_stored: list[str]
    active_sort: Literal['score', 'intent', 'spend']
    sorts: list[SortOption]
    comparison: Comparison | None


class Pitch(BaseModel):
    why: str
    offer: str | None
    ask: str
    careful: str | None
    contact_now: bool  # urgency only; a product's score never sets it
    contact_reason: str | None
    offer_basis: Literal['request', 'reorder', 'ranking'] | None
    offer_product_id: int | None
    offer_note: str | None


class CustomerBrief(BaseModel):
    """Only the parts described here are typed; everything else in the brief passes through unchanged."""
    model_config = ConfigDict(extra='allow')
    pitch: Pitch
    pitches: list[RankedProduct]
    ranking: Ranking

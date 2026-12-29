"""What one saved change did to What to sell. See docs/RECOMMENDATION_CHANGES_API.md."""
from typing import Literal

from pydantic import BaseModel

from .product_ranking import Factor

Kind = Literal['quote_request', 'enquiry', 'website_action', 'order', 'public_signal', 'identity', 'answer', 'source', 'products', 'records', 'similar_customers']


class FactorChange(BaseModel):
    key: Factor
    label: str
    before: float  # points this reason adds to the score, after the identity adjustment
    after: float


class FactorPoints(BaseModel):
    key: Factor
    label: str
    points: float  # after the identity adjustment
    most: float  # the most it could add for this customer


class ProductChange(BaseModel):
    product_id: int
    product: str
    movement: Literal['new', 'up', 'down', 'same', 'removed', 'unavailable']  # unavailable: no rank before or after
    rank_before: int | None
    rank_after: int | None
    score_before: float | None
    score_after: float | None
    unranked_reason: str | None  # why there is no rank now
    triggered: bool  # the saved record names this product
    factors: list[FactorChange]
    score_change: float | None = None  # None unless there is a score on both sides
    same_reason: str | None = None  # why a product the record names kept its score


class ProductStanding(BaseModel):
    """Where one of your products stands for one customer now, listed or not."""
    product_id: int
    product: str
    category: str
    sku: str
    price_paise: str
    rank: int | None
    score: float | None
    reason: str | None  # why it has no rank
    ranked_products: int
    factors: list[FactorPoints]
    supplier_id: int | None
    policy_version: str
    input_cutoff: str


class Trigger(BaseModel):
    kind: Kind
    label: str
    record_id: int | None
    record_date: str | None
    more: int  # further records saved for this customer in the same change


class RecommendationChange(BaseModel):
    id: int | None
    company_id: int
    company: str
    supplier_id: int | None
    saved_at: str  # real clock
    input_cutoff: str  # both sides were worked out for this moment
    policy_version: str
    same_catalogue: bool
    trigger: Trigger
    products: list[ProductChange]
    changed: bool


class RecentChanges(BaseModel):
    items: list[RecommendationChange]


class Version(BaseModel):
    version: str | None  # differs whenever saved records differ; compare, do not parse
    saved_at: str | None

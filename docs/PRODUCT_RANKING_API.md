# What to sell: product ranking contract

`GET /api/workspace/customers/{company_id}` (unchanged address and sign-in rules). Typed in `backend/app/schemas/product_ranking.py` and `frontend/src/api/workspace.ts`. Everything here was added; no older field was renamed or removed.

## Where the numbers come from

| Step | Code |
|---|---|
| Calculation (the only one) | `nextrace/analytics.py`: `ScoringInputs`, `score_products` |
| Read now, for one supplier | `rank_products`, used by the customer page |
| Store, for every supplier together | `refresh_opportunities`, used after imports and reviews. Output unchanged |
| Explain | `backend/app/services/product_ranking.py`. It never scores |

`score = round(identity_confidence × Σ(value × max_points), 2)`

| Factor | Max points | Whose records | Value |
|---|---|---|---|
| `project` | 30 | whole account | best current project or tender match |
| `browsing` | 25 | whole account | strongest action × age (half after 60 days) × source reliability |
| `history` | 15 | this supplier | age of the last order (half after 180 days); 30% of that if only the same product type was bought |
| `external` | 15 | whole account | current public signals, one per independent source group |
| `peers` | 15 | this supplier | share of similar high-value customers who bought it |

Conflicting public sources halve `project` and `external`. A score under 5 is not suggested. The weights are chosen by people. The score is not a trained model's output or a chance of buying. Lead Discovery's 40/25/20/15 score is separate and unchanged.

## `pitches[]`: at most 30, best first

`?sell_sort=intent` or `?sell_sort=spend` returns the same products in another order. `rank` and `score` stay the same, and "Before you call" always uses `rank`. The page shows three and opens the rest on request.

Each product also has `purchase_type`, `past_spend_paise`, `intent_date`, `urgency` and `next_action`. These say when to call and what to do, and never change the score. `ranking.comparison` gives the point differences between numbers 1 and 2.

- Older fields: `product`, `category`, `price_paise`, `because`, `parts`, `sources`, `strength`.
- `product_id` (use this as the key), `rank`, `score`, `points_before_confidence`, `identity_confidence`.
- `factors[]`, always five in the order above: `key`, `label`, `scope`, `weight`, `value` (0 to 1), `max_points`, `earned_points`, `basis`, `halved_by_conflict`, `latest_date`, `sources`, `evidence[]` (newest five), `evidence_total`. `value`, `earned_points` and `points_before_confidence` are not rounded, so round only for display.
- `evidence[]`: `kind`, `record_id`, `evidence_id` (can be null), `detail`, `date`, `source`, `source_status`. Always this customer's own records. `peers` has counts in `basis` and never has references or dates.
- `missing[]`: `factor`, `reason`, for each factor worth nothing.
- `availability`: `status`, `available` (null if the word is unknown), `label`. Unavailable products stay ranked and are flagged.
- `purchases`: this supplier's `orders`, `last_order`, `days_since`.
- `account_context`: orders of this product from other or unknown suppliers. Shown only; never scored.
- `stored`: the saved suggestion, or null. `origin` is `cached` and `scope` is `every_supplier`, so it can differ from `score`. Its policy version was never recorded, so it is null.

## `ranking`

`origin` (`fresh`), `calculated_at` (real clock), `input_cutoff` (the workspace's reference time), `policy_version` (`next_need_v1`), `policy_kind`, `weights`, `minimum_score`, `supplier_id`, `supplier`, `sales_scope`, `sort`, `tie_break`, `eligible_products`, `excluded` (`not_in_catalogue`, `too_little_evidence`), `empty_reason` (null when there are products), `uses_stored`.

Order: score rounded to two decimals, highest first, then lower product ID. Show the list in the order received.

## `pitch`: when to call is separate from what fits

- `contact_now`, `contact_reason`: from a due reorder, an open request or a new project. A product's score never sets them.
- `offer`, `offer_product_id`, `offer_basis`: an open `request` first, then a due `reorder`, then `ranking`.
- `offer_note`: why the offer is not the first product in the list, that it is unavailable, or that it was bought recently.
- A quote request or enquiry is closed by a later completed order of the same product from this supplier. An order dated without a time also closes a request made that day.

## Still read from earlier work

Which records and visits belong to a customer, identity confidence, project-to-product matches, source reliability, and each signal's confidence and relevance (`ranking.uses_stored`). Stored suggestion scores are not used.

Each product also has `ahead_of`: the comparison with the product one place below, or null for the last one.

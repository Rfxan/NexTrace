# What one saved change does to What to sell

After a saved enquiry, order file, website visit, public record, joined or separated record, answer, source switch or product file, NexTrace compares every affected customer's product list before and after. It uses the calculation in `PRODUCT_RANKING_API.md`; there is no second formula.

## How a comparison is made

1. Hold the workspace as it was (a SQLite read snapshot).
2. Save the change the usual way. If saving fails, nothing is compared or kept.
3. Score both states with the same supplier, policy and moment. `same_catalogue` is false only when the change altered the catalogue.
4. Keep what moved in the existing `change_log` table (`recommendation_change`). Undoing an import removes its changes too.

Who is compared: customers named in the change. If sales, records or an answer changed, also customers in the same trade or with no known trade, or everyone when the median that defines a high-value customer moved. At most 200 per change, 20 kept per change and 200 kept in all. `not_compared` says how many were left out. What to sell itself is always worked out when opened, so those lists are right too.

## Answers

- `POST /enquiries`, `POST /orders/import`, `POST /files/{kind}/import` add `recommendations`: `{items, compared, not_compared}`, or null if the change was saved but could not be compared.
- `GET /changes?company_id=&limit=`: kept changes, newest first, only for the current supplier and policy.
- `GET /version`: a value that differs whenever saved records differ. Open pages ask every 15 seconds while visible, and at once when shown again. They wait while someone is typing in a field.
- `POST /practice/restart`: managers only, and only in a workspace started with `--practice`.

(All under `/api/workspace`; types in `backend/app/schemas/recommendation_change.py`.)

Each item has `trigger` (`kind`, `label`, `record_id`, `record_date`, `more`), `saved_at` (real clock), `input_cutoff`, `policy_version` and `products[]`: `movement` (`new`, `up`, `down`, `same`, `removed`, or `unavailable` when there is no rank before or after), ranks, scores, `unranked_reason`, and `factors[]` in points after the identity adjustment, so they add up to the score. A customer moved by somebody else's purchase gets `similar_customers`, without naming them.

## Practice run

`python start.py --practice` opens a temporary copy of the sample, labelled "Practice copy" beside "Sample data". Start again on Today puts the copy back. The copy is deleted when you stop; the saved sample is only read.

## One product now, and why a score stayed the same

`GET /api/workspace/customers/{company_id}/products/{product_id}` says where any catalogue product stands for one customer:
rank, score, final points per factor and, when it is not listed, the reason. It runs the same calculation as What to sell.

Each product in a change also has `score_change` (null unless both sides have a score) and `same_reason`,
which says why a product named by the saved record kept its score.

The `/live` page uses both. It works only in a practice copy (`python start.py --practice`) and saves through the normal enquiry and import routes.

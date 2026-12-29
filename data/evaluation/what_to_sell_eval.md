# NexTrace What to sell — Historical Evaluation Report

- **Status**: `ok`
- **Dataset type**: `synthetic_demonstration` (controlled synthetic demonstration)
- **Source DB**: `nextrace_showcase.sqlite` (SHA-256: `1f6aef229886a86c…`)
- **Policy version**: `what_to_sell_eval_v2`
- **Run timestamp (UTC)**: `2026-12-29T02:32:35+00:00`
- **Supplier**: Arcvale Components (ID `677`)
- **Cutoff (UTC)**: `2026-09-27T00:00:00+00:00`
- **Outcome window**: `90` days (`2026-09-27T00:00:00+00:00` → `2026-12-26T00:00:00+00:00`)
- **Evaluated**: 91 eligible customers, 13 eligible products, 439 pre-cutoff orders, 98 outcome orders (41 buying customers)
- **Exclusions**: 36 post-cutoff record links, 0 untrusted links, 1 late-observed orders (`opportunities` table never read)

## Comparison Table (Top 3)

### All Purchases

| Strategy | Hit Rate@3 | Precision@3 | Recall@3 | Coverage | Hits / Misses |
| --- | --- | --- | --- | --- | --- |
| NexTrace What to sell | 80.5% (33/41) | 42.1% (51/121) | 48.6% (51/105) | 97.8% (89/91) | 33 / 8 |
| Baseline: Supplier bestsellers | 70.7% (29/41) | 32.5% (40/123) | 38.1% (40/105) | 100.0% (91/91) | 29 / 12 |
| Baseline: Recent purchases | 65.8% (27/41) | 46.2% (43/93) | 40.9% (43/105) | 62.6% (57/91) | 27 / 14 |

### Repeat Purchases

| Strategy | Hit Rate@3 | Precision@3 | Recall@3 | Coverage | Hits / Misses |
| --- | --- | --- | --- | --- | --- |
| NexTrace What to sell | 90.0% (27/30) | 47.2% (42/89) | 60.9% (42/69) | 97.8% (89/91) | 27 / 3 |
| Baseline: Supplier bestsellers | 63.3% (19/30) | 30.0% (27/90) | 39.1% (27/69) | 100.0% (91/91) | 19 / 11 |
| Baseline: Recent purchases | 90.0% (27/30) | 51.2% (43/84) | 62.3% (43/69) | 62.6% (57/91) | 27 / 3 |

### First-Time Product Purchases

| Strategy | Hit Rate@3 | Precision@3 | Recall@3 | Coverage | Hits / Misses |
| --- | --- | --- | --- | --- | --- |
| NexTrace What to sell | 36.4% (8/22) | 13.9% (9/65) | 25.0% (9/36) | 97.8% (89/91) | 8 / 14 |
| Baseline: Supplier bestsellers | 50.0% (11/22) | 19.7% (13/66) | 36.1% (13/36) | 100.0% (91/91) | 11 / 11 |
| Baseline: Recent purchases | 0.0% (0/22) | 0.0% (0/38) | 0.0% (0/36) | 62.6% (57/91) | 0 / 22 |

## Reconstruction Gaps & Caveats

- **Gap**: companies.identity_confidence and companies.industry are stored as current snapshots without full point-in-time history.
- **Gap**: sessions.company_id resolution has no separate resolved_at timestamp, so browsing attribution uses the currently stored session link.
- **Gap**: sources.status and sources.reliability reflect current stored values rather than historical snapshots.
- **Gap**: Outcome ground truth matches completed supplier orders in the test window against currently trusted record_links (excluding rejected/uncertain links).
- **Caveat**: All metrics are from a controlled synthetic demonstration — NOT real-world sales accuracy or a trained ML model.
- **Caveat**: No production weights were tuned or modified during this evaluation.
- **Caveat**: Because the schema lacks point-in-time snapshots for identity_confidence, industry, and session resolution, strict zero-leakage perfection cannot be claimed for those fields.

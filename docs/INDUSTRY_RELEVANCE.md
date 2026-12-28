# Industry Relevance

**Which prospects fit the markets we already serve?** Industry Relevance uses a supplier’s completed sales to answer that question. A strong match can add up to 15 of 100 lead points. A prospect’s own buying intent still carries the most weight. The score helps a salesperson decide whom to contact. It cannot predict a purchase probability.

[Dashboard](industry-relevance-screenshots/01-dashboard.png) · [Full scoring guide](LEAD_DISCOVERY_SCORING.md) · [Sales demonstration](LEAD_DISCOVERY_DEMO_GUIDE.md) · [Verification and file list](INDUSTRY_RELEVANCE_DELIVERY.md)

## Follow the evidence

1. Open **Lead Discovery** at `/prospects`. Select an industry name to filter the prospect list. Select it again or remove the chip to clear that industry. Other filters stay in place. The bars on the left reflect matching prospects before the priority filter. The ranking on the right always uses the supplier’s sales. Focus or tap a sales amount for exact rupees and paise, or a points badge for the reason.
2. Choose **Explore breakdown → Overview**. Check the supplier and date. Select an industry, then use the actions below the table. The review count covers up to five positions. The supplier may serve additional industries.
3. **Scoring Rules** shows the sales rank, minimum, applicable tier and final contribution. Expand **Technical calculation** for the arithmetic.
4. **Supporting Records** groups purchases by customer identity. Search names or sort by value, order count or latest purchase. The industry totals always cover the entire group. Expand **View orders** for the latest five purchases, then page backwards through older orders. Each customer subtotal covers all orders. A customer link opens the profile in a new tab.
5. **Affected Leads** starts with all point recipients when accessed directly from an unfiltered report. Choosing one industry shows matching scored prospects, including any with a zero award. This tab uses the supplier’s full lead list independently of dashboard filters. The four metrics cover the selected industries before applying **Priority impact**. Only positive awards enter the recipient count and average. The list gives its own matching count. Select **View lead** to inspect the two scores, full lead, evidence or calculation. Add two or three leads to use the same comparison as the dashboard.
6. Use Left and Right arrows on a tab, or Home and End. Escape dismisses a hint, drawer or report. Returning from a lead or comparison restores the report. Use **Back to affected leads** to return from a lead’s worked calculation.

## How a completed order becomes lead points

**Sales value measures volume of business. Distinct customers measure its breadth.** One buyer placing 11 orders increases the sales total 11 times and the customer count once. Two buyers with identical names remain separate when they have different company identities.

The calculation starts with paid or fulfilled INR orders from the active supplier, linked to a current customer by a verified or probable record link. Both the order date and its observation time must fall at or before the evaluation cutoff. An order ID contributes its header value once. Product lines explain what was sold. They never multiply that value. Amounts are summed as integer paise and transmitted as decimal strings. The interface uses integer arithmetic for exact values and rounded lakh and crore labels.

For each supported industry, sum the eligible order values and count unique company IDs. Rank by decreasing sales, breaking ties by industry name. Keep the first five positions and then test customer counts. Five focuses the rule on the supplier’s largest established markets. Three distinct customers reduces the risk of relying on a single purchaser or pair. Both choices are business heuristics and have no statistical guarantee.

| Sales rank or condition | Minimum distinct customers | Points available |
| --- | ---: | ---: |
| 1–2 | 3 | 15 |
| 3–4 | 3 | 12 |
| 5 | 3 | 10 |
| Outside the top five | — | 0 |
| Fewer than three customers | — | 0 |

An ineligible industry keeps its place. Sixth place cannot inherit its award. A qualifying prospect needs supported evidence for that same industry. Guesses from company names, missing evidence, rejected-only evidence, conflicting values and explicit disputes cannot establish the match. The current scorer accepts a single consistent source-backed value matching the stored industry, even when the import labels it `unverified`. A separate manual verification flag is not required by this version. Industry names use the existing trimmed labels for grouping. Different spellings can split a market.

### Compare two scores at one evaluation

The existing `lead_priority_v1` score adds **direct intent (0–40) + public signals (0–25) + product engagement (0–20) + industry similarity (0–15)**. Score without industry relevance equals the current score minus the points actually received. The same classifier processes both values.

| Score | Classification |
| --- | --- |
| 75–100 | High Priority |
| 50 to below 75 | Medium Priority |
| 25 to below 50 | Low Priority |
| Above 0 to below 25 | Limited Evidence |
| 0 | Insufficient evidence, excluded from the scored list |

The comparison holds every other observation fixed. It does not claim the prospect previously had the lower score. No historical evaluation is stored. Pipeline stage, identity confidence, Pathfinder and Next-Need scores stay separate.

## Arcvale Components showcase

Verified against a copy of the existing synthetic showcase on **28 December 2026 at 21:35:15 IST**. The application evaluates live data. Later imports, corrections and ageing evidence can change the results.

| Rank | Industry | Completed sales | Customers | Orders | Points | Recipients | Different classification |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | Automotive | ₹2,41,26,042.60 | 7 | 55 | +15 | 4 | 3 |
| 2 | Precision engineering | ₹77,13,154.40 | 13 | 73 | +15 | 5 | 5 |
| 3 | Automation | ₹75,96,555.70 | 7 | 43 | +12 | 4 | 3 |
| 4 | 3D printing | ₹70,93,770.00 | 2 | 19 | 0 | 0 | 0 |
| 5 | Industrial services | ₹59,34,740.40 | 10 | 62 | +10 | 6 | 4 |
| | **Top five** | **₹5,24,64,263.10** | **39** | **252** | | **19** | **15** |

Four industries qualify. The 19 recipients among 30 scored prospects receive 243 points, averaging 12.79 each. **Eight** move to a higher scored band when industry is included. **Seven** reach Limited Evidence from zero. The report includes both groups in its **15** higher classifications and explains the split in the metric hint. Four more receive points within their existing band. Eleven receive no industry points. The 3D printing industry has no matching prospects in this evaluation.

### Trace one sale to a recommendation

**SO-1077-3** was fulfilled on 26 October 2026. ERP A shows three Stepper motor driver S200 units and one Machine vision sensor S100. These two lines belong to one ₹26,010.00 order. **Halnexa Automation** placed 11 eligible orders between 31 October 2025 and 26 October 2026, totalling ₹35,96,136.40. It counts as one of seven Automation customers. Together they placed 43 orders worth ₹75,96,555.70. Third place and seven customers qualify Automation for 12 points. The order contributes to that group total. Its individual value alone does not establish the award.

| Prospect | Intent + signals + engagement + industry | Without industry relevance | With industry relevance |
| --- | --- | --- | --- |
| Bellith Automation | 40 + 10 + 20 + 12 | 70 Medium | 82 High |
| Mirlith Automation | 0 + 10 + 10 + 12 | 20 Limited Evidence | 32 Low |
| Belnexa Automation | 0 + 10 + 0 + 12 | 10 Limited Evidence | 22 Limited Evidence |
| Orblith Automation | 0 + 0 + 0 + 12 | 0 Insufficient evidence | 12 Limited Evidence |
| Novdyne Industrial Services | 30 + 0 + 20 + 10 | 50 Medium | 60 Medium |

[Halnexa orders](industry-relevance-screenshots/09-orders.png) · [Bellith breakdown](industry-relevance-screenshots/11-bellith.png) · [Insufficient customers](industry-relevance-screenshots/07-ineligible.png)

## Storage and implementation

The local launcher uses `data/nextrace_showcase.sqlite` by default and keeps workspace changes such as pipeline state in its companion store. The report adds no schema, benchmark table, saved evaluation or migration. See the [database models](../nextrace/models.py).

| Source | Relationship and purpose |
| --- | --- |
| `companies`, `company_roles`, `evidence`, `sources` | Setup identifies the seller via the role’s evidence and source. The sample fallback uses the seller with the most completed orders by the cutoff, then company ID. |
| `company_records`, `record_links`, `companies` | The order’s `record_id` links via `record_links.record_id` to the canonical `company_id`. Link confidence gates inclusion. Removed companies and the seller are excluded. |
| `companies.industry`, `evidence`, `sources` | Industry observations use `entity_id`, `attribute_name`, `observed_value`, `observed_at`, `verification_status` and `source_id`. |
| `orders` | `seller_company_id`, `currency`, `status`, `order_date`, `observed_at` and `total_paise` determine eligible value. The business reference is `order_number`. The source name comes from `orders.source_id`. |
| `order_items`, `products` | `order_items.order_id` links to the selected header. `product_id` links to the product name. Quantities follow line order. |
| `sessions`, `activity_events`, `business_signals` | Separate observations feed buying intent, engagement and eligible public signals. See the [scoring guide](LEAD_DISCOVERY_SCORING.md) for their time windows and matching rules. |

- [Workspace routes](../backend/app/routes/workspace.py) expose `GET /api/workspace/leads?include_purchases=false`. Existing callers omitting the flag retain the purchase list. The compact request returns the report cutoff, supplier, industry rules, ranked customer summaries and lead impacts.
- [Workspace service](../backend/app/services/workspace_service.py) provides `Workspace.companies`, `orders`, `leads` and `industry_orders`. [Lead priority](../backend/app/services/lead_priority.py) uses `industries`, `eligible_orders` and `benchmarks` once per evaluation. The trimmed industry label is the ranking key. `industry_rules` exposes `MIN_CUSTOMERS`, the grouped `RANK_POINTS` schedule and factor maxima. `evaluate` calls `score` per candidate. `industry_impact` and `classify` produce the current comparison.
- `GET /api/workspace/industry-orders` requires `supplier_id`, `industry`, `company_id` and timezone-aware `as_of` from the current report. `offset` starts at zero and `limit` accepts 1–50, default 10. The UI requests five. Workspace access controls apply. The route rejects future times, checks the seller at both cutoffs, and requires the buyer to belong to that ranked industry. It rechecks eligible sales without scoring leads again. Order IDs are paged before fetching products in one batch.
- [Lead Discovery](../frontend/src/workspace/LeadsPage.tsx) uses the existing workspace refresh version. [Industry report](../frontend/src/workspace/IndustryReport.tsx), [records](../frontend/src/workspace/IndustryRecords.tsx) and [lead impact](../frontend/src/workspace/AffectedLeads.tsx) consume the same evaluation. The records view cancels outdated requests and checks page totals against the report. If records disagree, refresh before continuing.

### When data changes

A new eligible order increases value. A first order from a new customer may raise the distinct count and satisfy the minimum. An order attributed to a prospect can also remove it from the prospect list. Merging duplicate identities can reduce the customer count while preserving valid order value. Splitting a wrong link can reassign orders to another company or industry. Supported corrections can change both the historical group and prospect eligibility. Undoing an import removes its contribution on the next workspace refresh. The normal import, review and correction flows trigger a refresh. Reload after external database changes or to evaluate at a later time.

The cutoff constrains observations. It cannot recreate historical identity links, source statuses or all changes to stored classifications. A large buyer can still dominate a market. Duplicate order IDs are counted once, while separate erroneous imports with distinct IDs require correction upstream. The initial response includes all scored leads and top-industry customer summaries. A detail request rechecks the supplier’s eligible order history. For larger workspaces, profile those costs, consider indexed aggregation and validate thresholds on later cohorts with known purchase outcomes.

## Questions evaluators often ask

**Why include sales history when Bellith has never purchased?** Its industry is familiar to this supplier. Bellith’s quotation request, public update and product activity supply the other 70 points directly.

**Why does fourth place receive zero while fifth earns ten?** Fourth has two customers, below the required three. Fifth has ten. Sales rank determines the possible award and customer breadth determines eligibility.

**Could a prospect qualify on industry alone?** Yes. Orblith illustrates the low-evidence band. Verify current need before recommending outreach.

**Why can the dashboard and report show different counts?** The dashboard responds to prospect filters. The report starts from the supplier’s whole scored population. Its industry selector sets the metrics, and its impact selector narrows only the rows.

**Can someone change a score by editing the pipeline?** No. The pipeline records team activity. Only changes to eligible evidence or evaluation time can affect the calculation.

## 45–60 second presentation

“Start with our completed sales. NexTrace groups trusted purchases by industry, adds the order values and ranks our five largest markets. We also check how many different customers bought from us. One buyer can place many orders, but counts only once. Automation ranks third with seven customers, above our minimum of three, so it contributes twelve points. Fourth-place 3D printing has only two customers and gets zero. Look at Bellith Automation. Its quotation request, public update and product activity add up to seventy. Including Automation brings it to eighty-two and High Priority. Both scores use today’s evidence. To check the source, expand Halnexa Automation. This order has two product lines, yet contributes just one order value to the industry total.”

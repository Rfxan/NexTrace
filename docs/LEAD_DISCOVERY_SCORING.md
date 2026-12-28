# How NexTrace prioritises daily leads

**Evaluation method**  `lead_priority_v1` · **Sales page**  `/prospects` · **Read API**  `GET /api/workspace/leads`

A salesperson needs to choose the next company to contact and explain which product is worth discussing. A current quotation request answers a different question from a past purchase or a news item. NexTrace keeps those facts separate, assigns bounded points for each kind of evidence and shows the records behind the ranking.

The points are initial business heuristics. An 82-point lead does **not** have an estimated 82% chance of purchasing.

## Scope and selection

1. FastAPI supplies one timezone-aware UTC cutoff per workspace request, normally the current second. The workspace uses the supplier selected at setup. In sample data without a setup record, the seller with the most completed orders observed by the cutoff is used, with company ID resolving a tie.
2. Start with the existing company identities, excluding the supplier and removed companies. Company and record links come from the existing matching process. No name matching, threshold tuning or new merge happens during scoring.
3. Exclude a company with **any** recorded order from the active supplier or an unknown seller by that time. Draft and cancelled orders also block a claim that the company has never ordered. A different known seller alone does not block the lead. Without a resolved seller, all recorded orders exclude their buyers and supplier benchmarks are unavailable.
4. Evaluate remaining companies once. Show only positive scores. The sales team controls New, Contacted, Qualified, Quoted, Won and Lost independently. A stage change or note cannot change the score. A recorded order can remove a prospect from this list without erasing its pipeline record.
5. Use the current stored identities, locations, catalogue and lifecycle flags. Observation cutoffs are enforced for evidence, but changing the cutoff cannot reconstruct every past identity or status.

## Formula and source records

`S = direct intent + public signals + product engagement + industry similarity`

Equivalently, `S = 40I + 25P + 20E + 15C`, where each normalised input is its awarded points divided by its maximum. Integer contributions already sum to a value between 0 and 100. The algorithm requires no rounding or reweighting.

| Factor | Qualifying observations | Points |
| --- | --- | --- |
| Direct buying intent | Quotation request / enquiry / cart addition no more than 30 days old | 40 / 30 / 15 |
| Direct buying intent | Quotation request / enquiry older than 30 days and at most 90 days old | 25 / 20 |
| Public business signals | Eligible tender or project with a supported supplier catalogue match / without a match | 25 / 15 |
| Public business signals | Eligible hiring, import/export, news or website update | 10 |
| Product engagement | 1 / 2 / 3–4 / 5+ distinct product views or downloads within 90 days | 5 / 10 / 15 / 20 |
| Industry similarity | Eligible industry ranked 1–2 / 3–4 / 5 by completed sales | 15 / 12 / 10 |
| Any missing or ineligible factor | No qualifying evidence | 0 |

**Direct buying intent.** Linked website sessions and activity records establish what a company did and when. An enquiry can qualify without a product. Product-specific activity is restricted to the supplier’s catalogue when a supplier is known. Only the strongest qualifying event earns points, with the newest first on an equal award. This gives an explicit price request the largest influence.

**Public business signals.** The existing `signal_state` policy checks publication, discovery, age, confirmation, expiry, project lifecycle and status. The daily scorer also requires an available source and a last observation no later than the cutoff. Conflicting, rejected, stale, expired and closed signals cannot earn points. The highest eligible award wins. A separate conflicting record stays flagged. It cannot increase the score. No synthetic expansion type is created.

A full project award requires an in-force project requirement and a recorded product match to an actual supplier offering by the cutoff. A rejected graph link on the match evidence disqualifies the match. A project can still qualify for 15 on its own. A category mentioned in a title alone cannot establish a technical match. Signals carry less weight than direct intent because a public plan might never become a purchase.

**Engagement and duplication.** Within one company, records with the same action and product less than 60 seconds from the last retained occurrence are collapsed, newest first. This also handles replay across sessions. Views and downloads require a product, and count independently. Searches, cart events, quotation requests and enquiries add no browsing points. Repeated research can be useful, but the cap prevents high volume from dominating.

**Industry benchmarks.** The workspace joins paid and fulfilled orders to verified or probable customer links. Both order and observation time must be within the cutoff. Keep the active seller’s INR orders, sum integer paise once per order ID and count distinct company IDs per industry. Multiple orders from one customer increase value only. Other currencies are excluded without conversion. Industry evidence must support the stored classification by the cutoff. Missing, inferred and disputed classifications earn zero and do not populate the benchmark.

Rank by sales descending, then industry name for equal sales. Keep five positions **before** enforcing the three-customer minimum. An ineligible industry retains its rank and yields zero. A sixth industry cannot move up simply because a top-five industry lacks customers. Industry receives the smallest weight because it describes past customers, with no evidence of this prospect’s own buying decision. If no rank qualifies, the page explains that there is insufficient history. Open **Industry Relevance → Explore breakdown**. Select a row under **Overview**, then check its rule, customer subtotals, order evidence and affected prospects. The [Industry Relevance guide](INDUSTRY_RELEVANCE.md) traces an order through the full calculation.

**With and without industry relevance.** The service subtracts the actual industry award from each lead's score, then applies the same `classify` function to the remainder. Zero has no band and appears as **Insufficient evidence**. Both values describe one evaluation. On 28 December 2026 the Arcvale showcase had 19 positive awards among 30 scored leads. Eight crossed a scored band, seven qualified only with industry points and four kept their band. Bellith Automation scores 70 without the 12 points and 82 with them.

## Interpretation and evidence gaps

| Points | Priority | Sales interpretation |
| --- | --- | --- |
| 75–100 | High Priority | Review first. This needs several factors because no single factor or pair can reach 75. |
| 50 to below 75 | Medium Priority | Look for a direct need and confirm the proposed product. A single factor cannot reach 50. |
| 25 to below 50 | Low Priority | An individual enquiry or project could justify qualification even without much corroboration. |
| Above 0 to below 25 | Limited Evidence | The current record is thin. Check for missing information before drawing conclusions. |
| 0 | Outside the list | No supported reason to prioritise outreach yet. |

Quarter-scale thresholds give a sales team straightforward review bands. These cutoffs have no measured conversion guarantee. A missing input earns zero, leaves all other maxima unchanged and incurs no negative points. The drawer distinguishes lack of recorded activity, unsupported classifications, insufficient sales history, conflicts and expired or unavailable signals. Lack of support cannot establish lack of demand.

Offers labelled **Observed** trace to an actual product event. **Inferred** offers trace to a catalogue requirement match. If neither exists, suitability stays unknown. Suggested actions use the strongest direct request, then relevant project context, product research, other updates or monitoring. Confirm specifications and purchase authority before quoting.

## Ordering, charts and comparisons

The default order is total score descending, direct intent descending, most recent eligible timestamp first, eligible public signal count descending, engagement count descending and company ID ascending. An industry observation alone supplies no recent activity. Stable sorting preserves this ranking for equal values in the table. ID resolves display order only.

The four Recharts bars use `100 × count in band / count after all non-priority filters`. The denominator includes results beyond the first 20. Selecting priority narrows the table while retaining the full distribution. Percentages display up to one decimal place and may sum to 99.9% or 100.1%. An empty population shows zero for every band. Prospect filters never change the supplier’s historical benchmark.

Two or three selected leads use the same evaluated rows, ordered by the backend ranking even if the table has been sorted alphabetically. For each pair, subtract the second company's four contributions from the first company's. The signed sum equals their total score gap. A zero gap triggers the first differing tie-break criterion. Equal commercial criteria are explicitly described as tied. Highlighting is restricted to stronger numerical values.

## Worked examples from the synthetic showcase

At 28 December 2026, 14:20 UTC, Bellith Automation had a recent quotation request, an eligible website update, 13 product interactions and a qualifying industry ranked third. **40 + 10 + 20 + 12 = 82**, High Priority.

Arometra Industrial Supply had a recent enquiry, a matched project, no qualifying views or downloads and an industry outside the top five. **30 + 25 + 0 + 0 = 55**, Medium Priority. Bellith’s advantage is **+10 − 15 + 20 + 12 = +27**. Arometra has the stronger public signal. The comparison preserves that advantage.

Arolith Logistics and Devlith Trading both scored **40 + 10 + 20 + 0 = 70**. Arolith appears first because the most recent eligible activity was later. See the [demo guide](LEAD_DISCOVERY_DEMO_GUIDE.md) for the source dates and walkthrough.

## Implementation and updates

- [Python scorer](../backend/app/services/lead_priority.py) uses bulk SQLAlchemy/SQLite queries, grouped dictionaries, sets, integer arithmetic and a deterministic sort. There are no per-lead SQL queries, external model calls, migrations or stored score updates.
- [Workspace service](../backend/app/services/workspace_service.py) supplies the same evaluation to Today, search, source-change summaries and daily leads. Responses contain the cutoff, supplier, method, threshold bands, factors, benchmarks, components, source observations, reasons, offers, activity and guidance. The response uses the existing authenticated workspace routes. No contact, session identifier, device, IP address or raw order payload is required for the breakdown.
- `priority` and `lead_priority` are authoritative. Deprecated `fit`, `lead_fit` and `strong_leads` remain for older clients. High maps to Strong, Medium and Low to Good, Limited Evidence to Early. These aliases are a lossy projection, never inputs to the daily score.
- React and TypeScript filter the complete response and render the distribution, native dialogs, popovers and comparison. The existing pipeline API writes team progress separately. After an import, reopen Lead Discovery or refresh an already open tab. New sales can change ranks and remove existing buyers. New evidence can change scores, and ageing can also reduce a score without any import.
- **Advanced tools → Lead analysis** (`/leads`) retains its catalogue-specific relationship groups and stored inference. Next-Need’s product evaluations and Pathfinder’s request-specific rankings use separate methods. No historical score is converted into daily points.

## Limitations and calibration

An incorrect identity link can put evidence on the wrong company. A shared product catalogue does not prove which supplier attracted a visit. One-minute deduplication can suppress genuine rapid repeats or miss delayed duplicates. The three-customer rule is a small-sample safeguard. Industry sales can still be dominated by one large customer. The dashboard requests `include_purchases=false` and fetches order details in pages only on expansion. The initial response still carries all eligible lead evidence and the top industries’ customer summaries. Profile those payloads and the cost of rechecking eligibility for larger datasets.

For a future pilot, freeze each prospect’s evidence and score at first qualification. Define the outcome in advance, for example a first paid or fulfilled order with this supplier within 90 days. Allow the outcome window to close. Split by time, keep duplicate identities together and exclude observations made after the score date. Compare conversion rates and sample sizes by band, precision among the first calls, lift over a simple recency list and results by supplier and industry. Tune on earlier cohorts, validate on later untouched cohorts and monitor changes over time. Version revisions without rewriting past evaluations. Publish probabilities only after separate calibration and validation.

## Questions evaluators often ask

**Can a lead score 100?** Yes. A recent quote request, eligible matched project, five distinct interactions and qualifying top-two industry contribute 40, 25, 20 and 15.

**Why does a quotation alone score only 40?** It is the strongest individual signal. The higher bands require corroborating evidence.

**Can a sales rep raise priority by changing the stage?** No. The score uses commercial observations. Pipeline stages record team progress.

**Why did this customer disappear after an import?** A linked order with this supplier or an unknown seller blocks new-lead eligibility. Open Customers to inspect the history.

**How can I verify one point total?** Open the score icon, follow **View supporting evidence**, expand each factor’s records, then cross-check the industry under **Explore breakdown → Supporting Records**.

**Why do two leads with equal scores have different positions?** Intent, recency and activity counts resolve ties before the stable identity key. The comparison identifies which criterion applied.

**Does a low score establish that a company will not buy?** No. Sparse records, exposure to different channels or missing historical data can all lower the evidence total.

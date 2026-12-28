# How NexTrace works: study guide

Read this once before presenting. The same ideas are in the app under **How it works**.

## In one breath

A supplier's customers are scattered across Tally, a web store and emails under different spellings. NexTrace joins those records into one customer, links every fact to its source, and tells the sales team who to call, why, and what to offer. It uses fixed rules, so every answer can be explained.

**Records in → duplicates joined → facts linked → leads and needs scored → daily call list**

## 1. Matching (is this the same company?)

Code: `nextrace/matching.py`

1. **Clean.** Lower case, expand short forms (`engg` = engineering), drop legal words (Pvt, Ltd, LLP).
2. **Block.** Compare only records that share a GSTIN, PAN, phone, email, website, address or the start of a name. Comparing everything with everything would be too slow.
3. **Fuzzy name comparison.** Sound-alike spellings are folded together (`Lakshmi` = `Laxmi`). Typing slips are caught by comparing letter sequences (Python's `SequenceMatcher`, the Ratcliff/Obershelp method); two words are alike at 80% or more.
4. **Combine the evidence.**

| Shared detail | Strength |
| --- | --- |
| GSTIN / same PAN inside it / GSTIN with a typing slip | 0.90 / 0.85 / 0.45 |
| Phone, or full email address | 0.60 |
| Company website domain | 0.55 |
| Address | 0.50 |
| Name: same / similar / initials | 0.50 / 0.40 / 0.30 (half for very common names) |
| PIN code | 0.10 |

**Formula (noisy-OR):** `confidence = 1 − (1 − a) × (1 − b) × …`, at most 0.99.
Same name and same phone: `1 − 0.5 × 0.4 = 0.80`.

5. **Decide with safety rules.** The rules make the decision and the score describes it; joined records always show 0.80 or more. One shared detail is never enough. Different GSTINs are never joined automatically. Numbered sister firms (Urja 36, Urja 39) stay apart. Unclear pairs go to **Review**.

A GSTIN's last character is a check digit (a mod-36 checksum), so most typing mistakes are noticed.

## 2. Confidence in a fact

Each source has a reliability. Independent sources that agree are combined with the same formula: 0.69 and 0.60 give `1 − 0.31 × 0.40 = 0.88`. When sources disagree, both values are shown.

## 3. Leads (who has never bought, but might?)

Code: `prospects` in `backend/app/services/workspace_service.py`

A lead has **no order from the supplier in the loaded data** and at least one of these:

| Evidence | Points |
| --- | --- |
| Similar customers: 3 or more customers in its industry, and that industry is in the top 5 by sales | 1 |
| Visited or enquired in the last 90 days | 1 |
| Asked for a quote or sent an enquiry in the last 30 days | 1 more |
| A current public signal (tender, project, hiring, import, news) | 1 |

**3 or 4 = Strong, 2 = Good, 1 = Early.** Ties: asked recently, then newest activity, then more public signals, then more website activity. **Compare** on the Leads page shows the rule that put one lead above another.

Why points and not a percentage? Without real sales results, a "72% chance" would be invented.

## 4. Next needs (what might they buy?)

Code: `refresh_opportunities` in `nextrace/analytics.py`

`score = 100 × identity confidence × (0.30 project + 0.25 browsing + 0.15 history + 0.15 similar customers + 0.15 public news)`

- Each clue is between 0 and 1. Quote request 1.0, enquiry 0.8, add to cart 0.7, download 0.4, search 0.35, view 0.3.
- **Ageing (half-life):** `0.5 ^ (days ÷ half-life)`. 60 days for visits, 180 for purchases.
- Similar customers = the share of high-value customers in the same industry who bought it.
- If sources conflict, the project and news clues are halved.
- 60 and over is high, 30 to 59 medium, below 30 low.

## 5. Reorder due and gone quiet

The usual gap is the **median** number of days between orders, and needs at least three order days. The median is used because one very long gap would distort an average.

- **Reorder due:** more than 1.25 × the usual gap
- **Gone quiet:** more than 3 × the usual gap, and at least 180 days

## 6. How data is stored

Two SQLite database files on the supplier's own machine.

| Customer database | What it holds |
| --- | --- |
| `company_records` | Every record exactly as it arrived |
| `companies` | The one agreed customer |
| `record_links` | Which record belongs to which customer, with confidence and reason |
| `identity_matches` | Pairs that were compared, including unclear ones |
| `orders`, `order_items`, `products` | Purchases |
| `sessions`, `activity_events` | Website visits |
| `business_signals` | Tenders, projects, hiring, news |
| `sources`, `evidence` | Where each fact came from, and when |
| `graph_edges` | The lines of the knowledge graph |
| `opportunities` | Next-need scores, with earlier versions kept |

The second file, `<name>.workspace.sqlite`, holds sign-ins, lead stages, owners and notes.

**Is it a graph database?** No. The graph is stored as linked tables. That is enough at this size, and is simple to run privately.

## 7. New and old records

**New:** check the file → match → join, review or open a customer → update only the customers affected. The same file twice changes nothing. The last file can be undone until something else changes.

**Old:** orders stay as history. Changed facts keep both versions with dates. Public signals stop counting when out of date (tender 45 days, hiring 60, news 90, import 120, project 180) but stay on record. Personal data has a keep-until date and can be found and deleted.

## 8. Why the benchmark exists

A wrong join mixes two customers' orders, which is worse than a missed one. So we report two numbers on records with known answers:

- **Match rate:** of the true pairs, how many we joined
- **False-merge rate:** of the pairs we joined, how many were wrong

| Test | Match rate | Wrong joins |
| --- | --- | --- |
| 13,429 real company names (GLEIF register) | 93% | 0.9% |
| 834 made-up records, built to be difficult | 68.1% | 0 of 719 |

The second is low on purpose: unclear records go to a person. We wrote the rules and the tests, and added the phone numbers and typing mistakes to the real names, so a pilot must repeat this.

## 9. Technology

| Part | Used |
| --- | --- |
| Screens | React, TypeScript, Vite, Tailwind CSS; charts drawn by hand in SVG |
| Service | Python, FastAPI, Pydantic |
| Data | SQLite, SQLAlchemy; NetworkX for graph analysis |
| Tests | pytest, Playwright |
| AI | None needed. Reading a company website can optionally use a Claude model |

## 10. What is different about it

1. It explains **why one lead is above another**, not only a score.
2. It notices and shows **its own wrong joins**.
3. It says **Unknown** instead of guessing.
4. It runs privately, with no AI or outside service.

## 11. Say these openly

- Customers, orders and public records in the demo are invented.
- It does not search the internet for leads. Records are added by file or a connected system.
- The weights were chosen by us, not learned from sales.
- No real supplier has used it yet.

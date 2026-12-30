# Questions judges may ask

Each answer has a short version, the technical version, where the code is, what to show, and the limit.
Figures were checked on 29 December 2026.

## 1. How do you identify duplicates?

**Simple:** We compare names, GSTIN, phone, email, website, address and PIN code. Clear matches join. Unclear ones wait for a person.

**Technical:** Records are first grouped by a shared detail (`blocks`), then each pair is scored. Separate clues combine as 1 − Π(1 − strength), and 0.80 is needed to join.

**Code:** `nextrace/matching.py` (`decide`), `nextrace/matching.py` (`blocks`)

**Show:** Lakshmi Automation, Joined records (`/review?tab=2` or `/customers/6720?show=records`, where all 4 records are grouped under one profile and any 2 can be compared side by side).

**Limit:** Two records with no shared detail and different names are never compared.

## 2. What if two companies share a phone number?

**Simple:** A shared phone alone never joins them. The names must agree too.

**Technical:** A phone adds 0.60, below the 0.80 needed. With different names the pair is rejected or sent to review, depending on what else matches.

**Code:** `nextrace/matching.py` (`decide`)

**Show:** Review matches, any Possible duplicates.

**Limit:** Two firms with the same name and the same phone would be joined.

## 3. What if GSTINs conflict?

**Simple:** Different GSTINs are never joined automatically.

**Technical:** `gstin_relation` returns conflict, and confidence is capped at 0.45. The same PAN inside two GSTINs is one business in two states, so that is not a conflict.

**Code:** `nextrace/matching.py` (`gstin_relation`), `nextrace/matching.py` (`decide`)

**Show:** Review matches, Kept apart on purpose.

**Limit:** We check that a GSTIN is well formed. We do not look it up in the government register.

## 4. How do you tell a branch from a separate company?

**Simple:** Branches share a PAN inside their GSTINs. Words such as Pune Branch or Unit 2 are ignored in names. A different number, such as 36 and 39, means a different firm.

**Technical:** PAN is characters 3 to 12 of the GSTIN. `compare_names` returns sister for names that differ by a number, place or word.

**Code:** `nextrace/matching.py` (`compare_names`), `nextrace/matching.py` (`gstin_relation`)

**Show:** Lakshmi's Web store B record: Tamil Nadu GSTIN, same PAN.

**Limit:** Without a GSTIN, a branch with another name goes to review.

## 5. How do you prevent wrong merging?

**Simple:** We need more than one clue, block GSTIN conflicts, and ask a person when unsure.

**Technical:** Common names, different premises and a shared office each raise the evidence needed. On 13,429 real company names, 57 of 6,286 joins were wrong (0.9%).

**Code:** `nextrace/matching.py` (`decide`)

**Show:** Data, Accuracy.

**Limit:** It is low, not zero. Phones and typing mistakes in that test were added by us.

## 6. Can you reverse a wrong join?

**Simple:** Yes. Split a record, or move it to another customer. Its orders move with it.

**Technical:** `split_record` and `move_record` change the link and keep the earlier decision on record.

**Code:** `nextrace/accounts.py` (`split_record`), `nextrace/accounts.py` (`move_record`), `backend/app/services/record_review.py` (`joined_groups`, `compare`, `history`)

**Show:** Joined records, Not theirs?

**Limit:** The split keeps the record. It does not delete it.

## 7. Which signals do you use?

**Simple:** Past orders, website actions, enquiries, projects, public news and what similar customers buy.

**Technical:** Each signal has a date, a source and a trust level. Old public signals stop counting.

**Code:** `nextrace/analytics.py` (`score_products`), `nextrace/freshness.py` (`signal_state`)

**Show:** What to sell, Evidence.

**Limit:** The signals in the demo are made up.

## 8. How do signals become recommendations?

**Simple:** Each kind of evidence earns points. The total is multiplied by how sure we are who the customer is.

**Technical:** Score = 100 × match confidence × Σ(weight × value). Weights: project 0.30, browsing 0.25, history 0.15, public signals 0.15, similar customers 0.15. Below 5 is not listed.

**Code:** `nextrace/analytics.py` (`score_products`), `nextrace/analytics.py` (`rank_products`)

**Show:** What to sell, How it adds up.

**Limit:** Products with no evidence are not suggested.

## 9. How did you choose the weights?

**Simple:** They are business rules we set. More specific evidence can earn more.

**Technical:** They are fixed in `WEIGHTS`. No model fitted them. We did not tune them to the evaluation.

**Code:** `nextrace/analytics.py`

**Show:** How we rank these products, Why these weights?

**Limit:** A pilot should adjust them with real sales results.

## 10. Is this machine learning?

**Simple:** No. Fixed rules, so the same data always gives the same answer.

**Technical:** Matching, products and leads are deterministic. Only the optional chat helper, website reader and Pathfinder assistant can call an AI model, and only with a key. None of them can change a score.

**Code:** `nextrace/analytics.py` (`score_products`), `backend/app/services/lead_priority.py` (`score`)

**Show:** Save the same record twice.

**Limit:** It does not improve by itself.

## 11. How do you prove it is not hardcoded?

**Simple:** Give us any customer, product or file. The score is worked out when you ask.

**Technical:** The tests pick customers from the data and compare the screen with the server's own calculation. Change one record and only its evidence moves.

**Code:** `backend/app/services/recommendation_changes.py` (`standing`), `backend/tests/test_recommendation_changes.py`

**Show:** See a change, with a customer the judge picks.

**Limit:** The weights and thresholds are constants, by design.

## 12. What if I upload a completely new file?

**Simple:** Common column names are recognised. You see every line that cannot be used, and why, before saving.

**Technical:** `read_table` finds the header row, and `check_orders` checks dates, products and quantities. Nothing is saved until you press Import.

**Code:** `nextrace/updates.py` (`read_table`), `nextrace/updates.py` (`check_orders`)

**Show:** Data, Add records, Choose a file.

**Limit:** Products must be in your catalogue first. Unusual layouts may be refused.

## 13. What if the same invoice is imported twice?

**Simple:** It counts once.

**Technical:** An invoice from the same source with the same number is recognised and skipped, under the write lock.

**Code:** `nextrace/updates.py` (`check_orders`), `nextrace/updates.py` (`import_orders`)

**Show:** See a change, Purchase DEMO-1 twice.

**Limit:** The same sale under two different invoice numbers would count twice.

## 14. How do industry benchmarks work?

**Simple:** We total our own completed sales by industry. A lead in a top industry earns up to 15 points.

**Technical:** Ranks 1 to 5 earn 15, 15, 12, 12 and 10. An industry needs at least 3 customers.

**Code:** `backend/app/services/lead_priority.py` (`benchmarks`), `backend/app/services/lead_priority.py` (`eligible_orders`)

**Show:** Lead Discovery, Explore breakdown.

**Limit:** It reflects who we already sell to, so it can favour familiar industries.

## 15. Why does this product rank first?

**Simple:** It has the most points today. Why ahead? compares it with the next product.

**Technical:** Products sort by score, then by the lower product number for a tie. The comparison is made from the same factors.

**Code:** `backend/app/services/product_ranking.py` (`comparison`)

**Show:** What to sell, Why ahead?

**Limit:** A small lead means the two are close, not that one is certain.

## 16. Is the score a probability?

**Simple:** No. It measures how much evidence there is.

**Technical:** It is a weighted sum. Turning it into a chance of sale needs real won and lost results.

**Code:** `nextrace/analytics.py` (`score_products`)

**Show:** How it works, Next needs, What each number means.

**Limit:** We do not show a chance of sale anywhere.

## 17. Could future data leak into the evaluation?

**Simple:** No order, visit or signal from after the cutoff is used to make a suggestion. A few company details are today's values, and the report says so.

**Technical:** `_as_it_was` builds an in-memory copy with only what was known at the cutoff. 36 later record matches and 1 late order were left out.

**Code:** `nextrace/evaluation.py` (`_as_it_was`)

**Show:** See the test on past orders, How we tested this.

**Limit:** Match confidence, industry, source trust and which customer a visit belongs to are stored without history, so the test uses today's values. That could flatter the result a little.

## 18. How did you evaluate performance?

**Simple:** We hid 90 days of orders, made suggestions, then checked what customers bought.

**Technical:** Of 41 customers who bought, NexTrace's first 3 suggestions matched 33 (80%). First only: 18. First 5: 40.

**Code:** `nextrace/evaluation.py` (`evaluate_what_to_sell`), `nextrace/evaluation.py` (`with_hit_rates`)

**Show:** See the test on past orders.

**Limit:** One period of sample data. The lead score has not been tested, because no lead results are recorded.

## 19. What baseline do you compare with?

**Simple:** Two simple rules: suggest best sellers, or repeat their last purchases.

**Technical:** First 3: NexTrace 33, best sellers 29, last purchases 27, of 41. First-time products: NexTrace 8, best sellers 11, of 22.

**Code:** `nextrace/evaluation.py` (`evaluate_what_to_sell`)

**Show:** The same panel, First-time products.

**Limit:** NexTrace loses to best sellers on first-time products.

## 20. How do recommendations update when new information arrives?

**Simple:** As soon as the record is saved. You see before and after.

**Technical:** `Comparison` scores the customer before and after the save, at the same moment, so only the new record can explain the difference.

**Code:** `backend/app/services/recommendation_changes.py` (`comparing`), `backend/app/services/lead_changes.py` (`compare`)

**Show:** See a change. Or Add enquiry for a lead.

**Limit:** Up to 20 changed customers are listed. The others are correct when opened.

## 21. How do you handle missing information?

**Simple:** We say Unknown. Missing evidence earns no points.

**Technical:** `company_facts` marks a fact as unknown, single, disputed or old. Nothing is filled in.

**Code:** `nextrace/facts.py` (`company_facts`), `nextrace/facts.py` (`judge`)

**Show:** What we know.

**Limit:** A company's industry may be guessed from its name. It is marked as our guess and never raises a score.

## 22. What about unreliable sources?

**Simple:** They count for less, and disagreements are shown.

**Technical:** A fact's weight is source trust × source status × match confidence × age. An unreachable source counts half, a retired one a fifth.

**Code:** `nextrace/facts.py` (`weigh`), `nextrace/updates.py` (`set_source_status`)

**Show:** Data, Sources.

**Limit:** The trust levels are set by us, not measured.

## 23. How do you protect customer information?

**Simple:** It stays on your computer. People sign in, and a person's data can be found and deleted.

**Technical:** Changes need a role and a same-site request. Personal records have a keep-until date.

**Code:** `backend/app/access.py` (`check_origin`), `nextrace/privacy.py` (`delete_person`)

**Show:** Data, Personal data.

**Limit:** Database files are not encrypted by NexTrace. If the chat helper or Pathfinder assistant is turned on, the question and a short business summary go to an AI service.

## 24. Can it work with real company data?

**Simple:** Yes. Start an empty workspace and import your products and orders.

**Technical:** `start.py new` creates it. CSV, Excel and a keyed connection are supported.

**Code:** `nextrace/updates.py` (`start_business`), `nextrace/updates.py` (`import_orders`)

**Show:** Show the start.py help text.

**Limit:** No real Indian supplier has used it yet.

## 25. What are the limits of synthetic data?

**Simple:** It shows the method works. It cannot show how much a business would gain.

**Technical:** The sample has 128 companies and 708 orders, and we made up the patterns in it.

**Code:** `nextrace/generate.py`

**Show:** Point to the Sample data label.

**Limit:** Every performance number on sample data needs a real pilot.

## 26. How would it scale beyond SQLite?

**Simple:** The rules stay the same. The storage would move to a server database.

**Technical:** SQLAlchemy sits between the code and the database, and matching compares only records that share a detail.

**Code:** `nextrace/db.py`, `nextrace/matching.py` (`blocks`)

**Show:** None. This is a plan.

**Limit:** Not done. Some queries are written for SQLite, and one save happens at a time.

## 27. How are suppliers kept apart?

**Simple:** Each supplier runs its own workspace. Scores use only that supplier's sales.

**Technical:** Orders are filtered by `seller_id` in the workspace, rankings and benchmarks.

**Code:** `backend/app/services/workspace_service.py` (`orders`), `backend/app/services/lead_priority.py` (`eligible_orders`)

**Show:** Point to the supplier name at the top.

**Limit:** This is not a shared online service with many suppliers in one database.

## 28. Does joining records inflate revenue?

**Simple:** No. Joining moves orders to one customer. It never copies them.

**Technical:** Each order has one customer. `absorb` changes who it belongs to, and totals count each order once.

**Code:** `nextrace/accounts.py` (`absorb`)

**Show:** Lakshmi, Orders.

**Limit:** Unplaced orders are left out until someone decides.

## 29. What is built, and what is planned?

**Simple:** Built: matching, review, profiles, product and lead ranking, imports, undo, evaluation and privacy tools.

**Technical:** Planned: a pilot with real sales, weights set from results, a server database, and ready-made Tally and Zoho links.

**Code:** `backend/app/services/workspace_changes.py` (`import_file`)

**Show:** Use any page in the menu.

**Limit:** The planned items do not exist yet.

## 30. What is new here?

**Simple:** One path from messy records to who to call and what to offer, with the reason at each step.

**Technical:** Each method is well known. The value is in joining them, with live before and after scores and honest tests, for Indian B2B data such as GSTIN, PAN and PIN codes.

**Code:** `nextrace/matching.py` (`decide`), `nextrace/analytics.py` (`score_products`), `backend/app/services/lead_priority.py` (`evaluate`)

**Show:** The 90-second demo.

**Limit:** We have not proved that no other product does this.

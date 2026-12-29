# NexTrace hackathon video demonstration plan

Inspected the running website at **http://localhost:5173/** on **3 December 2026** using Chromium through the project's installed Playwright tools. The native browser connector could not attach; the local browser fallback successfully rendered and exercised the application. This plan describes observed UI results, supported by local read-only source inspection. Application code and source data were not modified. The only deliverables added are this plan and screenshots under [docs/video-demo-screenshots](docs/video-demo-screenshots/).

## Recommended story and recording order

**“Turn fragmented customer records into an explainable warehouse automation sales investigation.”** Act as the commercial intelligence lead for **Synthetic NexTrace Component Supply**. Start with existing customer **RoboTech Industries Pvt Ltd**, connect its purchases, browsing and contradictory project signals, identify a supported product gap, then expand into Bengaluru and Chennai to shortlist two new prospects through a live evaluation.

The strongest sequence is **Account → Constellation → Trajectory → Next-Need → Territory → Lead Discovery → live Opportunity Pathfinder → supplier prospect graph/geography**. This connects the modules through the same supplier, four products, and a shared reference instead of introducing unrelated examples.

Suggested edited running time: **4–5 minutes**. Record each state separately with the exact steps below, then join them with the continuous narration. Preparing tabs and scrolling are filming choices, not app features.

| Video time | Screen and action | Narration / business point |
|---|---|---|
| 0:00–0:12 | Optional brief Overview opening; move into RoboTech | “Industrial sales context is scattered across company identities, transactions, browsing and project announcements. NexTrace connects it.” |
| 0:12–0:40 | RoboTech account header; optional Identity and purchase detail | “This is one canonical customer: ₹93,150 in completed purchases, three orders and twelve observed interactions. Similar names remain separately reviewable.” |
| 0:40–1:10 | RoboTech constellation; inspect and expand warehouse project | “Here is the connection from customer to products, orders and source observations. Inferred requirements remain distinct from observed purchases.” |
| 1:10–2:00 | Trajectory Overview → filtered Past → Present → focused Future | “We can inspect what happened, what applies at a chosen reference, and which prospective inferences were retained—with evidence and separate clocks.” |
| 2:00–2:30 | Next-Need: NEMA23 stepper motor; evidence #363 | “The motor has browsing and an applicable project requirement, but no completed purchase in this supplier scope. That makes it a supported investigation, with the source evidence one click away.” |
| 2:30–2:55 | Territory: supplier coverage, then Bengaluru | “Bengaluru contains five accounts, two completed customers and two stored suggestions. There is a local expansion question alongside existing customer work.” |
| 2:55–3:20 | Lead Discovery: four products, Bengaluru, applicable requirements; inspect Bayline | “The same product scope surfaces RoboTech and Bayline. Bayline has project support without recorded product engagement or orders.” |
| 3:20–4:15 | Pathfinder review → Find Opportunities → inspect Bayline | “Now we evaluate an explicit commercial brief live, requiring supported warehouse automation capability. Two prospects remain, with transparent scores and separate confidence weights.” |
| 4:15–4:40 | Geographic results, then supplier prospect constellation | “Bayline in Bengaluru and Coromandel in Chennai are the shortlist. We can trace each recommendation back to the project and capability context before sales follows up.” |

Say once near the beginning: **“This demonstration uses explicitly labelled synthetic industrial data.”** The compelling outcome is an explainable shortlist and a suggested investigation, not a completed sale, sent message or predicted purchase.

## Reference and exact entities

Use **2026-11-26 00:00:00 UTC** throughout. Enter that timestamp in controls labelled UTC; it is **05:30 IST**. URLs below encode it as 2026-11-26T00%3A00%3A00Z. The current unpinned site uses a later reference, which changes freshness and historical-evaluation labels. Do not press **Reset reference** during the main take.

| Entity | Exact displayed name | ID / SKU |
|---|---|---|
| Supplier | Synthetic NexTrace Component Supply | Company **677** |
| Existing customer / main account | RoboTech Industries Pvt Ltd | Company **1** |
| Primary new prospect | Synthetic Bayline Integration Works | Company **680**, Industrial automation, Bengaluru |
| Second new prospect | Synthetic Coromandel Warehouse Systems | Company **687**, Warehousing and logistics, Chennai |
| Core product | 24V PLC controller | Product **98**, **SYN-001** |
| Core product | Industrial inductive proximity sensor | Product **100**, **SYN-003** |
| Core product / strongest gap | NEMA23 stepper motor | Product **101**, **SYN-004** |
| Core product | 48V brushless motor driver | Product **102**, **SYN-005** |
| Purchased comparison product | 6-axis educational robot arm | Product **97**, **SYN-000** |

The supplier has **nine current offered products**. Use all nine for the initial account/product overview, then deliberately narrow discovery and Pathfinder to **98, 100, 101, 102**. Keep categories empty to avoid accidentally changing that explicit scope.

## 1. Account Intelligence: establish the customer

Open [RoboTech brief](http://localhost:5173/accounts/1?tab=brief&as_of=2026-11-26T00%3A00%3A00Z).

Pause on the account header and metrics:

- Identity weight **0.95**, verification **Synthetic**.
- Completed purchase value **₹93,150.00**; **3 completed / 3 stored orders**.
- **12 observed events**, **4 browsing sessions**.
- **2 business signals**, **5 stored opportunities**.

Optional supporting account tabs, all implemented and inspected:

| Tab / exact URL | Best detail to show |
|---|---|
| [Purchases](http://localhost:5173/accounts/1?tab=purchases&as_of=2026-11-26T00%3A00%3A00Z) | Click **Expand ORD-00-02**. Fulfilled order: **₹41,400**, **2026-08-28 00:00 UTC**, seller company 677, two line items. Monthly completed totals: **July ₹20,700; August ₹72,450**. The default order page shows only two of three orders; use **Next** for the oldest. |
| [Activity](http://localhost:5173/accounts/1?tab=activity&as_of=2026-11-26T00%3A00%3A00Z) | **1 quote request, 4 views, 4 searches, 3 add-to-cart events**. Most recent: proximity sensor quote request, **24 November at 00:08 UTC**. |
| [Business Signals](http://localhost:5173/accounts/1?tab=signals&as_of=2026-11-26T00%3A00%3A00Z) | Active warehouse project versus conflicting paused-project observation; expand **Project requirements (4)** on the active project if needed. |
| [Identity](http://localhost:5173/accounts/1?tab=identity&as_of=2026-11-26T00%3A00%3A00Z) | **2 linked source records**, including **Robo Tech Industries**, link weight **0.88**. **2 unresolved candidates**, including **RoboTech Instruments Pvt Ltd** with conflicting GSTIN **SYNTH-GST-9999**. **78** stored match explanations. Do not describe unresolved names as confirmed aliases. |
| [Opportunities](http://localhost:5173/accounts/1?tab=opportunities&as_of=2026-11-26T00%3A00%3A00Z) | **5** retained product headers. **Explain recommendation #2** opens proximity-sensor reasoning. Scores are legacy and supplier unattributed. |
| [Evidence](http://localhost:5173/accounts/1?tab=evidence&as_of=2026-11-26T00%3A00%3A00Z) | **215** account-scoped evidence records at this pin. Some identity observations are deliberately redacted. Use the product evidence route below for a clearer source demonstration. |

Screenshots: [account](docs/video-demo-screenshots/02-robotech-account.png), [purchase detail](docs/video-demo-screenshots/18-purchase-details.png), [identity](docs/video-demo-screenshots/19-identity-resolution.png), [activity](docs/video-demo-screenshots/20-observed-activity.png).

## 2. Best constellation scenarios

### Main evidence graph: RoboTech

Open [RoboTech constellation, one hop](http://localhost:5173/accounts/1?tab=graph&as_of=2026-11-26T00%3A00%3A00Z&g_depth=1).

1. Click **Expanded view**; its accessible name is **Expand graph workspace**.
2. Leave **Depth = 1 hop**, **60 nodes**, **120 edges**, all entity types and all relationship natures. Keep **Show edge labels** unchecked.
3. Click the icon labelled **Fit graph to view**. At 1920×1080, use **Zoom out graph** twice if nodes fall below the visible panel; pan the canvas upward slightly. Expanded view can still extend beyond the visible height.
4. Initial result: **16 displayed stars / 37 displayed relationships**. The permitted full account projection is **39 nodes / 79 relationships**. Distinguish loaded counts from available counts.
5. Click **SYNTHETIC Warehouse automation project** (graph ID **entity:630**). Inspector: confidence **0.85**, **Active / Eligible**, effective weight **0.571**, source reliability **0.8**.
6. Click **Expand selected node**, or the **+** on that star. Observed result: **20 displayed stars / 41 relationships**. The four extracted category requirements become visible.
7. Point to **SYNTHETIC project reportedly paused** (entity:654), which carries a warning. Use Present below to explain its ineligibility clearly.

Alternative: **Depth = 2 hops** loads **35 stars / 67 relationships**, adding more activity and identity detail. This is richer but visually busier; the one-hop graph plus one project expansion gives a clearer film sequence.

Observed links use solid blue lines, inferred links violet dashed lines, and structural links grey dotted lines in the constellation. Star size and position are presentation choices, not business importance. **Loaded records** provides individually selectable entities and parallel relationships when a star or edge is difficult to click.

Screenshots: [initial constellation](docs/video-demo-screenshots/03-robotech-constellation.png), [project inspection and expansion](docs/video-demo-screenshots/06-project-graph-inspection.png).

### Best wide network: the supplier

Open [supplier constellation](http://localhost:5173/accounts/677?tab=graph&as_of=2026-11-26T00%3A00%3A00Z&g_depth=1). Click **Expanded view**. With all filters open, it loads **39 stars / 115 relationships**: the supplier, customers, prospects, catalogue and source/location context. This is the best broad network overview, but its parallel links make it dense.

For a cleaner closing hero, open [supplier prospect constellation](http://localhost:5173/accounts/677?tab=graph&as_of=2026-11-26T00%3A00%3A00Z&g_depth=1&g_node=companies&g_nature=inferred).

- Exact filter state: **Company** is the only checked entity type; **Inferred** is the only checked relationship nature; **1 hop**, **60 nodes**, **120 edges**, labels off.
- Observed result: **12 stars / 30 relationships**, representing the supplier plus **11 distinct prospective companies**. Multiple stored suggestions can connect the same pair; 30 is not a count of distinct prospects.
- Use **Expanded view**, **Fit graph to view**, two **Zoom out graph** clicks, then drag blank canvas upward about 120 px if needed. This produced the captured framing at 1920×1080.
- These are **existing stored graph suggestions**, not relationships written by the live Pathfinder run. Present this as connected context, not proof the live evaluation updated the graph.

Screenshots: [full supplier graph](docs/video-demo-screenshots/04-supplier-constellation.png), [clean prospect graph](docs/video-demo-screenshots/25-prospect-constellation.png).

## 3. Most impressive Trajectory Intelligence scenario

Use **RoboTech**, whose mix of purchases, browsing, conflicting signals and retained revisions is stronger than the sparse supplier-account trajectory.

Open [Trajectory Overview](http://localhost:5173/accounts/1?tab=trajectory&as_of=2026-11-26T00%3A00%3A00Z&t_view=overview). Scroll the trajectory heading to the top so its three perspective cards fill the shot.

- **Past:** ₹93,150, **3 / 3** completed/stored orders, **12 / 4** events/sessions, **97 timeline records**.
- **Present:** **12 events** in the default 30-day window, **2 signals / 1 eligible**, **5 active / 5 stored requirement versions**; one active and one conflicting signal.
- **Future:** **5 product headers**, **19 retained revisions**, **0 customer suggestions** for this customer account; **4 eligible / 5 stored project matches**.

### Past: show actual buying behavior

Open [filtered observed-activity timeline](http://localhost:5173/accounts/1?tab=trajectory&as_of=2026-11-26T00%3A00%3A00Z&t_view=past&t_from=2026-11-21T00%3A00%3A00Z&t_to=2026-11-24T23%3A59%3A59Z&t_kind=view&t_kind=search&t_kind=add_to_cart&t_kind=quote_request).

Equivalent UI actions: **Past – Recorded history** → From UTC **2026-11-21 00:00:00**, To UTC **2026-11-24 23:59:59** → **Apply date range** → open **Event types** → select only **Product view, Search, Added to cart, Quote request** → close the filter list.

The filtered timeline contains **12 activity events**, rather than all 97 overlapping timeline records. Newest is the **proximity-sensor quote request on 24 November, 00:08 UTC**. The **NEMA23 add-to-cart on 23 November, 00:08 UTC** supplies the strongest link to the later product-gap demonstration. Open either timeline row to reveal evidence and **View in constellation** links.

### Present: explain contradictory observations

Open [Present, seven-day window](http://localhost:5173/accounts/1?tab=trajectory&as_of=2026-11-26T00%3A00%3A00Z&t_view=present&t_days=7), or click **Present – Context at the reference**, then **7 days**.

Observed window: **19–26 November UTC**, **12 recent events**, **2 signals**, **1 eligible**, **5 active requirement versions**.

| Observation | Active warehouse project #630 | Paused-project report #654 |
|---|---|---|
| Displayed status | Active / Eligible | Conflicting / Ineligible |
| Confidence weight | **0.85** | **0.65** |
| Effective weight | **0.571** | **0.3275** |
| Source reliability | **0.8** | **0.6** |
| Published / discovered / last confirmed | **18 / 23 / 25 November** | **18 / 23 / 25 November** |

Best line: **“A positive evidence weight does not make a conflicting signal eligible demand.”** The fifth requirement version comes from the conflicting signal; five active versions are not five eligible product needs. No complete project lifecycle transition history is persisted, so do not narrate a proven active → paused → completed sequence.

### Future: separate evaluation cutoff from recording time

Open [Future focused on proximity-sensor opportunity #2](http://localhost:5173/accounts/1?tab=trajectory&as_of=2026-11-26T00%3A00%3A00Z&t_view=future&t_opportunity=2).

Equivalent actions: **Future – Stored prospective inferences** → **Opportunity ID (optional) = 2** → **Apply opportunity filter** → scroll to **Retained revision recordings**.

One product header remains: proximity sensor, latest stored score **55.45**, with **four retained recordings**:

| Revision | Recorded UTC | Stored score | Evaluation cutoff UTC |
|---|---|---:|---|
| #2 | 2026-11-26 18:44:14 | **64.06** | 2026-11-26 00:00:00 |
| #83 | 2026-11-26 18:44:16 | **55.45** | 2026-11-26 00:00:00 |
| #183 | 2026-11-27 07:36:12 | **55.45** | 2026-11-26 00:00:00 |
| #274 | 2026-11-27 07:36:13 | **55.45** | 2026-11-26 00:00:00 |

Use **Time axis = Recording time**, then switch to **Evaluation cutoff**. Points overlap because all four share the same evaluation cutoff. The exact table preserves each recording. Open **Snapshot #274 details** to show retained reasons and components: history **0.7071**, browsing **0.8306**, external **0.2855**, peers **1**, project **0.257**, including the retained explanation that conflicting sources halve project/external contributions.

This is the strongest temporal-intelligence moment: **“We preserve what was evaluated and when it was recorded, rather than inventing a forecast between points.”** Do not claim the 64.06-to-55.45 difference proves falling demand or a comparable scoring trend; historical method equivalence is not established. All four recordings are after the pinned reference and are explicitly labelled. They are inspectable retained knowledge, not an as-known-then reconstruction.

Screenshots: [overview](docs/video-demo-screenshots/07-trajectory-overview.png), [filtered Past](docs/video-demo-screenshots/08-trajectory-past.png), [Present](docs/video-demo-screenshots/09-trajectory-present.png), [recording-time revisions](docs/video-demo-screenshots/10-trajectory-revisions.png), [same-cutoff chart](docs/video-demo-screenshots/11-same-cutoff-revisions.png).

## 4. Next-Need: the supported product gap

Open [RoboTech Next-Need, motor selected](http://localhost:5173/next-need?company_id=1&supplier_id=677&as_of=2026-11-26T00%3A00%3A00Z&product=101).

Exact controls: **Selected company = RoboTech Industries Pvt Ltd**; **Catalogue supplier = Synthetic NexTrace Component Supply**; products/categories empty; **Recording visibility = Include and label later recordings**; **Opportunity type = All opportunity types**; **Show = Products with supporting context**; **Sort = Evidence groups**. Click **NEMA23 stepper motor**, or its **Inspect product →** button.

Initial all-catalogue overview: **5 supported products, 4 with engagement, 4 with applicable requirements, 2 with completed history, 3 supported gaps, 5 with retained inference**. These product counts overlap.

| Product | Legacy score | Completed orders in scope | Interactions | Applicable matches |
|---|---:|---:|---:|---:|
| Proximity sensor | **55.45** | **3** | **3** | **1** |
| NEMA23 stepper motor | **25.86** | **0** | **3** | **1** |
| 48V brushless motor driver | **25.70** | **0** | **3** | **1** |
| 24V PLC controller | **12.21** | **0** | **0** | **1** |
| 6-axis educational robot arm | **37.67** | **3** | **3** | **0** |

The motor is the best inspection because it combines **search → view → add to cart**, an applicable **Motors** requirement, and no attributable completed purchase. It has **4 retained revisions**. Specifications shown are **2.2 Nm**, **3 A**, **1.8° step**; these catalogue values do not establish project compatibility.

In **Supporting context**, scroll to **Recorded product engagement**, then click **Evidence #363**. The inspector shows activity event **237**, observed **2026-11-23 00:08 UTC**, confidence **0.95**, source **Synthetic website export**, reliability **0.85**, and explicit provenance contexts. Close it with **Close evidence inspector**. Product inspector tabs **Revision history** and **Evidence** provide additional retained context.

Suggested narration: **“This gap is supported by observed engagement and a project requirement. Missing purchase history alone does not qualify it.”** The stored action asks whether the motor fits current requirements; it does not send outreach.

Screenshots: [motor gap](docs/video-demo-screenshots/13-next-need-gap.png), [source evidence](docs/video-demo-screenshots/12-product-evidence.png).

## 5. Best geographic demonstrations

### Territory: national context → Bengaluru

Open [supplier customer coverage](http://localhost:5173/territory?supplier_id=677&as_of=2026-11-26T00%3A00%3A00Z&layer=coverage).

Exact controls: **Supplier = Synthetic NexTrace Component Supply**; all states/cities/industries/categories/products; click **Supplier customer coverage**. Optional layer buttons are **Account concentration**, **Observed product engagement**, **Applicable business signals**.

Observed national context:

- **28 accounts**, **52 stored locations**, **8 cities across 6 states**.
- **16 completed customers** of supplier 677; **71 completed transactions** in the overall territory data.
- **27 applicable signals**, **2 ineligible**, **29 active requirements**.
- **288 observed events**, **10 companies with stored suggestions**, **101 stored product headers**.
- Completed purchase value **INR 18,44,600.00**; **6 unmapped accounts** and **8 unattributed events**.
- Account concentration: **Bengaluru 5; Chennai 4; Hyderabad 4; Ahmedabad, Coimbatore, Mumbai, New Delhi and Pune 3 each**. City memberships can overlap; these are not population/market-size estimates.

Then select **City = Bengaluru**, click its map marker, or open [Bengaluru coverage directly](http://localhost:5173/territory?supplier_id=677&as_of=2026-11-26T00%3A00%3A00Z&layer=coverage&city_id=IN-CITY-Q1355).

Observed: **5 accounts, 8 locations, 2 completed customers, 36 events, 2 stored-suggestion companies, 4 eligible / 1 ineligible signals, 8 active requirements, 18 product headers, INR 1,33,650.00 completed value**. Accounts include RoboTech, Rivetpath, Servofern, Bayline and the supplier itself. **NEMA23 has 0 completed orders, 6 events and 2 active inferred matches** in this regional product summary.

Use this to bridge from existing customer RoboTech to new prospect Bayline. City ID is **IN-CITY-Q1355**; Karnataka is **IN-STATE-LGD-29**. Chennai uses **IN-CITY-Q1352**, Tamil Nadu **IN-STATE-LGD-33**.

### Supplier graph geography: strongest relationship visualization

Open the **unfiltered supplier graph** from section 2, click **Expanded view**, then **Geographic View**. Use the full graph, not the company/inferred-only filter, to compare observed and inferred links.

This displays supported city associations for customers/prospects across **Bengaluru, Chennai, Hyderabad, Pune, Coimbatore and Ahmedabad**, with actual stored relationship lines. Geographic captions distinguish observed teal, inferred violet dashed and structural grey dotted lines. Co-located entities are grouped and their links listed, without artificial coordinate offsets. **16 scoped entities have no supported coordinates** in the full supplier geographic response.

This is a stronger geographic scene than RoboTech alone, whose known locations and orders all resolve to Bengaluru.

### Trajectory geography and Pathfinder geography

In RoboTech Trajectory, click **Geographic View**, then **Observation type = orders**. It shows **ORD-00-00, ORD-00-01, ORD-00-02** at Bengaluru, using shipping/billing location attribution. The other choices are **locations** and **business signals**. This is implemented and inspected, but it adds little visual variety to the core video. Geographic-view choice and observation filter are local UI state, so reloading its URL does not restore these selections.

After the strict Pathfinder evaluation, click **Explore geographic results**: **Bengaluru · 1 returned company** and **Chennai · 1 returned company**. These are city associations of the actual two results, not predicted factory sites or travel routes.

**Current visual limitation:** the national outline is unavailable in all map views. The warning is explicit: “Local restricted map is not enabled or is missing.” City markers, reference grid, regional filters and relationship lines still work. **Mumbai and New Delhi have no usable coordinates in the metadata**, so their accounts can appear in tables without markers. Do not promise an India outline, state polygons, heatmap, driving route, migration animation or verified facility geolocation in this build.

Screenshots: [national coverage](docs/video-demo-screenshots/15-territory-national.png), [Bengaluru](docs/video-demo-screenshots/22-territory-bengaluru.png), [supplier relationship geography](docs/video-demo-screenshots/05-supplier-geography.png), [Pathfinder cities](docs/video-demo-screenshots/21-pathfinder-geography.png), [trajectory orders geography](docs/video-demo-screenshots/26-trajectory-geography.png).

## 6. Lead Discovery: connect the product scope to Bayline

Open [four-product Bengaluru discovery](http://localhost:5173/leads?supplier_id=677&as_of=2026-11-26T00%3A00%3A00Z&product_ids=98&product_ids=100&product_ids=101&product_ids=102&city_id=IN-CITY-Q1355&relationship=project_requirement).

Equivalent filters:

1. **Supplier = Synthetic NexTrace Component Supply**.
2. Multi-select exactly **24V PLC controller, Industrial inductive proximity sensor, NEMA23 stepper motor, 48V brushless motor driver**. The native product selector uses **Ctrl+click** on Windows.
3. Categories empty; Industry and State unrestricted; **City = Bengaluru**.
4. **Relationship = Applicable project requirements**; **Show = Accounts with supporting context**; **Sort = Evidence groups**.

Observed result: **2 relevant accounts**, **1 with engagement**, **2 with applicable projects**, **1 existing completed customer**.

- **RoboTech:** **9 selected-product interactions**, **4 applicable requirement matches**, **3 matching completed orders**.
- **Synthetic Bayline Integration Works:** **0 interactions**, **4 requirement matches**, **0 matching completed orders**.

Click **Synthetic Bayline Integration Works** / **Inspect account →**. Show **SYNTHETIC warehouse automation deployment**, active/eligible, published **20 November UTC**, stored confidence **90%**. Four matched categories each have **90% stored relevance**. **Evidence #3369** is the motor match; **#3367/#3368/#3370** cover controller/PLC/sensor matches.

At this pin and filter state, Lead Discovery says **no applicable retained supplier-specific suggestion**; it does not produce a fresh numerical score. That makes **Evaluate supplier opportunities** the natural next button. It transfers supplier, product scope and reference to Pathfinder, but **does not restrict the next evaluation to Bayline or Bengaluru**. Set South India preferences explicitly in the next section.

Screenshot: [Bayline discovery inspection](docs/video-demo-screenshots/23-lead-bayline.png).

## 7. Best live Opportunity Pathfinder evaluation

Open [preselected Pathfinder catalogue scope](http://localhost:5173/pathfinder?supplier_id=677&as_of=2026-11-26T00%3A00%3A00Z&product_ids=98&product_ids=100&product_ids=101&product_ids=102), or use **Evaluate supplier opportunities** from Lead Discovery.

Only supplier, product IDs and reference are initialized by this URL. The objective, capabilities, preferences, strictness and live results require the following UI actions; there is no fully configured live-result permalink.

### Exact builder choices

1. **01 Business profile**
   - **Business mode = Existing catalogue supplier**.
   - **Existing supplier = Synthetic NexTrace Component Supply** (677).
   - Click **Continue →**.
2. **02 Products & capabilities**
   - **Product categories:** empty / All available.
   - **Catalogue products:** exactly **24V PLC controller; Industrial inductive proximity sensor; NEMA23 stepper motor; 48V brushless motor driver**. Summary must say **4 selected / 4 effective products**.
   - **Required candidate capabilities:** select only **warehouse automation**.
   - Check **Exclude candidates with unconfirmed required capabilities**.
   - Close open choice dropdowns by clicking their summaries, then **Continue →**.
3. **03 Objective & preferences**
   - Exact **Commercial objective**: **Enter the warehouse automation market in South India with robotics components**.
   - **Target industry preferences:** **Industrial automation** and **Warehousing and logistics**.
   - **Target region preferences:** only **South India**.
   - **Result state = All result states**; **Result city = All result cities**.
   - Close dropdowns, especially region preferences, then **Continue →**.
4. **04 Review & evaluate**
   - **Evaluation reference UTC = 2026-11-26 00:00:00**.
   - **Result count = 20**; **Minimum original engine score = 0**.
   - Confirm four products, warehouse automation criterion and the three target-preference values.
   - Click **Find Opportunities** once. Wait until the running panel is replaced by **2 opportunities to investigate**, then scroll to results.

### Observed live output

| Statistic | Result |
|---|---:|
| Companies in dataset | **28** |
| Ranked engine pool | **2** |
| Returned opportunities | **2** |
| Explicit engine exclusions | **26** |
| Rows outside result geography | **0** |
| Local evaluation time, repeat runs | **1.60–1.63 seconds** |
| Browser click-to-result time, repeat runs | **1.91–1.95 seconds** |

| Original rank | Company | City | Original score / 100 | Confidence weight |
|---|---|---|---:|---:|
| **1** | **Synthetic Bayline Integration Works** | Bengaluru | **73.78** | **0.7629** |
| **2** | **Synthetic Coromandel Warehouse Systems** | Chennai | **69.91** | **0.7629** |

Both have **4 products with authoritative account context**, **39 engine support references**, an active applicable warehouse deployment signal and recorded **supported warehouse automation capability, confidence 0.9**. Neither has trusted completed supplier orders, recorded-only orders, other-supplier completions or unknown-seller records in the inspected output.

Click Bayline / **Inspect opportunity →**. Pause on score, explanation and **Original score breakdown**:

| Factor | Bayline value | Weight | Normalized score contribution |
|---|---:|---:|---:|
| Industry | **1.0000** | 0.15 | **15.79** |
| Product | **0.6939** | 0.25 | **18.26** |
| Project | **0.4372** | 0.20 | **9.20** |
| Geography | **1.0000** | 0.15 | **15.79** |
| Similarity | **0.5000** | 0.10 | **5.26** |
| Profile | **Unavailable** | 0.05 | **Unavailable** |
| Capabilities | **0.9000** | 0.10 | **9.47** |

The score uses the known-factor denominator; rounded contributions may not sum exactly to the displayed score. Confidence remains separate. The result is **not a 73.78% purchase probability**. Coromandel's product/project values are **0.5962 / 0.3756**; the other displayed factor values match Bayline's.

Scroll the inspection to **Candidate capability context** and **Authoritative supporting evidence**. Bayline has **14 inspectable, 25 unavailable or restricted, 0 omitted** supporting references. Click **Evidence #3343** for warehouse-project provenance, or **#3369** for the Motors match. The review suggestion is to investigate the project and confirm status/specifications. This is not an email or action sent to the customer.

Click **Explore geographic results**, then optionally **Bengaluru · 1 returned companies ↗** to return to regional context. Connected account/graph/trajectory pages open broader existing observations and do not inherit all objective/capability weights.

Screenshots: [review inputs](docs/video-demo-screenshots/14-pathfinder-review.png), [live shortlist](docs/video-demo-screenshots/16-pathfinder-live-results.png), [Bayline explanation](docs/video-demo-screenshots/17-pathfinder-bayline-inspection.png), [result geography](docs/video-demo-screenshots/21-pathfinder-geography.png).

### Optional contrast, if time permits

A broader tested run used the **same objective/preferences/capability**, all **9 products**, and **strict capability exclusion unchecked**. It returned **11 opportunities**, **17 explicit exclusions**, in **3.69 seconds engine / 3.99 seconds browser**. Servofern, Voltmeadow and Stratavale each scored **95.52**, but confidence was only **0.2959**; Bayline and Coromandel appeared at ranks **5 and 6**, **73.78 / 69.91**, confidence **0.7629**.

This is a useful explanation of why score and evidence confidence are separate. It is optional; the stricter two-company live result is clearer and more defensible as the main take. Do not claim the strict run proves a universal precision improvement.

### Stored fallback: distinctly label it

If live evaluation fails, open [Pathfinder](http://localhost:5173/pathfinder?as_of=2026-11-26T00%3A00%3A00Z), click **Stored evaluations**, then the single **Synthetic NexTrace Component Supply** history item with the warehouse automation objective. Observed retained cutoff **26 November**, recorded **27 November 07:28:08 UTC**, **10 ranked rows**.

This is a different retained request: **Stratavale rank 1, score 96.02, confidence 0.3305; Bayline rank 4, 75.09 / 0.8011; Coromandel rank 6, 71.42 / 0.8011**. It shows zero products with current authoritative context in these retained previews. Do not reuse the live narration or claim it is the strict run. Say **“Here is a previously stored evaluation.”**

Screenshot: [stored fallback](docs/video-demo-screenshots/24-stored-evaluation-fallback.png).

## Complete module coverage and what to omit from the main film

| Implemented page / area | Inspection result / recording decision |
|---|---|
| [Overview](http://localhost:5173/) | Working landing dashboard and account navigation. Use as a short visual opening only. **28** accounts and Connected status are backed by the current directory/connection. Fixed decorative values include **850+ signals, 94.6% identity index, 99.98% uptime, 34,820 discoveries, growth percentages and Jan–Aug bar heights**. Source components confirm these are hard-coded presentation content; do not cite them as measured outcomes. |
| [Accounts](http://localhost:5173/accounts) | Working 28-account directory, search and pagination. Search **RoboTech**, then select **RoboTech Industries Pvt Ltd**, ID 1. Nine account sections were inspected: Brief, Purchases, Activity, Business Signals, Identity, Opportunities, Evidence, Knowledge Graph, Trajectory Intelligence. |
| [Territory](http://localhost:5173/territory) | Working supplier/state/city/industry/category/product filters, four layers, account and product drilldowns. Main scenario above. |
| [Lead Discovery](http://localhost:5173/leads) | Working observed-context discovery and scoped inspection, with no newly generated numerical lead score. Main scenario above. |
| [Next-Need](http://localhost:5173/next-need) | Working company/supplier/product selection, supported gaps, evidence and retained evaluations. Main scenario above. |
| [Opportunity Pathfinder](http://localhost:5173/pathfinder) | Working four-step live evaluation, inspected candidate explanations, geography and retained history. Existing-supplier mode evaluated live. Hypothetical mode is also implemented; it is an unverified session-only declared profile using recognized catalogue products. It is less connected to this story and was not evaluated in the recommended workflow. |
| [Trajectory directory](http://localhost:5173/trajectory) | Working account picker/search; opens the account's existing trajectory workspace. Use direct account URL to avoid spending video time on the directory. All four temporal perspectives and its Geographic View were exercised. |
| [Collect company data](http://localhost:5173/collect) | Ancillary public-source collection UI inspected. Current setup says **0 public company accounts** and **imports require a separate live database**. Website metadata preview is offered; Claude requires server configuration. No collection/import was run and no data was added. Exclude from the synthetic-intelligence story; do not promise live website ingestion into this demo database. |

## Loading delays and practical demonstration issues

1. **Measured loading:** first Overview navigation took about **4.0 s**; directory/Trajectory entry roughly **1.1 s**; first territory/leads/next-need pages roughly **2.0–2.1 s**; Pathfinder metadata about **1.9 s**. These are observed browser timings in this session, including navigation and network settling, not guaranteed performance benchmarks.
2. **Lazy subviews:** graph, maps, trajectory details and inspectors can briefly show **Loading account intelligence… / Opening geographic view…**. A page heading appearing does not prove the nested view is ready. Wait for actual nodes, rows, evidence or markers before speaking its statistics. Allow **1–2 s** for view switches and a little longer on a cold load.
3. **Live evaluation:** allow **5–8 s filming slack** even though the focused run took about 2 s. The frontend has a **50 s evaluation timeout**; ordinary read APIs use **15 s**. Avoid repeated submissions or changing inputs while the engine is running. Changes clear results and require another evaluation.
4. **Dropdown obstruction reproduced:** the open **Target region preferences** choice panel can cover **Continue →**. Close it by clicking its summary before continuing. Close all multichoice panels before the review shot.
5. **Expanded graph framing:** even at **1920×1080**, the graph canvas can extend below the visible expanded panel. Fit alone left some stars clipped. Use **Zoom out graph** twice and pan upward; allow the layout to settle. Do not spend the live take fighting the dense two-hop view. One-hop plus a project expansion is easier.
6. **Selection and scroll state:** regular pages are long. At wide widths, selecting a product or opportunity opens an inspection column without necessarily scrolling its heading into view. Scroll the **inspector heading** into frame, then move down to evidence. Expanded mode, graph pan/zoom/expansion, geographic toggles and Pathfinder builder state are not fully represented by the URL. Rehearse these clicks after refresh.
7. **Pinned time is essential:** source records, current identity, catalogue and lifecycle knowledge can be later than the event cutoff. Later retained recordings are intentionally visible and labelled. Defaulting to the current date changes time/freshness classifications. Do not call the pin a complete historical snapshot.
8. **Temporary live results:** expire after about **15 minutes**, server restart or eviction; frontend retains up to **3** recent session summaries, backend up to **8** results. Do not rely on reopening an old transient inspection during judging. Re-run the prepared brief. Stored fallback is separate and has different scores.
9. **Engine policy:** excludes any prior supplier order, including draft/cancelled/uncertain links, and unresolved-seller orders. It is unsuitable for scoring existing-customer expansion. Use **Next-Need for RoboTech**, **Pathfinder for new prospects**. Industry/region preferences affect factors; they are not hard restrictions. Result-state/city filters are post-evaluation filters and retain original ranks.
10. **Evidence boundaries:** 39 engine references are not 39 inspectable original sources. Bayline exposes 14 authoritative references and explicitly withholds 25. Some account evidence is redacted. This is expected, not a failed data load.
11. **Map limitation:** national outline/state polygons unavailable; Mumbai/New Delhi coordinates missing. All geographic markers are representative stored city associations, not verified factory positions. A supplier relationship line is not a travel route.
12. **Overview numbers:** avoid narrating fixed presentation metrics as facts. Prefer the measured module statistics listed in this plan. Synthetic labels and source limitations remain visible throughout.
13. **No application errors observed in the instrumented browser pass:** no uncaught page errors or HTTP 4xx/5xx API responses were captured during that pass. Locator timeouts while discovering controls were automation issues (accessible names, hidden sections, open dropdown obstruction), not evidence of backend failure. This is exploratory verification, not a full regression certification.

## Screenshot inventory

All images are actual browser screenshots, without fabricated overlays or application changes. Most final recommended states use **1920×1080**; some supporting account-detail captures use **1600×1000**. Screenshot filenames identify the selected state; the numeric order is capture indexing, not the proposed film order.

| File | State |
|---|---|
| [01-overview.png](docs/video-demo-screenshots/01-overview.png) | Opening dashboard; decorative metrics caveat applies |
| [02-robotech-account.png](docs/video-demo-screenshots/02-robotech-account.png) | Main account and real summary metrics |
| [03-robotech-constellation.png](docs/video-demo-screenshots/03-robotech-constellation.png) | Initial one-hop customer graph |
| [04-supplier-constellation.png](docs/video-demo-screenshots/04-supplier-constellation.png) | Full supplier graph, 39 stars / 115 relationships |
| [05-supplier-geography.png](docs/video-demo-screenshots/05-supplier-geography.png) | Supplier relationship geography |
| [06-project-graph-inspection.png](docs/video-demo-screenshots/06-project-graph-inspection.png) | Project expanded and inspected |
| [07-trajectory-overview.png](docs/video-demo-screenshots/07-trajectory-overview.png) | Past / Present / Future cards |
| [08-trajectory-past.png](docs/video-demo-screenshots/08-trajectory-past.png) | Date/type filtered activity timeline |
| [09-trajectory-present.png](docs/video-demo-screenshots/09-trajectory-present.png) | Present reference and conflicting signal |
| [10-trajectory-revisions.png](docs/video-demo-screenshots/10-trajectory-revisions.png) | Opportunity #2, recording-time chart |
| [11-same-cutoff-revisions.png](docs/video-demo-screenshots/11-same-cutoff-revisions.png) | Same four recordings, evaluation-cutoff axis |
| [12-product-evidence.png](docs/video-demo-screenshots/12-product-evidence.png) | NEMA23 source evidence #363 |
| [13-next-need-gap.png](docs/video-demo-screenshots/13-next-need-gap.png) | Selected motor gap inspection |
| [14-pathfinder-review.png](docs/video-demo-screenshots/14-pathfinder-review.png) | Exact strict evaluation review |
| [15-territory-national.png](docs/video-demo-screenshots/15-territory-national.png) | National supplier customer coverage |
| [16-pathfinder-live-results.png](docs/video-demo-screenshots/16-pathfinder-live-results.png) | Live two-prospect shortlist |
| [17-pathfinder-bayline-inspection.png](docs/video-demo-screenshots/17-pathfinder-bayline-inspection.png) | Bayline score explanation |
| [18-purchase-details.png](docs/video-demo-screenshots/18-purchase-details.png) | Expanded fulfilled order |
| [19-identity-resolution.png](docs/video-demo-screenshots/19-identity-resolution.png) | Identity links and review context |
| [20-observed-activity.png](docs/video-demo-screenshots/20-observed-activity.png) | Direct account engagement section |
| [21-pathfinder-geography.png](docs/video-demo-screenshots/21-pathfinder-geography.png) | Two returned companies' city associations |
| [22-territory-bengaluru.png](docs/video-demo-screenshots/22-territory-bengaluru.png) | Bengaluru regional analysis |
| [23-lead-bayline.png](docs/video-demo-screenshots/23-lead-bayline.png) | Bayline inspection from scoped Lead Discovery |
| [24-stored-evaluation-fallback.png](docs/video-demo-screenshots/24-stored-evaluation-fallback.png) | Retained evaluation, explicitly separate from live run |
| [25-prospect-constellation.png](docs/video-demo-screenshots/25-prospect-constellation.png) | Clean supplier/prospect closing graph |
| [26-trajectory-geography.png](docs/video-demo-screenshots/26-trajectory-geography.png) | RoboTech trajectory filtered to geographically attributable orders |

## Final recording checklist

- Record at **1920×1080**, desktop layout, consistent browser zoom and theme. Frame each content heading before the take.
- Pre-open the exact pinned URLs; use the current tab's existing module links when continuity is more valuable than a hard cut.
- Keep the supplier 677, main account 1 and four-product scope consistent. Do not leave Bengaluru as a hard result filter in Pathfinder; the recommended shortlist intentionally includes Chennai.
- Prepare Pathfinder through Review, then visibly click **Find Opportunities** during the take. Capture actual live output after it settles.
- Use the captured graph framing as the reference. Keep labels off; select one meaningful star instead of hovering around the whole network.
- Conclude with **two evidence-supported prospects and a concrete investigation prompt**. Avoid claims of predicted revenue, calibrated conversion probability, real-time external monitoring, completed outreach or guaranteed technical fit.

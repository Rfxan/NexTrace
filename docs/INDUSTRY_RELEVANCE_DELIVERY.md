# Industry Relevance delivery report

**28 December 2026 · NexTrace · main**

The dashboard now connects supplier sales history to the points available to prospects. Selecting an industry filters the results and score distribution while preserving other filters and the supplier ranking. **Explore breakdown** opens a report with supplier and evaluation date. **Overview** shows eligibility, **Scoring Rules** explains the selected rank, **Supporting Records** groups orders by customer and **Affected Leads** shows the effect on each prospect. The report reuses the existing evidence drawer, pipeline and comparison.

The [technical guide](INDUSTRY_RELEVANCE.md) includes the database relationships, API contract, actual rankings and amounts, worked examples, limitations, evaluator questions and one-minute presentation. See the [demo guide](LEAD_DISCOVERY_DEMO_GUIDE.md) for the wider 90-second presentation.

## Results

At 21:35:15 IST, the existing Arcvale Components showcase contained 30 scored leads. Automotive and Precision engineering offered 15 points each, Automation 12, 3D printing zero and Industrial services 10. Nineteen leads received points, averaging 12.79 each. Fifteen had different classifications with the award included. Eight moved between scored bands and seven qualified from zero. Four gained points within the same band.

Bellith Automation earned **40 + 10 + 20 + 12 = 82**. In the same evaluation, excluding the 12 points gives 70 Medium Priority and including them gives 82 High Priority. The service performs this comparison without persisting a new evaluation. Mirlith Automation illustrates 20 to 32, Belnexa Automation 10 to 22 within Limited Evidence, and Orblith Automation zero to 12.

The `lead_priority_v1` maxima remain 40 for intent, 25 for public signals, 20 for product engagement and 15 for industry. The thresholds remain 75, 50, 25 and strictly positive for Limited Evidence. The ranking schedule and three-customer minimum already matched the brief. At a fixed 15:08 UTC cutoff, every original field and list position matched on all 30 lead records before and after the extension.

**Data check.** The compact API sends summaries instead of individual transactions. The order endpoint verifies supplier, customer, industry and cutoff, then pages orders before joining product lines. At the live cutoff 66 API pages reconciled across all 252 orders, 39 customer identities and five reviewed industries for ₹5,24,64,263.10. The dashboard and report use the same scores and rules. No migration was needed.

## Verification

| Check | Result |
| --- | --- |
| `.venv\Scripts\python.exe -m pytest -c backend/pytest.ini backend/tests -q --tb=short` | 734 passed in 713.23 seconds. One Starlette test-client deprecation warning about httpx. |
| `node --test tests/industry-values.test.mjs` | 3 passed for exact paise, unit cutoffs and rounding |
| `npm.cmd run lint` | Passed, zero errors and warnings |
| `npx.cmd tsc -b --force` | Passed |
| `npm.cmd run build` | Passed. The bundler warns about the React compiler runtime’s `use no memo` directive. |
| `npm.cmd run test:sales` | 38 passed, including eight Industry Relevance cases, seven existing Discovery cases and 23 sales workspace cases. A selector that matched both a button and its popover was narrowed to the button before a full rerun. |
| Playwright advanced tools | 39 passed across Lead analysis, Next-Need and Pathfinder. A temporary configuration pointed to the previously prepared PIN demo fixture outside the repository because the default fixture was absent. |
| `npm.cmd run test:phones -- --project="Pixel 7" --project="Pixel 7 over Wi-Fi"` | 4 passed using emulation |
| Launcher | Project Python running `start.py` on an isolated application and database copy served `/prospects` with HTTP 200 at port 8081. The copy was stopped after inspection. |
| Visual verification | Chromium 159.0.8154.6, both themes, 1366 × 768, 1440 × 900, 1920 × 1080, 768 × 1024 and 390 × 844. Corrected tablet word wrapping and score explanation alignment. |
| Preservation | All five original database SHA-256 hashes matched. Read-only SQLite integrity checks returned `ok` for each. `git diff --check` passed. |

The frontend commands run from `frontend`. Browser test output folders were redirected to temporary storage. The advanced suite used the repository's Playwright tools configuration with temporary fixture and output paths. Visual inspection used an unchanged copy of the working showcase. The browser suites used isolated test workspaces. WebKit, Firefox and physical devices were not tested.

## Complete Industry Relevance file list

The following paths are relative to the repository root. “Updated” includes files from the earlier local Lead Discovery implementation that Git still lists as untracked.

| Updated file | Change |
| --- | --- |
| `backend/app/routes/workspace.py` | Compact leads option and scoped paged order endpoint |
| `backend/app/services/lead_priority.py` | Shared rules, distinct summaries and comparison under existing classifier |
| `backend/app/services/workspace_service.py` | Grouped delivery and batch order-line loading |
| `backend/tests/test_lead_priority.py` | Ranking, identity, arithmetic and priority tests |
| `backend/tests/test_workspace.py` | Reconciliation, scope, exclusions and undo checks |
| `frontend/src/api/workspace.ts` | Typed report payloads and order request |
| `frontend/src/workspace/LeadAnalytics.tsx` | Two-column dashboard panel |
| `frontend/src/workspace/LeadDetails.tsx` | Evidence focus, profiles and comparison return |
| `frontend/src/workspace/LeadInfo.tsx` | Accessible report subtitle and suspended overlays |
| `frontend/src/workspace/LeadsPage.tsx` | Dashboard filter, chip and shared selection state |
| `frontend/src/workspace/discovery.css` | Removed superseded benchmark presentation |
| `frontend/src/workspace/format.ts` | Exact INR and compact lakh/crore formatting |
| `frontend/tests/sales/discovery.spec.ts` | Existing regression updated for the new report |
| `docs/LEAD_DISCOVERY_SCORING.md` | Evaluation and data loading explanation |
| `docs/LEAD_DISCOVERY_DEMO_GUIDE.md` | Updated walkthrough and screenshots |

| New file | Purpose |
| --- | --- |
| `frontend/src/workspace/IndustryReport.tsx` | Dashboard, accessible tab navigation, overview and worked rules |
| `frontend/src/workspace/IndustryValues.tsx` | Money hints, metrics and points badges |
| `frontend/src/workspace/IndustryRecords.tsx` | Customer search, sort and lazy order pages |
| `frontend/src/workspace/AffectedLeads.tsx` | Priority filters, contribution visual and actions |
| `frontend/src/workspace/industry.css` | Responsive tables, theme styling and report layout |
| `frontend/tests/sales/industry.spec.ts` | End-to-end coverage |
| `frontend/tests/industry-values.test.mjs` | Integer currency tests |
| `docs/INDUSTRY_RELEVANCE.md` | Evaluation and presentation guide |
| `docs/INDUSTRY_RELEVANCE_DELIVERY.md` | This report |

### New screenshots

All 21 PNGs are under `docs/industry-relevance-screenshots/`.

| View | File |
| --- | --- |
| Lead Discovery at 1366 × 768 | [01-dashboard.png](industry-relevance-screenshots/01-dashboard.png) |
| Industry Relevance panel | [02-industry.png](industry-relevance-screenshots/02-industry.png) |
| Contribution explanation | [03-hint.png](industry-relevance-screenshots/03-hint.png) |
| Overview | [04-overview.png](industry-relevance-screenshots/04-overview.png) |
| Scoring Rules | [05-rules.png](industry-relevance-screenshots/05-rules.png) |
| Automation calculation | [06-eligible.png](industry-relevance-screenshots/06-eligible.png) |
| 3D printing calculation | [07-ineligible.png](industry-relevance-screenshots/07-ineligible.png) |
| Supporting Records | [08-customers.png](industry-relevance-screenshots/08-customers.png) |
| Expanded order history and subtotal | [09-orders.png](industry-relevance-screenshots/09-orders.png) |
| Affected Leads | [10-affected.png](industry-relevance-screenshots/10-affected.png) |
| Bellith Automation | [11-bellith.png](industry-relevance-screenshots/11-bellith.png) |
| Dashboard filter and chip | [12-filter.png](industry-relevance-screenshots/12-filter.png) |
| Mobile Overview | [13-mobile.png](industry-relevance-screenshots/13-mobile.png) |
| Light theme | [14-light.png](industry-relevance-screenshots/14-light.png) |
| Dark theme at 1920 × 1080 | [15-dark.png](industry-relevance-screenshots/15-dark.png) |
| Mobile contribution | [16-mobile-score.png](industry-relevance-screenshots/16-mobile-score.png) |
| Tablet at 768 × 1024 | [17-tablet.png](industry-relevance-screenshots/17-tablet.png) |
| Mobile orders | [18-mobile-orders.png](industry-relevance-screenshots/18-mobile-orders.png) |
| Lead Discovery introduction | [19-introduction.png](industry-relevance-screenshots/19-introduction.png) |
| Score popover | [20-score.png](industry-relevance-screenshots/20-score.png) |
| Existing three-lead comparison | [21-comparison.png](industry-relevance-screenshots/21-comparison.png) |

## Startup and working tree

From the repository root, run

```powershell
python start.py
```

Open the address printed in the terminal, normally `http://127.0.0.1:8080`, then **Lead Discovery → Explore breakdown**. The direct route is `/prospects`. If a previously running instance is open, use the address printed by the new process. No reset flag or data import is needed.

The recovery checkpoint is outside the source tree at `%LOCALAPPDATA%\Temp\NexTrace-industry-20261228-203809\current.tar`. The original database files checked were `data/nextrace.sqlite`, `data/nextrace.workspace.sqlite`, `data/nextrace_demo.sqlite`, `data/nextrace_showcase.sqlite` and `data/nextrace_showcase.workspace.sqlite`.

Branch `main` remained at `fab812ac3db0f3a0f209e513d1f937c6a8201b45`. The existing local work remains present. Default short status lists 17 modified paths and 52 untracked entries, including prior work and grouped directories. The index is empty of changes. Nothing was staged, committed or pushed.

**Suggested commit message**  `Explain industry relevance from completed orders to lead priority`

**Limits.** These are dated synthetic examples. The preserved support rule accepts a consistent source-backed industry even when its verification label is `unverified`. Guesses, conflicts and unsupported values earn zero. Changing the cutoff does not reconstruct old identity links. Large suppliers may need optimisation of initial customer summaries and repeated eligibility checks. The three-customer and top-five rules remain configurable commercial heuristics.

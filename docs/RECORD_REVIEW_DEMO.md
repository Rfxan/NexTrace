# Join & Review Records — CODERED demo

Run from the NexTrace repository root in PowerShell. This starts a disposable workspace with synthetic records. Close with Ctrl+C and restart for a fresh demo.

```powershell
.\.venv\Scripts\python.exe frontend/tests/workspace_server.py 8171
```

Open [Review matches](http://127.0.0.1:8171/review). These are independent examples. Use fresh copies to reproduce the individual before and after totals.

## Two-minute script

**0–20 seconds · Joined records**

“Suppose one customer orders through a web store and also appears in our ERP. If we treat each spelling as a new customer, we split the purchase history. Search for Lakshmi Automation. Here are the original records and the evidence linking them. Even two state GST registrations can share the same PAN.”

Open Joined records, search Lakshmi, open the profile, select two source cards and choose Compare selected records.

**20–45 seconds · Try matching**

“Here I can change the inputs without saving anything. Watch what happens as I switch from a spelling variation to conflicting tax IDs. The system blocks the join. Even a shared address alone can describe two different businesses.”

Choose GSTIN conflict. Copy A’s GSTIN into B in this synthetic example only. Observe the rule change. Choose Reset and then Shared office. In Suggested matches, compare Kaveri in the protected list.

**45–85 seconds · Compare manually**

“Rakesh Kumar placed an order under his own name. The ERP says Meru Instruments. Compare their phone, address and PIN. The confidence is 61.5%. It tells us to investigate. It does not establish who placed the order.”

Search A for Rakesh Kumar and B for purchase@meruinstruments.example. Open Why these records match. The phone, address and PIN reduce remaining doubt by 60%, 50% and 10%. The base is 1 − 0.4 × 0.5 × 0.9 = 82%. The different-name rule multiplies by 0.75, giving 61.5%. The review ceiling does not reduce that score further.

**85–105 seconds · Preview and decision**

“For this demonstration, assume the buyer has confirmed the order. The preview shows exactly what changes. Meru moves from three invoices to four, and from ₹3,60,000 to ₹4,86,000. The invoice already existed. We assigned it to the customer.”

Enter “Simulated buyer confirmation” and choose Join records, then Confirm decision. Open Decision history and expand the latest manual entry.

**105–120 seconds · Correction**

“Now look at Nandi Machines. The individual web record belongs with the other account in this sample. Moving it transfers two invoices worth ₹12,600. The supplier’s total stays the same. We can explain both the decision and its financial effect.”

Choose Suggested matches and Move it to the other account. A separate correction exercise is available under Lakshmi Automation → Joined records → Hosur record (PIN 635109) → Not theirs? → Separate it. This deliberately simulates an owner correction on a temporary copy. It is not evidence that the original Lakshmi match was wrong.

## Reconciliation

Independent copies prepared at 28 December 2026, 12:00 UTC. Buyer counts below include distinct customers linked to completed INR orders of sample supplier Arcvale. Original totals were 70 buyers, 386 linked invoices and ₹7,22,45,123.70. Customer profile counts include non-buyers and other companies in the workspace.

| Exercise | Company profiles | Linked buyers | Linked invoices | Linked sales after |
|---|---|---|---|---|
| Assign Rakesh to Meru | 128 → 128 | 70 → 70 | 386 → 387 | ₹7,23,71,123.70 |
| Keep Rakesh separate | 128 → 129 | 70 → 71 | 386 → 387 | ₹7,23,71,123.70 |
| Correct Nandi | 128 → 128 | 70 → 71 | 386 → 386 | ₹7,22,45,123.70 |
| Split the Hosur record | 128 → 129 | 70 → 71 | 386 → 386 | ₹7,22,45,123.70 |

The full ledger across suppliers, including unassigned orders, remained at 617 completed INR orders and ₹11,45,23,088.55 for each exercise. The separate manual candidate regression imports two extra invoices first, then removes only the test pair’s candidate entry on that temporary fixture to simulate an unscanned pair. Joining those two provisional profiles reduced 130 profiles to 129 and kept all 619 invoices and ₹11,45,42,088.55.

## Integration notes

- Work from feat/record-matching-redesign, integrated with ac1bae4. No migrations. Matching confidence still uses nextrace/matching.py. The optional trace reports the multipliers and caps actually used.
- New read operations live under /api/workspace/identity. Search and synthetic comparison use POST to keep input values out of URLs. Compare and history use GET. Decisions still use the existing editor-protected review endpoint with the selected peer ID and a preview token. A changed preview requires a new comparison.
- The directory uses workspace-level records. Sales projections use the current supplier and cutoff. City and industry are account context. Check differing source values individually. A projection covers the selected records, not unrelated changes that a later identity resolution pass might make.
- Existing automatic pair outcomes and recorded corrections are shown where retained. Older data does not guarantee complete original snapshots or operator names. Keep together on an already linked pair leaves it unchanged. No general undo for identity edits. A successful change ends the previous file's undo window.
- Coordinate changes in workspace_changes.py, routes/workspace.py, api/workspace.ts and BriefPage.tsx with the ranking branch. Preserve comparing(), seen.touching(), refresh_opportunities(), workspace refresh and the route contract test. Do not replace the other branch's product logic.

## Verification commands

```powershell
.\.venv\Scripts\python.exe -m pytest backend/tests/test_record_review.py backend/tests/test_record_review_upgrades.py backend/tests/test_workspace.py backend/tests/test_api.py -k "record_review or wrong_join or splitting or keeping_a_record or real_decisions or look_alikes or different_gstins or buyer_order_waits or swagger_and_openapi" -q --tb=short
Set-Location frontend
npm.cmd run build
npm.cmd run lint
$env:NEXTRACE_REVIEW_SHOTS = (Get-Location).Path + '\test-results'
npm.cmd run test:sales -- --grep "identity review|a person can correct a wrong join|look-alikes with different|a joined record can be separated"
```

## Files changed

- `backend/app/routes/workspace.py`
- `backend/app/services/record_review.py`
- `backend/app/services/workspace_changes.py`
- `backend/tests/test_api.py`
- `backend/tests/test_record_review.py`
- `docs/RECORD_REVIEW_DEMO.md`
- `frontend/src/api/recordReview.ts`
- `frontend/src/api/workspace.ts`
- `frontend/src/workspace/BriefPage.tsx`
- `frontend/src/workspace/RecordComparison.tsx`
- `frontend/src/workspace/recordReview.css`
- `frontend/src/workspace/ReviewPage.tsx`
- `frontend/src/workspace/ReviewTools.tsx`
- `frontend/tests/sales/record-review.spec.ts`
- `nextrace/accounts.py`
- `nextrace/matching.py`

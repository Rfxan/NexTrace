# Lead Discovery demo guide

## Start the sales workspace

From the NexTrace repository root in PowerShell, run

```powershell
python start.py
```

Use the local address printed in the terminal, normally `http://127.0.0.1:8080`. Select **Open the demo → Lead Discovery** in the main navigation. The direct path is `/prospects`. Keep the existing showcase database. No reset, import or account change is needed for this presentation.

Use **How it works** to reopen the introduction if it has already appeared this session. Choose **Explore Leads**, then **Clear filters**. Leave the pipeline selector on **All Leads** and the sort on descending **Lead score**. Advanced tools → Lead analysis is the separate catalogue investigation screen.

## Verified examples

These observations came from a read-only evaluation of a copy of `data/nextrace_showcase.sqlite` for **Arcvale Components**, a synthetic supplier, at **28 December 2026, 14:20 UTC (19:50 IST)**. The running app returned the same example scores when checked again at 20:08 IST. The normal launch uses the current clock. Later evaluations, imports, identity changes and source updates can change the figures.

At the recorded cutoff, 30 eligible companies split into 1 High Priority (3.3%), 8 Medium Priority (26.7%), 8 Low Priority (26.7%) and 13 Limited Evidence (43.3%). The chart includes all 30 even though only 20 rows load initially.

| Company | Intent /40 | Signals /25 | Engagement /20 | Industry /15 | Total | First supported product |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| Bellith Automation | 40 | 10 | 20 | 12 | **82** | Machine vision sensor S100 |
| Arolith Logistics | 40 | 10 | 20 | 0 | **70** | Machine vision sensor S100 |
| Arometra Industrial Supply | 30 | 25 | 0 | 0 | **55** | Temperature probe S200 |
| Devlith Trading | 40 | 10 | 20 | 0 | **70** | Industrial servo motor S300 |
| Novdyne Industrial Services | 30 | 0 | 20 | 10 | **60** | Inductive proximity sensor S100 |
| Skyloom Drone Systems | 0 | 25 | 15 | 0 | **40** | Stepper motor driver S200 |

### Show why Bellith is first

1. Select the green **High Priority** bar. Point out that the table narrows while the chart retains all four counts. Select the same bar again to restore all results.
2. Hover over or focus the information icon beside Bellith’s **82**. Read **40 + 10 + 20 + 12 = 82**. Select **View supporting evidence**.
3. Under **Why now?**, show the Web store A quotation request for the Machine vision sensor S100 on 12 December at 20:45 IST. The 24 December download is more recent. Only the quote earns direct intent points. The 13 qualifying product interactions earn the capped 20.
4. Expand the public signal records. The eligible 7 December website update contributes 10. The expired record contributes nothing. Explain that the suggested next step is to respond to the quote and confirm quantity and delivery timing.
5. Expand **What information is missing?** and show the verification guidance. The **Pipeline** section holds the owner, note, stage and follow-up. Editing these on the working database saves real changes. Leave them unchanged during a read-only demo.
6. Close the drawer. Choose **Industry Relevance → Explore breakdown**. Select **Automation → View scoring calculation**. Switch to **3D printing** to show why two customers earn zero despite a top-five rank.
7. Return to **Automation → Supporting Records**. Expand **Halnexa Automation** and show order **SO-1077-3**. Two products add one order worth ₹26,010.00. Eleven purchases count as one customer. The subtotal includes all pages.
8. In **Affected Leads**, open **Bellith Automation → View lead**. Compare 70 Medium with 82 High at the same evaluation time. Switch to **All qualifying industries** for 19 recipients, 15 classification differences and 4 score-only differences. Use **Priority impact** to isolate either group. See the [one-minute presentation and full evidence trail](INDUSTRY_RELEVANCE.md).

| Rank | Industry | Completed INR sales | Distinct customers | Award |
| ---: | --- | ---: | ---: | ---: |
| 1 | Automotive | ₹2,41,26,042.60 | 7 | 15 |
| 2 | Precision engineering | ₹77,13,154.40 | 13 | 15 |
| 3 | Automation | ₹75,96,555.70 | 7 | 12 |
| 4 | 3D printing | ₹70,93,770.00 | 2 | 0 |
| 5 | Industrial services | ₹59,34,740.40 | 10 | 10 |

### Compare three accounts

Select **Bellith Automation**, **Arolith Logistics** and **Arometra Industrial Supply** using the row checkboxes. Selections survive filtering, so search for each name separately if needed. Choose **Compare leads** in the tray, toggle **Show differences only**, then scroll to **Why one lead ranks higher**.

- Bellith leads Arolith by **12**. All twelve points come from industry similarity. Logistics ranked outside the top five.
- Arometra’s current project with a catalogue requirement match earns **25**. Its dated enquiry for the temperature probe is observed interest. A project match only suggests other possible products. Bellith earns **10 more** on intent, **15 fewer** on public signals, **20 more** on product research and **12 more** on industry. The net is **+27**.
- Select **Back to results** to keep the current filters. Clear the selection before leaving the demo.

### Alternatives

For a tie, compare **Arolith Logistics** with **Devlith Trading**. Both reached 70 with 40 intent points. Arolith’s 25 December download is later than Devlith’s 24 December cart activity. Neither company has a higher score.

For a direct-enquiry versus project comparison, choose **Novdyne Industrial Services** and **Skyloom Drone Systems**. The former has 60 and the latter 40. The signed contributions reconcile as **+30 − 25 + 5 + 10 = +20**.

If the records have aged out, clear filters, select the highest two current scores and use the live breakdowns. For fewer than two leads, show the historical screenshots below and identify them as dated examples. Never claim a previous score is the current one.

## 90-second script

**0–15 seconds · Open the list.** “We sell industrial components. Today I want to know which prospective customer to call first, which product to discuss and what evidence supports the call. These 30 companies have no recorded order with us or an unknown seller.”

**15–35 seconds · Open Bellith’s score.** “Bellith scores 82. Here’s the addition. Forty points come from a quotation request, ten from a public update, twenty from product activity and twelve from the industry benchmark. The quote names a machine vision sensor. I’d confirm quantity and delivery timing.”

**35–55 seconds · Open the calculation.** “Automation ranks third by completed sales and has seven distinct customers. That earns twelve points. Fourth-place 3D printing has only two customers, so it doesn’t qualify. One customer ordering repeatedly can’t satisfy that rule.”

**55–80 seconds · Compare the three companies.** “Arolith has the same buying intent and product activity as Bellith. Industry history accounts for the entire twelve-point difference. Arometra has stronger public evidence, but less direct intent and no recorded product research. This comparison accounts for both advantages and disadvantages.”

**80–90 seconds · Return to the list.** “The score ranks the evidence we have. It can’t guarantee a purchase. Our team records progress separately and can review every factor before contacting a prospect.”

## Screenshots

[Introduction](industry-relevance-screenshots/19-introduction.png) · [Laptop](industry-relevance-screenshots/01-dashboard.png) · [Industry filter](industry-relevance-screenshots/12-filter.png) · [Dark mode](industry-relevance-screenshots/15-dark.png)

[Score calculation](industry-relevance-screenshots/20-score.png) · [Evidence drawer](lead-discovery-screenshots/evidence.png) · [Scoring rules](industry-relevance-screenshots/05-rules.png) · [Comparison](industry-relevance-screenshots/21-comparison.png) · [Signed differences](lead-discovery-screenshots/differences.png)

[Mobile industry report](industry-relevance-screenshots/13-mobile.png) · [Mobile selection](lead-discovery-screenshots/mobile-tray.png) · [Mobile comparison](lead-discovery-screenshots/mobile-comparison.png)

See the [scoring guide](LEAD_DISCOVERY_SCORING.md) for exact windows, source rules, limitations and evaluator questions.

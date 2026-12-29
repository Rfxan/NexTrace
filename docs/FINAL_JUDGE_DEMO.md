# Final judge demo

Every number here was seen on screen on 29 December 2026, in a practice copy of the sample workspace. The companies, orders and signals are made up. Scores that depend on dates can move by a few hundredths on another day.

**Main customer:** Lakshmi Automation Pvt Ltd. It has four joined records and a product ranking.
**Second company:** Mirdyne Precision Works, used only for leads. A lead is a company that never ordered, and Lakshmi has ordered, so Lakshmi cannot be one.

## Start

```powershell
cd NexTrace
.\.venv\Scripts\python.exe start.py --practice
```

This opens NexTrace on a throwaway copy, deleted when you stop. The saved workspace is never changed. Check that the top bar says **Sample data** and **Practice copy**. Stop with `Ctrl+C`.

If the port is busy, add `--port 8300`. To rehearse, use the same command.

## Full demo (5 minutes)

| Time | Do this | They should see | Say this |
| --- | --- | --- | --- |
| 0:00 | **Today**, search `laxmi automation` | Lakshmi Automation Pvt Ltd opens, although the name is misspelt | "One customer is often scattered across several systems, under several names." |
| 0:30 | **Joined records (4)** (or open **Review → Joined records** at `/review?tab=2`, where **Lakshmi Automation Pvt Ltd** appears once with `4 records · 4 sources`) | Interactive relationship diagram from Lakshmi Automation Pvt Ltd to Laxmi Automations (Web store A, 87%), LAKSHMI AUTOMATION PRIVATE LIMITED (Web store B, 89%), Lakshmi Automation Pvt Ltd (ERP A, 90%), M/s Lakshmi Automation (Trade records, 93%). Select any two records (`Select as A` / `Select as B`) and click **Compare selected records** to inspect all 6 pair combinations side by side | "Four spellings, four sources, grouped under one customer. Click any two records to compare their exact fields and written match reasons: same GSTIN, same PAN in two states, or same name and a shared contact." |
| 1:15 | **What to sell** | 6-axis educational robot arm is number 1 with 27.84, because they asked for a quote | "The score adds five kinds of evidence. It is not a chance of buying." |
| 1:40 | **How it adds up** on the first product | The points for each kind of evidence, then the match confidence | "Every point leads back to a record." |
| 2:00 | **See a change**, choose Lakshmi Automation Pvt Ltd and Machine vision sensor S100 | Number 3, 15.31 | "Now I add a real record." |
| 2:15 | **Quote request**, **Save and compare** | Number 3 to number 1, **15.31 to 34.44, +19.13** | "Only Their browsing moved, because a quote request is that kind of evidence." |
| 2:35 | **Purchase**, invoice `DEMO-1`, quantity 2, **Save and compare** | **34.44 to 46.11, +11.67** | "Now their past orders moved. Similar customers moved too." |
| 2:50 | **Purchase** again, same invoice | **No change**. "Invoice DEMO-1 is already saved, so it counts once" | "The same invoice can never count twice." |
| 3:05 | **Lead Discovery** | Bellith Automation is first with 82. Mirdyne Precision Works is number 5 with 60 | "These companies never ordered. Four questions, 100 points." |
| 3:20 | Open `/enquiry?customer=1082`, choose Machine vision sensor S100, **Save and check**. NexTrace warns that this ends the undo for the purchase. Press **Continue and save** | Mirdyne: **number 5 to 1, 60 to 85, +25**. Direct buying intent 15 to 40 | "One quote request, and the call list changes. It shows exactly which part moved." |
| 3:50 | **Customers**, search `Lakshmi`, open the row, **Schedule follow-up**, **Open Today** | Lakshmi is first in Who to call today, marked Due today | "The answer becomes a task." |
| 4:10 | Tick it | It leaves the list | "Done." |
| 4:20 | **What to sell**, **How we rank these products**, **See the test on past orders** | 33 of 41 (80%), best sellers 29, last purchases 27 | "We hid 90 days of orders and checked ourselves." |
| 4:40 | **First-time products** | NexTrace 8 of 22, best sellers 11 of 22 | "Here a simple rule beat us. We show that too." |

## 3 minutes

Joined records, What to sell, the quote request (15.31 to 34.44), the Mirdyne lead (5 to 1), then the test on past orders. Skip the purchase and the follow-up.

## 90 seconds

1. **Joined records (4)**: "Four records, one customer, with reasons."
2. **See a change**, quote request: "15.31 to 34.44, and here is why."
3. **See the test on past orders**: "80% against 71% for best sellers, on sample data. On first-time products, best sellers did better."

## Reviewing past decisions

Open **Review → Decision history** (`/review?tab=3`) to filter the full decision audit log with **All | Joined | Split | Kept separate | More ▾** (`Matched`, `Moved`, `Reassigned`, `Kept apart`). Open **Filters** to search by company/record/GSTIN, pick manual vs automatic decisions, or filter by date range. Automatic matches remain separate from manual joins, and reviewer names honestly display as not recorded when absent from historical records.

## The import file version

Use this when a judge asks to see a file. Go to **Data, Add records**. Choose **Public records**, then **Use the sample file**. The preview shows the raw file and what will be ignored. Press **Import**. **What changed?** shows:

- Trinetra Agri Drones Pvt Ltd is newly ranked, number 20 in Lead Discovery with 15.
- Lakshmi's robot arm goes from 27.84 to 32.57, **+4.73**, if you have not added other records first.

**Undo** on the same page takes the file out again. If you save something else first, NexTrace warns that the undo will be lost.

## Repeat, recover, reset

- **Start again:** the button on **See a change** restores the practice copy. After it, Lakshmi's sensor is back to number 3, 15.31.
- **Undo one record:** after a purchase, press **Undo this record**. With no quote request first, the purchase alone goes 15.31 to 26.98, and undo returns 15.31.
- **A page looks wrong:** press F5. Saved records stay.
- **The program stopped:** run the start command again. You get a fresh copy.
- **The ticked task will not come back:** ticks are kept in the browser. Clear the tick on Today.

## Do not say

- Do not say the score is a chance of buying, or that NexTrace learned from sales.
- Do not say 80% is a real-world result. It is sample data.
- Do not say wrong joins are zero. On real company names they were 0.9%.

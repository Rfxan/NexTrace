# Demo script (about 5 minutes)

Launch the existing sample with `python start.py`. Use a disposable copy for the steps that change records. The browser opens by itself. On a new laptop, do this once beforehand with internet, because the first start downloads what it needs. For a judge's phone, run `python start.py --phone` on a network you trust and use the name and password it prints. It shows a new password each time. On the laptop, plain `python start.py` needs no password. Run one or the other, not both. If the phone cannot open the page, the Wi-Fi may be keeping devices apart, as many college networks do: turn on the phone's hotspot, connect the laptop to it, and start again, because the address changes. If Windows asks about Python, allow it.

The Territory map shows a public domain outline of India (Natural Earth). For the more detailed Survey of India outline, run `$env:NEXTRACE_LOCAL_MAP='1'` in the same PowerShell window first. That map file is licensed for local, non-commercial use, so leave it off anywhere public.

NexTrace is for a **supplier's sales team**. The customers are the businesses that buy from that supplier; they never see NexTrace. The demo supplier, Arcvale Components, and all its customers are made up.

| Time | Do this | Say this |
| --- | --- | --- |
| 0:00 | Open **Today** | "This is a salesperson's morning: who to call, and why." |
| 0:30 | Search `laxmi automation` (spelt wrongly on purpose), or type `लक्ष्मी` | "Any spelling, GSTIN, phone, email or PIN works. One screen: why now, how close they are to buying, what to offer, what to ask, what to check first." |
| 1:15 | Open **What we know** | "Two sources disagree about the industry. We show both, with the date and how sure we are, instead of picking one quietly." |
| 1:45 | Open **Joined records** | "Four spellings in four systems, joined into one customer, with the reason for each." |
| 2:15 | Open **Data → Review matches**, find *Nandi Machines*, press **Move it to the other account** | "This one the system got wrong. A dealer ordered with the brand's name and email and gave no phone number, so it was joined to the brand. A later record showed the dealer's own GSTIN, so NexTrace flagged its own mistake." |
| 3:00 | **Data → Add records → Public records → Use the sample file → Import** | "A tender and a job post, from two sources, become one new lead. The rumour with no known type is refused. Only the companies in the file change." |
| 3:40 | Search `who is ready to buy`, then PIN `411026` | "Surya's PIN was typed as 141026, in Punjab. We still list it in Pune, and say to check it." |
| 4:10 | **Data → Accuracy** | Read out both numbers below. |
| 4:40 | **Data → Personal data** | "Find one person by name, email, phone, device ID or IP address, delete them, keep the company's orders. If a customer trades in their own name, the whole customer goes and only order totals without a name stay. Nothing leaves this computer." |

## When the panel picks the query

- **A name in the data:** the brief opens, with sources and confidence.
- **A name nobody recorded, such as `Tata Motors`:** it says **Unknown** and offers to add an enquiry. That is the right answer, so say so: "It does not guess."
- **A PIN with no companies, such as `110001`:** it says where the PIN is, and links to the nearest area that has companies, if there is one.
- **A question in plain words:** `who should I call today`, `customers in Pune with no order in 90 days`, `who bought sensors last month`, `companies hiring in Chennai`, `top 5 customers`, `customers in South India`, `पुणे के ग्राहक`. Each answer shows how the question was read.
- **A company inside a question, such as `what should I pitch to Lakshmi Automation`:** its brief opens.
- **A place with nobody on record, such as `customers in Mumbai`:** it says so and lists no one. A misspelt place, such as `Bangalor`, is corrected and the correction is shown.
- **Words it does not know, such as `profitable`:** it names them and says they were left out. There is no language model here, only fixed rules, so the same question always gives the same answer.
- **A name waiting for a decision, such as `Rakesh Kumar`:** it says a record exists but is not matched, and links to Review.

## Numbers to quote

- **Real company names first.** 13,429 real Indian companies from the public GLEIF register, 1,727 of them sharing an office: **93% of true matches joined, 0.9% wrong joins (57 of 6,286), none missed**. The phone numbers and typing mistakes were added by us.
- **Tell the story behind it.** This test was made the day before the event, and our own rules failed it: 19% of joins were wrong, because sister firms such as "Urja 36" and "Urja 39" share an address. We fixed the rules on a different set of 14,735 companies, then scored this set once. Our made-up tests had missed it.
- Harder made-up test, 834 records from 306 companies: **68.1% joined automatically, 0 wrong joins in 719**. The rules we started with managed 7.3%. Four other unused sets gave 66.3% to 67.0%, with 0 wrong in 2,814.
- Of 528 messy records there, 394 were joined and 125 more had the right customer named in Review. **9 were missed.**
- With all five sets arriving in 12 parts, **1 join in 3,514 was wrong**, so say "low, not zero".
- The price of being careful: 47 of 130 look-alike companies waited for a person before getting their own page.
- We wrote both the rules and the test. A real pilot must repeat this on the supplier's own records.

## Likely questions

- **Where do past orders come from?** An Excel or CSV export from Tally, Zoho, Shopify or your own sheet. `python start.py inbox <folder>` imports new order files on a schedule.
- **How does it stay current?** **Data → Add records → Connect a system** gives a web store or accounting system its own key. It then sends each order as it happens, through the same checks and matching, and the page shows when each system was last heard from. There is no ready-made Tally or Zoho add-on yet, so someone must set up the sending side.
- **And website visits and public records?** The same two ways: Excel or CSV files, or a connected system. A visit from a shared office address is never given to a company on that alone.
- **Does it look up GST numbers online?** No. It checks that a GSTIN is well formed and compares it with the other records.
- **What about a company you know nothing about?** Unknown facts say "Unknown". Add an enquiry and it becomes a page with one record. When the customer tells you their industry or size, add it under **What we know**; it is kept as one more source and can disagree with the others.
- **Does it guess?** Only a company's industry, only when no source states one, and only from a clear word in its name: Mahalaxmi Textiles is "Probably textiles", marked **Our guess** at 50%. R K Enterprises stays unknown. The guess never counts as a source or raises a score, and any real answer replaces it.
- **How does it find similar customers?** By stated industry. When none is stated, by shared purchases: at least two of the same products, and at least half of what they buy.
- **How would a real supplier start?** Export the product list and past orders from Tally, Zoho, Shopify or a sheet, as Excel or CSV files, then `python start.py new`. Common column names are recognised, and every line that cannot be used is listed with the reason. We tried it on a year of real invoices from a UK gift wholesaler (Online Retail, UCI Machine Learning Repository, CC BY 4.0): 541,909 lines and 3,958 products, exactly as untidy as published. The publisher had removed the customer names, so we made those up. That means it tests loading, products, dates and returns, **not matching**. No Indian supplier's file has been tried yet.
- **Which exports does it read?** We built small files with each system's own column names and layout: Shopify orders (from Shopify's help page), a Tally sales register with items listed under each invoice, and a Zoho Books invoice export (from our own knowledge of it, because we could not open Zoho's page). The same buyer in all three becomes one customer. Void, cancelled, draft and refunded orders are left out, and the check says how many. In Tally, show the register in detail with quantity and rate before exporting. These were not files from a real account. We also tried ten sample files that other developers had published. The three with customer names and items load; the other seven have no customer or no items, or list purchases, and are refused with the reason, which for Tally names the setting to change. A Day Book we built shows that only sales count: purchases and receipts are left out, and credit notes are taken off. Excel workbooks are read directly: a real one with 541,909 rows took 19 seconds and gave exactly the same rows as the CSV.
- **What about returns and cancelled orders?** A return is taken off the order it belongs to when both are in the same file. The import says how many returns fit no order, because sales do not subtract those.
- **What if someone loads the wrong file?** The check lists what it would add before anything is saved. After that, **Undo this file** under **Data → Add records** puts every record back as it was. It is offered until something else changes, so it can never take out later work, and deleting a person also deletes the undo copy.
- **What if this computer fails?** `python start.py backup <folder>` copies the workspace and team accounts while it is open. Copies older than 14 days are deleted, because a copy can still hold a person who was deleted since.
- **How are leads ranked?** The [daily score](LEAD_DISCOVERY_SCORING.md) combines up to 40 points for intent, 25 for public signals, 20 for product engagement and 15 for industry similarity. See the [90-second demo](LEAD_DISCOVERY_DEMO_GUIDE.md).
- **What if a source goes down?** **Data → Mark not reachable**. Its facts count for less and the page says how many companies changed. The largest sample source takes about three seconds.
- **Does it need AI or the internet?** No. Matching and suggestions use fixed rules on this computer. No page loads anything from another address, and the browser is told to refuse if one tries. Reading a company website is optional.
- **How many companies can it handle?** Tested with 2,000 made-up customers and 8,000 orders on one laptop: every page answered in under half a second, one new order took about 1 to 2 seconds, and the first load took 2 to 5 minutes. All 2,000 customers got a page, and **Review** listed 322 possible duplicates to check, which can be answered 25 at a time. Run `python -m benchmark.scale` to repeat it. On the year of real invoices (4,339 customers, 18,536 orders, 3,848 products) every page answered in under 0.7 seconds, one new order took about 4 seconds, the first load took 19 minutes and the workspace file was 1.1 GB. Larger sizes are untested, and SQLite allows one change at a time, so a big team would need a server database.

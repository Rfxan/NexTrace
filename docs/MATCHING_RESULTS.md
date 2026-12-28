# How well NexTrace matches records

There are two tests. One uses real company names, the other uses made-up records built to be difficult.

**Match rate** is the share of true pairs that were joined without help. **Wrong joins** is the share of joined pairs that belong to different companies.

## Real company names

| 13,429 real Indian companies, 20,143 records | Match rate | Wrong joins |
| --- | --- | --- |
| Our rules until 27 December 2026 | 93.1% | **19.4%** (1,509 of 7,762) |
| **Current rules** | **92.8%** | **0.9%** (57 of 6,286) |

The companies come from the public register of legal entity identifiers (GLEIF, CC0). Every entry is a separate legal company, and 1,727 of these share an office with another. None of the 6,714 records written differently was missed: 6,229 were joined, and the rest were put to a person.

**What it found.** Our made-up tests showed no wrong joins, but real names showed a serious flaw. Firms of one group are often registered at one address, with names that differ by a single number or word. Four things changed:

| Cause | Change |
| --- | --- |
| Names were compared as one long string, so "36" and "39" hardly mattered | Names are compared word by word. A different number, direction or word means another company |
| An address and its own PIN code counted as two details | They count as one |
| An LLP and a Pvt Ltd with the same name were joined | A person decides |
| Names in Hindi, Tamil and other scripts were read as empty, so any two looked the same | They are read as written |

**How it was kept fair.** The rules were adjusted on 14,735 other companies, where wrong joins fell from 52.4% to 0.5% in the scorer. They were then frozen, and these 13,429 were downloaded and scored once. No company is in both sets, but 2,965 have a PIN code that also appears in the first set. After the freeze, one Tamil name stopped the first scoring run. The fix for it changed how that one name is read, and no other.

**What is not real.** The register has no phone numbers or typing mistakes. We gave every office one phone, shared by all its firms, and rewrote half the names as an order desk might. Real orders also carry GSTINs and emails, which this test leaves out.

Most of the 57 wrong joins are firms with the same name at the same address, for example an old partnership and the company that replaced it.

Run it yourself. The register changes daily, so the numbers will differ slightly:

    python -m benchmark.real_names fetch companies.json 400001,110015,560048
    python -m benchmark.real_names score companies.json

## Made-up records, built to be difficult

Run it yourself: `python -m benchmark.run`. The labelled records are in `benchmark/messy_test_set.csv` and the full results in `benchmark/results.json`.

| 834 records, 306 companies in each set | Match rate | Wrong joins |
| --- | --- | --- |
| Rules we started with | 7.3% | 0 of 77 joined pairs |
| **Current rules, final test** | **68.1%** | **0 of 719** |
| Current rules, four other unused sets | 66.3% to 67.0% | 0 of 2,814 |
| All five sets, records arriving in 12 parts | 66.5% | 1 of 3,514 |

## Where the messy records ended up

The final test has 528 records written differently from their company's main record.

| Outcome | Records |
| --- | --- |
| Joined on its own | 394 |
| Not joined, but the right customer is named in Review | 125 |
| Missed | 9 |

11 of the records not joined got a second page for the same customer, because their phone number was different. Review asks about a second page like this, so a person can join the two.

Another 130 records belong to different companies that only look alike. All were kept apart, but 47 of them waited for a person before getting their own page.

## How the test was made

1. Rules were adjusted on a *tuning* set and a harder *first* set.
2. They were frozen and scored on a set not used before. That round gave 62.1% and 0 wrong joins in 656.
3. The two adjusting sets were studied again, which showed three gaps, listed below.
4. After each change to a rule, the old score was dropped and a new set, with new company names, was scored once. A speed test with 2,000 customers led to two such changes: neighbours in one building are no longer questioned, and a customer who only resembles another by name gets a page at once. The real-name test above led to the latest change.

The final test is the newest set. The four other unused sets are the final tests of earlier rounds, scored again with the current rules. We always quote the newest, not the best.

| Gap found on the adjusting sets | What changed |
| --- | --- |
| Someone else's mistyped GSTIN could stop the real owner getting a page | The group with more records that agree now comes first, and the other waits for a person |
| A dealer in the brand's own PIN area, using its name and email, was joined to it (8 wrong joins in 677) | A different phone and address now block the join, even through a third record |
| A slipped space, such as "Work sPvt Ltd", made one name look like two | Names are also compared without spaces |

## What it gets wrong

- It leaves about 1 in 3 true pairs unjoined. Orders under a buyer's own name, renamed companies and records with only a name and PIN code go to a person.
- A customer written once in Hindi and once in English is never joined automatically. If the phone and PIN code agree, a person is asked. With only a phone in common, they get two pages. Search finds both.
- Very common names, such as "Lakshmi Automation", need two matching details, not one.
- A dealer's order with the brand's name and email but no phone number is still joined to the brand. The sample data has this case, *Nandi Machines*. When a later record shows a different GSTIN, it appears under **Review**, where a person can move or separate it. That decision is remembered.

## Limits

The made-up records are invented, and the same people wrote the rules and both tests. The real-name test shows how much an invented test can miss. Repeat the test on a supplier's own records before relying on these figures.

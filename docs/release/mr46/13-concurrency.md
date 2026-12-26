# 13. Simultaneous use

| Check | Result |
| --- | --- |
| Each writing function sent twice at once | 141 safe, 31 counted again, 111 reads only, 1 not called |
| Raced requests | 2,960, of which 2,724 waited for the first |
| **New:** 240 mixed changes for one client on 12 connections | No deadlock. Books balance, no invoice is overpaid, no number is given twice |
| Same payment, refund or invoice many times at once | Stored once |
| Form journey repeated | 15 of 15 rounds passed |

Without evidence: none. List: `concurrency-functions.csv`.

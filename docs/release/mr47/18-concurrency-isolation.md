# 18. Simultaneous use and separation

| Check | Result |
| --- | --- |
| Each writing function sent twice at once | 146 safe, 26 counted again, 111 reads only, 1 not called |
| Raced requests | 3,017, of which 2,860 waited for the first |
| Functions without evidence | none |
| **New:** 8 equal notes, reconciliations, memos and conclusions at once | Stored once each, one entry in the audit log |
| Same payment, refund or invoice many times at once | Stored once |
| Form journey repeated | 15 of 15 rounds passed |
| Requests without permission, also from other practices | 18,264, 0 answered wrongly |

"Counted again" means that a second request makes a second record. Some do so on purpose, for example a new calculation or a new risk check. A test case for a tax rule is one of them: a doubled one changes no result. List: `concurrency-functions.csv`.

Known limit: the request limit counts in each server process (R20).

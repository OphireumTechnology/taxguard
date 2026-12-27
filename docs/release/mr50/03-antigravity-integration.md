# 3. The repairs of the Antigravity copy

That copy was only read. Its 35 passing tests were a start, not a proof.

| Repair | Result of our examination |
| --- | --- |
| Long passwords (AG-D012) | Right on every path that calculates a password. The answers were unclear in three places; repaired (D149) |
| The saved case is given back (AG-D013) | **Not complete.** With ten real connections some requests ended in a database error. Repaired (D151) |
| Bank account or record number | Repaired (D147) |
| "Mark resolved" and "Reopen" | Repaired (D148) |
| Invalid amounts, page and list limits | Repaired and extended to two more lists (D150) |
| Payments and audit chain | Held under simultaneous requests |
| Pull request 132 (Antigravity 4.1) | Compared file by file. Five repairs were new here and were taken over; one of them hid the own clients and was corrected (D155) |
| Not taken from 132 | A shorter list of countries for bank accounts, an unused list of tax rules, one minimum length for passwords (R36, owner) |

Found on the way: failed development routes that never answered (D153), and lost first bookings of a month (D152).

## Other sources

| Source | Decision |
| --- | --- |
| Committed work of the copy | Combined; two commits held the same repairs |
| Branch for A09 | Rebuilt: its rule for the stage and its table were wrong (D141) |
| Branch for A10 | Its stricter checks were kept. Each contradicting expectation is explained in `docs/development/a10-contract-decisions.md` |
| Stage 5 branch (128) | Not needed: the common check covers all stages |

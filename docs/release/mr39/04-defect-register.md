# 4. Defects and repairs (MR39)

D41 to D61 were repaired before and are in `gap-register.csv`. **No confirmed defect is open in the code. The exposed keys (R1) are an open incident.**

| Id | Priority | Defect | Repair | Test |
| --- | --- | --- | --- | --- |
| D62 | P1 | The production setting for security events was accepted but nothing read it: refused requests were never stored | Events go to the database outbox once the owner switches it on; state in the operational metrics | `6e02513f` |
| D63 | P2 | A call that lost a race on a unique key gave the user a database error | The server repeats such a call once, then returns the first result or a clear refusal | `6e02513f` |
| D64 | P2 | Identical tax rule sets, form rules or return templates sent at the same moment were each stored | The database waits for its turn before it looks for a duplicate | `40088dfe` |
| D65 | P1 | AI agents accepted ID numbers without dashes, card numbers and access tokens | The filter reads them however they are written, at any depth | `6e02513f` |
| D66 | P2 | Four corrections had no button: price list, removing an invoice line, ending an assignment, client type | Forms added; the server decides as before | `85c1825a` |
| D67 | P2 | Identical bank imports sent at the same moment were both marked as not duplicate | Imports of one account run one after another | `40088dfe` |
| D68 | P2 | Starting a tax calculation, form rules and return templates had no screen | Screens added | `85c1825a` |
| D69 | P1 | A bookkeeper could not set up accounts, import bank transactions or tick them on a statement, so no reconciliation could be finished on screen. Adding or closing accounts, workpaper categories and case notes had no screen either | Screens added | `85c1825a` |
| D70 | P3 | The new calculation form said "recorded" when the same calculation already existed and nothing new was stored | The form says that it exists already | `f4d952a9` |

## Found and left for the owner

| Finding | Why it was not changed |
| --- | --- |
| Two reconciliations of one account can be open at once | It may be intended. Decision 9 |
| A practice manager may define workpaper categories in the database, but the server refuses managers | Opening it would give new authority. The administrator has the screen |

# 6. Requests of the browser

83 places in the browser code send a request; 36 of them are in code that a user can reach. All go through one common layer.

| Question | Answer |
| --- | --- |
| No answer to a read | Ends after 30 seconds, with "Retry" |
| No answer to a change | **New:** ends after 3 minutes. The text says that it may have been saved and asks to refresh first (D118) |
| Files and AI answers | No limit in the browser; the server has its own |
| Answer cut off half way | **New:** an error, not an empty screen (D118) |
| Is anything repeated automatically? | No, nowhere |
| Late answer of another client, year or filter | Dropped. A rule checks each new screen |
| Session ended | **New:** every request ends the session on the screen (D117) |
| Database down for a moment | **New:** "try again", the person stays signed in (D116) |
| All database connections in use | The request waits up to 5 seconds, then gives a clear error |
| Slow statement | Stopped after 5 to 20 seconds, by kind |

## Can a payment or invoice be stored twice?

No. Each of these changes needs a key; the same key gives the first result again.

| Change | Protection |
| --- | --- |
| Invoice, line, payment, refund, credit request | Key, checked in the database |
| Ledger entry, reversal, report | Key, checked in the database |
| Status of an invoice, case or review | Number of the version: the second change is refused |
| Decision about a credit | Only once |
| Internal note | **No key.** A repeated note can be stored twice (R26); no money is involved |

Tested in a browser: the server saved an invoice, its answer was cut off, the person pressed again. One invoice was stored.

## The 12 effects without protection

All 12 places from the earlier audit were read again. Those that could show an old answer are repaired; five are safe for a written reason (`scripts/frontend/late-answers.mjs`). None is unexplained.

A person who reloads the page while the database is down has to sign in again. This is on purpose.

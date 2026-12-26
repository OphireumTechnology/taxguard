# 11. Separation of clients on the screen

The repairs D91 to D94 and D99 to D110 still work: their browser tests passed again in the complete check. In MR44 the nine tests were also run on the old screens and failed there.

| Risk | State |
| --- | --- |
| Late answer of the client opened before | Dropped |
| Late "saved" or error message | Belongs to the right client, or is not shown |
| Something typed for the client before | Cleared |
| Save without knowing the client | Refused |
| Sign-out in another window | Clears the screen |

## New: a rule for future screens

A test reads all files that the website uses. It reports a screen that asks again when something changes and stores the answer without a check. It found five places. We read each one:

| Place | Why it is safe |
| --- | --- |
| Legal matters; AI panel of a case | A new copy for each client or case |
| Two client panels for legal and advisor requests | Only the signed-in client |
| Start form | One list without a choice |

A sixth place now fails the test. The rule finds a forgotten check, not a wrong one; the browser tests cover that.

New browser test: a request that is never answered (D111).

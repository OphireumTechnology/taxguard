# 10. Accountant and bookkeeper

10 of 14 functions are built and verified on this computer. The browser tests of the complete check passed again on `4f1d6060`.

| Portal | Function | State | Note |
| --- | --- | --- | --- |
| Accountant | Work list and dashboard | Implemented and verified | - |
| Accountant | Case: open, evidence, notes, hold | Implemented and verified | - |
| Accountant | Read values from documents, accept or correct them | Implemented and verified | Text recognition itself is not connected |
| Accountant | Use a reviewed value as a tax fact | Implemented and verified | Chosen in the calculation form. A figure still needs approved rules (R7) |
| Accountant | Calculation with evidence | Implemented and verified | Rules wait for a CPA (R7) |
| Accountant | Research, conclusions, form mapping, draft return, work papers of the case | Implemented and verified | Drafts only |
| Accountant | Risk check and diagnostics | Implemented and verified | - |
| Accountant | Company returns 1120-S and 1065 | Implemented, partially verified | Development server only; simple share by percentage |
| Accountant | Billing: draft, lines, submit | Implemented and verified | - |
| Accountant | Electronic filing | Blocked, external dependency | No IRS authorization, no transmitter |
| Bookkeeper (accountant portal) | Accounts, bank import, ledger | Implemented and verified | - |
| Bookkeeper (accountant portal) | Reconciliation, reports with versions | Implemented and verified | - |
| Bookkeeper (accountant portal) | Bank and accounting connection | Blocked, external dependency | No provider account |
| Bookkeeper (accountant portal) | Forms library | Blocked, owner approval | Two access rules disagree (R22) |

**New:** the page of a case has a part "Work papers". The preparer chooses reviewed documents or accepted values from a list. If one of them is replaced later, the paper says "Out of date" and cannot be sent or approved; a new version repairs it.

If an administrator has stopped an agent, the page now says so. Before, it said that the access had changed and emptied the selection (D172).

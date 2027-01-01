# 22. Accountant and reviewer

## Accountant

10 of 14 features are finished and verified locally.

| Feature | State | Note |
| --- | --- | --- |
| Work list and dashboard | Implemented and verified | - |
| Case: open, evidence, notes, hold | Implemented and verified | - |
| Read values from documents, accept or correct them | Implemented and verified | Text recognition itself is not connected |
| Use a reviewed value as a tax fact | Implemented and verified | Chosen in the calculation form. A figure still needs approved rules (R7) |
| Calculation with evidence | Implemented and verified | Rules wait for a CPA (R7) |
| Research, conclusions, form mapping, draft return | Implemented and verified | Drafts only |
| Risk check and diagnostics | Implemented and verified | - |
| Company returns 1120-S and 1065 | Implemented, partially verified | Development server only; simple share by percentage |
| Billing: draft, lines, submit | Implemented and verified | - |
| Electronic filing | Blocked, external dependency | No IRS authorization, no transmitter |
| Accounts, bank import, ledger | Implemented and verified | - |
| Reconciliation, reports with versions | Implemented and verified | - |
| Bank and accounting connection | Blocked, external dependency | No provider account |
| Forms library | Blocked, owner approval | Two access rules disagree (R22) |

## Reviewer

5 of 5 features are finished and verified locally.

| Feature | State | Note |
| --- | --- | --- |
| Review list, approve, return, refuse own work | Implemented and verified | - |
| Book-to-tax approval | Implemented and verified | - |
| Rule sources and rule sets | Implemented and verified | - |
| Quality control and final authorization | Implemented and verified | Stage 10 stays closed in production |
| Access ends with the assignment | Implemented and verified | - |

**New in MR50,** tested in the browser: documents for agents are chosen from a list, the document requests of an A09 result are shown, and the reviewer compares the stored files of a case.

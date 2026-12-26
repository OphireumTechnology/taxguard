# 15. Accountant and staff

9 of 14 features are finished and verified locally.

| Feature | State | Note |
| --- | --- | --- |
| Work list and dashboard | Implemented and verified | - |
| Case: open, evidence, notes, hold | Implemented and verified | - |
| Read values from documents, accept or correct them | Implemented and verified | Text recognition itself is not connected |
| Use a reviewed value as a tax fact | Blocked, owner approval | R12, waits for D13 |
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

**New in MR48,** in the case, tested in the browser with synthetic data: letters from tax offices, next tax year, seal of the file. In production they stay closed until their migrations are approved.

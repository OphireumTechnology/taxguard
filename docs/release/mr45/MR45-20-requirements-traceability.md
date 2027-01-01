# 20. Requirements

"Verified locally" means: tested on one computer with synthetic data. It never means hosted, legal or professional acceptance.

| | Requirement | State | Evidence or what is missing |
| --- | --- | --- | --- |
| 00 | Computer checked, everything on drive D | Verified locally | MR45-00 files. Drive C below the wanted 10 GB |
| 01 | GitHub baseline checked independently | Verified locally | Report 2 |
| 02 | All 25 gaps checked and completed with source, cause and effect | Verified locally | Report 3; `gap-register.csv` |
| 03.1 | Key incident examined without using a key | Verified locally | Report 5 |
| 03.2 | Prevention: scanning, one filter, build check | Verified locally | D112, D115 |
| 03.3 | Keys revoked | Waits for the owner | No evidence. **Open** |
| 04.1 | Comparison and draft decision for D13 | Verified locally | Report 6 |
| 04.2 | D13 decided | Waits for the owner | Report 23 |
| 05.1 | Clean start, order, repeat, rollback, interruption, restore | Verified locally | Report 7 |
| 05.2 | Same on a hosted database | Waits for the owner | No staging |
| 06.1 | Session function checked again | Verified locally | Report 8 |
| 06.2 | Simultaneous use of all writing functions | Verified locally | Report 9. Unverified: none |
| 07.1 | Portals and stages 1 to 8 | Verified locally | Report 10; local, synthetic data |
| 07.2 | Stages 9 to 18 in production | Waits for the owner | D13, tax rules, providers |
| 08 | Clients never mixed; new screens are checked by a rule | Verified locally | Report 11 |
| 09.1 | Audit log stall examined, measured and made visible | Verified locally | Report 12 |
| 09.2 | Cause of the stall | Partly | Not reproduced; stays open as R23 |
| 10.1 | Arithmetic | Verified locally | Report 13 |
| 10.2 | Tax rules confirmed | Waits for others | CPA (R7) |
| 11.1 | Adapters with stand-ins | Verified locally | Report 14 |
| 11.2 | Real providers | Waits for others | None connected |
| 12 | AI agents examined | Verified locally | Report 15; none is in use |
| 13.1 | Staging package | Verified locally | Report 16 |
| 13.2 | Staging | Waits for the owner | Needs approval and money |
| 14 | 125, 126 and 127 together | Verified locally | Report 17; local branch, not pushed |
| 15.1 | Package for an outside reviewer | Verified locally | Report 18 |
| 15.2 | Outside review and penetration test | Waits for others | Nobody appointed |
| 16 | Complete check on one frozen version | Verified locally | Report 19 |
| 18 | 24 reports | Verified locally | docs/release/mr45 |
| 19 | Pushed to the draft pull request, hosted checks read | Verified locally | Report 2 |

**MR45: 30 requirements. verified locally: 21, waits for the owner: 5, partly: 1, waits for others: 3.**

| Earlier round | Total | State today |
| --- | --- | --- |
| MR42, unresolved: exposed keys, database decision, staging, providers, tax rules, reviews | 6 | All still open |
| MR43 | 46 | verified locally: 29, partly: 8, waits for the owner: 6, waits for others: 3 |
| MR44 | 22 | verified locally: 15, waits for others: 3, waits for the owner: 4 |

The same topic appears in several rounds; do not add the numbers together. All lines with code, test, dependency, approval and effect on the release: `requirements-traceability.csv`.

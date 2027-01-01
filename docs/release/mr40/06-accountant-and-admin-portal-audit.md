# 6. Accountant and administrator portals (MR40)

**Not complete for production**, for the same reasons as the client portal.

| Portal | Works, tested in a browser | Missing |
| --- | --- | --- |
| Accountant | Cases, documents, extracted values, ledger, conclusions, calculation, form mapping, draft return, checks before review | Confirmed 2025 figures (R7); recording an extracted value as a fact (R12); filing |
| Bookkeeper | Accounts, bank import from a file, journal entries, reconciliation, stored reports | Automatic bank feed: not built |
| Reviewer | Independent review, return for correction, approval, tax rules, form rules, return templates | Policy on who may approve tax content |
| Practice manager | Team, tasks, deadlines, billing, price list, assignments | |
| Administrator | Invitations, approval of staff, suspension, ending sessions, MFA recovery, audit log | Changing a role (R9) |
| Super administrator | Console and read-only views, each recorded | Closed in production (R8) |

## Controls

1,602 controls were traced. 439 send a request, 1,074 change something on the screen only, 79 open a page, 6 are fields and 4 are switched off with a reason. **None is without effect.** Of 284 production functions, 265 are reached by a control, 11 have a route without a screen, and 8 have neither: background work.

## Money and tax records

| Rule | Result | Test |
| --- | --- | --- |
| The same input gives the same result | Passed | `taxReturnVerification.db`, `taxFormMapping.db`, and each case in report 15 calculated twice |
| Amounts are exact to the cent | **Repaired (D78)** | `moneyPrecision` |
| The same request twice creates one record | Passed | `evidence/simultaneous-use.json`; 40 equal requests at once created one invoice |
| Reconciliation closes only without a difference | Passed | `ledger*` suites, browser suite 03 |
| A stored report or an approved version cannot be changed | Passed | `ledgerReportHistory.db`, `caseWorkpaperEvidence.db` |
| Nobody approves their own work | Passed | Approval suites |

D78 in detail: about one tax amount in 150 differed by one cent, always at exactly half a cent, and about one valid amount in ten near one billion dollars was refused. The calculation now uses whole cents.

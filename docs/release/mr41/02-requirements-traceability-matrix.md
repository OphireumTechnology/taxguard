# 2. Requirements traceability matrix (MR41)

Verified locally: 24, Blocked: owner: 2, Blocked: provider or outside person: 3, Partly: 4, Does not apply: 2.

| # | Requirement | Status | Evidence, or what is missing |
| --- | --- | --- | --- |
| 1.1 | Head, branch and conflicts of the pull requests | Verified locally | Reports 12 and 13 |
| 1.2 | Eighteen MR40 reports read; counts compared with the original logs | Verified locally | 20 suites compared, no difference; its one failed browser test was reported |
| 1.3 | Evidence belongs to the right commit; hosted checks read | Verified locally | Report 13 |
| 1.4 | Skipped, cancelled, failed and incomplete checks recorded | Verified locally | Reports 9 and 13 |
| 2.1 | Key search in files, history and build; no values shown | Verified locally | Report 4 |
| 2.2 | Rotation evidence | Blocked: owner | None exists; both alerts are open |
| 2.3 | Sign-in, rights, MFA, sessions, separation of practices | Verified locally | Report 3; local |
| 2.4 | Row security on every table; privileged functions and their search paths | Verified locally | Report 7 |
| 2.5 | Redirects, script injection, forged requests, server calls to foreign addresses, SQL injection | Verified locally | Report 3 |
| 2.6 | Page policy, request limits, AI input, uploads, audit log, packages | Verified locally | Report 3 |
| 2.7 | Independent assessment by another person | Blocked: provider or outside person | No reviewer appointed. This audit was made by the team that wrote the code |
| 3.1 | Exact amounts everywhere; rounding; very large and boundary values | Verified locally | Report 5 |
| 3.2 | Federal calculation for 2025 | Partly | Arithmetic verified; rules wait for a CPA; some taxes are not calculated |
| 3.3 | State calculation | Partly | South Carolina only, in development; other states are refused |
| 3.4 | Local taxes | Does not apply | Not built; refused |
| 3.5 | Balanced ledger, duplicates, rule versions, unsupported cases | Verified locally | Report 5 |
| 3.6 | No filing and no payment without authorization | Verified locally | Reports 5 and 8 |
| 4.1 | Every address, menu entry and tab, for every role | Verified locally | Report 6: 170 menu entries and tabs, 480 page visits |
| 4.2 | Every control traced to its request and function | Verified locally | evidence/controls.csv |
| 4.3 | Portals complete for real use | Partly | Needs providers, approvals and the open gaps |
| 5.1 | Pull requests 126 and 127 reviewed; rollback of 127 corrected | Verified locally | Report 12; patch in docs/release/mr40/patches |
| 5.2 | All three together in a branch that can be thrown away | Verified locally | Report 12; never pushed |
| 5.3 | Migration order, forward and back; physical and logical recovery | Verified locally | Report 11; local |
| 5.4 | Providers with their test accounts | Blocked: provider or outside person | No account. No stand-in answer is reported as a live check |
| 6.1 | The affected test at least 15 times in a row | Verified locally | Report 9: 15 of 15 times |
| 6.2 | Traces, console and network evidence | Verified locally | Recorded for every failed browser test from now on |
| 6.3 | Cause of the audit log stall | Partly | Not proven; one other cause found and one weakness repaired |
| 6.4 | Complete browser suite | Verified locally | Report 9 |
| 7.1 | Load, connection loss, duplicates, limits, slow providers, memory | Verified locally | Report 10; one desktop computer |
| 7.2 | Load on a real server; hours of load | Blocked: provider or outside person | No staging |
| 8.1 | Every check on one commit, with commands, times and exit codes | Verified locally | Report 9 and evidence/test-runs.json |
| 8.2 | Edge functions | Does not apply | The repository has none |
| 8.3 | Hosted checks on the tested commit | Verified locally | Report 13 |
| 9.1 | Eighteen reports and five separate decisions | Verified locally | docs/release/mr41 |
| 9.2 | Staging and production release | Blocked: owner | Report 18: NO-GO |

"Verified locally" means: on one computer, with synthetic data and stand-in providers. The table as a file: `requirements-traceability.csv`. The older matrix of all 230 product requirements is `docs/taxguard-master-traceability.json`.

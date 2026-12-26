# 3. Requirements traceability matrix (MR43)

Verified locally: 29, Partly: 8, Blocked: owner: 6, Blocked: provider or outside person: 3. "Verified locally" never means a hosted or production check.

| No. | Requirement | State | Evidence or what is missing |
| --- | --- | --- | --- |
| 3 | Running MR42 verification protected and finished; only interrupted suites repeated | Verified locally | MR42-FINAL-VERIFICATION.md |
| 4 | Everything we create is on drive D | Verified locally | Report 1; drive C is almost full |
| 01.1 | MR42 results matched to their exact commit | Verified locally | MR42-FINAL-VERIFICATION.md |
| 01.2 | 15 repeats with a new database each and without retries | Verified locally | Report 6: 15 of 15 passed, 0 test runs failed |
| 02.1 | Form mapping name with two matches | Verified locally | D90; report 6 |
| 02.2 | Changing screens, late AI answers, requests of a page that was left | Verified locally | D90, D92; report 6 |
| 02.3 | Audit log screen answers | Partly | Passed 15 of 15 times; the cause of one old stall is not proven (R23) |
| 02.4 | Built website; account change; authenticator; expired session | Verified locally | Report 6 |
| 02.5 | Time limits kept, no retries | Verified locally | No limit was raised |
| 03 | Complete source audit with register | Partly | All server routes, database functions and screens were searched by pattern; not every line was read by a person |
| 04.1 | Client portal | Partly | Report 7 |
| 04.2 | Accountant portal | Partly | Report 7 |
| 04.3 | Reviewer portal | Partly | Report 7 |
| 04.4 | Administrator portal | Partly | Report 7 |
| 04.5 | Super administrator portal | Blocked: owner | Report 7; closed in production (R8) |
| 04.6 | Public website | Partly | Report 7; R21, R25 |
| 04.7 | AI workforce screens | Partly | Report 7; no agent is switched on |
| 05.1 | Stages 1 to 8: conditions, approval, order, versions, return, history | Verified locally | Report 8; local |
| 05.2 | Stages 9 to 18 in production | Blocked: owner | Report 8; refused on purpose until rules, providers and D13 are approved |
| 05.3 | Interruption and recovery of a case | Verified locally | Report 8; versions and one transaction per change |
| 06.1 | Sign-in, authenticator, roles, sessions, separation of practices and clients | Verified locally | Report 9; local |
| 06.2 | Row security and privileged functions | Verified locally | Report 11 |
| 06.3 | SQL, scripts, forged requests, server calls, redirects, uploads, page policy, headers, limits, AI input | Verified locally | Report 9 |
| 06.4 | Eight security repairs of MR40 still work | Verified locally | Report 9: all eight tests are present and pass |
| 06.5 | Exposed Google keys | Blocked: owner | Report 10; only the owner can revoke them |
| 06.6 | Independent security review | Blocked: provider or outside person | No reviewer appointed |
| 07.1 | Tables, keys, rights, functions, triggers, transactions | Verified locally | Report 11 |
| 07.2 | Migration order, repeat, rollback | Verified locally | Report 12; 137 migrations |
| 07.3 | Backup, export, restart | Verified locally | Report 13 |
| 07.4 | D13, the official database | Blocked: owner | Not decided; nothing irreversible was built |
| 08.1 | Calculation compared with an independent one | Verified locally | Report 14: 20,000 cases, 0 differences |
| 08.2 | Rounding, large amounts, duplicates, balance, reconciliation | Verified locally | Report 14 |
| 08.3 | Approval of company returns | Verified locally | D93 |
| 08.4 | Tax rules confirmed | Blocked: provider or outside person | Waits for a CPA (R7) |
| 08.5 | No filing, signature or payment without authorization | Verified locally | Reports 14 and 16 |
| 09.1 | Real number of agents and their contracts | Verified locally | Report 15: 61 defined, 0 in use |
| 09.2 | Limits, human approval, separation, secrets, refusal | Verified locally | Report 15; with a stand-in model |
| 09.3 | Real models | Blocked: provider or outside person | No account; blocked |
| 10.1 | 125, 126 and 127 together in a local branch | Verified locally | Report 17 |
| 10.2 | Failed check of 126 explained; rollback of 127 corrected | Verified locally | Report 17 |
| 11 | Stronger verify command | Verified locally | Report 5; D94 |
| 12 | Hosted checks on the exact commit | Verified locally | Report 18 |
| 13.1 | Staging package | Verified locally | Report 20 |
| 13.2 | Staging itself | Blocked: owner | Does not exist |
| 18 | 23 reports | Verified locally | docs/release/mr43 |
| 19 | Production release | Blocked: owner | Report 21: NO-GO |

The 230 requirements of the original architecture are in `docs/taxguard-master-traceability.json`: 24 missing or incomplete, 68 requires human policy or regulatory approval, 60 implemented and validated, 8 requires external infrastructure, 70 implemented but insufficiently tested. We did not raise any of them in MR43.

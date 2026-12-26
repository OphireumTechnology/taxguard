# 4. Defect and gap register (MR43)

**58 defects repaired since the first audit, 25 gaps open (1 P0, 6 P1, 10 P2, 8 P3).** Complete list with action and acceptance rule: `gap-register.csv`.

## Repaired in MR41 to MR43

| Id | Priority | Cause and effect | Repair | Commit | Test |
| --- | --- | --- | --- | --- | --- |
| D79 | P2 | Percentages of money lost or gained a cent: half of the self-employment tax in about 3 of 100 cases, dividend tax in 1 of 100, invoice lines in 1 of 1,000. Development calculation only; production already uses exact decimals | Whole cents and exact shares, half a cent up | `8e1c53a0` | moneyPrecision.test.ts, mr33TaxYearRules.test.ts |
| D80 | P2 | The development calculation accepted text, negative and endless amounts | Refused with a clear code | `8e1c53a0` | moneyPrecision.test.ts |
| D81 | P2 | Wrong input was reported as an outage (503), so a user would wait instead of correcting it | Answered as wrong input (400), in 14 services | `8e1c53a0` | databaseInputError.test.ts; npm run test:security |
| D82 | P2 | Production read up to 50 MB sent to a page address, without sign-in | Page addresses read no content | `8e1c53a0` | production-boundary-smoke.mjs |
| D83 | P3 | Every answer named the server software | Header removed | `8e1c53a0` | production-boundary-smoke.mjs |
| D84 | P2 | The finished server program started in development mode when its file had another name | The build marks the program; it is production under every name | `8e1c53a0` | productionRoutingBoundary.test.ts |
| D85 | P2 | Three more tax calculations in the code kept their own rules: an old standard deduction, no bracket above 24 %, a flat 22 % for planning, and federal figures under the name of a state. Production refuses all three | One shared 2025 table; states and other years without rules are refused | `99e276d4` | productionStages04Through09.test.ts |
| D86 | P2 | One file that did not arrive replaced the whole workspace with a crash screen | The page loads itself again once; after that it says what is wrong | `ded13f49` | 21-page-part-failure.e2e.test.ts, pagePartFailure.test.ts |
| D87 | P3 | On the forms page most staff were labelled "Client"; a manager heading had a damaged character; administrators triggered a request to a retired address | Corrected; request removed | `ded13f49` | audit/menu-sweep.e2e.test.ts |
| D88 | P2 | 17 of the 18 stage gates read a damaged list of blocking reasons as "nothing blocks" (reported for stage 5 in pull request 128, for stage 4 in 124) | One shared check: a damaged list stops the stage | `412ecb20` | stageGateBlockingReasons.test.ts |
| D89 | P2 | On the PostgreSQL development server ten kinds of change were saved before their audit entry, so the entry could be missing; ending several sessions wrote none | Change and entry are saved together or not at all | `412ecb20` | mr42AuditTogether.http.test.ts |
| D90 | P2 | Browser tests: a wait that did not wait, so a screen could be checked before its content arrived, and names that matched two elements | New helper loaded(); exact names; six weak checks corrected | `84d60cc7, 412ecb20, 809b6a52` | all browser suites |
| D91 | P2 | When data could not be loaded, seven places showed an empty list instead of an error: price list, engagements and checklists of document requests, research sources, tests of a rule set, and the legal statement (staff and client) | A message with a retry button | `2e3450bd, 25e2d99b` | 22-late-answers.e2e.test.ts |
| D92 | P2 | A slow answer for one client could appear after another client was opened, in nine screens. In billing, a new invoice belonged to the typed client, not to the opened one | Answers for an earlier choice are dropped; billing acts on the opened client only | `2e3450bd, 25e2d99b` | 22-late-answers.e2e.test.ts |
| D93 | P2 | Development calculation for companies (1120-S, 1065): it could run after the return was approved, kept the old approval, wrote no audit entry and returned a number that did not exist. An unknown form was calculated as a 1040 | One shared way to save: refused after approval, old approval withdrawn, audit entry written; unknown forms are refused | `2e3450bd, 25e2d99b` | mr43EntityCalculation.test.ts |
| D94 | P2 | The verify command reported suites as failed when the computer was switched off, left out three checks, overwrote older logs, and could reuse coverage of an older commit | Interrupted is not failed; three checks added; a folder for each commit; blocked is its own result | `2e3450bd, 25e2d99b` | verificationManifest.test.ts |
| D95 | P2 | On the PostgreSQL development server 16 kinds of change left no audit entry, among them document requests, appointments, legal requests, planning proposals and the retry of a job. A reminder for a request that does not exist was accepted. Two people stopping one AI agent at once made two stops. Missing titles, times and reasons were filled with invented text | Change and entry are saved together or not at all; what does not exist is refused; one stop per agent | `2e3450bd, 25e2d99b` | mr42AuditTogether.http.test.ts |
| D97 | P2 | The career form asked for a résumé, dropped the file and sent an invented file name. On the PostgreSQL development server it said "rejected" for applications it had stored, and lost the cover note | No file field; the page shows the number the server gave; missing names are refused | `2e3450bd, 25e2d99b` | mr43CareerApplication.http.test.ts, 23-career-application.e2e.test.ts |
| D98 | P2 | More than 20 of the 284 production functions were called only in the browser suites, not in the database checks on GitHub or in the local command. The coverage check reported this but never failed | Ten more suites run on PostgreSQL and a new test covers five functions; a function that never ran is a failure | `2e3450bd, 25e2d99b` | practiceReads.db.test.ts, verificationManifest.test.ts |
| D96 | P3 | Two production database functions left no audit entry for changes to unfinished work: ticking a bank transaction, and giving an account a tax category | New migration proposal, with rollback. It is not applied anywhere | `2e3450bd, 25e2d99b` | draftChangeAudit.db.test.ts |

## Open

| Id | Priority | Gap | Waits for |
| --- | --- | --- | --- |
| R1 | P0 | Two Google API keys are public in Git history | Owner |
| R2 | P1 | D13: authoritative database not decided | Owner |
| R3 | P1 | 20 production route groups closed | Owner |
| R4 | P1 | No production functions for filing, acknowledgment, notices, renewal and rollover | Engineering, after the owner |
| R5 | P1 | Staff access API is closed in production | Owner |
| R6 | P1 | No staging, no provider, no outside security test | Owner |
| R7 | P1 | 2025 tax figures not confirmed | CPA |
| R8 | P2 | Super administrator console is closed in production | Owner |
| R9 | P2 | No function changes a member role | Owner |
| R10 | P2 | Dependabot and code scanning are off | Owner |
| R11 | P2 | Retention, legal hold and consent policy missing | Owner and counsel |
| R12 | P2 | Recording a reviewed extraction as a fact has no button and no production function | Engineering, after the owner |
| R13 | P3 | taxguard_assign_staff trusted its caller and wrote no audit entry | Owner |
| R14 | P3 | A production server with development settings still starts | Owner |
| R15 | P3 | The browser test runner accepts only a local server | Owner, then engineering |
| R16 | P3 | Calendar sync is not connected (split out of D52) | Owner, then engineering |
| R17 | P2 | Clients can register without an invitation | Owner |
| R18 | P2 | The main branch needs no approving review before a merge | Owner |
| R19 | P3 | 144 foreign keys have no index of their own | Engineering, after staging |
| R20 | P3 | The request limit for each person counts in each process | Owner, then engineering |
| R21 | P2 | A second website at /public-v2 can be opened by address. It is labelled as a demonstration, but its contact form shows an invented reference and sends nothing | Owner |
| R22 | P3 | Managers and bookkeepers are refused in the forms library, although the list of its readers names them | Owner |
| R23 | P2 | The audit log screen once gave no answer for 20 seconds. The cause is not proven | Engineering |
| R24 | P3 | Old screens with simulated text for stages 4 to 8 and others are still in the code. Nothing opens them | Owner, then engineering |
| R25 | P2 | Pages say "IRS Circular 230 Compliant" and similar. Nothing in the repository proves it | Owner and counsel |

## How we searched in MR43

| Looked for | Result |
| --- | --- |
| Changes without an audit entry | Development server: D95. Production: every function that changes business data writes an entry; two were repaired (D96). Reading receipts and counters write none, on purpose |
| Screens that show old answers or hide errors | D91, D92 |
| Sample data that reaches real screens | None in the built website |
| Places that accept missing values | D95, D97 |
| Calculations with their own rules | D93 |
| Gates that pass without a check | None; every stage gate needs all of its checks |

These searches use patterns. They can miss a mistake that looks different.

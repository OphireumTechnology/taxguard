# 1. Executive assessment (MR41)

**Staging: NO-GO. Production: NO-GO.** The most important reason has not changed: two Google keys are still exposed, and only the owner can revoke them.

Tested code: `809b6a52`. Every check ran on this one commit, with synthetic data. Nothing was merged, deployed or applied to a hosted database.

**This is not an independent audit.** The team that wrote the code checked it. An outside reviewer is still needed.

## Are the MR40 reports correct?

Yes, in their numbers: all 20 test suites were compared with their original logs, without a difference. The MR40 reports did miss nine defects, listed here.

## Found and repaired

| Id | Priority | Finding | Repair |
| --- | --- | --- | --- |
| D79 | P2 | Percentages of money lost or gained a cent: half of the self-employment tax in about 3 of 100 cases, dividend tax in 1 of 100, invoice lines in 1 of 1,000. Development calculation only; production already uses exact decimals | Whole cents and exact shares, half a cent up |
| D80 | P2 | The development calculation accepted text, negative and endless amounts | Refused with a clear code |
| D81 | P2 | Wrong input was reported as an outage (503), so a user would wait instead of correcting it | Answered as wrong input (400), in 14 services |
| D82 | P2 | Production read up to 50 MB sent to a page address, without sign-in | Page addresses read no content |
| D83 | P3 | Every answer named the server software | Header removed |
| D84 | P2 | The finished server program started in development mode when its file had another name | The build marks the program; it is production under every name |
| D85 | P2 | Three more tax calculations in the code kept their own rules: an old standard deduction, no bracket above 24 %, a flat 22 % for planning, and federal figures under the name of a state. Production refuses all three | One shared 2025 table; states and other years without rules are refused |
| D86 | P2 | One file that did not arrive replaced the whole workspace with a crash screen | The page loads itself again once; after that it says what is wrong |
| D87 | P3 | On the forms page most staff were labelled "Client"; a manager heading had a damaged character; administrators triggered a request to a retired address | Corrected; request removed |
| D88 | P2 | 17 of the 18 stage gates read a damaged list of blocking reasons as "nothing blocks" (reported for stage 5 in pull request 128, for stage 4 in 124) | One shared check: a damaged list stops the stage |
| D89 | P2 | On the PostgreSQL development server ten kinds of change were saved before their audit entry, so the entry could be missing; ending several sessions wrote none | Change and entry are saved together or not at all |
| D90 | P2 | Browser tests: a wait that did not wait, so a screen could be checked before its content arrived, and names that matched two elements | New helper loaded(); exact names; six weak checks corrected |

None of the nine gave anyone access to another person's data. D79, D80 and D85 are in calculations that production refuses.

## Test results

| Suite | Passed | Failed |
| --- | --- | --- |
| Unit and HTTP | 5,021 | 0 |
| Database (PostgreSQL) | 500 | 0 |
| Twelve unit suites again on PostgreSQL | 159 | 0 |
| Browser | 289 | 0 |

Every test passed. In the final run the report about simultaneous use **failed**: 22 production functions are called only in the browser suites, and the new command collected no evidence there. No function showed a conflict. The command was repaired in MR43 (D98), where the check covers them.

## The stalled audit log screen

Not explained. The test passed 15 of 15 times. While looking for it, we found another cause of random failures, the test computer ran out of network ports, and a weakness of the website (D86). Report 9.

## Measured

On one desktop computer the server answered about 916 read requests per second. At 150 users at once, 95 of 100 answers came within 211 ms, without an error. It recovered in 29 ms after all database connections were cut. Report 11 explains the limits.

## What is not proven

- Nothing was tested on a hosted system, with a real provider, or with real amounts of data.
- No tax professional confirmed the 2025 rules.
- No outside security test was made.

25 gaps are open: `14-outstanding-defect-register.md`.

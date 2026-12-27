# 4. Open gaps

The task names 25 gaps; MR46 ended with 28. We compared each with the code. **3 are closed, 2 are new, 27 are open:** 1 P0, 6 P1, 11 P2, 9 P3.

| Id | Priority | Gap | State | Who |
| --- | --- | --- | --- | --- |
| R1 | P0 | Two exposed Google API keys are not revoked | open | Owner |
| R2 | P1 | D13: authoritative database not decided | blocked approval | Owner |
| R3 | P1 | 20 production route groups closed | blocked approval | Owner |
| R4 | P1 | No production functions for filing, acknowledgment, notices, renewal and rollover | blocked approval | Engineering, after the owner |
| R5 | P1 | Staff access API is closed in production | blocked approval | Owner |
| R6 | P1 | No staging, no provider, no outside security test | blocked external | Owner |
| R7 | P1 | 2025 tax figures not confirmed | blocked approval | CPA |
| R8 | P2 | Super administrator console is closed in production | blocked approval | Owner |
| R9 | P2 | No function changes a member role | blocked approval | Owner |
| R10 | P2 | Dependabot and code scanning are off | open | Owner |
| R11 | P2 | Retention, legal hold and consent policy missing | blocked approval | Owner and counsel |
| R12 | P2 | Recording a reviewed extraction as a fact has no button and no production function | blocked approval | Engineering, after the owner |
| R13 | P3 | taxguard_assign_staff trusted its caller and wrote no audit entry | partially implemented | Owner |
| R14 | P3 | A production server with development settings still starts | partially implemented | Owner |
| R15 | P3 | The browser test runner accepts only a local server | blocked external | Owner, then engineering |
| R16 | P3 | Calendar sync is not connected (split out of D52) | blocked external | Owner, then engineering |
| R17 | P2 | Clients can register without an invitation | blocked approval | Owner |
| R18 | P2 | The main branch needs no approving review before a merge | open | Owner |
| R19 | P3 | 144 foreign keys have no index of their own | open | Engineering, after staging |
| R20 | P3 | The request limit for each person counts in each process | open | Owner, then engineering |
| R21 | P2 | A second website at /public-v2 can be opened by address. Its forms say now that nothing is sent | open | Owner |
| R22 | P3 | Managers and bookkeepers are refused in the forms library, although the list of its readers names them | open | Owner |
| R23 | P2 | The audit log screen once gave no answer for 20 seconds. The cause is not proven | open | Engineering |
| R24 | P3 | Old screens with simulated text for stages 4 to 8 and others are still in the code. Nothing opens them | open | Owner, then engineering |
| R25 | P2 | Pages say "IRS Circular 230 Compliant" and similar. Nothing in the repository proves it | open | Owner and counsel |
| R29 | P3 | The server takes tax year 2025 if a request names no year | open | Owner, then engineering |
| R30 | P2 | There are no tax rules and forms for 2026 yet | blocked approval | CPA, then engineering |

## Closed

| Id | How |
| --- | --- |
| R26 | D122, repaired in the code. The proposal waits for approval like all others (R3) |
| R27 | D124 and D125 |
| R28 | D128 |

Cause, effect, place in the code and next step of each gap: `gap-register.csv`. P0 blocks everything, P1 blocks a release, P2 is important, P3 can wait.

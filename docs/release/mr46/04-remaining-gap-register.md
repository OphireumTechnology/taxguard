# 4. Open gaps

28 gaps are open: 1 P0, 6 P1, 10 P2, 11 P3.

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
| R26 | P3 | A repeated internal note can be stored twice | open | Development, then owner |
| R27 | P3 | A migration can wait without a limit and hold up others | open | Development |
| R28 | P3 | The work area of the staff pages is not marked as the main part of the page | open | Development |

New in MR46: R26, R27 and R28. Nothing was closed: each of the 25 earlier gaps needs a decision, an account or a proof that we do not have. Details: `gap-register.csv`.

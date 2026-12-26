# 4. Open gaps

29 gaps are open: 1 P0, 6 P1, 13 P2, 9 P3.

| Id | Priority | Gap | State | Who |
| --- | --- | --- | --- | --- |
| R1 | P0 | Two exposed Google API keys are not revoked | open | Owner |
| R2 | P1 | D13: authoritative database not decided | blocked approval | Owner |
| R3 | P1 | 20 production route groups closed | blocked approval | Owner |
| R4 | P1 | Filing and the answer of the tax office have no production function. Letters, renewal and the seal of a case file are built, but not approved | blocked approval | Engineering, after the owner |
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
| R20 | P3 | The request limit for each person counts in each process | open | Owner, then engineering |
| R21 | P2 | A second website at /public-v2 can be opened by address. Its forms say now that nothing is sent | open | Owner |
| R22 | P3 | Managers and bookkeepers are refused in the forms library, although the list of its readers names them | open | Owner |
| R23 | P2 | The audit log screen once gave no answer for 20 seconds. The cause is not proven | open | Engineering |
| R24 | P3 | Old screens with simulated text for stages 4 to 8 and others are still in the code. Nothing opens them | open | Owner, then engineering |
| R25 | P2 | Pages say "IRS Circular 230 Compliant" and similar. Nothing in the repository proves it | open | Owner and counsel |
| R29 | P3 | The server takes tax year 2025 if a request names no year | open | Owner, then engineering |
| R30 | P2 | There are no tax rules and forms for 2026 yet | blocked approval | CPA, then engineering |
| R32 | P2 | Seven AI agents that read documents (A05 to A08, A10, A11, A49) cannot reach any real document: no page or program enters documents into the list they read, and uploads are not tied to a case | open | Engineering |
| R33 | P2 | Results of AI agents and the decisions about them are stored, but get no entry in the audit log | open | Engineering |
| R31 | P3 | A practice manager sees an error in the AI advice panels of a case, because two access rules disagree | open | Owner |

## Closed

| Id | How |
| --- | --- |
| R19 | D129. Of 155 links without an index of their own, 38 are served by another one and most others point to short, fixed lists. The 14 that are searched and grow have one now |

## What the 18 stages still need

| Stage | Missing |
| --- | --- |
| 1 to 7 | Approved migrations, real sign-in, storage and virus check |
| 8 Plan | A policy for advice from the owner |
| 9 Prepare | Tax rules confirmed by a CPA (R7, R30) |
| 10 Approve | Approval of the migration (R3) |
| 11 Sign | A signature provider |
| 12 File, 13 Answer | Permission of the IRS and a transmitter. **Closed on purpose** |
| 14 Resolve | Approval. Letters are built; answers to a tax office are not sent |
| 15 Monitor | A policy for response times |
| 16 Archive | A storage policy. The seal is built; nothing is archived or deleted |
| 17, 18 Renew, repeat | Approval, and a policy for consent |

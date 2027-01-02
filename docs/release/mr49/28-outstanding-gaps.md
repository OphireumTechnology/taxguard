# 28. Open gaps

30 gaps are open: 1 P0, 6 P1, 13 P2, 10 P3.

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
| R31 | P3 | Practice managers cannot read AI advice, because two access rules disagree. The page says so in plain words now | open | Owner |
| R35 | P3 | Results of the agents A51 to A60 are stored, but no page shows them, so the second person cannot decide on them | open | Engineering |

## The gaps named in the task

| Gap | State or who | Note |
| --- | --- | --- |
| Two rules for AI advice (R31) | Owner | Access was not widened. A manager reads a clear sentence instead of a code |
| Policy for tax planning | Owner | Stage 8 stays closed |
| Storage and archive | Owner and counsel | Nothing is archived or deleted. R11 |
| Legal identity of a client | Owner | No policy for changes of name or number. A reviewer checks by hand |
| Real check of the bytes of a document | **Built** | D135. Waits for the approval of its migration |
| Other steps that production does not have | Owner | D13. Report 16 |
| AI providers | Owner | None is connected. All 60 agents work by fixed rules |
| Limit of requests over several servers | Owner | Proposal `20261221090000` is ready. R20 |
| Migrations and way back | **Tested locally** | Reports 22 and 23. Not on a hosted database |
| Audit list that once did not load (R23) | Open | Not seen again. Every wait for the database has a limit now, also for the agents. The cause is still not proven, so the gap stays open |
| Exposed keys (R1) | **Owner, urgent** | Report 29 |

## Decisions of the owner, in this order

| Nr | What | Opens |
| --- | --- | --- |
| 1 | Revoke both Google keys | R1 |
| 2 | Decide D13 | R2, then R3, R4, R12 |
| 3 | Name a CPA for the rules of 2025 and 2026. **The season starts in January** | Stage 9 |
| 4 | Review the pull requests of MR48 and MR49 | One code base |
| 5 | Approve staging and its costs, then the migrations for staging | R3, R5, R6, R8 |
| 6 | Policies: storage, consent, advice, response times, change of identity data | Stages 8, 15 to 18 |
| 7 | May practice managers read AI advice? | R31 |
| 8 | May clients register without an invitation? | R17 |

# 3. Gap register

**25 gaps, all still open.** We compared each with the code, the settings on GitHub and the reports. None was invented and none was closed without proof. 1 P0, 6 P1, 10 P2, 8 P3.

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

Source, cause, effect on security and business, how to see it, repair and test of each gap: `gap-register.csv`. **Blocks a release:**

| Id | Blocks | Source |
| --- | --- | --- |
| R1 | staging, production | Not named here; restricted package |
| R2 | staging, production | `src/server/routeCutover.ts:18` |
| R3 | staging, production | `src/server/routeCutover.ts:18` |
| R4 | production | `docs/release/mr36/04-d13-architecture-decision.md` |
| R5 | staging, production | `src/server/routeCutover.ts:37` |
| R6 | staging, production | None: does not exist |
| R7 | production | `src/server/taxguard/postgresStageEvidence.ts:27` |
| R11 | production | `docs/proposed-migrations/20261014430000_taxguard_consultation_requests.sql:19` |
| R13 | staging, production | `docs/proposed-migrations/20261224090000_taxguard_assign_staff_authority.sql:15` |
| R14 | production | `server.ts:200` |
| R15 | staging | `scripts/e2e/run-e2e.mjs:7` |
| R17 | production | `src/components/auth/AuthPages.tsx:562` |
| R18 | production | Branch protection of main |
| R25 | production | src/components/layout/PortalLayout.tsx:122; src/components/portal/modals/UploadModal.tsx:41 |

## Changed in MR45

| Id | Before | Now |
| --- | --- | --- |
| R10 | Settings only | A Dependabot file is ready in `proposals/`; the owner switches it on |
| R21 | Forms showed an invented number | The forms are honest (D114). Keep, connect or remove is still open |
| R23 | A hanging screen hung for ever | It ends after 30 seconds with "Retry" (D111). The cause is still not known |

New defects start at D111; see report 4.

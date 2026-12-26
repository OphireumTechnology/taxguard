# 14. Outstanding defect register (MR41)

**25 open, 50 repaired since the first audit.** The full list with action and acceptance rule: `gap-register.csv`.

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
| R24 | P3 | Seven old screens with simulated payment or bookkeeping text are still in the code. Nothing opens them | Owner, then engineering |
| R25 | P2 | Pages say "IRS Circular 230 Compliant" and similar. Nothing in the repository proves it | Owner and counsel |

New in MR41: R21 to R25. R23 is the only one that engineering can work on alone, and only when the stall happens again.

## Known limits of our tests

- They run on one computer; other browsers than Chromium were not tested.
- Automatic accessibility checks find only a part of all barriers. No person with a screen reader tested the site.

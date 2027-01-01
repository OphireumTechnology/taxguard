# 12. Open gaps

28 are open: 1 P0, 6 P1, 10 P2, 11 P3. Details: `../mr50/gap-register.csv`.

| Id | Priority | Gap | Who |
| --- | --- | --- | --- |
| R1 | P0 | Two exposed Google API keys are not revoked | Owner |
| R2 | P1 | D13: authoritative database not decided | Owner |
| R3 | P1 | 20 production route groups closed | Owner |
| R4 | P1 | Filing and the answer of the tax office have no production function. Letters, renewal and the seal of a case file are built, but not approved | Engineering, after the owner |
| R5 | P1 | Staff access API is closed in production | Owner |
| R6 | P1 | No staging, no provider, no outside security test | Owner |
| R7 | P1 | 2025 tax figures not confirmed | CPA |
| R8 | P2 | Super administrator console is closed in production | Owner |
| R9 | P2 | No function changes a member role | Owner |
| R10 | P2 | Dependabot and code scanning are off | Owner |
| R11 | P2 | Retention, legal hold and consent policy missing | Owner and counsel |
| R17 | P2 | Clients can register without an invitation | Owner |
| R18 | P2 | The main branch needs no approving review before a merge | Owner |
| R21 | P2 | A second website at /public-v2 can be opened by address. Its forms say now that nothing is sent | Owner |
| R23 | P2 | The audit log screen once gave no answer for 20 seconds. The cause is not proven | Engineering |
| R25 | P2 | Pages say "IRS Circular 230 Compliant" and similar. Nothing in the repository proves it | Owner and counsel |
| R30 | P2 | There are no tax rules and forms for 2026 yet | CPA, then engineering |
| R13 | P3 | taxguard_assign_staff trusted its caller and wrote no audit entry | Owner |
| R14 | P3 | A production server with development settings still starts | Owner |
| R15 | P3 | The browser test runner accepts only a local server | Owner, then engineering |
| R16 | P3 | Calendar sync is not connected (split out of D52) | Owner, then engineering |
| R20 | P3 | The request limit for each person counts in each process | Owner, then engineering |
| R22 | P3 | Managers and bookkeepers are refused in the forms library, although the list of its readers names them | Owner |
| R24 | P3 | Old screens with simulated text for stages 4 to 8 and others are still in the code. Nothing opens them | Owner, then engineering |
| R29 | P3 | The server takes tax year 2025 if a request names no year | Owner, then engineering |
| R31 | P3 | Practice managers cannot read AI advice, because two access rules disagree. The page says so in plain words now | Owner |
| R34 | P3 | Only an accountant and a reviewer can be assigned to a case. So other roles named by the agents can never run one, and nobody can decide on the results of A34, A35, A37 and A38 | Owner |
| R36 | P3 | The shortest allowed password differs: 8 characters on old development pages, 12 for invitations, recovery and registration | Owner |

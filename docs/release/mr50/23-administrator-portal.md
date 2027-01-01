# 23. Administrator

7 of 10 features are finished and verified locally.

| Feature | State | Note |
| --- | --- | --- |
| Engagements, assignments, workload, deadlines | Implemented and verified | Used by managers and administrators |
| Staff invitations, activation, suspension | Implemented and verified | Open question who may invite administrators (R5) |
| Recovery of a lost authenticator by two people | Implemented and verified | - |
| Change the role of a member | Blocked, owner approval | R9; a new invitation is the way today |
| Audit log and security events | Implemented and verified | - |
| Prices, credits, refunds recorded by two people | Implemented and verified | - |
| Jobs: list, cancel, retry | Implemented and verified | - |
| Reports on duration and deadlines | Implemented, partially verified | Shown as unavailable; needs approved rules |
| Console with a stored entry for each view | Blocked, owner approval | Works locally; closed in production (R8) |
| Own security page and authenticator | Implemented and verified | - |

| Super administrator | |
| --- | --- |
| Browser tests | 30 passed, 0 failed |
| Sees data of clients | No |
| In production | **Closed** (R8), until its migration is approved |

**New in MR50:** the results of the agents A51 to A60, for a second administrator to decide. Diagnostics: report 10.

# 20. Administrator and the command center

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

## New: "Diagnostics"

| The page shows | Where it comes from |
| --- | --- |
| Program, database, sign-in, scanner | The running server |
| Agents, cases by stage, jobs | Counted in the database, own practice |
| Security, portals, build, migrations | The last diagnosis and the record of the running commit |
| Open findings by weight, release blockers | The findings and the gap list |
| Earlier diagnoses | The stored runs |

Tested in the browser with two administrators, from detection to a refused verification, on a wide and a narrow screen. In production it stays **closed** until its migration is approved.

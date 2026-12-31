# 1. MR47 in short

**Staging: NO-GO. Production: NO-GO.** Two exposed Google keys, the choice of the database design (D13) and the owner's approvals are still missing.

| Question | Answer |
| --- | --- |
| Tested code | `b633a7a2` |
| Complete check | 37 of 37 checks passed, 0 failed. Tests: 6,291 passed, 0 failed, 1 skipped |
| With pull requests 126 and 127 | 11 of 11 checks passed, 0 failed. Tests: 6,295 passed, 0 failed, 1 skipped |
| New defects | 7 found, 7 repaired (report 5) |
| Closed gaps | R26, R27, R28 |
| Open gaps | 27: 1 P0, 6 P1, 11 P2, 9 P3 (report 4) |
| Hosted checks | Report 3 |
| Exposed keys | **Open** (report 12) |
| Development | 56.5% built (130 of 230 requirements), 26.1% built and fully validated (60 of 230) |
| Staging readiness | 7 of 13 conditions, 54% |
| Production readiness | 3 of 12 conditions, 25% |

## What is new

- If an answer is lost and a person sends again, a note, a bank reconciliation, a research memo and a tax conclusion are stored **once**.
- There are **instructions and ready files for applying the migrations**: `docs/production/MIGRATION-INSTRUCTIONS.md`. The old way would have left 19 of 20 parts of the system closed.
- From January the client pages open with 2026 by themselves.
- Each page has one main part for screen readers.

Both changes of the database are proposals. They were tested only on local databases and need the owner's approval.

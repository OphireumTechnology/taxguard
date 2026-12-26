# 1. MR48 in short

**Staging: NO-GO. Production: NO-GO.** The two exposed Google keys, the choice of the database design (D13) and the owner's approvals are still missing.

| Question | Answer |
| --- | --- |
| Tested code | `a34d6669` on `claude/mr48-integration` |
| Contains | 125 (MR47), 126, 127, 129 and the agent checks of the review branch |
| Complete check | 37 of 37 checks passed, 0 failed. Tests: 6,531 passed, 0 failed, 1 skipped |
| New defects | 5 found, 5 repaired (report 5) |
| Open gaps | 29: 1 P0, 6 P1, 13 P2, 9 P3 (report 4) |
| Exposed keys | **Open** (report 10) |
| Development | 56.5% built (130 of 230 requirements), 26.1% built and fully validated (60 of 230) |
| Staging readiness | 7 of 13 conditions, 54% |
| Production readiness | 3 of 12 conditions, 25% |

## What is new

- **Letters from tax offices** can be recorded on a case, with their due date. A second person closes them. Nothing is sent.
- **The next tax year** of a client is opened once, as a draft. What comes from the old year stays a proposal until a second person decides.
- **A seal** lists all files of a case with their checksums and shows later what changed. It is no backup.
- A repeated citation or workpaper is stored once.
- Opening an invoice no longer reads the lines of all others.

The percentages did not move. The new parts are proposals that no hosted database has, and they do not complete a stage by themselves.

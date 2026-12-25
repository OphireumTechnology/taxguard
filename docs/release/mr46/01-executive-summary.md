# 1. MR46 in short

**Staging: NO-GO. Production: NO-GO.** The code is tested; two exposed Google keys, the choice of the database design (D13) and the owner's approvals are still missing.

| Question | Answer |
| --- | --- |
| Tested code | `98a91b10` |
| Complete check | 37 of 37 checks passed, 0 failed. Tests: 6,247 passed, 0 failed, 1 skipped |
| With pull requests 126 and 127 | 11 of 11 checks passed, 0 failed. Tests: 6,251 passed, 0 failed, 1 skipped |
| New defects | 6 found, 6 repaired |
| Open gaps | 28: 1 P0, 6 P1, 10 P2, 11 P3 |
| Hosted checks | See report 21 |
| Exposed keys | **Open** (report 10) |
| Development | 56.5% built (130 of 230 requirements), 26.1% built and fully validated (60 of 230) |
| Staging readiness | 7 of 13 conditions, 54% |

## What a user notices

- A short failure of the database no longer signs everyone out.
- When a session ends, client data leaves the screen on every page, not only on some.
- A change without an answer no longer blocks a button for ever. The person is told to check before repeating it.
- An invoice whose answer was lost is stored once, and the next client is not blocked.
- Pop-up windows work with the keyboard and with a screen reader.

## What is still not known

The cause of the 20-second stall of the audit log screen. We tested the whole way from the browser to the database and could not make it happen (report 7). It stays open.

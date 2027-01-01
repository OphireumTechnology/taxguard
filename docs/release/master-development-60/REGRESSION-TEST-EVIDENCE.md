# Tests

Commit `7b75abf4b37c7fae645f11df8ed6707c671f571e`. Command: `npm run verify`. Environment: Windows 11, Node v22.23.2, local PostgreSQL 17, Microsoft Edge. Started 2027-01-01T12:06:08.660Z, ended 2027-01-01T13:48:31.605Z. Logs: `D:/TaxGuard/Verification/MD60/TestResults/final/7b75abf4/` on the computer of the owner.

| Part | Result | Exit code | Seconds | Passed | Failed | Skipped |
| --- | --- | --- | --- | --- | --- | --- |
| load | PASSED | 0 | 86 |  |  |  |
| security | PASSED | 0 | 27 |  |  |  |
| trace | PASSED | 0 | 1 |  |  |  |
| branding | PASSED | 0 | 1 |  |  |  |
| manifest | PASSED | 0 | 1 |  |  |  |
| format | PASSED | 0 | 1 |  |  |  |
| secrets | PASSED | 0 | 3 |  |  |  |
| audit | PASSED | 0 | 3 |  |  |  |
| guard | PASSED | 0 | 9 |  |  |  |
| typecheck | PASSED | 0 | 40 |  |  |  |
| build | PASSED | 0 | 13 |  |  |  |
| secrets-build | PASSED | 0 | 1 |  |  |  |
| secrets-commits | PASSED | 0 | 2 |  |  |  |
| whitelabel | PASSED | 0 | 1 |  |  |  |
| boundary | PASSED | 0 | 7 |  |  |  |
| dependency | PASSED | 0 | 14 |  |  |  |
| controls | PASSED | 0 | 82 |  |  |  |
| unit | PASSED | 0 | 426 | 6598 | 0 | 0 |
| db1 | PASSED | 0 | 781 | 279 | 0 | 0 |
| db2 | PASSED | 0 | 624 | 413 | 0 | 0 |
| db3 | PASSED | 0 | 708 | 257 | 0 | 0 |
| functions | PASSED | 0 | 139 | 223 | 0 | 0 |
| relcand | PASSED | 0 | 29 |  |  |  |
| rpc-coverage | PASSED | 0 | 0 |  |  |  |
| backup | PASSED | 0 | 34 |  |  |  |
| recovery | PASSED | 0 | 27 |  |  |  |
| workforce | PASSED | 0 | 17 | 1 | 0 | 0 |
| e2e-devonly | PASSED | 0 | 49 | 10 | 0 | 0 |
| e2e-default | PASSED | 0 | 2439 | 207 | 0 | 1 |
| e2e-provider | PASSED | 0 | 757 | 91 | 0 | 0 |
| e2e-superadmin | PASSED | 0 | 82 | 30 | 0 | 0 |
| e2e-audit | PASSED | 0 | 359 | 21 | 0 | 0 |
| form-mapping-15-1 | PASSED | 0 | 1200 |  |  |  |
| form-mapping-15-2 | PASSED | 0 | 1198 |  |  |  |
| form-mapping-15-3 | PASSED | 0 | 1198 |  |  |  |
| authorization | PASSED | 0 | 1162 |  |  |  |
| races | PASSED | 0 | 1 |  |  |  |

The numbers of 57.0 are not used here.

| Kind of evidence | State |
| --- | --- |
| Local, with a real database and a real browser | Passed, see above |
| With a stand-in for the outside service | Identity, storage, email, text recognition, virus check, payments, calendar, AI |
| GitHub checks | Runs when the branch is published; see the pull request |
| Hosted | **None** |
| A person with a screen reader, a real client or accountant | **Not done** |

## Failures of this round

Parts of the check ran before the final one, to find faults early.

| Commit | Run | Result | Cause and repair |
| --- | --- | --- | --- |
| `5a5c831c` | Unit tests | 6,460 passed, 2 failed | Two tests were not adapted to our own changes. One expected that A22 can be approved. The other did not know that Stage 1 now needs two proposals. Both repaired in `bb1c688e`; the second also checks now that one proposal alone does not open the address |
| `bb1c688e` | Database tests | 1,147 passed, 1 failed | The five functions for profile changes were missing in the list of reviewed functions. Their SQL was read: each one checks the person. Entered with the reason in `05dc3362` |
| `f1120030` | Tests of the agents | 1,492 passed, 1 failed | A25 has three new input fields that our list did not name. Repaired in `645862fd` |
| `645862fd` | Complete check | 7,987 passed, 0 failed, 1 skipped | First published state of 60.0 |
| Before `86f1cfb0` | Unit tests | 6,493 passed, 7 failed | The new addresses for open points were written in a form our lists cannot read, two lists did not name them, and recorded file checksums were old. One test needed a database that it did not have; it now runs on real PostgreSQL |
| Before `86f1cfb0` | Browser | 14 passed, 1 failed | A real defect, older than this work: practice managers were refused the review list (D200) |
| `cb67fcfc` | Complete check | 8,037 passed, 0 failed, 1 skipped | Second published state of 60.0 |
| `cb67fcfc` with a delayed list | Browser test of the agents | 1 failed, then 1 passed after the repair | The cause of the failure in run 53108338047 (D204) |
| `2536b628` | Complete check | 8,072 passed, 0 failed, 1 skipped | Third published state of 60.0 |
| `22cdec42` | Complete check | 8,121 passed, 0 failed, 1 skipped | Fourth published state of 60.0 |
| Before `129c1c78` | Database test of repeated agent runs | 1 failed, then passed after the repair | The new check was written first and showed the defect (D206) |
| Before `7b75abf4` | Unit tests | 6,596 passed, 1 failed | The requirement list was older than the new proposal. Written again |
| `7b75abf4` | Complete check | 8,130 passed, 0 failed, 1 skipped | Fifth published state of 60.0 |

No test was weakened or left out.

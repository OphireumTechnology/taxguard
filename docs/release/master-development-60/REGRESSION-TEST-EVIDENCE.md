# Tests

Commit `645862fde96e5ff59ad93e1cb6191e49a435ff7c`. Command: `npm run verify`. Environment: Windows 11, Node v22.23.2, local PostgreSQL 17, Microsoft Edge. Started 2027-01-01T03:45:59.768Z, ended 2027-01-01T05:27:31.778Z. Logs: `D:/TaxGuard/Verification/MD60/TestResults/final/645862fd/` on the computer of the owner.

| Part | Result | Exit code | Seconds | Passed | Failed | Skipped |
| --- | --- | --- | --- | --- | --- | --- |
| load | PASSED | 0 | 86 |  |  |  |
| security | PASSED | 0 | 28 |  |  |  |
| trace | PASSED | 0 | 1 |  |  |  |
| branding | PASSED | 0 | 2 |  |  |  |
| manifest | PASSED | 0 | 1 |  |  |  |
| format | PASSED | 0 | 1 |  |  |  |
| secrets | PASSED | 0 | 5 |  |  |  |
| audit | PASSED | 0 | 3 |  |  |  |
| guard | PASSED | 0 | 8 |  |  |  |
| typecheck | PASSED | 0 | 42 |  |  |  |
| build | PASSED | 0 | 16 |  |  |  |
| secrets-build | PASSED | 0 | 1 |  |  |  |
| secrets-commits | PASSED | 0 | 2 |  |  |  |
| whitelabel | PASSED | 0 | 1 |  |  |  |
| boundary | PASSED | 0 | 8 |  |  |  |
| dependency | PASSED | 0 | 15 |  |  |  |
| controls | PASSED | 0 | 83 |  |  |  |
| unit | PASSED | 0 | 466 | 6480 | 0 | 0 |
| db1 | PASSED | 0 | 844 | 273 | 0 | 0 |
| db2 | PASSED | 0 | 688 | 398 | 0 | 0 |
| db3 | PASSED | 0 | 753 | 254 | 0 | 0 |
| functions | PASSED | 0 | 137 | 223 | 0 | 0 |
| relcand | PASSED | 0 | 31 |  |  |  |
| rpc-coverage | PASSED | 0 | 0 |  |  |  |
| backup | PASSED | 0 | 34 |  |  |  |
| recovery | PASSED | 0 | 29 |  |  |  |
| workforce | PASSED | 0 | 19 | 1 | 0 | 0 |
| e2e-devonly | PASSED | 0 | 55 | 10 | 0 | 0 |
| e2e-default | PASSED | 0 | 2434 | 206 | 0 | 1 |
| e2e-provider | PASSED | 0 | 757 | 91 | 0 | 0 |
| e2e-superadmin | PASSED | 0 | 78 | 30 | 0 | 0 |
| e2e-audit | PASSED | 0 | 363 | 21 | 0 | 0 |
| form-mapping-15-1 | PASSED | 0 | 1199 |  |  |  |
| form-mapping-15-2 | PASSED | 0 | 1198 |  |  |  |
| form-mapping-15-3 | PASSED | 0 | 1198 |  |  |  |
| authorization | PASSED | 0 | 1042 |  |  |  |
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

No test was weakened or left out.

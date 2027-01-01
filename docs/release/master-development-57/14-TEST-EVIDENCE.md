# Tests

Commit `5d2581f175b8635a8484c161ec3df4782fc7172d`. Command: `npm run verify`. Started 2026-12-31T22:14:18.178Z, ended 2026-12-31T23:53:15.465Z.

| Part | Result | Seconds | Passed | Failed | Skipped |
| --- | --- | --- | --- | --- | --- |
| load | PASSED | 83 |  |  |  |
| security | PASSED | 24 |  |  |  |
| trace | PASSED | 1 |  |  |  |
| branding | PASSED | 1 |  |  |  |
| manifest | PASSED | 1 |  |  |  |
| format | PASSED | 1 |  |  |  |
| secrets | PASSED | 3 |  |  |  |
| audit | PASSED | 3 |  |  |  |
| guard | PASSED | 7 |  |  |  |
| typecheck | PASSED | 36 |  |  |  |
| build | PASSED | 13 |  |  |  |
| secrets-build | PASSED | 1 |  |  |  |
| secrets-commits | PASSED | 2 |  |  |  |
| whitelabel | PASSED | 1 |  |  |  |
| boundary | PASSED | 8 |  |  |  |
| dependency | PASSED | 14 |  |  |  |
| controls | PASSED | 77 |  |  |  |
| unit | PASSED | 398 | 6384 | 0 | 0 |
| db1 | PASSED | 742 | 260 | 0 | 0 |
| db2 | PASSED | 607 | 398 | 0 | 0 |
| db3 | PASSED | 663 | 247 | 0 | 0 |
| functions | PASSED | 135 | 223 | 0 | 0 |
| relcand | PASSED | 28 |  |  |  |
| rpc-coverage | PASSED | 0 |  |  |  |
| backup | PASSED | 33 |  |  |  |
| recovery | PASSED | 27 |  |  |  |
| workforce | PASSED | 17 | 1 | 0 | 0 |
| e2e-devonly | PASSED | 45 | 10 | 0 | 0 |
| e2e-default | PASSED | 2433 | 205 | 0 | 1 |
| e2e-provider | PASSED | 742 | 90 | 0 | 0 |
| e2e-superadmin | PASSED | 89 | 30 | 0 | 0 |
| e2e-audit | PASSED | 354 | 21 | 0 | 0 |
| form-mapping-15-1 | PASSED | 1198 |  |  |  |
| form-mapping-15-2 | PASSED | 1197 |  |  |  |
| form-mapping-15-3 | PASSED | 1197 |  |  |  |
| authorization | PASSED | 1026 |  |  |  |
| races | PASSED | 0 |  |  |  |

| Kind of evidence | State |
| --- | --- |
| Local, with a real database and a real browser | Passed, see above |
| With a stand-in for the outside service | Identity, storage, email, OCR, scanner, payments, calendar, AI |
| GitHub checks | Run on the published commit; see the pull request. They are not hosted acceptance |
| Hosted | **None** |
| A person with a screen reader, a real client or accountant | **Not done** |

History of this round: the check of 56.0 failed in 4 parts at the change of the year, because of D185 and D186. After the repair all 37 parts passed. The first check of 57.0, on `8c8b94b6`, failed in 4 parts: D190 was a defect of the product, D191 (two parts) and D192 were defects of tests. All were repaired, A18 and A19 were added, and every part ran again on the commit of this report.

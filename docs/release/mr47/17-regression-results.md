# 17. Complete check

**37 of 37 checks passed, 0 failed. Tests: 6,291 passed, 0 failed, 1 skipped.** One commit: `b633a7a2`.

| Check | Result | Tests passed | Failed | Skipped | Seconds | Earlier attempts |
| --- | --- | --- | --- | --- | --- | --- |
| load | PASSED | - | - | - | 82 | None |
| security | PASSED | - | - | - | 20 | None |
| trace | PASSED | - | - | - | 1 | None |
| branding | PASSED | - | - | - | 2 | None |
| manifest | PASSED | - | - | - | 1 | None |
| format | PASSED | - | - | - | 0 | None |
| secrets | PASSED | - | - | - | 4 | None |
| audit | PASSED | - | - | - | 2 | None |
| guard | PASSED | - | - | - | 1 | None |
| typecheck | PASSED | - | - | - | 34 | None |
| build | PASSED | - | - | - | 12 | None |
| secrets-build | PASSED | - | - | - | 0 | None |
| secrets-commits | PASSED | - | - | - | 1 | None |
| whitelabel | PASSED | - | - | - | 1 | None |
| boundary | PASSED | - | - | - | 6 | None |
| dependency | PASSED | - | - | - | 13 | None |
| controls | PASSED | - | - | - | 65 | None |
| unit | PASSED | 5159 | 0 | 0 | 349 | None |
| db1 | PASSED | 203 | 0 | 0 | 634 | None |
| db2 | PASSED | 194 | 0 | 0 | 495 | None |
| db3 | PASSED | 189 | 0 | 0 | 567 | None |
| functions | PASSED | 223 | 0 | 0 | 124 | None |
| relcand | PASSED | - | - | - | 31 | None |
| rpc-coverage | PASSED | - | - | - | 0 | None |
| backup | PASSED | - | - | - | 28 | None |
| recovery | PASSED | - | - | - | 23 | None |
| workforce | PASSED | 1 | 0 | 0 | 13 | None |
| e2e-devonly | PASSED | 10 | 0 | 0 | 41 | None |
| e2e-default | PASSED | 193 | 0 | 1 | 2229 | None |
| e2e-provider | PASSED | 68 | 0 | 0 | 674 | None |
| e2e-superadmin | PASSED | 30 | 0 | 0 | 62 | None |
| e2e-audit | PASSED | 21 | 0 | 0 | 353 | None |
| form-mapping-15-1 | PASSED | - | - | - | 1189 | None |
| form-mapping-15-2 | PASSED | - | - | - | 1187 | None |
| form-mapping-15-3 | PASSED | - | - | - | 1189 | None |
| authorization | PASSED | - | - | - | 907 | None |
| races | PASSED | - | - | - | 1 | None |

The skipped test needs an outside address and is meant to be skipped here.

## Also

| Check | Result |
| --- | --- |
| All unit tests with the clock at 4 January 2027 | 5,158 tests: 5,156 passed. 2 failed because our way of changing the clock disturbed a helper program; both pass without it |
| Audit log screen, opened again and again | 15 of 15 passed. The stall did not come back; its cause is still unknown (R23) |

## Failures on the way

| What | Cause | Repair |
| --- | --- | --- |
| First unit run: 8 tests | The two new migrations were missing in the test databases (4), a wrong field name in a new test (2), old fingerprints of files (2) | Test data completed, name corrected, fingerprints renewed |
| Billing test in file 25 | An earlier test had left another page open | The test opens "Billing" itself |
| Partial browser run: 9 tests in files 07 and 16 | They need the document and the payment that file 02 creates, and file 02 was not started | None needed. They pass in the complete check |
| Guide on the combined branch | With 127 there is one migration more than the guide said | Number corrected there; must be repeated when 127 is merged |

No test was removed, skipped or made easier.

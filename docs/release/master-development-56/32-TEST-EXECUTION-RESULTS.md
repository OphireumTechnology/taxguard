# 32. Results of the tests

Commit `4f1d60602b15f1ba1005a68526c6ea74f392a384`. **7,744 passed, 0 failed, 1 skipped.** 37 of 37 parts passed.

| Part | Result | Seconds | Tests passed | Skipped |
| --- | --- | --- | --- | --- |
| load | Passed | 85 | - | - |
| security | Passed | 21 | - | - |
| trace | Passed | 1 | - | - |
| branding | Passed | 1 | - | - |
| manifest | Passed | 0 | - | - |
| format | Passed | 1 | - | - |
| secrets | Passed | 3 | - | - |
| audit | Passed | 2 | - | - |
| guard | Passed | 6 | - | - |
| typecheck | Passed | 37 | - | - |
| build | Passed | 13 | - | - |
| secrets-build | Passed | 0 | - | - |
| secrets-commits | Passed | 1 | - | - |
| whitelabel | Passed | 1 | - | - |
| boundary | Passed | 7 | - | - |
| dependency | Passed | 14 | - | - |
| controls | Passed | 75 | - | - |
| unit | Passed | 398 | 6270 | 0 |
| db1 | Passed | 748 | 260 | 0 |
| db2 | Passed | 593 | 395 | 0 |
| db3 | Passed | 659 | 240 | 0 |
| functions | Passed | 131 | 223 | 0 |
| relcand | Passed | 29 | - | - |
| rpc-coverage | Passed | 0 | - | - |
| backup | Passed | 31 | - | - |
| recovery | Passed | 26 | - | - |
| workforce | Passed | 15 | 1 | 0 |
| e2e-devonly | Passed | 45 | 10 | 0 |
| e2e-default | Passed | 2403 | 204 | 1 |
| e2e-provider | Passed | 740 | 90 | 0 |
| e2e-superadmin | Passed | 63 | 30 | 0 |
| e2e-audit | Passed | 373 | 21 | 0 |
| form-mapping-15-1 | Passed | 1199 | - | - |
| form-mapping-15-2 | Passed | 1198 | - | - |
| form-mapping-15-3 | Passed | 1197 | - | - |
| authorization | Passed | 1018 | - | - |
| races | Passed | 1 | - | - |

The unedited record: `evidence/verification-manifest.json`. Tests that appear in several parts are counted once for each part, as in MR50.

## Failures on the way

- The first browser run had 4 failures. Two came from my choice of files: they need data of another test file. With it they passed. Two were real: a changed name of a field, and D172.
- A later run had 1 failure of the first kind. With the missing file, 40 of 40 passed.
- The first start of the complete check stopped at once, because its folder was missing. Nothing was measured then.

No test was removed, skipped or weakened. One test now looks for the reason field by its name instead of its grey hint text.

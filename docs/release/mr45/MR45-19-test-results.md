# 19. Test results

**37 of 37 checks passed, 0 failed, 0 unfinished. Tests: 6,181 passed, 0 failed, 1 skipped.** Frozen version: `2e39a01dcb68fc0c1b13864a4d3607da3623e393`. The database suites ran one after the other.

| Check | Result | Tests passed | Failed | Skipped | Seconds | Earlier attempts |
| --- | --- | --- | --- | --- | --- | --- |
| load | PASSED | - | - | - | 85 | None |
| security | PASSED | - | - | - | 23 | None |
| trace | PASSED | - | - | - | 1 | None |
| branding | PASSED | - | - | - | 2 | None |
| manifest | PASSED | - | - | - | 1 | None |
| format | PASSED | - | - | - | 0 | None |
| secrets | PASSED | - | - | - | 4 | None |
| audit | PASSED | - | - | - | 2 | None |
| guard | PASSED | - | - | - | 1 | None |
| typecheck | PASSED | - | - | - | 40 | None |
| build | PASSED | - | - | - | 14 | None |
| secrets-build | PASSED | - | - | - | 1 | None |
| secrets-commits | PASSED | - | - | - | 1 | None |
| whitelabel | PASSED | - | - | - | 1 | None |
| boundary | PASSED | - | - | - | 7 | None |
| dependency | PASSED | - | - | - | 15 | None |
| controls | PASSED | - | - | - | 89 | None |
| unit | PASSED | 5092 | 0 | 0 | 382 | None |
| db1 | PASSED | 188 | 0 | 0 | 654 | None |
| db2 | PASSED | 186 | 0 | 0 | 493 | None |
| db3 | PASSED | 176 | 0 | 0 | 573 | None |
| functions | PASSED | 223 | 0 | 0 | 146 | INCOMPLETE |
| relcand | PASSED | - | - | - | 30 | None |
| rpc-coverage | PASSED | - | - | - | 1 | None |
| backup | PASSED | - | - | - | 34 | None |
| recovery | PASSED | - | - | - | 27 | None |
| workforce | PASSED | 1 | 0 | 0 | 17 | None |
| e2e-devonly | PASSED | 10 | 0 | 0 | 47 | None |
| e2e-default | PASSED | 186 | 0 | 1 | 2226 | None |
| e2e-provider | PASSED | 68 | 0 | 0 | 705 | None |
| e2e-superadmin | PASSED | 30 | 0 | 0 | 83 | None |
| e2e-audit | PASSED | 21 | 0 | 0 | 377 | None |
| form-mapping-15-1 | PASSED | - | - | - | 1176 | None |
| form-mapping-15-2 | PASSED | - | - | - | 1176 | None |
| form-mapping-15-3 | PASSED | - | - | - | 1205 | None |
| authorization | PASSED | - | - | - | 829 | None |
| races | PASSED | - | - | - | 1 | None |

| More | Result |
| --- | --- |
| With 126 and 127 (`3b906fd6`), tested with the MR46 code | 11 of 11 checks passed, 0 failed, 0 unfinished. Tests: 6,251 passed, 0 failed, 1 skipped |
| Form mapping, new database each time | 15 of 15 |
| Audit log screen again and again | 15 of 15 |
| Tax arithmetic | 20,000 cases, 0 differences |

The skipped test needs its own browser start; it runs as a separate check in the same list.

The check was interrupted once: the computer was switched off at 01:37 on 26 December. No test had failed. The 15 missing checks were run afterwards; the finished ones were kept.

## Runs during development

| Run | Result | Why |
| --- | --- | --- |
| First unit run | 2 failed | Checksums of changed files not written yet |
| First browser run of the two new tests | 2 failed | Mistakes in the new tests: development mode asks twice; the telephone field needs a full number |
| The two new tests on the old screens | 2 failed | **As they should** |
| The assistant tests on the old filter | 7 failed | **As they should** |

Command, version, start, end, exit code and numbers of each check: `evidence/verification-manifest.json`.

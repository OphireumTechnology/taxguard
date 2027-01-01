# 26. Checks

## On this computer, `fa8223a7`

**37 of 37 checks passed, 0 failed. Tests: 6,703 passed, 0 failed, 1 skipped.**

| Check | Result | Tests passed | Failed | Skipped | Seconds | Earlier attempts |
| --- | --- | --- | --- | --- | --- | --- |
| load | PASSED | - | - | - | 88 | None |
| security | PASSED | - | - | - | 27 | None |
| trace | PASSED | - | - | - | 1 | None |
| branding | PASSED | - | - | - | 2 | None |
| manifest | PASSED | - | - | - | 1 | None |
| format | PASSED | - | - | - | 0 | None |
| secrets | PASSED | - | - | - | 3 | None |
| audit | PASSED | - | - | - | 2 | None |
| guard | PASSED | - | - | - | 1 | None |
| typecheck | PASSED | - | - | - | 43 | None |
| build | PASSED | - | - | - | 16 | None |
| secrets-build | PASSED | - | - | - | 1 | None |
| secrets-commits | PASSED | - | - | - | 1 | None |
| whitelabel | PASSED | - | - | - | 1 | None |
| boundary | PASSED | - | - | - | 8 | None |
| dependency | PASSED | - | - | - | 14 | None |
| controls | PASSED | - | - | - | 73 | None |
| unit | PASSED | 5501 | 0 | 0 | 381 | None |
| db1 | PASSED | 228 | 0 | 0 | 687 | None |
| db2 | PASSED | 200 | 0 | 0 | 515 | None |
| db3 | PASSED | 219 | 0 | 0 | 610 | None |
| functions | PASSED | 223 | 0 | 0 | 136 | None |
| relcand | PASSED | - | - | - | 28 | None |
| rpc-coverage | PASSED | - | - | - | 0 | None |
| backup | PASSED | - | - | - | 34 | None |
| recovery | PASSED | - | - | - | 27 | None |
| workforce | PASSED | 1 | 0 | 0 | 15 | None |
| e2e-devonly | PASSED | 10 | 0 | 0 | 44 | None |
| e2e-default | PASSED | 196 | 0 | 1 | 2254 | None |
| e2e-provider | PASSED | 74 | 0 | 0 | 699 | None |
| e2e-superadmin | PASSED | 30 | 0 | 0 | 83 | None |
| e2e-audit | PASSED | 21 | 0 | 0 | 373 | None |
| form-mapping-15-1 | PASSED | - | - | - | 1208 | None |
| form-mapping-15-2 | PASSED | - | - | - | 1205 | None |
| form-mapping-15-3 | PASSED | - | - | - | 1206 | None |
| authorization | PASSED | - | - | - | 1093 | None |
| races | PASSED | - | - | - | 1 | None |

## Commands of the task that run in addition

| Command | Result | Seconds |
| --- | --- | --- |
| `agent-matrix-run` | Passed | 2 |
| `ai-readiness` | Passed | 1 |
| `complete` | Passed | 428 |
| `diagnostics-run` | Passed | 1 |
| `identity` | Passed | 6 |
| `lock-status` | Passed | 2 |
| `mutation` | Passed | 249 |
| `phase10-negative` | Passed | 52 |
| `rollbacks-check` | Passed | 48 |

`release:readiness` asks a running, hosted system. There is none, so it was **not run**. `test:db`, `test:db:functions`, `test:db:authorization`, `test:db:races`, `test:e2e`, `build` and others are part of the table above.

## At GitHub

Read for `fa8223a7`, the tested code. Later commits that change only documents show their checks on the pull request.

| Pull request | Commit | Checks |
| --- | --- | --- |
| 125 | `c06bd13e` | 9 passed, 1 skipped |
| 126 | `1aaff269` | 8 passed, 1 failed, 1 skipped |
| 127 | `915bb7e7` | 9 passed, 1 skipped |
| 131 | `401e9cd4` | 9 passed, 1 skipped |
| 133 | `fa8223a7` | 9 passed, 1 skipped |

| Check on MR49 | Result |
| --- | --- |
| Build and test (synthetic data only) | Passed |
| Browser acceptance (default, synthetic users) | Passed |
| Browser acceptance (provider, synthetic users) | Passed |
| Browser acceptance (audit, synthetic users) | Passed |
| Browser acceptance (superadmin, synthetic users) | Passed |
| AI workforce browser tests (synthetic data only) | Passed |
| Production RPC and database coverage | Passed |
| Migration integrity | Passed |
| Security boundaries | Passed |
| Supabase Preview | Skipped |

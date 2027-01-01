# 27. Checks

## On this computer, `6020d7dd`

**37 of 37 checks passed, 0 failed. Tests: 7,403 passed, 0 failed, 1 skipped.**

| Check | Result | Tests passed | Failed | Skipped | Seconds | Earlier attempts |
| --- | --- | --- | --- | --- | --- | --- |
| load | PASSED | - | - | - | 81 | None |
| security | PASSED | - | - | - | 22 | None |
| trace | PASSED | - | - | - | 1 | None |
| branding | PASSED | - | - | - | 2 | None |
| manifest | PASSED | - | - | - | 1 | None |
| format | PASSED | - | - | - | 0 | None |
| secrets | PASSED | - | - | - | 3 | None |
| audit | PASSED | - | - | - | 2 | None |
| guard | PASSED | - | - | - | 6 | None |
| typecheck | PASSED | - | - | - | 35 | None |
| build | PASSED | - | - | - | 12 | None |
| secrets-build | PASSED | - | - | - | 0 | None |
| secrets-commits | PASSED | - | - | - | 1 | None |
| whitelabel | PASSED | - | - | - | 1 | None |
| boundary | PASSED | - | - | - | 7 | None |
| dependency | PASSED | - | - | - | 15 | None |
| controls | PASSED | - | - | - | 71 | None |
| unit | PASSED | 5958 | 0 | 0 | 374 | None |
| db1 | PASSED | 252 | 0 | 0 | 682 | None |
| db2 | PASSED | 389 | 0 | 0 | 527 | None |
| db3 | PASSED | 234 | 0 | 0 | 610 | None |
| functions | PASSED | 223 | 0 | 0 | 124 | None |
| relcand | PASSED | - | - | - | 26 | None |
| rpc-coverage | PASSED | - | - | - | 0 | None |
| backup | PASSED | - | - | - | 29 | None |
| recovery | PASSED | - | - | - | 24 | None |
| workforce | PASSED | 1 | 0 | 0 | 15 | None |
| e2e-devonly | PASSED | 10 | 0 | 0 | 47 | None |
| e2e-default | PASSED | 198 | 0 | 1 | 2293 | None |
| e2e-provider | PASSED | 87 | 0 | 0 | 757 | None |
| e2e-superadmin | PASSED | 30 | 0 | 0 | 87 | None |
| e2e-audit | PASSED | 21 | 0 | 0 | 352 | None |
| form-mapping-15-1 | PASSED | - | - | - | 1200 | None |
| form-mapping-15-2 | PASSED | - | - | - | 1199 | None |
| form-mapping-15-3 | PASSED | - | - | - | 1199 | None |
| authorization | PASSED | - | - | - | 945 | None |
| races | PASSED | - | - | - | 1 | None |

## Commands of the task that run in addition

| Command | Result | Seconds |
| --- | --- | --- |
| `agent-deep-run` | Passed | 15 |
| `agent-matrix-run` | Passed | 3 |
| `ai-readiness` | Passed | 1 |
| `complete` | Passed | 371 |
| `diagnostics-run` | Passed | 1 |
| `identity` | Passed | 6 |
| `lock-status` | Passed | 1 |
| `mutation` | Passed | 215 |
| `phase10-negative` | Passed | 40 |
| `rollbacks-check` | Passed | 33 |

`release:readiness` asks a running, hosted system. There is none, so it was **not run**. `test:db`, `test:db:functions`, `test:db:authorization`, `test:db:races`, `test:e2e`, `build` and others are part of the table above.

## At GitHub

Read for `6020d7dd`, the tested code. Later commits that change only documents show their checks on the pull request.

| Pull request | Commit | Checks |
| --- | --- | --- |
| 125 | `c06bd13e` | 9 passed, 1 skipped |
| 126 | `1aaff269` | 8 passed, 1 failed, 1 skipped |
| 127 | `915bb7e7` | 9 passed, 1 skipped |
| 130 | `97e18b2b` | 1 skipped |
| 132 | `6b869a64` | 9 passed, 1 skipped |
| 131 | `401e9cd4` | 9 passed, 1 skipped |
| 133 | `f596d136` | 9 passed, 1 skipped |
| 134 | `6020d7dd` | 9 passed, 1 skipped |

| Check on MR50 | Result |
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

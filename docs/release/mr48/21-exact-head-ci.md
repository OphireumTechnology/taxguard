# 21. Checks

## On this computer, `a34d6669`

**37 of 37 checks passed, 0 failed. Tests: 6,531 passed, 0 failed, 1 skipped.**

| Check | Result | Tests passed | Failed | Skipped | Seconds | Earlier attempts |
| --- | --- | --- | --- | --- | --- | --- |
| load | PASSED | - | - | - | 88 | None |
| security | PASSED | - | - | - | 28 | None |
| trace | PASSED | - | - | - | 1 | None |
| branding | PASSED | - | - | - | 1 | None |
| manifest | PASSED | - | - | - | 1 | None |
| format | PASSED | - | - | - | 0 | None |
| secrets | PASSED | - | - | - | 3 | None |
| audit | PASSED | - | - | - | 2 | None |
| guard | PASSED | - | - | - | 1 | None |
| typecheck | PASSED | - | - | - | 53 | None |
| build | PASSED | - | - | - | 15 | None |
| secrets-build | PASSED | - | - | - | 1 | None |
| secrets-commits | PASSED | - | - | - | 1 | None |
| whitelabel | PASSED | - | - | - | 1 | None |
| boundary | PASSED | - | - | - | 9 | None |
| dependency | PASSED | - | - | - | 17 | None |
| controls | PASSED | - | - | - | 111 | None |
| unit | PASSED | 5365 | 0 | 0 | 420 | None |
| db1 | PASSED | 223 | 0 | 0 | 781 | None |
| db2 | PASSED | 199 | 0 | 0 | 605 | None |
| db3 | PASSED | 195 | 0 | 0 | 703 | None |
| functions | PASSED | 223 | 0 | 0 | 147 | None |
| relcand | PASSED | - | - | - | 31 | None |
| rpc-coverage | PASSED | - | - | - | 1 | None |
| backup | PASSED | - | - | - | 38 | None |
| recovery | PASSED | - | - | - | 31 | None |
| workforce | PASSED | 1 | 0 | 0 | 17 | None |
| e2e-devonly | PASSED | 10 | 0 | 0 | 50 | None |
| e2e-default | PASSED | 196 | 0 | 1 | 2264 | None |
| e2e-provider | PASSED | 68 | 0 | 0 | 705 | None |
| e2e-superadmin | PASSED | 30 | 0 | 0 | 86 | None |
| e2e-audit | PASSED | 21 | 0 | 0 | 371 | None |
| form-mapping-15-1 | PASSED | - | - | - | 1204 | None |
| form-mapping-15-2 | PASSED | - | - | - | 1204 | None |
| form-mapping-15-3 | PASSED | - | - | - | 1233 | None |
| authorization | PASSED | - | - | - | 1010 | None |
| races | PASSED | - | - | - | 1 | None |

## Commands of the task that run in addition

| Command | Result | Seconds |
| --- | --- | --- |
| `ai-readiness` | Passed | 1 |
| `complete` | Passed | 389 |
| `identity` | Passed | 6 |
| `lock-status` | Passed | 1 |
| `mutation` | Passed | 235 |
| `phase10-negative` | Passed | 42 |
| `rollbacks-check` | Passed | 40 |

`release:readiness` asks a running, hosted system. There is none, so it was **not run**. `test:db`, `test:db:functions`, `test:db:authorization`, `test:db:races`, `test:e2e`, `build` and others are part of the table above.

## At GitHub

Read for `a34d6669`, the tested code. Later commits that change only documents show their checks on the pull request.

| Pull request | Commit | Checks |
| --- | --- | --- |
| 125 | `c06bd13e` | 9 passed, 1 skipped |
| 126 | `1aaff269` | 8 passed, 1 failed, 1 skipped |
| 127 | `915bb7e7` | 9 passed, 1 skipped |
| 131 | `a34d6669` | 9 passed, 1 skipped |

| Check on MR48 | Result |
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

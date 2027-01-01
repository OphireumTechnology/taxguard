# 2. MR45, final result

| Question | Answer |
| --- | --- |
| Commit | `2e39a01d` |
| Result | 37 of 37 checks passed, 0 failed. Tests: 6,181 passed, 0 failed, 1 skipped |
| Skipped test | It needs its own browser start and passes in the check `e2e-devonly` |
| Opening the audit log screen again and again | 15 of 15 passed |
| Interrupted | Yes. The computer was switched off from the Start menu at 01:37 on 26 December. No test had failed. The 15 missing checks were started again; the finished ones were kept |
| D111 to D115 | Repaired. Their tests pass on the repaired code |
| Do these tests fail on the old code? | Yes for D111, D112, D114 and D115; D113 is checked by reading the new answers |
| 24 reports | `docs/release/mr45` |

MR45 with pull requests 126 and 127 was not run on its own. The combination was tested once, with the newer MR46 code (report 19).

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

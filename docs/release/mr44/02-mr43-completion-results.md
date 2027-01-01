# 2. MR43 completion results

MR43 was checked on commit `25e2d99b`: 36 of 37 checks passed, 1 failed, 0 unfinished. Tests: 6,081 passed, 0 failed, 1 skipped.

| Check | Result | Tests passed | Failed | Skipped | Seconds | Earlier attempts |
| --- | --- | --- | --- | --- | --- | --- |
| load | PASSED | - | - | - | 81 | None |
| security | PASSED | - | - | - | 24 | None |
| trace | PASSED | - | - | - | 1 | None |
| branding | PASSED | - | - | - | 1 | None |
| manifest | PASSED | - | - | - | 1 | None |
| format | PASSED | - | - | - | 0 | None |
| secrets | PASSED | - | - | - | 2 | None |
| audit | PASSED | - | - | - | 2 | None |
| guard | PASSED | - | - | - | 0 | None |
| typecheck | PASSED | - | - | - | 38 | None |
| build | PASSED | - | - | - | 13 | None |
| secrets-build | PASSED | - | - | - | 1 | None |
| secrets-commits | PASSED | - | - | - | 1 | None |
| whitelabel | PASSED | - | - | - | 1 | None |
| boundary | PASSED | - | - | - | 6 | None |
| dependency | PASSED | - | - | - | 13 | None |
| controls | PASSED | - | - | - | 71 | None |
| unit | PASSED | 5046 | 0 | 0 | 361 | None |
| db1 | PASSED | 186 | 0 | 0 | 490 | None |
| db2 | PASSED | 149 | 0 | 0 | 464 | None |
| db3 | PASSED | 172 | 0 | 0 | 374 | FAILED |
| functions | PASSED | 223 | 0 | 0 | 136 | None |
| relcand | PASSED | - | - | - | 31 | None |
| rpc-coverage | PASSED | - | - | - | 1 | FAILED |
| backup | PASSED | - | - | - | 33 | None |
| recovery | PASSED | - | - | - | 26 | None |
| workforce | PASSED | 1 | 0 | 0 | 14 | None |
| e2e-devonly | PASSED | 10 | 0 | 0 | 47 | None |
| e2e-default | PASSED | 175 | 0 | 1 | 2161 | None |
| e2e-provider | PASSED | 68 | 0 | 0 | 684 | None |
| e2e-superadmin | PASSED | 30 | 0 | 0 | 93 | None |
| e2e-audit | PASSED | 21 | 0 | 0 | 386 | None |
| form-mapping-15-1 | PASSED | - | - | - | 1203 | None |
| form-mapping-15-2 | PASSED | - | - | - | 1202 | None |
| form-mapping-15-3 | PASSED | - | - | - | 1201 | None |
| authorization | **FAILED** | - | - | - | 701 | None |
| races | PASSED | - | - | - | 1 | PASSED |

| Other check | Result |
| --- | --- |
| Form mapping test with a new database each time | 15 of 15 passed |
| Audit log screen | 15 of 15 passed |
| Together with 126 and 127 (`56f015ce`) | 11 of 11 checks passed, 0 failed, 0 unfinished. Tests: 6,085 passed, 0 failed, 1 skipped |

## Failures during the run

Three checks failed. 2 of them passed when repeated; their first results stay on record.

| Check | Why it failed | What we did |
| --- | --- | --- |
| Database tests, part 3 | One test file could not start its database. 151 tests passed, 21 did not run. The start message was thrown away, so the cause is **not proven**. Most likely another database test, started by us at the same moment, was in the way | Ran this part again alone. The tests now show the start message (D107) |
| Coverage of the functions | It needs those 21 tests | Repeated with the full evidence |

**The authorization report failed and stays failed for MR43.** A new MR43 test called `taxguard_create_session`, so the report judged this function for the first time and had no rule for it. It is not a security hole: the person named is the one who signs in, the id comes from the verified sign-in, and people of another practice, disabled and unknown people were refused. MR44 adds a narrow rule and a test (D110).

## MR42

The result of MR42 on `809b6a52` stays **34 of 35 passed, 1 failed**. The failed check was the report about simultaneous use. MR43 and MR44 repaired its cause, on later commits. That does not change the result of MR42.

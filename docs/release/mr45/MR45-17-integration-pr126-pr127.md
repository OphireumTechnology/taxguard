# 17. Pull requests 126 and 127

**11 of 11 checks passed, 0 failed, 0 unfinished. Tests: 6,251 passed, 0 failed, 1 skipped.** This combination was tested once, with the newer MR46 code, not separately for MR45. Local branch (`3b906fd6`): 125 with MR46, 126 at `1aaff269`, 127 at `915bb7e7`. Never pushed. None was merged.

| Check | Result | Tests passed | Failed | Skipped | Seconds | Earlier attempts |
| --- | --- | --- | --- | --- | --- | --- |
| typecheck | PASSED | - | - | - | 34 | None |
| build | PASSED | - | - | - | 12 | None |
| unit | PASSED | 5163 | 0 | 0 | 337 | None |
| db1 | PASSED | 188 | 0 | 0 | 596 | None |
| db2 | PASSED | 184 | 0 | 0 | 461 | None |
| db3 | PASSED | 183 | 0 | 0 | 541 | None |
| functions | PASSED | 223 | 0 | 0 | 121 | None |
| e2e-default | PASSED | 191 | 0 | 1 | 2233 | None |
| e2e-provider | PASSED | 68 | 0 | 0 | 677 | None |
| e2e-superadmin | PASSED | 30 | 0 | 0 | 66 | None |
| e2e-audit | PASSED | 21 | 0 | 0 | 348 | None |

| Topic | Result |
| --- | --- |
| Conflicts with MR45 | Two: neighbouring import lines in `productionApp.ts` (both kept) and the generated checksum file (written again) |
| Failed check of 126 | It is D41, repaired in 125. It passes once 126 contains 125 |
| Company returns in 125 and 127 | The shared way to save of 125, with the protection of approved returns of 127 |
| Way back of 127 | Needs `docs/release/mr40/patches/pr127-rollback-guard.patch` |

## Order after approval

1. 125, after a review by another person.
2. 126, after bringing main into it.
3. 127, with the patch, after bringing main into it.
4. All checks after each step.

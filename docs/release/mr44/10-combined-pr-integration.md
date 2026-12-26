# 10. Combined pull request integration report

**125, 126 and 127 work together: 11 of 11 checks passed, 0 failed, 0 unfinished. Tests: 6,121 passed, 0 failed, 1 skipped.** Tested in a local branch (`6efbd7d1`) that was never pushed. None was merged.

| Check | Result | Tests passed | Failed | Skipped | Seconds | Earlier attempts |
| --- | --- | --- | --- | --- | --- | --- |
| typecheck | PASSED | - | - | - | 34 | None |
| build | PASSED | - | - | - | 12 | None |
| unit | PASSED | 5071 | 0 | 0 | 337 | None |
| db1 | PASSED | 184 | 0 | 0 | 454 | None |
| db2 | PASSED | 164 | 0 | 0 | 443 | None |
| db3 | PASSED | 176 | 0 | 0 | 526 | None |
| functions | PASSED | 223 | 0 | 0 | 123 | None |
| e2e-default | PASSED | 184 | 0 | 1 | 2183 | None |
| e2e-provider | PASSED | 68 | 0 | 0 | 692 | None |
| e2e-superadmin | PASSED | 30 | 0 | 0 | 62 | None |
| e2e-audit | PASSED | 21 | 0 | 0 | 351 | None |

| Topic | Result |
| --- | --- |
| Company returns in 125 and 127 | Both changed the same file. The shared way to save of 125 was kept. It contains the protection of approved returns of 127, the rights, the record and the tests |
| Failed check of 126 | It is D41, repaired in 125. It passes once 126 contains 125 |
| Rollback of 127 | Needs `docs/release/mr40/patches/pr127-rollback-guard.patch` |
| Generated checksum files | Write them again after each merge |

## Order after approval

1. 125, after a review by another person.
2. 126, after bringing main into it.
3. 127, with the patch, after bringing main into it.
4. All checks after each step.

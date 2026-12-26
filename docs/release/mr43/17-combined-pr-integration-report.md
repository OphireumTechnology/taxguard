# 17. Combined pull request integration report (MR43)

**The three pull requests work together. None was merged.** Order: 125, then 126, then 127.

| Pull request | Head | Hosted checks |
| --- | --- | --- |
| 125 | `25e2d99b` | 9 success, 1 skipped |
| 126 | `1aaff269` | 8 success, 1 failure, 1 skipped |
| 127 | `915bb7e7` | 9 success, 1 skipped |

A local branch, never pushed, joins the tested code, 126, 127 and the corrected rollback.

| Check on `56f015ce` | Result |
| --- | --- |
| Type check and build | Passed |
| Unit and HTTP | 5,060 passed |
| Database | 508 passed, with the corrected rollback guard of 127 |
| Unit suites again on PostgreSQL | 223 passed |
| Browser, default | 175 passed |
| Browser, provider | 68 passed |
| Browser, superadmin | 30 passed |
| Browser, audit | 21 passed |

| Topic | Result |
| --- | --- |
| **Failed check of 126** | Six people add the same tax year at once, and one gets a raw database message. This is D41, repaired in 125. The check passes once 126 contains 125 |
| **Rollback of 127** | Safe, but it does not pass our safety test. `docs/release/mr40/patches/pr127-rollback-guard.patch` corrects it. We did not push to that branch |
| **Conflicts** | Generated checksum files, and the start check of the server, which keeps the tests of both sides. The company return calculation: the shared save of 125 already contains the protection of an approved return |
| **Migrations** | In order, together with the new proposal of MR43 |

## How to merge

1. Merge 125 after review.
2. Bring main into 126. Write the checksum files again; do not join them by hand.
3. Apply the patch to 127, then bring main into it.
4. Run every check after each step.

Pull requests 124 and 128 repair single stages of D88. Their purpose is covered by 125; the owner may close them.

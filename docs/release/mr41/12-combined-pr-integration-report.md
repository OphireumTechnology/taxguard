# 12. Combined pull request integration (MR41)

**The three pull requests work together. None was merged.** Order: 125, then 126, then 127.

| Pull request | Head | Merges cleanly into main | Hosted checks |
| --- | --- | --- | --- |
| 125 | This branch | Yes | Report 13 |
| 126 | `1aaff269` | **No, conflicts** | 8 passed, **1 failed**, 1 skipped |
| 127 | `915bb7e7` | Yes | 9 passed, 1 skipped |

**The failed check of 126** is "Production RPC and database coverage". Six people add the same tax year at once, and one of them gets a raw database message instead of "already exists". This is defect D41, repaired in 125. The check passes once 126 contains 125.

## Tested together

A local branch, never pushed, joins the code, 126, 127 and the corrected rollback. The result below is from the later MR43 code; the MR41 code alone was not checked in this combination.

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

Two hand-made decisions were needed when joining: the start check of the server keeps the tests of both sides, and the generated checksum files are written again.

## Rollback of 127

Its own rollback script is safe but does not pass our safety test. `docs/release/mr40/patches/pr127-rollback-guard.patch` corrects the script and one test. We did not push to that branch.

## How to merge

1. Merge 125 after review.
2. Bring main into 126. Write the checksum files again; do not join them by hand.
3. Apply the patch to 127, then bring main into it.
4. Run every check after each step.

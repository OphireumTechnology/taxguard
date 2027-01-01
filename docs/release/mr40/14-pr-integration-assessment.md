# 14. Pull requests 125, 126 and 127 (MR40)

**Suggested order: 125, then 126, then 127. Nothing was merged.**

| Pull request | Head | State | Content |
| --- | --- | --- | --- |
| 125 | This branch | Draft, no conflict with main | All work up to MR40 |
| 126 | `1aaff269` | Conflict with this branch, in generated files and shared code | Release hardening; refuses a production server with development settings (R14) |
| 127 | `915bb7e7` | Builds on 126 | Evidence for signatures and filing. Its migration stays unapproved |

Both are unchanged since MR39.

## Tested together

A local branch, never pushed, joins all three at the MR40 code.

| Check on `c0cbd400` | Result |
| --- | --- |
| Type check and build | Passed |
| Unit and HTTP | 4,760 passed |
| Database | 501 passed, with the corrected rollback guard of 127 |
| Unit suites again on PostgreSQL | 159 passed |
| Browser, provider | 68 passed |
| Browser, superadmin | 30 passed |
| Browser, audit | 19 passed |
| Browser, default | 167 passed |

## How to merge

1. Merge 125 after the owner's review.
2. Update 126 from main. Regenerate `docs/taxguard-master-traceability.json` and the migration checksums instead of joining them by hand.
3. Apply `patches/pr127-rollback-guard.patch` to 127, then update it.
4. Run all checks again after each step.

## Protection of main

The check "Build and test" is required, force pushes are off, and administrators are included. **No approving review is required.** We recommend at least one.

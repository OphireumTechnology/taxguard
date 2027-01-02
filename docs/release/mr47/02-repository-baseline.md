# 2. Starting point

| Question | Checked result |
| --- | --- |
| Head of pull request 125 at the start | `34a3394b`, the same locally and at GitHub |
| State | Draft, no conflicts, no automatic merge |
| Compared with `main` (`2a63192b`) | 460 commits ahead, none behind |
| Tested product code of MR46 | `98a91b10` |
| Changes between the two | Reports and one test |
| Checks at GitHub for `34a3394b` | 9 of 9 passed, in both runs; "Supabase Preview" skipped |
| Report 21 of MR46 | True |

## The repair of the clock in `34a3394b`

`securityEvents.test.ts` failed once, because the minute changed between two requests. The repair gives all 26 requests one fixed time. We compared the test line by line: every expected number is unchanged, and no product code was touched.

## Work in MR47

Work was done on a local branch and pushed only to `claude/mr33-integration`. `main` was not changed and nothing was merged or deployed. 60 files changed between `34a3394b` and `b633a7a2`: `evidence/changed-files.txt`.

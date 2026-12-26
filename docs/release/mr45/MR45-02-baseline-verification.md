# 2. Baseline, checked again

| Statement of MR44 | What we found |
| --- | --- |
| Implementation `b003d1f1`, documents `a9ae06dd` | Correct; the documents commit changes only `docs/` |
| MR43: `25e2d99b` and `ab91c332` | Correct |
| 37 of 37 checks, 6,117 tests passed, 1 skipped | Correct, from the raw results |
| 25 gaps: 1 P0, 6 P1, 10 P2, 8 P3 | Correct |
| 18 reports | Present; 24 files with tables and evidence |
| Hosted checks of `a9ae06dd` | All 9 passed, in both runs. Supabase Preview is skipped: not set up |

## GitHub

| Item | State |
| --- | --- |
| Pull request 125 | Open, **draft**, no conflict with main, no review |
| Against main when we started | 0 behind, 456 ahead |
| Protection of main | Only one check is required: "Build and test". 0 reviews required (R18). Administrators are bound; no forced push |
| Secret alerts | **2 open** (R1) |
| Dependabot, code scanning | Off (R10) |

| Pull request | Commit | Hosted checks |
| --- | --- | --- |
| 125 | `98a91b10` | 9 passed, 1 skipped |
| 126 | `1aaff269` | 8 passed, 1 failed, 1 skipped |
| 127 | `915bb7e7` | 9 passed, 1 skipped |

## Hosted checks of 125

Read for `98a91b10`, which already contains the next round, MR46. The checks of later commits that change only documents are on the pull request.

| Check | Result |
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

Failed, skipped and repeated checks of earlier rounds stay in their reports. MR42 stays at 34 of 35, MR43 at 36 of 37.

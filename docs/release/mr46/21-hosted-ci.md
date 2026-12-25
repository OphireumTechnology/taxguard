# 21. Hosted checks

Read for `98a91b10`, the tested code. Later commits that change only documents show their checks on the pull request.

| Pull request | Commit | Checks |
| --- | --- | --- |
| 125 | `98a91b10` | 9 passed, 1 skipped |
| 126 | `1aaff269` | 8 passed, 1 failed, 1 skipped |
| 127 | `915bb7e7` | 9 passed, 1 skipped |

| Check on 125 | Result |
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

"Supabase Preview" is skipped: it needs a hosted database and a decision of the owner. Dependabot and code scanning are off (R10). `main` asks for one check and no review (R18).

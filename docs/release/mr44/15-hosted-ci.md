# 15. Hosted CI report

Read from GitHub. The commit of 125 is the tested code.

| Pull request | Commit | Checks |
| --- | --- | --- |
| 125 | `b003d1f1` | 9 passed, 1 skipped |
| 126 | `1aaff269` | 8 passed, 1 failed, 1 skipped |
| 127 | `915bb7e7` | 9 passed, 1 skipped |

| Check of 125 | Result |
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

- "Supabase Preview" is skipped, because no preview database exists. Nothing replaces it.
- The failed check of 126 is explained in report 10.
- GitHub uses the same stand-ins as the local checks. A green result is no proof that a deployment works.
- These reports were added in a later commit that changes documents only. GitHub checks that commit too; its result is on the pull request.

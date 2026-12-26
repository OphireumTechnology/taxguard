# 13. Hosted CI verification (MR41)

Read from GitHub on 25 December 2026. GitHub shows some checks of 125 twice, once for the push and once for the pull request; the table shows each name once.

| Pull request | Commit | Result |
| --- | --- | --- |
| 125 | `809b6a52a4f04f36e943ae5be5b84882918739a3` | 9 passed, 1 skipped |
| 126 | `1aaff2693ea46d31808987d06eb528bb292cdd1f` | 8 passed, 1 failed, 1 skipped |
| 127 | `915bb7e7b893718bfa6451afbf229d77696d602e` | 9 passed, 1 skipped |

The commit of 125 is the code of the local run in report 9. The reports themselves were added in a later commit, which GitHub checks again; that result is on the pull request.

| Check | 125 | 126 | 127 |
| --- | --- | --- | --- |
| Build and test (synthetic data only) | Passed | Passed | Passed |
| Browser acceptance (default, synthetic users) | Passed | Passed | Passed |
| Browser acceptance (provider, synthetic users) | Passed | Passed | Passed |
| Browser acceptance (audit, synthetic users) | Passed | Passed | Passed |
| Browser acceptance (superadmin, synthetic users) | Passed | Passed | Passed |
| AI workforce browser tests (synthetic data only) | Passed | Passed | Passed |
| Production RPC and database coverage | Passed | **Failed** | Passed |
| Migration integrity | Passed | Passed | Passed |
| Security boundaries | Passed | Passed | Passed |
| Supabase Preview | Skipped | Skipped | Skipped |

- **Skipped:** "Supabase Preview" is skipped because no preview database is connected. Nothing replaces it: hosted migrations are untested.
- **Failed on 126:** explained in report 12.
- **MR40** was never pushed on its own. Its commits are part of this branch, and no hosted result exists for them.

## Protection of main

"Build and test" is required, force pushes are off, and administrators are included. **No approving review is required** (R18). GitHub shows 2 open secret alerts.

The hosted checks use the same stand-ins as the local ones. They do not prove that a deployment works.

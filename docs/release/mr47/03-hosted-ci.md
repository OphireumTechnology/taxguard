# 3. Checks at GitHub

Read for `b633a7a2`, the tested code. Later commits that change only documents show their checks on the pull request.

| Pull request | Commit | Checks |
| --- | --- | --- |
| 125 | `b633a7a2` | 9 passed, 1 skipped |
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

- "Supabase Preview" is skipped: it needs a hosted database and a decision of the owner.
- On 126, "Production RPC and database coverage" fails. The cause (D41) is repaired in 125, so the check passes after both are combined (report 19).
- Dependabot and code scanning are off (R10). `main` asks for no review (R18).

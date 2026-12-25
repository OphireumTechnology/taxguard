# 21. Hosted checks

Read for `98a91b10`, the tested code. Later commits change only documents and one test, see below. Their checks are on the pull request.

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

## After the complete check

On `5789b967`, which adds only documents, "Build and test" ran twice at GitHub: passed once, **failed once**.

| Question | Answer |
| --- | --- |
| Test | `securityEvents.test.ts`: 26 requests, of which 20 may be recorded each minute |
| Cause | The clock went to the next minute between two requests, so the limit rightly started again. A mistake in the test, not in the product |
| Shown how | With a wait into the next minute the old test always fails in the same two places; the repaired one passes |
| Repair | All 26 requests get one fixed time, as the next test in the file already does. The expected numbers are unchanged |
| Product code | Not changed, so the results for `98a91b10` still apply |

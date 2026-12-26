# 10. GitHub CI and local verification report (MR35)

## Hosted CI (GitHub Actions, PR #125)

Workflow `.github/workflows/taxguard-development-ci.yml`. Read through the PR status tool; CI was not polled.

| Commit | Check | Result |
| --- | --- | --- |
| `018a3250` (MR34 head, the MR35 baseline; remote HEAD verified before work began) | Build and test | pass (2 runs, 7m57s and 8m12s) |
| | Browser acceptance — default | pass (2 runs, 32m41s and 32m37s) |
| | Browser acceptance — provider | pass (2 runs, 11m15s and 11m34s) |
| | Supabase Preview | skipping (external integration, not configured for this repository) |
| MR35 head (pushed after this report) | all of the above | **Pending: runs after the push.** The result is to be read on PR #125 and is not claimed here |

No workflow was disabled, no test was skipped to get a pass, and no assertion was weakened. The only MR35 assertion changes are in the new portal audit, and they made it stricter (report 8).

## Local verification at the final code commit

The machine is Windows 11, Node 22, with Edge for Playwright and synthetic data only. Logs are in `D:\TaxGuard\Temp\claude\s\198457802348\scratchpad\logs\`.

| Check | Command | Commit | Result | Log |
| --- | --- | --- | --- | --- |
| Typecheck | `npm run lint` | `11bdacf1` | pass | `mr35-final-lint.log` |
| Unit suite | `npx vitest run` | `0b433f4f` | **214 files passed, 1 skipped; 4,374 tests passed, 1 skipped.** The skip is `workforceBrowser.test.ts`, which runs only with `TAXGUARD_TEST_CHROMIUM` (pre-existing) | `mr35-final-unit2.log` |
| (first unit run) | `npx vitest run` | `11bdacf1` | 2 failed in `traceabilityEvidenceIntegrity.test.ts`: `TRACEABILITY_EVIDENCE_DRIFT`. The evidence hashes had not been refreshed for the changed files. They were refreshed in `0b433f4f`, and then the file passed 12/12 and the full suite passed | `mr35-final-unit.log` |
| Database suite (embedded PostgreSQL 17, Supabase migrations) | `npm run test:db` | `11bdacf1` | **76 files, 434 tests passed** | `mr35-final-db.log` |
| Production build | `npm run build` | `11bdacf1` | pass | `mr35-final-build.log` |
| Production boundary smoke | `node scripts/production-boundary-smoke.mjs` | `11bdacf1` | **97 checks passed, 0 failed** | `mr35-final-boundary.log` |
| Traceability | `node scratchpad/trace.mjs --write`; `node scripts/verify-local-traceability.mjs` | `0b433f4f` | PASS: 230 requirements, 61 agents, 18 stages. `browserAcceptance: NOT VERIFIED` and `releaseAuthorized: false`, as designed | `mr35-final-trace-verify.log` |
| Integration guard | `node scripts/integration-guard.mjs --base origin/main --head HEAD` | `11bdacf1` | PASS (177 changed paths) | `mr35-final-guard.log` |
| Whitespace | `git diff --check origin/claude/mr33-integration HEAD` | `11bdacf1` | clean | `mr35-final-diffcheck.log` |
| Dependency audit, secret scans | see report 7 | | 0 vulnerabilities; 0 findings | |

## Browser acceptance (E2E): three consecutive complete runs

Command: `E2E_KEEP_LOG=1 npm run test:e2e`, which runs both profiles, default and provider, each on its own server and in-memory database.

| Round | Run | Commit | Default | Provider | Log |
| --- | --- | --- | --- | --- | --- |
| A | 1 | `956a95dc` | 157/157 | 68/68 | `mr35-e2e-run1.log` |
| A | 2 | `956a95dc` | 154/157 (one root failure plus two dependent failures, **environment E1**) | 68/68 | `mr35-e2e-run2.log` |
| A | 3 | `956a95dc` | 156/157 (**environment E1**) | 68/68 | `mr35-e2e-run3.log` |
| **B** | **1** | **`13f5dc9c`** | **157/157** | **68/68** | `mr35b-e2e-run1.log` (default 1,929 s) |
| **B** | **2** | **`13f5dc9c`** | **157/157** | **68/68** | `mr35b-e2e-run2.log` |
| **B** | **3** | **`13f5dc9c`** | **157/157** | **68/68** | `mr35b-e2e-run3.log` |

**Round B meets the requirement: three consecutive complete runs without unexpected failures.**

- Round A's failures were investigated, not retried away. Cause and evidence are in report 4, E1: `net::ERR_NO_BUFFER_SPACE` when Edge loaded a module while the machine was under memory pressure.
- The commits between `956a95dc` and `13f5dc9c` changed only documents. Commits after `13f5dc9c` change the portal audit test (not part of the default or provider profiles), documents and traceability hashes. No application code changed after round B.
- Round B resource samples (`mr35b-resources.log`, every 30 s): free memory as low as 489 MB, nonpaged pool up to 835 MB, TIME_WAIT sockets up to 646. No buffer-space error occurred.

Portal route audit: `E2E_PROFILES=audit npm run test:e2e`, 7/7 checks over 360 visits (report 8).

## Auto-fix for PR #125

The directive asked for it "if supported and authorized". The session's permission check refused the request to turn on Auto-fix monitoring. It was not worked around. It stays off until the owner allows it in the app. Auto-merge was not enabled and must not be.

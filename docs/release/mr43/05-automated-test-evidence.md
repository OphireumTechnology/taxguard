# 5. Automated test evidence (MR43)

All on commit `25e2d99b3a520f35241138c23346f7898bf61272`, clean, on one computer. Command: `npm run verify -- --out FOLDER`. No test is repeated automatically after a failure.

| Check | Command | Seconds | Exit | Result |
| --- | --- | --- | --- | --- |
| Every production function called in a test | `node scripts/release/rpc-coverage.mjs "OUT/25e2d99b/cov"` | 1 | 0 | Passed |
| Formatting of the change | `git diff --check HEAD~1 HEAD` | 0 | 0 | Passed |
| Load rehearsal | `npm run -s test:load -- "OUT/25e2d99b/load.json"` | 81 | 0 | Passed |
| Attack test of every route | `npm run -s test:security -- "OUT/25e2d99b/security.json"` | 24 | 0 | Passed |
| Audit log screen, 15 times | `E2E_BUILT_SITE=1 npm run test:e2e with 15 repeats` | 433 | 0 | Passed |
| Repaired test, rounds 1 to 5 | `node scripts/e2e/repeat-journey.mjs 5 "OUT/25e2d99b/repeat-1.json" "02-practice 03-ledger 07-tax-engine" "deterministic form mapping" "creates and activates an engagement|a client uploads through|after a clean scan|prepares a balanced|categorizes a bank|maps every balance|advances with system-verified|runs end to end with maker-checker|tax conclusions with evidence"` | 1203 | 0 | Passed |
| Repaired test, rounds 6 to 10 | `node scripts/e2e/repeat-journey.mjs 5 "OUT/25e2d99b/repeat-2.json" "02-practice 03-ledger 07-tax-engine" "deterministic form mapping" "creates and activates an engagement|a client uploads through|after a clean scan|prepares a balanced|categorizes a bank|maps every balance|advances with system-verified|runs end to end with maker-checker|tax conclusions with evidence"` | 1202 | 0 | Passed |
| Repaired test, rounds 11 to 15 | `node scripts/e2e/repeat-journey.mjs 5 "OUT/25e2d99b/repeat-3.json" "02-practice 03-ledger 07-tax-engine" "deterministic form mapping" "creates and activates an engagement|a client uploads through|after a clean scan|prepares a balanced|categorizes a bank|maps every balance|advances with system-verified|runs end to end with maker-checker|tax conclusions with evidence"` | 1201 | 0 | Passed |
| Traceability | `node scripts/verify-local-traceability.mjs` | 1 | 0 | Passed |
| Branding | `node scripts/verify-branding.mjs` | 1 | 0 | Passed |
| Migration manifest | `node scripts/staging/migration-manifest.mjs && node scripts/staging/migration-review-bundle.mjs` | 1 | 0 | Passed |
| Secret scan, current files | `npm run security:secrets` | 2 | 0 | Passed |
| Secret scan, build output | `node scripts/staging/scan-secrets.mjs --dir dist` | 1 | 0 | Passed |
| Secret scan, new commits | `node scripts/staging/scan-secrets.mjs --range origin/main..HEAD` | 1 | 0 | Passed |
| Package vulnerabilities | `npm audit --audit-level=high` | 2 | 0 | Passed |
| Integration guard | `node scripts/integration-guard.mjs` | 0 | 0 | Passed |
| Type checking and lint | `npx tsc --noEmit` | 38 | 0 | Passed |
| Production build | `npm run build` | 13 | 0 | Passed |
| White-label scan | `npm run security:white-label` | 1 | 0 | Passed |
| Production boundary | `node scripts/production-boundary-smoke.mjs` | 6 | 0 | Passed |
| Start with production packages only | `node scripts/production-dependency-smoke.mjs` | 13 | 0 | Passed |
| Controls to functions | `npm run audit:controls -- "OUT/25e2d99b/controls"` | 71 | 0 | Passed |
| Unit and HTTP | `npx vitest run` | 361 | 0 | 5,046 passed |
| Database, part 1 | `npx vitest run -c vitest.db.config.ts --shard=1/3` | 490 | 0 | 186 passed |
| Database, part 2 | `npx vitest run -c vitest.db.config.ts --shard=2/3` | 464 | 0 | 149 passed |
| Database, part 3 | `npx vitest run -c vitest.db.config.ts --shard=3/3` | 374 | 0 | 172 passed |
| Unit suites again on PostgreSQL | `npx vitest run -c vitest.functions.config.ts` | 136 | 0 | 223 passed |
| Release candidate of the migrations | `npm run staging:migration:release-candidate` | 31 | 0 | Passed |
| Backup and restore | `npm run -s staging:backup:local` | 33 | 0 | Passed |
| Logical export and restart | `npm run -s staging:recovery:local` | 26 | 0 | Passed |
| Agent screen, needs a browser path | `npx vitest run workforceBrowser` | 14 | 0 | 1 passed |
| Browser, staff and client | `E2E_BUILT_SITE=1 E2E_PROFILES=default npm run test:e2e` | 2161 | 0 | 175 passed, 1 skipped |
| Browser, notices, development site | `E2E_PROFILES=default npm run test:e2e -- 15-phase12c-recovery` | 47 | 0 | 10 passed |
| Browser, hosted sign-in stand-in | `E2E_BUILT_SITE=1 E2E_PROFILES=provider npm run test:e2e` | 684 | 0 | 68 passed |
| Browser, super administrator | `E2E_BUILT_SITE=1 E2E_PROFILES=superadmin npm run test:e2e` | 93 | 0 | 30 passed |
| Browser, every page by role | `E2E_BUILT_SITE=1 E2E_PROFILES=audit npm run test:e2e` | 386 | 0 | 21 passed |
| Authorization replay | `npm run test:db:authorization -- "OUT/25e2d99b/authz"` | 701 | 1 | **Failed** |
| Same request twice | `node scripts/release/race-report.mjs "OUT/25e2d99b/race" "OUT/25e2d99b/race.json"` | 1 | 0 | Passed |

**One check failed: the authorization report.** It judged `taxguard_create_session` for the first time and had no rule for it. It is not a security hole: the person named is the one who signs in, the id comes from the verified sign-in, and people of another practice, disabled and unknown people were refused. MR44 adds the rule and a test. The result of MR43 stays failed.

One browser test is skipped on the built website, because it needs the development site; it passed there.

## What the command checks now (D94)

| Rule | How |
| --- | --- |
| Evidence belongs to one commit | One folder for each commit; a changed tree is reported and is not release evidence |
| Can be continued | Finished checks are kept; only missing, failed or interrupted ones run |
| Four results | Passed, failed, interrupted, blocked. Blocked names the missing setting |
| Exit code | 0 only when everything passed |
| Nothing is overwritten | Every repeat has its own log |
| Database functions | A function that no suite called is a failure (D98) |
| Drive | Refuses to start when temporary files and evidence are on different drives |

Checks that need GitHub or a hosted system are named in the record as "not run here".

## Failures on the way

| Failure | Cause | Result |
| --- | --- | --- |
| MR42 run stopped at 03:57 on 25 December with exit code 4 | Windows shut the computer down (system log events 13, 109, 577). The command wrongly recorded the interrupted suites as failed | D94 repaired. Only the interrupted suites were run again; finished ones were kept |
| MR42, report about simultaneous use: failed | 22 functions were not covered: the command collected nothing in the browser suites. No function showed a conflict | D98 repaired; result of the repeated check in the table above |
| GitHub check "Production RPC and database coverage" on 2e3450bd | The check could fail for the first time and showed that 21 functions were never called there | Tests added, check not loosened; the next commit is the tested one |
| Local run on 2e3450bd stopped after 27 passed suites | We stopped it because the code had to change | Everything ran again on the new commit |
| First runs of the new test of five functions: 2 of 4 failed | Test data: a request key too short, and a manager without an assignment, who was refused correctly | Test data corrected; the refusal is now tested |
| First run of the new audit entry test: 2 of 3 failed | The test sorted the entries by a random id | Sorted by time; 3 of 3 passed |
| Last run, database tests part 3: failed; coverage of the functions: failed with it | One test file could not start its database: 151 tests passed, 21 did not run. The start message was lost, so the cause is not proven. Most likely another database test, started by us at the same moment, was in the way | Both checks were repeated alone; the first results stay on record. MR44 makes the start message visible |
| First run of the new company calculation test: 2 of 5 failed | The test read a table name that does not exist | Test corrected; 5 of 5 passed |

Raw results: `evidence/test-runs.json`.

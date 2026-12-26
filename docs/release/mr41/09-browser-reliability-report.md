# 9. Browser reliability report (MR41)

## The stalled audit log screen

**The cause is not proven (R23).** In one MR40 run, a click on a filter worked and the browser then gave no answer for 20 seconds.

| Step | Result |
| --- | --- |
| The test alone, first series (MR40 code, no recording) | 15 of 15 passed |
| Second series, beside the complete suite, with recording | 15 of 15 passed |
| Third series, on the final commit | 15 of 15 times |
| The page's code | No loop and no slow step found |
| Windows log | Has no entry at that time |

No limit was raised and no assertion was removed.

## What we did find

**1. The test computer ran out of network ports.** In a trial run on 25 December at 00:13 another test failed. The new recording shows why: the browser reported `ERR_NO_BUFFER_SPACE`. Windows logged at the same minute that no free port was left. It has five more such entries since 22 December. **This is the computer, not the application.** It does not explain the stall, which happened at another time. We do not know which program took the ports. During the final run we counted the connections every five seconds: at most 1,011 of about 16,000 possible.

**2. A weakness of the application (D86).** In that case one missing file replaced the whole workspace with a crash screen. Real visitors can meet this on a weak connection or just after an update. Now the page loads itself again once. If that fails, it says that a part is missing and offers a button.

## New recording

Every failed browser test now leaves a trace, console errors, open and failed requests, the longest time the page was frozen, and the longest time the test program was frozen. Run with `E2E_KEEP_LOG=1` to keep the files.

## Every check on `809b6a52`

| Check | Command | Seconds | Exit | Result |
| --- | --- | --- | --- | --- |
| Load rehearsal | `npm run -s test:load -- "OUT/load.json"` | 82 | 0 | Passed |
| Attack test of every route | `npm run -s test:security -- "OUT/security.json"` | 23 | 0 | Passed |
| Audit log screen, 15 times | `E2E_BUILT_SITE=1 npm run test:e2e with 15 repeats` | 424 | 0 | Passed |
| Repaired test, rounds 1 to 5 | `node scripts/e2e/repeat-journey.mjs 5 "OUT/repeat-1.json" "02-practice 03-ledger 07-tax-engine" "deterministic form mapping" "creates and activates an engagement|a client uploads through|after a clean scan|prepares a balanced|categorizes a bank|maps every balance|advances with system-verified|runs end to end with maker-checker|tax conclusions with evidence"` | 1208 | 0 | Passed |
| Repaired test, rounds 6 to 10 | `node scripts/e2e/repeat-journey.mjs 5 "OUT/repeat-2.json" "02-practice 03-ledger 07-tax-engine" "deterministic form mapping" "creates and activates an engagement|a client uploads through|after a clean scan|prepares a balanced|categorizes a bank|maps every balance|advances with system-verified|runs end to end with maker-checker|tax conclusions with evidence"` | 1207 | 0 | Passed |
| Repaired test, rounds 11 to 15 | `node scripts/e2e/repeat-journey.mjs 5 "OUT/repeat-3.json" "02-practice 03-ledger 07-tax-engine" "deterministic form mapping" "creates and activates an engagement|a client uploads through|after a clean scan|prepares a balanced|categorizes a bank|maps every balance|advances with system-verified|runs end to end with maker-checker|tax conclusions with evidence"` | 1207 | 0 | Passed |
| Traceability | `node scripts/verify-local-traceability.mjs` | 1 | 0 | Passed |
| Branding | `node scripts/verify-branding.mjs` | 1 | 0 | Passed |
| Migration manifest | `node scripts/staging/migration-manifest.mjs` | 0 | 0 | Passed |
| Secret scan, current files | `npm run security:secrets` | 3 | 0 | Passed |
| Secret scan, build output | `node scripts/staging/scan-secrets.mjs --dir dist` | 1 | 0 | Passed |
| Secret scan, new commits | `node scripts/staging/scan-secrets.mjs --range origin/main..HEAD` | 2 | 0 | Passed |
| Package vulnerabilities | `npm audit --audit-level=high` | 2 | 0 | Passed |
| Integration guard | `node scripts/integration-guard.mjs` | 1 | 0 | Passed |
| Type checking and lint | `npx tsc --noEmit` | 37 | 0 | Passed |
| Production build | `npm run build` | 13 | 0 | Passed |
| White-label scan | `npm run security:white-label` | 1 | 0 | Passed |
| Production boundary | `node scripts/production-boundary-smoke.mjs` | 7 | 0 | Passed |
| Start with production packages only | `node scripts/production-dependency-smoke.mjs` | 14 | 0 | Passed |
| Controls to functions | `npm run audit:controls -- "OUT/controls"` | 69 | 0 | Passed |
| Unit and HTTP | `npx vitest run` | 347 | 0 | 5,021 passed |
| Database, part 1 | `npx vitest run -c vitest.db.config.ts --shard=1/3` | 427 | 0 | 179 passed |
| Database, part 2 | `npx vitest run -c vitest.db.config.ts --shard=2/3` | 406 | 0 | 153 passed |
| Database, part 3 | `npx vitest run -c vitest.db.config.ts --shard=3/3` | 491 | 0 | 168 passed |
| Unit suites again on PostgreSQL | `npx vitest run -c vitest.functions.config.ts` | 75 | 0 | 159 passed |
| Release candidate of the migrations | `npm run staging:migration:release-candidate` | 29 | 0 | Passed |
| Backup and restore | `npm run -s staging:backup:local` | 30 | 0 | Passed |
| Logical export and restart | `npm run -s staging:recovery:local` | 29 | 0 | Passed |
| Agent screen, needs a browser path | `npx vitest run workforceBrowser` | 16 | 0 | 1 passed |
| Browser, staff and client | `E2E_BUILT_SITE=1 E2E_PROFILES=default npm run test:e2e` | 2139 | 0 | 169 passed, 1 skipped |
| Browser, notices, development site | `E2E_PROFILES=default npm run test:e2e -- 15-phase12c-recovery` | 47 | 0 | 10 passed |
| Browser, hosted sign-in stand-in | `E2E_BUILT_SITE=1 E2E_PROFILES=provider npm run test:e2e` | 694 | 0 | 68 passed |
| Browser, super administrator | `E2E_BUILT_SITE=1 E2E_PROFILES=superadmin npm run test:e2e` | 70 | 0 | 30 passed |
| Browser, every page by role | `E2E_BUILT_SITE=1 E2E_PROFILES=audit npm run test:e2e` | 343 | 0 | 21 passed |
| Authorization replay | `npm run test:db:authorization -- "OUT/authz"` | 692 | 0 | Passed |
| Same request twice | `node scripts/release/race-report.mjs "OUT/race" "OUT/race.json"` | 1 | 1 | **Failed**, see below |

Every test passed. In the final run the report about simultaneous use **failed**: 22 production functions are called only in the browser suites, and the new command collected no evidence there. No function showed a conflict. The command was repaired in MR43 (D98), where the check covers them.

0 unit test needs a browser path and is skipped in the unit run; run with one, it passed. One browser test needs the development site and ran there.

The browser suites used the built website with its page policy.

## Failures on the way

| Failure | Cause | Result |
| --- | --- | --- |
| Hosted audit suite on `84d60cc7`: one of 21 tests failed, in both runs | The test did not wait for the answer of one screen and counted it for the next (D90) | New wait; the suite passed afterwards |
| Provider suite with the first version of the new wait: one of 68 failed | The test holds a request and leaves the page; the browser reports no end for it | The wait forgets the requests of a page that was left |
| Second complete local run, on `84d60cc7`, stopped by us | The commit had to change because of the hosted failure | Results kept, not used as evidence |
| Hosted browser check on `ded13f49`: one of 170 tests failed, in both runs | The test looked for "Form mapping" and also found "Form mapping rules", when both were already on the page | The test asks for the exact name; everything was run again on the next commit |
| First complete local run, on `ded13f49`, has no result | The computer was switched off during the run | Run again from the beginning |
| Trial run of the complete browser suite on `8e1c53a0` and a recording commit: one of 167 tests failed (risk assessment of the preparer) | The computer had no free network port; one stylesheet did not load | D86 repaired; everything was run again on the final commit |
| First two runs of the new menu test failed | The test folded a menu group and did not unfold it; it also measured during a change of page | Test corrected before it was used as evidence |
| Two new expected tax values were wrong | Slips in our own arithmetic; an independent calculation agreed with the code | Expected values corrected |
| One unit test failed after the retired audit request was removed | A reviewed list of refused requests still named it | List updated |
| First attack test found wrong 503 answers | D81 | Repaired; the test then found nothing |

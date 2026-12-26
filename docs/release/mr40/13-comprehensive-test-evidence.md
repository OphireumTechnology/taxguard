# 13. Test evidence (MR40)

**Every check ran on `d5af6fc7`.** The numbers are read from the logs. Exact start and end times, exit codes and counts: `evidence/test-runs.json`.

| Check | Command | Seconds | Exit | Result |
| --- | --- | --- | --- | --- |
| Load rehearsal | `npm run -s test:load -- final40/load.json` | 58 | 0 | Passed |
| Traceability | `node scripts/verify-local-traceability.mjs` | 1 | 0 | Passed |
| Branding | `node scripts/verify-branding.mjs` | 2 | 0 | Passed |
| Migration manifest | `node scripts/staging/migration-manifest.mjs` | 1 | 0 | Passed |
| Secret scan, current files | `npm run security:secrets` | 3 | 0 | Passed |
| Secret scan, build output | `node scripts/staging/scan-secrets.mjs --dir dist` | 1 | 0 | Passed |
| Secret scan, new commits | `node scripts/staging/scan-secrets.mjs --range origin/main..HEAD` | 2 | 0 | Passed |
| Package vulnerabilities | `npm audit --audit-level=high` | 3 | 0 | Passed |
| Integration guard | `node scripts/integration-guard.mjs` | 0 | 0 | Passed |
| Type checking and lint | `npx tsc --noEmit` | 35 | 0 | Passed |
| Production build | `npm run build` | 12 | 0 | Passed |
| White-label scan | `npm run security:white-label` | 1 | 0 | Passed |
| Production boundary | `node scripts/production-boundary-smoke.mjs` | 6 | 0 | Passed |
| Start with production packages only | `node scripts/production-dependency-smoke.mjs` | 14 | 0 | Passed |
| Controls to functions | `npm run audit:controls -- final40/controls` | 67 | 0 | Passed |
| Unit and HTTP | `npx vitest run` | 315 | 0 | 4,746 passed, 1 skipped |
| Database, part 1 | `npx vitest run -c vitest.db.config.ts --shard=1/3` | 430 | 0 | 179 passed |
| Database, part 2 | `npx vitest run -c vitest.db.config.ts --shard=2/3` | 429 | 0 | 153 passed |
| Database, part 3 | `npx vitest run -c vitest.db.config.ts --shard=3/3` | 477 | 0 | 168 passed |
| Unit suites again on PostgreSQL | `npx vitest run -c vitest.functions.config.ts` | 69 | 0 | 159 passed |
| Release candidate of the migrations | `npm run staging:migration:release-candidate` | 28 | 0 | Passed |
| Backup and restore | `npm run -s staging:backup:local` | 37 | 0 | Passed |
| Logical export and restart | `npm run -s staging:recovery:local` | 24 | 0 | Passed |
| Agent screen, needs a browser path | `npx vitest run workforceBrowser` | 14 | 0 | 1 passed |
| Browser, staff and client | `E2E_BUILT_SITE=1 E2E_PROFILES=default npm run test:e2e` | 2109 | 1 | 166 passed, **1 failed**, 1 skipped |
| Browser, notices, development site | `E2E_PROFILES=default npm run test:e2e -- 15-phase12c-recovery` | 39 | 0 | 10 passed |
| Browser, hosted sign-in stand-in | `E2E_BUILT_SITE=1 E2E_PROFILES=provider npm run test:e2e` | 706 | 0 | 68 passed |
| Browser, super administrator | `E2E_BUILT_SITE=1 E2E_PROFILES=superadmin npm run test:e2e` | 77 | 0 | 30 passed |
| Browser, every page by role | `E2E_BUILT_SITE=1 E2E_PROFILES=audit npm run test:e2e` | 285 | 0 | 19 passed |
| Authorization replay | `npm run test:db:authorization -- final40/authz` | 692 | 0 | Passed |
| Same request twice | `node scripts/release/race-report.mjs final40/race final40/race.json` | 0 | 0 | Passed |

1 unit test needs a browser path and is skipped in the unit run; run with one, it passed. One browser test needs the development site and ran there.

The browser suites used the built website with its page policy, not the development pages. The policy blocked nothing.

There are no edge functions in this repository, so none were tested.

## Failures on the way

| Failure | Cause | Result |
| --- | --- | --- |
| The first hosted sign-in browser run on the built website ended without a result | Our own time limit of ten minutes stopped it | Run again without the limit |
| Two short runs of the tax browser file alone failed | Its tests need records that earlier files create | They count only in the complete run |
| Two traceability tests in the first unit run | Source files had changed and the checksums were not yet written again | Written again; passed |
| One browser test failed on the built website | The test calls a source file inside the page, which only the development site serves | It runs on the development site instead, in its own step of the table |
| First complete run, on `bebd89c3`: one of 167 browser tests failed (Tax Rules console) | The page shows "verified" just before the refreshed table arrives, and the test read the table in between | The test waits for the row to show VERIFIED; everything was run again on the next commit |
| Second complete run, on the final commit: one of 167 browser tests failed (accessibility of the audit log) | **Not found.** The click worked, then the browser gave no answer for 20 seconds. The page code was read and shows no fault | **Open.** The test alone then passed 15 of 15 times. A second complete browser run was cut off by a restart of the computer and has no result. MR41 continues |
| First combined run with 126 and 127: one of 501 database tests failed | The corrected rollback script refuses with the shared code, and the test of 127 expected its older code. The rollback was refused, as it must be | The patch for 127 updates that test as well |
| The physical copy was left out of the backup step in the complete runs | The run script named a folder without the PostgreSQL server programs, so that part reported NOT_RUN | The step was run again on the final commit with all programs; the table shows that run |
| First two tries of the load test stopped or reported no invoice and no jobs | The script used people without the right, and no engagement to upload to | Script corrected |

## Hosted checks

GitHub runs its own checks on the final commit. They are on pull request 125. The result was not known when this file was written.

## Not run

- Anything against a hosted system or a real provider.
- A load test on a server.

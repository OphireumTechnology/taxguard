# 5. Automated test evidence (MR39)

Every number is read from the log of the run. The table names the commit of each run. The checks ran first on `85c1825a`; what failed there, or could be affected by a repair, was repeated. After `85c1825a` the only product change is one message of the calculation form (D70); the rest is a blank line, checksums, tests, test tools and the backup rehearsal.

| Check | Commit | Command | Seconds | Result |
| --- | --- | --- | --- | --- |
| Migration manifest | `b2f1622b` | `node scripts/staging/migration-manifest.mjs` | 0 | Passed |
| Traceability | `b2f1622b` | `node scripts/verify-local-traceability.mjs` | 1 | Passed |
| Integration guard | `b2f1622b` | `node scripts/integration-guard.mjs` | 1 | Passed |
| Branding | `b2f1622b` | `node scripts/verify-branding.mjs` | 2 | Passed |
| Package vulnerabilities | `b2f1622b` | `npm audit --audit-level=high` | 3 | Passed |
| Secret scan | `b2f1622b` | `npm run security:secrets` | 4 | Passed |
| Production build | `b2f1622b` | `npm run build` | 14 | Passed |
| Type checking and lint | `b2f1622b` | `npx tsc --noEmit` | 44 | Passed |
| White-label scan | `b2f1622b` | `npm run security:white-label` | 2 | Passed |
| Production boundary | `b2f1622b` | `node scripts/production-boundary-smoke.mjs` | 5 | Passed |
| Controls to functions | `b2f1622b` | `npm run audit:controls -- final39e/controls` | 77 | Passed |
| Unit and HTTP | `f4d952a9` | `npx vitest run` | 266 | 4,666 passed, 1 skipped |
| Database, part 2 | `b2f1622b` | `npx vitest run -c vitest.db.config.ts --shard=2/3` | 375 | 153 passed |
| Database, part 1 | `b2f1622b` | `npx vitest run -c vitest.db.config.ts --shard=1/3` | 387 | 179 passed |
| Database, part 3 | `b2f1622b` | `npx vitest run -c vitest.db.config.ts --shard=3/3` | 443 | 168 passed |
| Release candidate of the migrations | `85c1825a` | `npm run staging:migration:release-candidate` | 31 | Passed |
| Unit suites again on PostgreSQL | `b2f1622b` | `npm run test:db:functions` | 68 | 159 passed |
| Backup and restore | `a67408d1` | `npm run staging:backup:local` | 62 | Passed |
| Agent screen, needs a browser path | `85c1825a` | `npx vitest run workforceBrowser` | 14 | 1 passed |
| Browser, hosted sign-in stand-in | `d9cc1ef9` | `E2E_PROFILES=provider npm run test:e2e` | 679 | 68 passed |
| Browser, super administrator | `85c1825a` | `E2E_PROFILES=superadmin npm run test:e2e` | 54 | 30 passed |
| Browser, every page by role | `85c1825a` | `E2E_PROFILES=audit npm run test:e2e` | 296 | 19 passed |
| Browser, staff and client | `b2f1622b` | `E2E_PROFILES=default npm run test:e2e` | 2091 | 168 passed |
| Authorization replay | `85c1825a` | `npm run test:db:authorization -- final39/authz` | 747 | Passed |
| Same request twice | `b2f1622b` | `node scripts/release/race-report.mjs final39d/race final39d/race.json` | 1 | Passed |

## Together with pull requests 126 and 127

A local branch that was never pushed merged both. The browser suites ran on `ebfd34cd`; the other checks ran before the last test repairs, on `bb587283`. Type check and build passed, with 4,679 unit, 500 database, 158 function and 285 browser tests. One database check failed: the rollback script of 127 protects its data, but writes the guard in its own form, which the safety test of this branch does not recognise. With the guard in the shared form, all seven rollback tests pass. **127 needs that small change before it is merged after this branch.** The other conflicts are generated files, which are generated again.

## Failures on the way, and why

| Failure | Cause | Result |
| --- | --- | --- |
| Six timeouts in two race runs | The test tool used all connections of the test | Tool repaired; repeated and passed |
| 41 failures in one race run | The tool lost the password of its spare connection | Tool repaired; repeated and passed |
| A proposal was refused by the migration check | It opened its own transaction, which the runner already does | Proposal corrected |
| Browser tests of new screens failed while being written | Wrong selector, missing prerequisite suite, a role without the right | Corrected and passed |
| One MFA recovery test failed on GitHub and once locally | The server's own worker, which runs every 30 seconds, finished a job between two test steps. An old weakness of the test setup, not of the product | Test setup repaired; passed with the worker running every second, and the whole suite repeated (`d9cc1ef9`) |
| The formatting check failed on GitHub | A blank line at the end of a proposal | Removed (`8f36d727`) |
| One calculation test failed in the full browser suite | It repeated a calculation of an earlier test, which the database keeps once; the form wrongly said "recorded" | Form and test corrected (D70, `f4d952a9`); whole suite repeated |
| The race report named two functions | For bank imports it had read a suite that installs the version before the repair; for staff assignment a third request of the same test had changed the data in between | Tool tells both apart and still reports a real race (`b2f1622b`); all database suites repeated |
| One sign-in test failed at the start of a repeated browser run | Two versions of the application were started at once on one computer and shared a page cache. The same commit passed on GitHub | Whole suite repeated with one server |

## Not run

- Anything against a hosted system.
- A load test. The race test proves order, not speed.
